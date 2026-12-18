import {api,unwrap} from './axios'; import type {CreditPredictionRecord,PredictionResult} from '../types';
export async function predictCredit(payload:Record<string,unknown>){const {data}=await api.post('/credit/predict',payload); return unwrap<PredictionResult>(data);}
export async function getCreditHistory(manualOnly=false){const {data}=await api.get('/credit/history',{params:{...(manualOnly?{manual:true}:{}),per_page:1000}}); return unwrap<{items:CreditPredictionRecord[]}>(data).items ?? [];}
export async function deleteCreditPrediction(id:number){const {data}=await api.delete(`/credit/predictions/${id}`); return unwrap<{deleted:boolean}>(data);}
export async function deleteCreditPredictions(ids:number[]){const {data}=await api.post('/credit/predictions/delete-selected',{ids}); return unwrap<{deleted:number;ids:number[]}>(data);}
