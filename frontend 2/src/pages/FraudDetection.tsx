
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
  const [bulkError, setBulkError] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [progress, setProgress] = useState(0);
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
  const handleBulkAnalysis = async (file: File) => {
    setBulkBusy(true);
    setBulkError('');
    setBulkRows([]);
    setProgress(0);
    setFileName(file.name);

    try {
      const rows = await readTransactionFile(file);

      const uploadRows = rows.map((row) => {
        try {
          return { features: createPayload(row).payload };
        } catch {
          // Persist malformed rows too, so the run report records a row-level error.
          return { features: row };
        }
      });
      const savedRun = await createPredictionRun('fraud', file.name, uploadRows);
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
      setProgress(100);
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
        subtitle="Analyze individual transactions or upload a spreadsheet for bulk fraud screening."
      />

      <PredictionRunsPanel modelType="fraud" refreshKey={runsRefreshKey} />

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
            <b>Required file columns:</b> Include <code>Time</code>, <code>Amount</code>,
            and every model feature from <code>V1</code> through <code>V28</code>.
            Values must use the same format as the training dataset; the app
            cannot safely invent missing model inputs.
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
    </>
  );
}
