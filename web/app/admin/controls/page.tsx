'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api';
type H = { id: string; name: string; listed: boolean };
type L = { id: string; at: string; action: string; reason: string | null; who: string | null };
export default function Controls() {
  const [houses, setHouses] = useState<H[]>([]);
  const [log, setLog] = useState<L[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(() => { api('admin/houses').then(setHouses).catch(e => setNote(e.message)); api('admin/activity').then(setLog).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  async function act(e: React.FormEvent<HTMLFormElement>, path: string) {
    e.preventDefault();
    try { await api(path, Object.fromEntries(new FormData(e.currentTarget))); setNote('Saved.'); load(); } catch (err) { setNote((err as Error).message); }
  }
  return (<><h1>Houses</h1><p role="status">{note}</p>
    {houses.map(h => (<section className="tag" key={h.id}><h2>{h.name}</h2><p>{h.listed ? 'Listed' : 'Not listed'}.</p>
      <form onSubmit={e => act(e, `admin/houses/${h.id}/details`)}><label>Facilities, separated by commas<input name="facilities" /></label><label>Manager email<input name="managerEmail" type="email" /></label><button>Save details</button></form>
      {h.listed && <form onSubmit={e => act(e, `admin/houses/${h.id}/suspend`)}><label>Reason<input name="reason" required /></label><button>Suspend house</button></form>}</section>))}
    <h2>Recent activity</h2>
    {log.map(l => <p key={l.id}>{new Date(l.at).toLocaleString('en-NG')}: {l.who ?? 'System'}, {l.action}{l.reason ? ` (${l.reason})` : ''}</p>)}
  </>);
}
