import { useAsync } from '../hooks/useAsync';
import { getDashboardStats } from '../api/dashboardApi';
import { PageHeader, Panel, Spinner, ErrorState, EmptyState, StatusPill } from '../components/common/UI';
import { MetricCard } from '../components/dashboard/MetricCard';
import { CreditDistribution, FraudTrend } from '../components/charts/RiskCharts';
import { Users, ArrowLeftRight, ShieldAlert, ClipboardCheck, AlertTriangle, ArrowUpRight } from 'lucide-react';
import { money, date } from '../utils/format';
import type { Transaction } from '../types';

function transactionNumber(transaction: Transaction, rowIndex: number) {
	for (const key of ['transaction_id', 'transaction_no', 'transaction_number', 'id']) {
		const value = transaction[key];
		if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim();
	}
	return `TXN-${String(rowIndex + 1).padStart(4, '0')}`;
}

export default function Dashboard() {
	const { data, error, loading, refresh } = useAsync(getDashboardStats, []);

	return <>
		<PageHeader
			title="Risk overview"
			subtitle="Monitor fraud exposure, customer activity and credit risk across your portfolio."
			action={<button className="btn btn-secondary" onClick={() => void refresh()}>Refresh data <ArrowUpRight size={15} /></button>}
		/>
		{loading ? <Spinner label="Loading live risk metrics" /> : error ? <ErrorState message={error} onRetry={() => void refresh()} /> : data ? <>
			<div className="metric-grid">
				<MetricCard label="Total customers" value={data.total_customers} detail="Customer records" icon={<Users />} />
				<MetricCard label="Transactions" value={data.total_transactions} detail="Recorded transactions" icon={<ArrowLeftRight />} tone="blue" />
				<MetricCard label="Fraud predictions" value={data.total_fraud_predictions} detail="Model evaluations" icon={<ShieldAlert />} tone="purple" />
				<MetricCard label="Credit assessments" value={data.total_credit_assessments} detail="Credit evaluations" icon={<ClipboardCheck />} tone="blue" />
				<MetricCard label="Open fraud alerts" value={data.open_fraud_alerts} detail="Transaction alerts requiring review" icon={<AlertTriangle />} tone="red" />
			</div>
			<div className="chart-grid"><FraudTrend stats={data} /><CreditDistribution stats={data} /></div>
			<div className="table-grid">
				<Panel title="Recent transactions" subtitle="Transaction numbers, source and latest fraud screening results" action={<a href="/transactions" className="text-link">View all</a>}>
					{data.recent_transactions?.length ? <div className="table-scroll"><table>
						<thead><tr><th>Transaction no.</th><th>Source</th><th>Amount</th><th>Fraud status</th><th>Risk score</th></tr></thead>
						<tbody>{data.recent_transactions.map((transaction, index) => <tr key={String(transaction.id ?? transaction.transaction_id ?? index)}>
							<td className="mono">#{transactionNumber(transaction, index)}</td>
							<td>{String(transaction.source ?? (transaction.run_id ? 'CSV file run' : 'Manual transaction check'))}</td>
							<td>{money(transaction.amount)}</td>
							<td><StatusPill value={transaction.fraud_status ?? (transaction.is_fraud ? 'Fraud' : 'Normal')} /></td>
							<td>{typeof transaction.risk_score === 'number' ? `${(transaction.risk_score * 100).toFixed(1)}%` : '—'}</td>
						</tr>)}</tbody>
					</table></div> : <EmptyState message="No recent transaction predictions were returned by the API." />}
				</Panel>
				<Panel title="Recent transaction fraud alerts" subtitle="Latest alerts from transaction screening only" action={<a href="/alerts" className="text-link">Manage alerts</a>}>
					{data.recent_alerts?.length ? <div className="alert-list">{data.recent_alerts.map((alert, index) => <div className="alert-row" key={String(alert.id ?? index)}>
						<div className="alert-symbol"><AlertTriangle size={16} /></div>
						<div className="alert-copy"><b>{alert.title ?? `Fraud alert ${alert.id ?? index + 1}`}</b><small>Transaction #{alert.transaction_id ?? '—'} · {String(alert.source ?? 'Transaction prediction')}{alert.amount != null ? ` · ${money(Number(alert.amount))}` : ''} · {date(alert.created_at)}</small></div>
						<StatusPill value={alert.severity} />
					</div>)}</div> : <EmptyState message="No recent transaction fraud alerts were returned by the API." />}
				</Panel>
			</div>
		</> : <EmptyState message="Dashboard API returned no data." />}
	</>;
}
