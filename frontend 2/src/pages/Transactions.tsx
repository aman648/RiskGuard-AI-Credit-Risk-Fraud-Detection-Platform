import { useMemo, useState } from 'react';
import { useAsync } from '../hooks/useAsync';
import { getFraudHistory } from '../api/fraudApi';
import { PageHeader, Panel, Spinner, ErrorState, EmptyState, StatusPill } from '../components/common/UI';
import { money, date } from '../utils/format';
import type { Transaction } from '../types';
import { Search, ChevronLeft, ChevronRight, Eye } from 'lucide-react';

export default function Transactions() {
  const { data, error, loading, refresh } = useAsync(getFraudHistory, []);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Transaction | null>(null);

  const rows = useMemo(() => (data?.items ?? []).filter((item) => {
    const features = (item.features ?? {}) as Record<string, unknown>;
    const term = query.toLowerCase();
    const matchesQuery = [item.id, item.run_id, features.Amount, features.amount]
      .some((value) => String(value ?? '').toLowerCase().includes(term));
    const status = String(item.fraud_status ?? (item.is_fraud ? 'fraud' : 'normal')).toLowerCase();
    return (!term || matchesQuery) && (filter === 'all' || status.includes(filter));
  }), [data, query, filter]);

  const pages = Math.max(1, Math.ceil(rows.length / 10));

  return (
    <>
      <PageHeader
        title="Transaction history"
        subtitle="Review your individual fraud predictions and saved file-run results."
        action={<button className="btn btn-secondary" onClick={() => void refresh()}>Refresh</button>}
      />
      <Panel title="My fraud predictions" subtitle={`${rows.length} saved predictions`}>
        <div className="table-toolbar">
          <div className="search-box"><Search size={16} /><input placeholder="Search prediction, run, or amount" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></div>
          <select value={filter} onChange={(event) => { setFilter(event.target.value); setPage(1); }}>
            <option value="all">All risks</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
          </select>
        </div>
        {loading ? <Spinner label="Loading saved predictions" /> : error ? <ErrorState message={error} onRetry={() => void refresh()} /> : rows.length ? (
          <>
            <div className="table-scroll"><table>
              <thead><tr><th>Prediction</th><th>Source</th><th>Amount</th><th>Created</th><th>Fraud risk</th><th>Probability</th><th /></tr></thead>
              <tbody>{rows.slice((page - 1) * 10, page * 10).map((item, index) => {
                const features = (item.features ?? {}) as Record<string, unknown>;
                const probability = Number(item.fraud_probability ?? item.probability ?? item.risk_score);
                return <tr key={String(item.id ?? index)}>
                  <td className="mono">#{String(item.id ?? '—')}</td>
                  <td>{item.run_id ? `File run #${String(item.run_id)}` : 'Single prediction'}</td>
                  <td>{features.Amount !== undefined || features.amount !== undefined ? money(Number(features.Amount ?? features.amount)) : '—'}</td>
                  <td>{date(item.created_at)}</td>
                  <td><StatusPill value={item.risk_level ?? item.fraud_status ?? 'Unknown'} /></td>
                  <td>{Number.isFinite(probability) ? `${(probability <= 1 ? probability * 100 : probability).toFixed(2)}%` : '—'}</td>
                  <td><button className="icon-btn" aria-label="View saved prediction" onClick={() => setSelected(item)}><Eye size={16} /></button></td>
                </tr>;
              })}</tbody>
            </table></div>
            <div className="pagination"><span>Page {page} of {pages}</span><div>
              <button className="icon-btn" disabled={page === 1} onClick={() => setPage((current) => current - 1)} aria-label="Previous page"><ChevronLeft /></button>
              <button className="icon-btn" disabled={page === pages} onClick={() => setPage((current) => current + 1)} aria-label="Next page"><ChevronRight /></button>
            </div></div>
          </>
        ) : <EmptyState message="No saved predictions match your search. Run a fraud prediction or upload a file first." />}
      </Panel>
      {selected && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
        <section className="modal" role="dialog" aria-modal="true" aria-labelledby="transaction-detail-title">
          <div className="panel-head"><div><h3 id="transaction-detail-title">Prediction details</h3><p>Saved prediction #{String(selected.id ?? '—')}</p></div><button className="btn btn-secondary btn-sm" onClick={() => setSelected(null)}>Close</button></div>
          <div className="result-stat"><span>Source</span><strong>{selected.run_id ? `File run #${String(selected.run_id)}` : 'Single prediction'}</strong></div>
          <div className="result-stat"><span>Fraud probability</span><strong>{(() => { const p = Number(selected.fraud_probability ?? selected.probability ?? selected.risk_score); return Number.isFinite(p) ? `${(p <= 1 ? p * 100 : p).toFixed(2)}%` : '—'; })()}</strong></div>
          <div className="result-stat"><span>Risk level</span><StatusPill value={selected.risk_level ?? selected.fraud_status ?? 'Unknown'} /></div>
          <h4>Saved features</h4><pre>{JSON.stringify(selected.features ?? {}, null, 2)}</pre>
        </section>
      </div>}
    </>
  );
}
