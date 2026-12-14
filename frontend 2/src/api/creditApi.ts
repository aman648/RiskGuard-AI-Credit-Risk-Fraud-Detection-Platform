import {api,unwrap} from './axios'; import type {PredictionResult} from '../types';
export async function predictCredit(payload:Record<string,unknown>){const {data}=await api.post('/credit/predict',payload); return unwrap<PredictionResult>(data);}
