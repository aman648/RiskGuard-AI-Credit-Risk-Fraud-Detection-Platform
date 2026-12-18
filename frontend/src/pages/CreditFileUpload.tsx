import { useState } from 'react';
import * as XLSX from 'xlsx';
import { Upload, Loader2, X, FileCheck2, AlertTriangle } from 'lucide-react';
import { PageHeader } from '../components/common/UI';
import { PredictionRunsPanel } from '../components/common/PredictionRunsPanel';
import { createPredictionRun } from '../api/predictionRunsApi';

type Row = Record<string, unknown>;
type UploadIssue = { title: string; details: string[] };
const REQUIRED = ['customer_name', 'customer_email', 'person_income', 'person_emp_length', 'loan_amnt', 'cb_person_cred_hist_length', 'person_home_ownership', 'loan_intent', 'cb_person_default_on_file'];
const NUMERIC = ['person_income', 'person_emp_length', 'loan_amnt', 'cb_person_cred_hist_length'];
const CATEGORIES: Record<string, string[]> = {
  person_home_ownership: ['RENT', 'OWN', 'MORTGAGE', 'OTHER'],
  loan_intent: ['PERSONAL', 'EDUCATION', 'MEDICAL', 'VENTURE', 'HOMEIMPROVEMENT', 'DEBTCONSOLIDATION'],
  cb_person_default_on_file: ['Y', 'N'],
};
const normalizeHeader = (value: string) => value.trim().toLowerCase().replace(/[\s-]+/g, '_');

function normalizeRows(rawRows: Row[]) {
  return rawRows.map((raw) => {
    const normalized: Row = {};
    Object.entries(raw).forEach(([key, value]) => { normalized[normalizeHeader(key)] = value; });
    if (normalized.customer_name === undefined) normalized.customer_name = normalized.full_name ?? normalized.name;
    if (normalized.customer_email === undefined) normalized.customer_email = normalized.email;
    return normalized;
  });
}

function validateRows(rows: Row[]) {
  const headers = new Set(rows.length ? Object.keys(rows[0]) : []);
  const missingHeaders = REQUIRED.filter((key) => !headers.has(key));
  const rowIssues: string[] = [];
  rows.forEach((row, index) => {
    const rowNumber = index + 2;
    const issues: string[] = [];
    for (const key of REQUIRED) {
      const value = row[key];
      if (value === undefined || value === null || String(value).trim() === '') {
        issues.push(`missing ${key}`);
      } else if (NUMERIC.includes(key)) {
        const number = Number(value);
        if (!Number.isFinite(number)) issues.push(`${key} must be a number`);
        else if ((key === 'person_income' || key === 'loan_amnt') && number <= 0) issues.push(`${key} must be greater than zero`);
        else if ((key === 'person_emp_length' || key === 'cb_person_cred_hist_length') && number < 0) issues.push(`${key} cannot be negative`);
      } else if (CATEGORIES[key] && !CATEGORIES[key].includes(String(value).trim().toUpperCase())) {
        issues.push(`${key} must be one of ${CATEGORIES[key].join(', ')}`);
      }
    }
    const email = String(row.customer_email ?? '').trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) issues.push('customer_email must be a valid email address');
    if (issues.length && rowIssues.length < 20) rowIssues.push(`Row ${rowNumber}: ${issues.join('; ')}`);
  });
  const issues: UploadIssue[] = [];
  if (missingHeaders.length) issues.push({ title: 'Required columns are missing', details: missingHeaders.map((name) => {
    if (name === 'customer_name') return 'Add a “customer_name” column. The aliases “name” and “full_name” are also accepted.';
    if (name === 'customer_email') return 'Add a “customer_email” or “email” column.';
    return `Add a “${name}” column.`;
  }) });
  if (rowIssues.length) issues.push({ title: `Data problems found${rows.length > 20 ? ' (showing first 20)' : ''}`, details: rowIssues });
  return issues;
}

function toModelFeatures(row: Row) {
  const features: Row = {};
  for (const key of NUMERIC) features[key] = Number(row[key]);
  for (const key of Object.keys(CATEGORIES)) features[key] = String(row[key]).trim().toUpperCase();
  return features;
}

export default function CreditFileUpload() {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [issues, setIssues] = useState<UploadIssue[]>([]);

  const startAnalysis = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setError('');
    setIssues([]);
    try {
      const extension = selectedFile.name.split('.').pop()?.toLowerCase();
      if (!['csv', 'xlsx', 'xls'].includes(extension ?? '')) throw new Error('Choose a CSV, XLSX, or XLS file.');
      const workbook = XLSX.read(await selectedFile.arrayBuffer(), { type: 'array', cellDates: false });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) throw new Error('The selected file has no worksheet.');
      const rawRows = XLSX.utils.sheet_to_json<Row>(sheet, { defval: '' });
      if (!rawRows.length) throw new Error('The selected file contains no data rows.');
      if (rawRows.length > 5000) throw new Error('A run can contain at most 5,000 rows.');
      const rows = normalizeRows(rawRows);
      const validationIssues = validateRows(rows);
      if (validationIssues.length) {
        setIssues(validationIssues);
        return;
      }
      const payload = rows.map((row) => ({ customer_name: String(row.customer_name).trim(), customer_email: String(row.customer_email ?? '').trim(), features: toModelFeatures(row) }));
      const saved = await createPredictionRun('credit', selectedFile.name, payload);
      setFileName(selectedFile.name);
      setRefreshKey((key) => key + 1);
      setSelectedFile(null);
      if (saved.run.successful_rows < saved.run.total_rows) {
        setError(`Analysis finished with ${saved.run.failed_rows} failed row(s). Open the saved run to review the row errors.`);
      }
    } catch (e) {
      setIssues([{ title: 'File could not be analyzed', details: [e instanceof Error ? e.message : 'Unexpected file validation error.'] }]);
    } finally {
      setBusy(false);
    }
  };

  return <>
    <PageHeader title="Credit file assessment" subtitle="Select a file, validate its required columns and data, then explicitly start the analysis." />
    <section className="panel">
      <div className="panel-head"><div><h3><Upload size={17} /> Upload credit file</h3><p>Prediction starts only when you choose Start analysis.</p></div></div>
      <p className="muted">Required columns: {REQUIRED.join(', ')}. Use “email” or “customer_email” for the email column. Loan-to-income ratio is calculated by the backend. The file is checked before any predictions are saved.</p>
      <div className="upload-select-row">
        <label className="btn btn-secondary" style={{ cursor: busy ? 'not-allowed' : 'pointer' }}><Upload size={16} /> Choose file
          <input type="file" accept=".csv,.xlsx,.xls" hidden disabled={busy} onChange={(event) => { setSelectedFile(event.target.files?.[0] ?? null); setIssues([]); setError(''); event.target.value = ''; }} />
        </label>
        <span className="muted">{selectedFile?.name ?? fileName ?? 'No file selected'}</span>
        <button className="btn btn-primary" type="button" disabled={!selectedFile || busy} onClick={() => void startAnalysis()}>{busy ? <><Loader2 className="spin" size={16} /> Checking and analyzing…</> : <><FileCheck2 size={16} /> Start analysis</>}</button>
      </div>
      {busy && <div className="upload-progress"><Loader2 className="spin" size={16} /> Checking the file and running predictions only if all required data is valid.</div>}
      {error && <div className="inline-error">{error}</div>}
    </section>
    <PredictionRunsPanel modelType="credit" refreshKey={refreshKey} />
    {issues.length > 0 && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setIssues([]); }}>
      <section className="modal upload-validation-modal" role="dialog" aria-modal="true" aria-labelledby="credit-validation-title">
        <div className="panel-head"><div className="validation-heading"><div className="validation-icon"><AlertTriangle size={20} /></div><div><h3 id="credit-validation-title">File needs attention</h3><p>No predictions were run or saved.</p></div></div><button className="icon-btn" aria-label="Close validation report" onClick={() => setIssues([])}><X size={18} /></button></div>
        <div className="validation-file-chip"><FileCheck2 size={16} /> {selectedFile?.name ?? fileName ?? 'Selected file'}</div>
        <div className="validation-issue-list">{issues.map((issue) => <section key={issue.title}><h4>{issue.title}</h4><ul>{issue.details.map((detail) => <li key={detail}>{detail}</li>)}</ul></section>)}</div>
        <div className="validation-footer"><span>Correct the spreadsheet and select it again to retry.</span><button className="btn btn-primary" onClick={() => setIssues([])}>Understood</button></div>
      </section>
    </div>}
  </>;
}
