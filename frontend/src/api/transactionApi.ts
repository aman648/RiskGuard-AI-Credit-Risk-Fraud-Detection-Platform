import {api,asArray,pageFrom,unwrap} from './axios'; import type {Customer,CustomerLoanRecord,Transaction,Alert} from '../types';
export async function getTransactions(params:Record<string,unknown>={}){const {data}=await api.get('/transactions',{params}); return pageFrom<Transaction>(data);}
export async function createTransaction(payload:Record<string,unknown>){const {data}=await api.post('/transactions',payload); return unwrap<Transaction>(data);}
export async function getCustomers(params:Record<string,unknown>={}){const first=await api.get('/customers',{params:{...params,page:1,per_page:1000}}); const page=pageFrom<Customer>(first.data); const pages=Number((unwrap<{pages?:number}>(first.data)).pages??1); if(pages>1){const rest=await Promise.all(Array.from({length:pages-1},(_,index)=>api.get('/customers',{params:{...params,page:index+2,per_page:1000}}))); page.items.push(...rest.flatMap(({data})=>pageFrom<Customer>(data).items));} return page;}
export async function createCustomer(payload:Record<string,unknown>){const {data}=await api.post('/customers',{...payload,full_name:payload.full_name??payload.name}); return unwrap<Customer>(data);}
export async function getAlerts(params:Record<string,unknown>={}){const {data}=await api.get('/alerts',{params}); return pageFrom<Alert>(data);}
export async function updateAlert(id:string|number,payload:Record<string,unknown>){const {data}=await api.patch(`/alerts/${id}`,payload); return unwrap<Alert>(data);}
export async function getCustomerTransactions(customerId:string|number){const {data}=await api.get('/transactions',{params:{customer_id:customerId}}); return asArray<Transaction>(data);}
export async function getCustomerLoans(customerId:string|number){const {data}=await api.get(`/customers/${customerId}/loans`); return unwrap<{items:CustomerLoanRecord[]}>(data).items ?? [];}
export async function deleteAllCustomers(){const {data}=await api.delete('/customers'); return unwrap<{deleted:number}>(data);}
