import { api, unwrap } from './axios';
import type { PredictionRun, PredictionRunDetails } from '../types';

export async function createPredictionRun(
  modelType: 'fraud' | 'credit',
  fileName: string,
  rows: Array<{ features: Record<string, unknown>; customer_name?: string }>,
) {
  const { data } = await api.post(`/prediction-runs/${modelType}`, {
    file_name: fileName,
    rows,
  });
  return unwrap<PredictionRunDetails>(data);
}

export async function listPredictionRuns(modelType: 'fraud' | 'credit') {
  const { data } = await api.get('/prediction-runs', { params: { model_type: modelType } });
  const result = unwrap<{ items: PredictionRun[] }>(data);
  return result.items ?? [];
}

export async function getPredictionRun(runId: number) {
  const { data } = await api.get(`/prediction-runs/${runId}`);
  return unwrap<PredictionRunDetails>(data);
}

export async function deletePredictionRun(runId: number) {
  const { data } = await api.delete(`/prediction-runs/${runId}`);
  return unwrap<{ deleted: boolean; id: number }>(data);
}
