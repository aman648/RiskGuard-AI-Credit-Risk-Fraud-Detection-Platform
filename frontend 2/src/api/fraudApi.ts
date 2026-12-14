import {api,unwrap} from './axios'; import type {PredictionResult} from '../types';
export async function predictFraud(payload:Record<string,unknown>){const {data}=await api.post('/fraud/predict',payload); return unwrap<PredictionResult>(data);}
