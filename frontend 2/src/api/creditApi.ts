import {api,unwrap} from './axios'; import type {CreditPredictionRecord,PredictionResult} from '../types';
export async function predictCredit(payload:Record<string,unknown>){const {data}=await api.post('/credit/predict',payload); return unwrap<PredictionResult>(data);}
export async function getCreditHistory(){const {data}=await api.get('/credit/history'); return unwrap<{items:CreditPredictionRecord[]}>(data).items ?? [];}
