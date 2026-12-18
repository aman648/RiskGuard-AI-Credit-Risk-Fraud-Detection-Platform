import {api,unwrap,pageFrom} from './axios'; import type {PredictionResult,Transaction} from '../types';
export async function predictFraud(payload:Record<string,unknown>){const {data}=await api.post('/fraud/predict',payload); return unwrap<PredictionResult>(data);}
export async function getFraudHistory(){const {data}=await api.get('/fraud/history'); return pageFrom<Transaction>(data);}
