import {api, TOKEN_KEY, unwrap} from './axios';
import type {AuthResult,User} from '../types';
export async function login(email:string,password:string){const {data}=await api.post('/auth/login',{email,password}); const result=unwrap<AuthResult>(data); const token=result.access_token||result.token; if(token) localStorage.setItem(TOKEN_KEY,token); return result;}
export async function me(){const {data}=await api.get('/auth/me'); return unwrap<User>(data);}
export async function register(payload:{name:string;email:string;password:string}){const {data}=await api.post('/auth/register',payload); return unwrap<AuthResult>(data);}
export function logout(){localStorage.removeItem(TOKEN_KEY);}
