import { useEffect, useState } from 'react';
import { Download, X, Trash2, AlertTriangle } from 'lucide-react';
import { deletePredictionRun, getPredictionRun, listPredictionRuns } from '../../api/predictionRunsApi';
import type { PredictionRun, PredictionRunDetails, PredictionRunItem } from '../../types';
import { EmptyState, StatusPill } from './UI';

export function PredictionRunsPanel({
  modelType,
  refreshKey = 0,
  openRunId,
}: {
  modelType: 'fraud' | 'credit';
  refreshKey?: number;
  openRunId?: number | null;
}) {
  const [runs, setRuns] = useState<PredictionRun[]>([]);
  const [selected, setSelected] = useState<PredictionRunDetails | null>(null);
  const [selectedItem, setSelectedItem] = useState<PredictionRunItem | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PredictionRun | null>(null);
  const [deleting, setDeleting] = useState(false);

  const refresh = async () => {
    try {
      setError('');
      setRuns(await listPredictionRuns(modelType));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load saved runs');
    }
  };

  useEffect(() => {
    void refresh();
  }, [modelType, refreshKey]);

  const showRun = async (runId: number) => {
    setLoading(true);
    setError('');
    try {
      setSelected(await getPredictionRun(runId));
      setSelectedItem(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load run details');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (openRunId) void showRun(openRunId);
  }, [openRunId]);

  const downloadResults = () => {
    if (!selected) return;
    const escapeCsv = (value: unknown) => {
      const text = value == null ? '' : String(value);
      return `"${text.replace(/"/g, '""')}"`;
    };
    const featureKeys = Array.from(new Set(selected.items.flatMap((item) => Object.keys(item.features ?? {}))));
    const headers = ['row', 'customer_name', ...featureKeys.filter((key) => key !== 'customer_name'), 'probability', 'risk_level', 'decision', 'error'];
    const rows = selected.items.map((item) => {
      const features = item.features ?? {};
      return [
        item.row_number,
        features.customer_name ?? '',
        ...featureKeys.filter((key) => key !== 'customer_name').map((key) => features[key]),
        item.probability,
        item.risk_level,
        item.decision,
        item.error,
      ];
    });
    const csv = [headers, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = selected.run.file_name.replace(/\.[^.]+$/, '') + '-results.csv';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      await deletePredictionRun(deleteTarget.id);
      if (selected?.run.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the saved run');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h3>Saved {modelType} runs</h3>
          <p>Runs and results saved under your account</p>
        </div>
        <button className="btn btn-secondary btn-sm" type="button" onClick={() => void refresh()}>Refresh</button>
      </div>
      {error && <div className="inline-error">{error}</div>}
      {runs.length === 0 ? <EmptyState message="No file runs saved yet." /> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>File</th><th>Saved</th><th>Rows</th><th>Results</th><th>Actions</th></tr></thead>
            <tbody>{runs.map((run) => (
              <tr key={run.id}>
                <td>{run.file_name}</td>
                <td>{new Date(run.created_at).toLocaleString()}</td>
                <td>{run.total_rows}</td>
                <td>{run.successful_rows} successful · {run.failed_rows} failed</td>
                <td><div className="run-row-actions"><button className="btn btn-secondary btn-sm" type="button" onClick={() => void showRun(run.id)}>View</button><button className="icon-btn run-delete-trigger" type="button" aria-label={`Delete ${run.file_name}`} title="Delete saved run" onClick={() => setDeleteTarget(run)}><Trash2 size={15} /></button></div></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section className="modal prediction-run-modal" role="dialog" aria-modal="true" aria-labelledby="run-dialog-title">
            <div className="panel-head run-dialog-header">
              <div><span className="run-dialog-eyebrow">Saved file run</span><h3 id="run-dialog-title">{selected.run.file_name}</h3><p>{selected.run.successful_rows} successful · {selected.run.failed_rows} failed · {new Date(selected.run.created_at).toLocaleString()}</p></div>
              <div className="run-dialog-actions">
                <button className="btn btn-primary btn-sm" type="button" onClick={downloadResults}><Download size={15} /> Download results</button>
                <button className="icon-btn run-dialog-close" type="button" aria-label="Close run details" onClick={() => setSelected(null)}><X size={18} /></button>
              </div>
            </div>
            {loading ? <p>Loading run results…</p> : (
              <div className="prediction-run-content">
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>Row</th>{modelType === 'credit' && <th>Customer</th>}<th>Probability</th><th>Risk</th><th>Result</th></tr></thead>
                    <tbody>{selected.items.map((item) => (
                      <tr key={item.id} className="clickable-row" onClick={() => setSelectedItem(item)}>
                        <td>{item.row_number}</td>
                        {modelType === 'credit' && <td>{String(item.features?.customer_name ?? '—')}</td>}
                        <td>{item.probability == null ? '—' : `${(item.probability * 100).toFixed(2)}%`}</td>
                        <td>{item.risk_level ? <StatusPill value={item.risk_level} /> : '—'}</td>
                        <td>{item.error ? <span className="field-error">{item.error}</span> : item.decision}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                {selectedItem && (
                  <div className="run-item-detail">
                    <div className="panel-head"><div><h3>Row {selectedItem.row_number} details</h3><p>Click another row to inspect its saved result.</p></div><button className="icon-btn" type="button" aria-label="Close row details" onClick={() => setSelectedItem(null)}>×</button></div>
                    {selectedItem.error && <div className="inline-error">{selectedItem.error}</div>}
                    <dl className="run-result-summary">
                      {modelType === 'credit' && <div><dt>Customer</dt><dd>{String(selectedItem.features?.customer_name ?? '—')}</dd></div>}
                      <div><dt>Probability</dt><dd>{selectedItem.probability == null ? '—' : `${(selectedItem.probability * 100).toFixed(2)}%`}</dd></div>
                      <div><dt>Risk</dt><dd>{selectedItem.risk_level ?? '—'}</dd></div>
                      <div><dt>Decision</dt><dd>{selectedItem.decision ?? '—'}</dd></div>
                    </dl>
                    <h4>Submitted model features</h4>
                    <pre>{JSON.stringify(selectedItem.features, null, 2)}</pre>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
      {deleteTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (!deleting && event.target === event.currentTarget) setDeleteTarget(null); }}>
        <section className="modal run-delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="delete-run-title" aria-describedby="delete-run-description">
          <div className="run-delete-icon"><AlertTriangle size={22} /></div>
          <div><h3 id="delete-run-title">Delete saved file run?</h3><p id="delete-run-description">This will permanently delete <strong>{deleteTarget.file_name}</strong>, its saved results, and associated alerts. This action cannot be undone.</p></div>
          <div className="run-delete-actions"><button className="btn btn-secondary" type="button" disabled={deleting} onClick={() => setDeleteTarget(null)}>Cancel</button><button className="btn btn-danger" type="button" disabled={deleting} onClick={() => void confirmDelete()}>{deleting ? 'Deleting…' : 'Delete run'}</button></div>
        </section>
      </div>}
    </section>
  );
}
