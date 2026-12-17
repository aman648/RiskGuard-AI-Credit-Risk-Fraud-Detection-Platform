import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { NavLink } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { deleteCreditPrediction, deleteCreditPredictions, getCreditHistory, predictCredit } from '../api/creditApi';
import type { PredictionResult, CreditPredictionRecord } from '../types';
import { PageHeader, StatusPill } from '../components/common/UI';
import { AlertTriangle, ClipboardCheck, ShieldCheck, Upload, X } from 'lucide-react';

const schema = z.object({
  customer_name: z.string().trim().min(2, 'Enter the customer name'),
  customer_email: z.union([z.string().email('Enter a valid email address'), z.literal('')]).optional(),
  person_income: z.coerce.number().positive('Enter a positive annual income'),
  person_emp_length: z.coerce.number().min(0).max(80),
  loan_amnt: z.coerce.number().positive('Enter a positive loan amount'),
  loan_intent: z.string().min(1),
  cb_person_cred_hist_length: z.coerce.number().min(0),
  person_home_ownership: z.string().min(1),
  previous_default: z.string().min(1),
});
type Form = z.infer<typeof schema>;

export default function CreditAssessment() {
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [submittedProfile, setSubmittedProfile] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [runsRefreshKey, setRunsRefreshKey] = useState(0);
  const { register, handleSubmit, watch, formState: { errors } } = useForm<Form>({ resolver: zodResolver(schema) });

  const submit = async (values: Form) => {
    setBusy(true);
    setError('');
    setResult(null);
    const features = {
      person_income: values.person_income,
      person_emp_length: values.person_emp_length,
      loan_amnt: values.loan_amnt,
      cb_person_cred_hist_length: values.cb_person_cred_hist_length,
      person_home_ownership: values.person_home_ownership,
      loan_intent: values.loan_intent,
      cb_person_default_on_file: values.previous_default,
    };
    try {
      const prediction = await predictCredit({ customer_name: values.customer_name, customer_email: values.customer_email || '', features });
      setResult(prediction);
      setSubmittedProfile({ ...features, customer_name: values.customer_name, customer_email: values.customer_email });
      setRunsRefreshKey((key) => key + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Assessment failed');
    } finally {
      setBusy(false);
    }
  };

  const risk = String(result?.risk_category ?? result?.risk_level ?? result?.prediction ?? 'Unknown');
  const probability = typeof result?.default_probability === 'number'
    ? result.default_probability
    : typeof result?.probability === 'number' ? result.probability : null;
  const borrowerProfile = (result?.features as Record<string, unknown> | undefined) ?? submittedProfile;
  const [history, setHistory] = useState<CreditPredictionRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [selectedHistory, setSelectedHistory] = useState<CreditPredictionRecord | null>(null);

  useEffect(() => {
    let active = true;
    getCreditHistory(true).then((items) => {
      if (active) { setHistory(items); setHistoryError(''); }
    }).catch((e: unknown) => {
      if (active) setHistoryError(e instanceof Error ? e.message : 'Unable to load saved assessments.');
    });
    return () => { active = false; };
  }, [runsRefreshKey]);

  const handleDelete = async (id: number) => {
    if (!confirm('Delete this saved prediction?')) return;
    try {
      await deleteCreditPrediction(id);
      setSelectedIds((ids) => ids.filter((selectedId) => selectedId !== id));
      setRunsRefreshKey((key) => key + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the prediction.');
    }
  };

  const toggleSelected = (id: number) => {
    setSelectedIds((ids) => ids.includes(id) ? ids.filter((selectedId) => selectedId !== id) : [...ids, id]);
  };

  const toggleAll = () => {
    setSelectedIds((ids) => ids.length === history.length ? [] : history.map((item) => item.id));
  };

  const handleDeleteSelected = async () => {
    if (!selectedIds.length || !confirm(`Delete ${selectedIds.length} selected manual credit prediction${selectedIds.length === 1 ? '' : 's'}?`)) return;
    try {
      await deleteCreditPredictions(selectedIds);
      setSelectedIds([]);
      setHistoryError('');
      setRunsRefreshKey((key) => key + 1);
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : 'Could not delete the selected predictions.');
    }
  };

  return (
    <>
      <PageHeader
        title="Credit risk assessment"
        subtitle="Assess one borrower manually or open the separate credit file-upload page."
        action={<NavLink className="btn btn-secondary" to="/credit/upload"><Upload size={16} /> Credit file upload</NavLink>}
      />
      
      {selectedHistory && <div className="modal-backdrop" onClick={() => setSelectedHistory(null)}><div className="modal" onClick={(event) => event.stopPropagation()}><div className="panel-head"><div><h3>{selectedHistory.customer_name || 'Credit assessment'}</h3><p>Saved prediction details</p></div><button className="icon-btn" onClick={() => setSelectedHistory(null)}>×</button></div><div className="result-stat"><span>Default probability</span><strong>{selectedHistory.default_probability == null ? '—' : `${(selectedHistory.default_probability * 100).toFixed(2)}%`}</strong></div><div className="result-stat"><span>Risk and decision</span><strong>{selectedHistory.risk_level ?? '—'} · {selectedHistory.decision ?? '—'}</strong></div><h4>Borrower inputs</h4><pre>{JSON.stringify(selectedHistory.features, null, 2)}</pre></div></div>}
      <div className="form-layout">
        <section className="panel form-panel">
          <div className="panel-head"><div><h3><ClipboardCheck size={17} /> Borrower profile</h3><p>Individual assessments are also saved to your account.</p></div></div>
          <form onSubmit={handleSubmit(submit)}>
            <div className="form-grid">
              <label>Customer name<input {...register('customer_name')} placeholder="Full name" />{errors.customer_name && <small className="field-error">{errors.customer_name.message}</small>}</label>
              <label>Customer email<input type="email" {...register('customer_email')} placeholder="customer@example.com" />{errors.customer_email && <small className="field-error">{errors.customer_email.message}</small>}</label>
              <label>Annual income<input type="number" min="1" {...register('person_income')} />{errors.person_income && <small className="field-error">{errors.person_income.message}</small>}</label>
              <label>Employment length (years)<input type="number" min="0" step="0.1" {...register('person_emp_length')} /></label>
              <label>Loan amount<input type="number" min="1" {...register('loan_amnt')} />{errors.loan_amnt && <small className="field-error">{errors.loan_amnt.message}</small>}</label>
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
      <section className="panel">
        <div className="panel-head"><div><h3>Saved manual credit predictions</h3><p>Only individual assessments are listed here; CSV file runs are separate.</p></div>{selectedIds.length > 0 && <button className="btn btn-secondary" type="button" onClick={() => void handleDeleteSelected()}><X size={15} /> Delete selected ({selectedIds.length})</button>}</div>
        {historyError ? <div className="inline-error">{historyError}</div> : history.length ? <div className="table-scroll"><table><thead><tr><th><input type="checkbox" aria-label="Select all manual predictions" checked={history.length > 0 && selectedIds.length === history.length} onChange={toggleAll} /></th><th>Customer</th><th>Risk</th><th>Default probability</th><th>Decision</th><th>Created</th><th /></tr></thead><tbody>
          {history.map((item) => <tr key={item.id}><td><input type="checkbox" aria-label={`Select prediction for ${item.customer_name || item.id}`} checked={selectedIds.includes(item.id)} onChange={() => toggleSelected(item.id)} /></td><td>{item.customer_name || '—'}</td><td><StatusPill value={item.risk_level ?? 'Unknown'} /></td><td>{item.default_probability == null ? '—' : `${(item.default_probability * 100).toFixed(2)}%`}</td><td>{item.decision ?? '—'}</td><td>{item.created_at ? new Date(item.created_at).toLocaleString() : '—'}</td><td><div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}><button className="btn btn-secondary" onClick={() => setSelectedHistory(item)}>Details</button><button className="icon-btn" aria-label="Delete saved manual prediction" title="Delete prediction" onClick={() => void handleDelete(item.id)}><X size={16} /></button></div></td></tr>)}
        </tbody></table></div> : <p className="muted">No saved manual credit assessments yet.</p>}
      </section>
    </>
  );
}
