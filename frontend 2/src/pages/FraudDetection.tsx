
import { useState } from 'react';
import * as XLSX from 'xlsx';

import { createPredictionRun } from '../api/predictionRunsApi';
import { PredictionRunsPanel } from '../components/common/PredictionRunsPanel';
import type { PredictionResult } from '../types';
import { PageHeader, StatusPill } from '../components/common/UI';

import {
  AlertTriangle,
  Upload,
  FileSpreadsheet,
  Download,
  Loader2,
  XCircle,
  X,
} from 'lucide-react';

type BulkResult = {
  row: number;
  amount: number | null;
  transaction_time: string;
  prediction?: PredictionResult;
  error?: string;
};

const normalizeKey = (key: string) =>
  key.trim().toLowerCase().replace(/\s+/g, '_');

function getClassification(result?: PredictionResult | null) {
  if (!result) return 'Error';

  return String(
    result.risk_category ??
    result.risk_level ??
    result.prediction ??
    'Unknown'
  );
}

function getProbability(result?: PredictionResult | null): number | null {
  if (!result) return null;

  const value =
    typeof result.fraud_probability === 'number'
      ? result.fraud_probability
      : typeof result.probability === 'number'
        ? result.probability
        : null;

  if (value === null) return null;

  return value <= 1 ? value * 100 : value;
}

function isHighRisk(result?: PredictionResult | null) {
  return /high|fraud|critical/i.test(getClassification(result));
}

function escapeCsv(value: unknown) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export default function FraudDetection() {
  // Bulk upload state
  const [bulkRows, setBulkRows] = useState<BulkResult[]>([]);
  const [fileName, setFileName] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validationIssues, setValidationIssues] = useState<string[]>([]);
  const [bulkError, setBulkError] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [runsRefreshKey, setRunsRefreshKey] = useState(0);
  // Read CSV or Excel file
  const readTransactionFile = async (file: File) => {
    const extension = file.name.split('.').pop()?.toLowerCase();

    if (!['csv', 'xlsx', 'xls'].includes(extension ?? '')) {
      throw new Error('Please upload a CSV, XLSX or XLS file.');
    }

    const buffer = await file.arrayBuffer();

    const workbook = XLSX.read(buffer, {
      type: 'array',
      cellDates: true,
    });

    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];

    if (!firstSheet) {
      throw new Error('The uploaded file does not contain a worksheet.');
    }

    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
      firstSheet,
      { defval: '' }
    );

    if (rawRows.length === 0) {
      throw new Error('The uploaded file contains no transactions.');
    }

    return rawRows.map((originalRow) => {
      const row: Record<string, unknown> = {};

      Object.entries(originalRow).forEach(([key, value]) => {
        row[normalizeKey(key)] = value;
      });

      return row;
    });
  };

  // Convert one spreadsheet row to the existing API payload
  const createPayload = (row: Record<string, unknown>) => {
    const amountValue = row.amount;

    if (
      amountValue === '' ||
      amountValue === null ||
      amountValue === undefined
    ) {
      throw new Error('Missing transaction amount');
    }

    const amount = Number(amountValue);

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error('Invalid transaction amount');
    }

    const timeValue = row.time;
    if (timeValue === undefined || timeValue === '') {
      throw new Error('Missing required model feature: Time');
    }
    const time = Number(timeValue);
    if (!Number.isFinite(time)) {
      throw new Error('Invalid value in Time');
    }

    // Send the exact feature names and order used by the fitted model.
    const payload: Record<string, unknown> = { Time: time };
    for (let i = 1; i <= 28; i++) {
      const key = `v${i}`;
      const value = row[key];

      if (value === undefined || value === '') {
        throw new Error(`Missing required model feature: V${i}`);
      }
      const number = Number(value);
      if (!Number.isFinite(number)) {
        throw new Error(`Invalid value in V${i}`);
      }
      payload[`V${i}`] = number;
    }
    payload.Amount = amount;

    return { payload, amount };
  };

  // Analyze and save the entire uploaded file as one owned run.
  const handleBulkAnalysis = async () => {
    if (!selectedFile) return;
    setBulkBusy(true);
    setBulkError('');
    setBulkRows([]);

    try {
      const rows = await readTransactionFile(selectedFile);
      if (rows.length > 5000) throw new Error('A run can contain at most 5,000 rows.');
      const requiredColumns = ['time', 'amount', ...Array.from({ length: 28 }, (_, index) => `v${index + 1}`)];
      const headers = new Set(rows.flatMap((row) => Object.keys(row)));
      const missingColumns = requiredColumns.filter((column) => !headers.has(column));
      const rowIssues = rows.flatMap((row, index) => {
        try {
          createPayload(row);
          return [];
        } catch (issue) {
          return [`Row ${index + 2}: ${issue instanceof Error ? issue.message : 'Invalid input value'}`];
        }
      });
      const problems = [
        ...missingColumns.map((column) => `Missing required column: ${column === 'time' ? 'Time' : column === 'amount' ? 'Amount' : column.toUpperCase()}`),
        ...rowIssues.slice(0, 20),
        ...(rowIssues.length > 20 ? [`And ${rowIssues.length - 20} more rows with invalid values.`] : []),
      ];
      if (problems.length) {
        setValidationIssues(problems);
        return;
      }
      const uploadRows = rows.map((row) => ({ features: createPayload(row).payload }));
      const savedRun = await createPredictionRun('fraud', selectedFile.name, uploadRows);
      const results: BulkResult[] = savedRun.items.map((item) => ({
        row: item.row_number + 1,
        amount: Number(item.features.Amount ?? item.features.amount) || null,
        transaction_time: String(item.features.Time ?? ''),
        prediction: item.probability == null ? undefined : {
          probability: item.probability,
          fraud_probability: item.probability,
          risk_level: item.risk_level ?? undefined,
          risk_category: item.risk_level ?? undefined,
          prediction: item.decision ?? undefined,
        },
        error: item.error ?? undefined,
      }));
      setBulkRows(results);
      setFileName(selectedFile.name);
      setSelectedFile(null);
      setRunsRefreshKey((key) => key + 1);
    } catch (e) {
      setBulkError(
        e instanceof Error ? e.message : 'Unable to process the uploaded file'
      );
    } finally {
      setBulkBusy(false);
    }
  };

  // Download complete analysis
  const downloadReport = () => {
    const headers = [
      'Spreadsheet Row',
      'Amount',
      'Transaction Time',
      'Classification',
      'Fraud Probability (%)',
      'Model',
      'Error',
    ];

    const data = bulkRows.map((item) => [
      item.row,
      item.amount,
      item.transaction_time,
      getClassification(item.prediction),
      getProbability(item.prediction)?.toFixed(2) ?? '',
      item.prediction?.model_name ??
        item.prediction?.model ??
        '',
      item.error ?? '',
    ]);

    const csv = [
      headers,
      ...data,
    ]
      .map((line) => line.map(escapeCsv).join(','))
      .join('\n');

    const blob = new Blob([csv], {
      type: 'text/csv;charset=utf-8;',
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');

    link.href = url;
    link.download = 'fraud-analysis-report.csv';
    link.click();

    URL.revokeObjectURL(url);
  };

  const successfulRows = bulkRows.filter((r) => r.prediction);
  const flaggedRows = successfulRows.filter((r) =>
    isHighRisk(r.prediction)
  );

  const lowRiskRows = successfulRows.length - flaggedRows.length;
  const failedRows = bulkRows.filter((r) => r.error).length;

  return (
    <>
      <PageHeader
        title="Fraud detection"
        subtitle="Upload and validate transaction data, then explicitly start a fraud analysis."
      />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3>
              <Upload size={17} /> Upload transaction file
            </h3>
            <p>
              Prediction starts only when you choose Start analysis.
            </p>
          </div>
        </div>

        <p className="muted">
          Required columns: Time, Amount, and every model feature from V1 through V28. Use the same feature format as the training dataset. Supported files: CSV, XLSX, and XLS.
        </p>
        <div className="upload-select-row">
          <label className="btn btn-secondary" style={{ cursor: bulkBusy ? 'not-allowed' : 'pointer' }}>
            <Upload size={16} /> Choose file
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              disabled={bulkBusy}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                setSelectedFile(file ?? null);
                setValidationIssues([]);
                setBulkError('');
                e.target.value = '';
              }}
            />
          </label>
          <span className="muted">{selectedFile?.name ?? fileName ?? 'No file selected'}</span>
          <button type="button" className="btn btn-primary" disabled={!selectedFile || bulkBusy} onClick={() => void handleBulkAnalysis()}>
            {bulkBusy ? <><Loader2 size={16} className="spin" /> Checking and analyzing…</> : <><FileSpreadsheet size={16} /> Start analysis</>}
          </button>
        </div>

        {bulkBusy && <div className="upload-progress"><Loader2 className="spin" size={16} /> Checking the file and running predictions only if all required data is valid.</div>}

        {bulkError && <div className="inline-error">{bulkError}</div>}

        {/* BULK SUMMARY */}
        {bulkRows.length > 0 && (
          <>
            <div className="metric-grid" style={{ marginTop: 24 }}>
              <div className="metric-card">
                <span className="metric-label">Total processed</span>
                <div className="metric-value">{bulkRows.length}</div>
              </div>

              <div className="metric-card">
                <span className="metric-label">Flagged transactions</span>
                <div className="metric-value">{flaggedRows.length}</div>
              </div>

              <div className="metric-card">
                <span className="metric-label">Low-risk predictions</span>
                <div className="metric-value">{lowRiskRows}</div>
              </div>

              <div className="metric-card">
                <span className="metric-label">Failed rows</span>
                <div className="metric-value">{failedRows}</div>
              </div>
            </div>

            <div
              className="panel-head"
              style={{ marginTop: 28 }}
            >
              <div>
                <h3>Transaction analysis results</h3>
                <p>
                 predictions.
                </p>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setBulkRows([])}
                  aria-label="Close analysis results"
                >
                  <X size={16} /> Close results
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={downloadReport}
                >
                  <Download size={16} /> Download CSV report
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Amount</th>
                    <th>Classification</th>
                    <th>Fraud probability</th>
                    <th>Status</th>
                  </tr>
                </thead>

                <tbody>
                  {bulkRows.map((item) => {
                    const risk = isHighRisk(item.prediction);
                    const score = getProbability(item.prediction);

                    return (
                      <tr key={item.row}>
                        <td>{item.row}</td>

                        <td>
                          {item.amount === null
                            ? '—'
                            : item.amount.toLocaleString()}
                        </td>

                        <td>
                          {item.error
                            ? 'Not analyzed'
                            : getClassification(item.prediction)}
                        </td>

                        <td>
                          {score === null
                            ? '—'
                            : `${score.toFixed(2)}%`}
                        </td>

                        <td>
                          {item.error ? (
                            <span className="pill danger">
                              <XCircle size={13} /> Error
                            </span>
                          ) : (
                            <StatusPill
                              value={risk ? 'High risk' : 'Low risk'}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p style={{ marginTop: 12 }}>
              {bulkBusy
                ? 'Analysis is still running. Results will update as batches complete.'
                : `Analysis completed. ${successfulRows.length} successful predictions and ${failedRows} failed rows.`}
            </p>
          </>
        )}
      </section>

      {validationIssues.length > 0 && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setValidationIssues([]); }}>
          <section className="modal upload-validation-modal" role="dialog" aria-modal="true" aria-labelledby="fraud-validation-title">
            <div className="panel-head">
              <div className="validation-heading"><div className="validation-icon"><AlertTriangle size={20} /></div><div><h3 id="fraud-validation-title">File needs attention</h3><p>No predictions were run or saved.</p></div></div>
              <button className="icon-btn" type="button" aria-label="Close validation report" onClick={() => setValidationIssues([])}><X size={18} /></button>
            </div>
            <div className="validation-file-chip"><FileSpreadsheet size={16} /> {selectedFile?.name ?? 'Selected file'}</div>
            <div className="validation-issue-list"><section><h4>Check these required columns and values</h4><ul>{validationIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul></section></div>
            <div className="validation-footer"><span>Correct the spreadsheet and select it again to retry.</span><button className="btn btn-primary" type="button" onClick={() => setValidationIssues([])}>Understood</button></div>
          </section>
        </div>
      )}

      <PredictionRunsPanel modelType="fraud" refreshKey={runsRefreshKey} />
    </>
  );
}
