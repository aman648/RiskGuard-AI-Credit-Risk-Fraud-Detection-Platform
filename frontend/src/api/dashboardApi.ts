import {api,unwrap} from './axios'; import type {DashboardStats} from '../types';
export async function getDashboardStats(){const {data}=await api.get('/dashboard/stats'); return unwrap<DashboardStats>(data);}
export async function health(){const {data}=await api.get('/health'); return data;}
