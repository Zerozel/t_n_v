'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '../../lib/api';
export default function SignIn() {
  const [note, setNote] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    try {
      const t = await api('auth/login', Object.fromEntries(new FormData(e.currentTarget)));
      sessionStorage.setItem('access', t.access); sessionStorage.setItem('refresh', t.refresh);
      const next = new URLSearchParams(location.search).get('next') ?? '';
      // Only paths on this site, so a link cannot send people elsewhere after sign-in.
      location.assign(/^\/(?![\/\\])[\w\-\/?=&%.]*$/.test(next) ? next : '/rooms');
    } catch (err) { setNote((err as Error).message); }
  }
  return (<><h1>Sign in</h1><p role="status">{note}</p>
    <form onSubmit={submit}>
      <label>Email<input name="email" type="email" required /></label>
      <label>Password<input name="password" type="password" required /></label>
      <label>Login code (admins only)<input name="code" inputMode="numeric" /></label>
      <button>Sign in</button>
    </form><Link href="/account">Forgot your password?</Link></>);
}
