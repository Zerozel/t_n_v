'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api';
export default function SignUp() {
  const [note, setNote] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try { await api('auth/register', Object.fromEntries(new FormData(e.currentTarget))); setNote('Account created. Check your email for the verification code.'); }
    catch (err) { setNote((err as Error).message); }
  }
  return (<><h1>Create account</h1><p role="status">{note}</p>
    <form onSubmit={submit}>
      <label>Full name<input name="fullName" required /></label>
      <label>Email<input name="email" type="email" required /></label>
      <label>Password (10 characters or more)<input name="password" type="password" minLength={10} required /></label>
      <label>I am a<select name="role"><option value="STUDENT">Student</option><option value="LANDLORD">Landlord</option><option value="SERVICE_PROVIDER">Service provider</option><option value="AGENT">Agent</option></select></label>
      <button>Create account</button>
    </form><Link href="/account">Verify your email or reset your password</Link></>);
}
