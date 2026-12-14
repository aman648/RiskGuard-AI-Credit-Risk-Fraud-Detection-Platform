import {api,asArray,pageFrom,unwrap} from './axios'; import type {Customer,Transaction,Alert} from '../types';
export async function getTransactions(params:Record<string,unknown>={}){const {data}=await api.get('/transactions',{params}); return pageFrom<Transaction>(data);}
export async function createTransaction(payload:Record<string,unknown>){const {data}=await api.post('/transactions',payload); return unwrap<Transaction>(data);}
export async function getCustomers(params:Record<string,unknown>={}){const {data}=await api.get('/customers',{params}); return pageFrom<Customer>(data);}
export async function createCustomer(payload:Record<string,unknown>){const {data}=await api.post('/customers',payload); return unwrap<Customer>(data);}
export async function getAlerts(params:Record<string,unknown>={}){const {data}=await api.get('/alerts',{params}); return pageFrom<Alert>(data);}
export async function updateAlert(id:string|number,payload:Record<string,unknown>){const {data}=await api.patch(`/alerts/${id}`,payload); return unwrap<Alert>(data);}
export async function getCustomerTransactions(customerId:string|number){const {data}=await api.get('/transactions',{params:{customer_id:customerId}}); return asArray<Transaction>(data);}
