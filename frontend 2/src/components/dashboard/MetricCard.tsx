import type {ReactNode} from 'react';
export function MetricCard({label,value,detail,icon,tone='blue'}:{label:string;value:unknown;detail:string;icon:ReactNode;tone?:string}){
  return <div className="metric-card">
    <div className={`metric-icon ${tone}`}>{icon}</div>
    <div className="metric-label">{label}</div>
    <div className="metric-value">
      {typeof value === 'number' ? value.toLocaleString() : typeof value === 'string' ? value : '—'}
    </div>
    <div className="metric-detail">{detail}</div>
  </div>
}
