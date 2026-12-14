export type ApiRecord = Record<string, unknown>;
export interface User { id?: string|number; name?: string; email: string; role?: string }
export interface AuthResult { access_token?: string; token?: string; user?: User; [key:string]: unknown }
export interface DashboardStats { total_customers?: number; total_transactions?: number; total_fraud_predictions?: number; total_credit_assessments?: number; open_fraud_alerts?: number; fraud_trend?: Array<{date:string;count:number}>; credit_risk_distribution?: Array<{risk:string;count:number}>; recent_transactions?: Transaction[]; recent_alerts?: Alert[] }
export interface Transaction { id?: string|number; transaction_id?: string|number; customer_id?: string|number; amount?: number; transaction_date?: string; created_at?: string; fraud_status?: string; is_fraud?: boolean; risk_score?: number; [key:string]: unknown }
export interface Alert { id?: string|number; severity?: string; status?: string; title?: string; description?: string; created_at?: string; transaction_id?: string|number; [key:string]: unknown }
export interface Customer { id?: string|number; customer_id?: string|number; name?: string; email?: string; created_at?: string; [key:string]: unknown }
export interface PageResult<T> { items: T[]; total?: number; page?: number; per_page?: number }
export interface PredictionResult { [key:string]: unknown; prediction?: unknown; fraud_probability?: number; probability?: number; risk_score?: number; risk_category?: string; risk_level?: string; model?: string; model_name?: string; default_probability?: number; indicators?: unknown[] }
