import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import * as XLSX from 'xlsx';
import { predictCredit } from '../api/creditApi';
import { createPredictionRun } from '../api/predictionRunsApi';
import { getCreditHistory } from '../api/creditApi';
import { PredictionRunsPanel } from '../components/common/PredictionRunsPanel';
import type { PredictionResult, CreditPredictionRecord } from '../types';
import { PageHeader, StatusPill } from '../components/common/UI';
import { AlertTriangle, ClipboardCheck, ShieldCheck, Upload, Loader2 } from 'lucide-react';

const schema = z.object({
  customer_name: z.string().trim().min(2, 'Enter the customer name'),
  person_income: z.coerce.number().positive('Enter a positive annual income'),
  person_emp_length: z.coerce.number().min(0).max(80),
  loan_amnt: z.coerce.number().positive('Enter a positive loan amount'),
  loan_intent: z.string().min(1),
  cb_person_cred_hist_length: z.coerce.number().min(0),
  person_home_ownership: z.string().min(1),
  previous_default: z.string().min(1),
});
type Form = z.infer<typeof schema>;

const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_');

function rowFeatures(row: Record<string, unknown>) {
  const features: Record<string, unknown> = {};
  const numeric = ['person_income', 'person_emp_length', 'loan_amnt', 'cb_person_cred_hist_length'];
  for (const key of numeric) {
    if (row[key] !== undefined && row[key] !== '') features[key] = Number(row[key]);
  }
  for (const key of ['person_home_ownership', 'loan_intent', 'cb_person_default_on_file']) {
    if (row[key] !== undefined && row[key] !== '') features[key] = String(row[key]).trim().toUpperCase();
  }
  const income = Number(features.person_income);
  const amount = Number(features.loan_amnt);
  if (Number.isFinite(income) && income > 0 && Number.isFinite(amount) && amount >= 0) {
    features.loan_percent_income = amount / income;
  }
  return features;
}

export default function CreditAssessment() {
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [submittedProfile, setSubmittedProfile] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);
  const [fileError, setFileError] = useState('');
  const [fileName, setFileName] = useState('');
  const [progress, setProgress] = useState(0);
  const [runsRefreshKey, setRunsRefreshKey] = useState(0);
  const { register, handleSubmit, watch, formState: { errors } } = useForm<Form>({ resolver: zodResolver(schema) });

  const income = Number(watch('person_income'));
  const loanAmount = Number(watch('loan_amnt'));
  const loanPercentIncome = Number.isFinite(income) && income > 0 && Number.isFinite(loanAmount)
    ? loanAmount / income
    : null;

  const submit = async (values: Form) => {
    setBusy(true);
    setError('');
    setResult(null);
    const features = {
      person_income: values.person_income,
      person_emp_length: values.person_emp_length,
      loan_amnt: values.loan_amnt,
      loan_percent_income: values.loan_amnt / values.person_income,
      cb_person_cred_hist_length: values.cb_person_cred_hist_length,
      person_home_ownership: values.person_home_ownership,
      loan_intent: values.loan_intent,
      cb_person_default_on_file: values.previous_default,
    };
    try {
      const prediction = await predictCredit({ customer_name: values.customer_name, features });
      setResult(prediction);
      setSubmittedProfile({ ...features, customer_name: values.customer_name });
      setRunsRefreshKey((key) => key + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Assessment failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreditFile = async (file: File) => {
    setFileBusy(true);
    setFileError('');
    setFileName(file.name);
    setProgress(0);
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
      const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!firstSheet) throw new Error('The uploaded file has no worksheet.');
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      if (!rawRows.length) throw new Error('The uploaded file contains no data rows.');
      if (rawRows.length > 5000) throw new Error('A run can contain at most 5,000 rows.');
      const rows = rawRows.map((raw) => {
        const normalized: Record<string, unknown> = {};
        Object.entries(raw).forEach(([key, value]) => { normalized[normalizeHeader(key)] = value; });
        const customerName = normalized.customer_name ?? normalized.full_name ?? normalized.name;
        return { customer_name: String(customerName ?? '').trim(), features: rowFeatures(normalized) };
      });
      const saved = await createPredictionRun('credit', file.name, rows);
      setProgress(100);
      setRunsRefreshKey((key) => key + 1);
      if (saved.run.successful_rows === 0) setFileError('The run was saved, but no rows could be scored. Check the required columns and data values.');
    } catch (e) {
      setFileError(e instanceof Error ? e.message : 'Could not analyze this file.');
    } finally {
      setFileBusy(false);
    }
  };

  const risk = String(result?.risk_category ?? result?.risk_level ?? result?.prediction ?? 'Unknown');
  const probability = typeof result?.default_probability === 'number'
    ? result.default_probability
    : typeof result?.probability === 'number' ? result.probability : null;
  const borrowerProfile = (result?.features as Record<string, unknown> | undefined) ?? submittedProfile;
  const [history, setHistory] = useState<CreditPredictionRecord[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [selectedHistory, setSelectedHistory] = useState<CreditPredictionRecord | null>(null);

  useEffect(() => {
    let active = true;
    getCreditHistory().then((items) => {
      if (active) { setHistory(items); setHistoryError(''); }
    }).catch((e: unknown) => {
      if (active) setHistoryError(e instanceof Error ? e.message : 'Unable to load saved assessments.');
    });
    return () => { active = false; };
  }, [runsRefreshKey]);

  return (
    <>
      <PageHeader title="Credit risk assessment" subtitle="Assess one application or upload a CSV/XLSX file for a saved batch run." />
      <PredictionRunsPanel modelType="credit" refreshKey={runsRefreshKey} />
      <section className="panel">
        <div className="panel-head"><div><h3>Saved credit assessments</h3><p>Manual and spreadsheet predictions saved in the database.</p></div></div>
        {historyError ? <div className="inline-error">{historyError}</div> : history.length ? <div className="table-scroll"><table><thead><tr><th>Customer</th><th>Risk</th><th>Default probability</th><th>Decision</th><th>Created</th><th /></tr></thead><tbody>
          {history.map((item) => <tr key={item.id}><td>{item.customer_name || '—'}</td><td><StatusPill value={item.risk_level ?? 'Unknown'} /></td><td>{item.default_probability == null ? '—' : `${(item.default_probability * 100).toFixed(2)}%`}</td><td>{item.decision ?? '—'}</td><td>{item.created_at ? new Date(item.created_at).toLocaleString() : '—'}</td><td><button className="btn btn-secondary" onClick={() => setSelectedHistory(item)}>Details</button></td></tr>)}
        </tbody></table></div> : <p className="muted">No saved credit assessments yet.</p>}
      </section>
      {selectedHistory && <div className="modal-backdrop" onClick={() => setSelectedHistory(null)}><div className="modal" onClick={(event) => event.stopPropagation()}><div className="panel-head"><div><h3>{selectedHistory.customer_name || 'Credit assessment'}</h3><p>Saved prediction details</p></div><button className="icon-btn" onClick={() => setSelectedHistory(null)}>×</button></div><div className="result-stat"><span>Default probability</span><strong>{selectedHistory.default_probability == null ? '—' : `${(selectedHistory.default_probability * 100).toFixed(2)}%`}</strong></div><div className="result-stat"><span>Risk and decision</span><strong>{selectedHistory.risk_level ?? '—'} · {selectedHistory.decision ?? '—'}</strong></div><h4>Borrower inputs</h4><pre>{JSON.stringify(selectedHistory.features, null, 2)}</pre></div></div>}
      <section className="panel">
        <div className="panel-head"><div><h3><Upload size={17} /> Credit file analysis</h3><p>Each upload is saved as a run under your account.</p></div></div>
        <p className="muted">Include person_income, person_emp_length, loan_amnt, cb_person_cred_hist_length, person_home_ownership, loan_intent, and cb_person_default_on_file. Loan % of income is calculated from loan amount ÷ annual income.</p>
        <label className="btn btn-primary" style={{ cursor: fileBusy ? 'wait' : 'pointer' }}>
          {fileBusy ? <Loader2 className="spin" size={16} /> : <Upload size={16} />}
          {fileBusy ? 'Saving run…' : 'Choose credit file'}
          <input type="file" accept=".csv,.xlsx,.xls" hidden disabled={fileBusy} onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleCreditFile(file);
            event.target.value = '';
          }} />
        </label>
        {fileName && <span className="muted" style={{ marginLeft: 12 }}>{fileName}</span>}
        {fileBusy && <progress value={progress} max={100} style={{ display: 'block', width: '100%', marginTop: 16 }} />}
        {fileError && <div className="inline-error">{fileError}</div>}
      </section>

      <div className="form-layout">
        <section className="panel form-panel">
          <div className="panel-head"><div><h3><ClipboardCheck size={17} /> Borrower profile</h3><p>Individual assessments are also saved to your account.</p></div></div>
          <form onSubmit={handleSubmit(submit)}>
            <div className="form-grid">
              <label>Customer name<input {...register('customer_name')} placeholder="Full name" />{errors.customer_name && <small className="field-error">{errors.customer_name.message}</small>}</label>
              <label>Annual income<input type="number" min="1" {...register('person_income')} />{errors.person_income && <small className="field-error">{errors.person_income.message}</small>}</label>
              <label>Employment length (years)<input type="number" min="0" step="0.1" {...register('person_emp_length')} /></label>
              <label>Loan amount<input type="number" min="1" {...register('loan_amnt')} />{errors.loan_amnt && <small className="field-error">{errors.loan_amnt.message}</small>}</label>
              <label>Loan % of income (calculated)<input readOnly value={loanPercentIncome === null ? '' : loanPercentIncome.toFixed(4)} placeholder="Enter income and loan amount" /><small className="muted">Loan amount divided by annual income</small></label>
              <label>Loan intent<select {...register('loan_intent')}><option value="">Select intent</option>{['PERSONAL', 'EDUCATION', 'MEDICAL', 'VENTURE', 'HOMEIMPROVEMENT', 'DEBTCONSOLIDATION'].map((value) => <option key={value}>{value}</option>)}</select></label>
              <label>Credit history length (years)<input type="number" min="0" step="0.1" {...register('cb_person_cred_hist_length')} /></label>
              <label>Home ownership<select {...register('person_home_ownership')}><option value="">Select ownership</option>{['RENT', 'OWN', 'MORTGAGE', 'OTHER'].map((value) => <option key={value}>{value}</option>)}</select></label>
              <label>Previous default record<select {...register('previous_default')}><option value="">Select record</option><option value="Y">Yes</option><option value="N">No</option></select></label>
            </div>
            <div className="form-actions"><p>Decision support only. Review model results before taking action.</p><button className="btn btn-primary" disabled={busy}>{busy ? 'Assessing…' : 'Run credit assessment'} <ClipboardCheck size={16} /></button></div>
          </form>
          {error && <div className="inline-error">{error}</div>}
        </section>
        <div className="result-column">
          <section className="panel result-panel">
            <div className="panel-head"><div><h3>Prediction result</h3><p>Saved to your account after a successful prediction</p></div><ShieldCheck className="muted-icon" /></div>
            {result ? <div className="prediction">
              <div className="result-banner info"><ClipboardCheck /><div><b>{risk}</b><small>Risk estimate returned by the credit model.</small></div></div>
              <div className="result-stat"><span>Default probability</span><strong>{probability === null ? 'Not supplied' : `${(probability <= 1 ? probability * 100 : probability).toFixed(2)}%`}</strong></div>
              <div className="result-stat"><span>Risk level</span><StatusPill value={result.risk_level ?? risk} /></div>
              {borrowerProfile && <>
                <h4 style={{ margin: '18px 0 8px' }}>Borrower profile used</h4>
                <div className="borrower-profile-grid">
                  <div><span>Annual income</span><strong>{Number(borrowerProfile.person_income).toLocaleString()}</strong></div>
                  <div><span>Employment length</span><strong>{String(borrowerProfile.person_emp_length ?? '—')} years</strong></div>
                  <div><span>Loan amount</span><strong>{Number(borrowerProfile.loan_amnt).toLocaleString()}</strong></div>
                  <div><span>Loan % of income</span><strong>{Number.isFinite(Number(borrowerProfile.loan_percent_income)) ? `${(Number(borrowerProfile.loan_percent_income) * 100).toFixed(2)}%` : '—'}</strong></div>
                  <div><span>Credit history</span><strong>{String(borrowerProfile.cb_person_cred_hist_length ?? '—')} years</strong></div>
                  <div><span>Home ownership</span><strong>{String(borrowerProfile.person_home_ownership ?? '—')}</strong></div>
                  <div><span>Loan intent</span><strong>{String(borrowerProfile.loan_intent ?? '—')}</strong></div>
                  <div><span>Previous default</span><strong>{String(borrowerProfile.cb_person_default_on_file ?? '—')}</strong></div>
                </div>
              </>}
              <details><summary>Prediction details</summary><pre>{JSON.stringify(result, null, 2)}</pre></details>
            </div> : <div className="result-placeholder"><div><ClipboardCheck size={28} /></div><b>Awaiting assessment</b><p>Submit a borrower profile to view the model result.</p></div>}
          </section>
          <div className="notice"><AlertTriangle size={17} /><p><b>Decision-support only</b> — Do not use this score as an automatic approval or rejection.</p></div>
        </div>
      </div>
    </>
  );
}
