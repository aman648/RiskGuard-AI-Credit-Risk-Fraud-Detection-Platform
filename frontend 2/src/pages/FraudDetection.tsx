
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import * as XLSX from 'xlsx';

import { predictFraud } from '../api/fraudApi';
import type { PredictionResult } from '../types';
import { PageHeader, StatusPill } from '../components/common/UI';

import {
  AlertTriangle,
  ShieldCheck,
  ScanLine,
  Upload,
  FileSpreadsheet,
  Download,
  Loader2,
  XCircle,
} from 'lucide-react';

const schema = z.object({
  amount: z.coerce.number().positive('Amount must be greater than zero'),
  transaction_time: z.string().optional(),
});

type Form = z.infer<typeof schema>;

type BulkResult = {
  row: number;
  amount: number | null;
  transaction_time: string;
  prediction?: PredictionResult;
  error?: string;
};

const normalizeKey = (key: string) =>
  key.trim().toLowerCase().replace(/\s+/g, '_');

function getClassification(result?: PredictionResult) {
  if (!result) return 'Error';

  return String(
    result.risk_category ??
    result.risk_level ??
    result.prediction ??
    'Unknown'
  );
}

function getProbability(result?: PredictionResult): number | null {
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

function isHighRisk(result?: PredictionResult) {
  return /high|fraud|critical/i.test(getClassification(result));
}

function escapeCsv(value: unknown) {
  const text = String(value ?? '');
  return `"${text.replace(/"/g, '""')}"`;
}

export default function FraudDetection() {
  const [result, setResult] = useState<PredictionResult | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [features, setFeatures] = useState<Record<string, string>>({});

  // Bulk upload state
  const [bulkRows, setBulkRows] = useState<BulkResult[]>([]);
  const [fileName, setFileName] = useState('');
  const [bulkError, setBulkError] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [progress, setProgress] = useState(0);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<
    z.input<typeof schema>,
    unknown,
    z.output<typeof schema>
  >({
    resolver: zodResolver(schema),
    defaultValues: {
      transaction_time: new Date().toISOString().slice(0, 16),
    },
  });

  // Existing single-transaction prediction
  const submit = async (v: Form) => {
    setBusy(true);
    setError('');
    setResult(null);

    try {
      const payload: Record<string, unknown> = {
        amount: v.amount,
      };

      if (v.transaction_time) {
        payload.transaction_time = v.transaction_time;
      }

      Object.entries(features).forEach(([key, value]) => {
        if (value.trim() !== '') {
          payload[key] = Number(value);
        }
      });

      setResult(await predictFraud(payload));
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Prediction request failed'
      );
    } finally {
      setBusy(false);
    }
  };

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

    const payload: Record<string, unknown> = { amount };

    const transactionTime = row.transaction_time;

    if (transactionTime !== undefined && transactionTime !== '') {
      const parsedTime =
        transactionTime instanceof Date
          ? transactionTime.toISOString()
          : String(transactionTime);

      payload.transaction_time = parsedTime;
    }

    // Include any V1-V28 columns present in the spreadsheet
    for (let i = 1; i <= 28; i++) {
      const key = `v${i}`;
      const value = row[key];

      if (value !== undefined && value !== '') {
        const number = Number(value);

        if (!Number.isFinite(number)) {
          throw new Error(`Invalid value in V${i}`);
        }

        payload[`V${i}`] = number;
      }
    }

    return { payload, amount };
  };

  // Process the transactions in small batches
  const handleBulkAnalysis = async (file: File) => {
    setBulkBusy(true);
    setBulkError('');
    setBulkRows([]);
    setProgress(0);
    setFileName(file.name);

    try {
      const rows = await readTransactionFile(file);

      const results: BulkResult[] = new Array(rows.length);
      const batchSize = 5;

      for (let start = 0; start < rows.length; start += batchSize) {
        const batch = rows.slice(start, start + batchSize);

        const batchResults = await Promise.all(
          batch.map(async (row, index): Promise<BulkResult> => {
            const rowNumber = start + index + 2;

            try {
              const { payload, amount } = createPayload(row);
              const prediction = await predictFraud(payload);

              return {
                row: rowNumber,
                amount,
                transaction_time: String(row.transaction_time ?? ''),
                prediction,
              };
            } catch (e) {
              return {
                row: rowNumber,
                amount:
                  Number.isFinite(Number(row.amount))
                    ? Number(row.amount)
                    : null,
                transaction_time: String(row.transaction_time ?? ''),
                error:
                  e instanceof Error
                    ? e.message
                    : 'Transaction analysis failed',
              };
            }
          })
        );

        batchResults.forEach((item, index) => {
          results[start + index] = item;
        });

        setProgress(
          Math.round(
            (Math.min(start + batch.length, rows.length) / rows.length) * 100
          )
        );

        setBulkRows([...results.filter(Boolean)]);
      }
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

  const classification = String(
    result?.risk_category ??
    result?.risk_level ??
    result?.prediction ??
    'Unknown'
  );

  const high = isHighRisk(result);
  const probability = getProbability(result);

  return (
    <>
      <PageHeader
        title="Fraud detection"
        subtitle="Analyze individual transactions or upload a spreadsheet for bulk fraud screening."
      />

      {/* BULK TRANSACTION UPLOAD */}
      <section className="panel" style={{ marginBottom: 24 }}>
        <div className="panel-head">
          <div>
            <h3>
              <FileSpreadsheet size={18} /> Please upload File
            </h3>
            <p>
              Upload a CSV or Excel file to analyze multiple transactions.
            </p>
          </div>
          <span className="optional-tag"></span>
        </div>

        <div className="notice">
          <AlertTriangle size={17} />
          <p>
            <b>File format:</b> Include an <code>amount</code> column.
            You can also include <code>transaction_time</code> and
            model features <code>V1</code> through <code>V28</code>.
            Use the exact feature format expected by your backend model.
          </p>
        </div>

        <div
          style={{
            border: '2px dashed #159b73',
            borderRadius: 12,
            padding: 28,
            textAlign: 'center',
            marginTop: 18,
          }}
        >
          <Upload size={32} style={{ margin: '0 auto 12px' }} />

          <h3>Upload transaction file</h3>
          <p>
            Supported formats: CSV, XLSX and XLS
          </p>

          <label
            className="btn btn-primary"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              cursor: bulkBusy ? 'not-allowed' : 'pointer',
              marginTop: 12,
            }}
          >
            <Upload size={16} />
            {bulkBusy ? 'Analyzing transactions...' : 'Choose file'}

            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              disabled={bulkBusy}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];

                if (file) {
                  void handleBulkAnalysis(file);
                }

                e.target.value = '';
              }}
            />
          </label>

          {fileName && (
            <p style={{ marginTop: 12 }}>
              Selected file: <b>{fileName}</b>
            </p>
          )}
        </div>

        {bulkBusy && (
          <div style={{ marginTop: 20 }}>
            <p>
              <Loader2
                size={16}
                style={{
                  display: 'inline',
                  verticalAlign: 'middle',
                }}
              />{' '}
              Analyzing transactions: {progress}%
            </p>

            <progress
              value={progress}
              max={100}
              style={{ width: '100%', height: 10 }}
            />
          </div>
        )}

        {bulkError && (
          <div className="inline-error" style={{ marginTop: 16 }}>
            {bulkError}
          </div>
        )}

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

              <button
                type="button"
                className="btn btn-primary"
                onClick={downloadReport}
              >
                <Download size={16} /> Download CSV report
              </button>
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


        {/**/}
        <div className="result-column">
          <section className="panel result-panel">
            <div className="panel-head">
              <div>
                <h3>Prediction result</h3>
                <p>Live response from /fraud/predict</p>
              </div>

              <ShieldCheck size={20} className="muted-icon" />
            </div>

            {result ? (
              <div className="prediction">
                <div
                  className={`result-banner ${
                    high ? 'danger' : 'success'
                  }`}
                >
                  {high ? <AlertTriangle /> : <ShieldCheck />}

                  <div>
                    <b>
                      {high
                        ? 'High-risk transaction'
                        : classification}
                    </b>

                    <small>
                      {high
                        ? 'Analyst review is recommended.'
                        : 'Prediction returned by the fraud model.'}
                    </small>
                  </div>
                </div>

                <div className="result-stat">
                  <span>Fraud probability</span>
                  <strong>
                    {probability === null
                      ? 'Not supplied'
                      : `${probability.toFixed(2)}%`}
                  </strong>
                </div>

                <div className="result-stat">
                  <span>Risk classification</span>
                  <StatusPill
                    value={
                      result.risk_category ??
                      result.risk_level ??
                      classification
                    }
                  />
                </div>

                <div className="result-stat">
                  <span>Model</span>
                  <b>
                    {String(
                      result.model_name ??
                      result.model ??
                      'Not supplied'
                    )}
                  </b>
                </div>

                <details>
                  <summary>Raw API response</summary>
                  <pre>{JSON.stringify(result, null, 2)}</pre>
                </details>
              </div>
            ) : (
              <div className="result-placeholder">
                <div>
                  <ScanLine size={28} />
                </div>

                <b>Awaiting transaction</b>
                <p>
                  Submit a transaction to see the model response here.
                </p>
              </div>
            )}
          </section>

          <div className="notice">
            <AlertTriangle size={17} />
            <p>
              <b>Analyst guidance</b> — A model score is a signal for
              investigation. Review transaction context and organizational
              policy before taking action.
            </p>
          </div>
        </div>
      
    </>
  );
}
