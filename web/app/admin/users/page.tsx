'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api';
type U = { id: string; name: string; email: string; status: string; roles: string };
export default function Users() {
  const [list, setList] = useState<U[]>([]);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const load = useCallback(() => api(`admin/users?q=${encodeURIComponent(q)}`).then(setList).catch(e => setNote(e.message)), [q]);
  useEffect(() => { load(); }, [load]);
  async function act(e: React.FormEvent<HTMLFormElement>, path: string, extra: object = {}) {
    e.preventDefault();
    try { await api(path, { ...Object.fromEntries(new FormData(e.currentTarget)), ...extra }); setNote('Saved.'); load(); } catch (err) { setNote((err as Error).message); }
  }
  return (<><h1>Users</h1><p role="status">{note}</p>
    <label>Search by name or email<input value={q} onChange={e => setQ(e.target.value)} /></label>
    {list.map(u => (<section className="tag" key={u.id}><h2>{u.name}</h2><p>{u.email}. {u.status.toLowerCase()}. {u.roles}</p>
      <form onSubmit={e => act(e, `admin/users/${u.id}/status`, { status: u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}><label>Reason<input name="reason" required /></label><button>{u.status === 'ACTIVE' ? 'Suspend' : 'Restore'}</button></form>
      <form onSubmit={e => act(e, `admin/users/${u.id}/roles`)}><label>Add role<select name="role"><option>LANDLORD</option><option>PROPERTY_MANAGER</option><option>AGENT</option><option>ADMIN</option><option>FINANCE_ADMIN</option></select></label><label>Reason<input name="reason" required /></label><button>Add role</button></form>
      <form onSubmit={e => act(e, `admin/users/${u.id}/roles/remove`)}><label>Remove role<select name="role">{u.roles.split(', ').filter(Boolean).map(r => <option key={r}>{r}</option>)}</select></label><label>Reason<input name="reason" required /></label><button>Remove role</button></form>
    </section>))}
  </>);
}
