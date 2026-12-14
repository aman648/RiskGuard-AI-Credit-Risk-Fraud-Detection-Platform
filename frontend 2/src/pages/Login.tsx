import {useState} from 'react';
import {useNavigate} from 'react-router-dom';
import {useForm} from 'react-hook-form';
import {zodResolver} from '@hookform/resolvers/zod';
import {z} from 'zod';
import {ShieldCheck,ArrowRight,LockKeyhole} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
const schema=z.object({email:z.string().email('Enter a valid email address'),password:z.string().min(1,'Password is required')});type Values=z.infer<typeof schema>;

export default function Login()
{const {signIn}=useAuth();
const nav=useNavigate();
const [error,setError]=useState('');
const [busy,setBusy]=useState(false);
const {register,handleSubmit,formState:{errors}}=useForm<Values>({resolver:zodResolver(schema)});const submit=async(v:Values)=>{setBusy(true);setError('');try{await signIn(v.email,v.password);nav('/',{replace:true})}catch(e){setError(e instanceof Error?e.message:'Login failed')}finally{setBusy(false)}};return <div className="login-page"><div className="login-decoration"><div className="login-brand"><div className="brand-mark"><ShieldCheck/></div><b>RiskGuard<span>AI</span></b></div><div className="login-hero"><div className="eyebrow"><span className="live-dot"/> INTELLIGENCE THAT PROTECTS</div><h1>See risk clearly.<br/><span>Act with confidence.</span></h1><p>A unified workspace for fraud detection, credit intelligence and portfolio oversight.</p><div className="login-orbit"><div className="orbit-ring ring-one"/><div className="orbit-ring ring-two"/><div className="orbit-center"><ShieldCheck size={40}/></div><div className="orbit-node node-a">FRAUD</div><div className="orbit-node node-b">CREDIT</div><div className="orbit-node node-c">SIGNALS</div></div></div><small className="login-foot">SECURE RISK OPERATIONS PLATFORM</small></div><div className="login-form-side"><form className="login-card" onSubmit={handleSubmit(submit)}><div className="login-card-icon"><LockKeyhole/></div><div className="eyebrow">WELCOME BACK</div><h2>Sign in to RiskGuard</h2><p className="muted">Use your organization account to continue.</p><label>Email address<input type="email" autoComplete="username" placeholder="name@company.com" {...register('email')}/></label>{errors.email&&<small className="field-error">{errors.email.message}</small>}<label>Password<input type="password" autoComplete="current-password" placeholder="Enter your password" {...register('password')}/></label>{errors.password&&<small className="field-error">{errors.password.message}</small>}{error&&<div className="inline-error">{error}</div>}<button className="btn btn-primary btn-full" disabled={busy}>{busy?'Signing in…':'Sign in securely'} <ArrowRight size={17}/></button><div className="login-security"><LockKeyhole size={13}/> Protected by your Flask API authentication</div></form></div></div>}
