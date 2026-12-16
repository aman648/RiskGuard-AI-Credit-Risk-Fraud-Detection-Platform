import { useEffect, useState } from 'react';
import { getPredictionRun, listPredictionRuns } from '../../api/predictionRunsApi';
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
            <thead><tr><th>File</th><th>Saved</th><th>Rows</th><th>Results</th><th /></tr></thead>
            <tbody>{runs.map((run) => (
              <tr key={run.id}>
                <td>{run.file_name}</td>
                <td>{new Date(run.created_at).toLocaleString()}</td>
                <td>{run.total_rows}</td>
                <td>{run.successful_rows} successful · {run.failed_rows} failed</td>
                <td><button className="btn btn-secondary btn-sm" type="button" onClick={() => void showRun(run.id)}>View</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {selected && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
          <section className="modal prediction-run-modal" role="dialog" aria-modal="true" aria-labelledby="run-dialog-title">
            <div className="panel-head">
              <div><h3 id="run-dialog-title">{selected.run.file_name}</h3><p>{selected.run.successful_rows} successful · {selected.run.failed_rows} failed · {new Date(selected.run.created_at).toLocaleString()}</p></div>
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => setSelected(null)}>Close</button>
            </div>
            {loading ? <p>Loading run results…</p> : (
              <div className="prediction-run-content">
                <div className="table-scroll">
                  <table>
                    <thead><tr><th>Row</th><th>Probability</th><th>Risk</th><th>Result</th></tr></thead>
                    <tbody>{selected.items.map((item) => (
                      <tr key={item.id} className="clickable-row" onClick={() => setSelectedItem(item)}>
                        <td>{item.row_number}</td>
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
    </section>
  );
}
