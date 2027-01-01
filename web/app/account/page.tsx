'use client';
import { useState } from 'react';
import { api } from '../../lib/api';
export default function Account() {
  const [note, setNote] = useState('');
  const send = (path: string, done: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try { await api(`auth/${path}`, Object.fromEntries(new FormData(e.currentTarget))); setNote(done); }
    catch (err) { setNote((err as Error).message); }
  };
  return (<><h1>Account help</h1><p role="status">{note}</p>
    <form onSubmit={send('verify-email', 'Email verified. You can sign in.')}><h2>Verify email</h2>
      <label>Verification code<input name="token" required /></label><button>Verify email</button></form>
    <form onSubmit={send('forgot-password', 'If that account exists, a code has been sent.')}><h2>Get a new code</h2>
      <label>Email<input name="email" type="email" required /></label><button>Send code</button></form>
    <form onSubmit={send('reset-password', 'Password changed. You can sign in.')}><h2>Reset password</h2>
      <label>Reset code<input name="token" required /></label>
      <label>New password<input name="password" type="password" minLength={10} required /></label><button>Change password</button></form>
  </>);
}
