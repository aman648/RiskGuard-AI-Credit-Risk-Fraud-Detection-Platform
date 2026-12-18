export const money=(value:unknown)=>typeof value==='number'?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(value):'—';
export const number=(value:unknown)=>typeof value==='number'?new Intl.NumberFormat('en-US').format(value):'—';
export const date=(value:unknown)=>typeof value==='string'&&value?new Date(value).toLocaleString():'—';
export const titleCase=(value:unknown)=>String(value??'Unknown').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());
export const riskTone=(value:unknown)=>{const s=String(value??'').toLowerCase();return s.includes('high')||s.includes('fraud')||s.includes('critical')?'danger':s.includes('medium')||s.includes('suspicious')?'warning':'success'};
