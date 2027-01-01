'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
type R = { id: string; status: string; message: string; title: string; side: string; contact: string | null; options: string[] };
const words = (s: string) => s.replaceAll('_', ' ').toLowerCase();
export default function Requests() {
  const [list, setList] = useState<R[] | null>(null);
  const [note, setNote] = useState('');
  const load = useCallback(() => api('services/requests').then(setList).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function move(id: string, status: string) {
    try { await api(`services/requests/${id}/status`, { status }); load(); } catch (e) { setNote((e as Error).message); }
  }
  async function signOut() {
    await api('auth/logout', { refresh: sessionStorage.getItem('refresh') }).catch(() => {});
    sessionStorage.clear(); location.assign('/login');
  }
  return (<><h1>Service requests</h1><p role="status">{note}</p>
    {list?.length === 0 && <p>No requests yet. Find a service to send one.</p>}
    {list?.map(r => (<section className="tag" key={r.id}>
      <h2>{r.title}</h2><p>{r.side === 'provider' ? 'Received' : 'Sent'}. {words(r.status)}.</p><p>{r.message}</p>
      {r.contact && <p>Contact: {r.contact}</p>}
      {r.options.map(o => <button key={o} onClick={() => move(r.id, o)}>Mark as {words(o)}</button>)}
    </section>))}
    <button onClick={signOut}>Sign out</button>
  </>);
}
