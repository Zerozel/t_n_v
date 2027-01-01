'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
type Claim = { id: string; status: string; start: string; end: string; name: string; room: string; bed: string };
type Bed = { id: string; name: string; room: string; bed: string };
export default function Claims() {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [beds, setBeds] = useState<Bed[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(() => api('mine/claims').then(setClaims).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const run = (work: (f: Record<string, FormDataEntryValue>) => Promise<unknown>, done: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try { await work(Object.fromEntries(new FormData(e.currentTarget))); setNote(done); load(); } catch (err) { setNote((err as Error).message); }
  };
  const [managed, setManaged] = useState<{ id: string; status: string; student: string; name: string; room: string }[]>([]);
  useEffect(() => { api('managed/claims').then(setManaged).catch(() => {}); }, [claims]);
  const evidence = (id: string) => <details><summary>Add evidence</summary><form onSubmit={async e => { e.preventDefault(); const d = new FormData(e.currentTarget);
    try { const file = (d.get('file') as File).size ? await api('files', d) : null; await api(`claims/${id}/evidence`, { statement: d.get('statement'), fileId: file?.id }); setNote('Evidence added.'); } catch (x) { setNote((x as Error).message); } }}>
    <label>Explain<input name="statement" required /></label><label>Document or photo<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" /></label><button>Send evidence</button></form></details>;
  return (<><h1>Room claims</h1><p role="status">{note}</p>
    {claims.map(c => (<section className="tag" key={c.id}>
      <h2>{c.name}, room {c.room}, bed {c.bed}</h2><p>{c.start} to {c.end}. {c.status.replaceAll('_', ' ').toLowerCase()}.</p>
      {c.status !== 'REJECTED_WITH_REASON' && <details><summary>Raise a dispute</summary>
        <form onSubmit={run(f => api(`claims/${c.id}/disputes`, f), 'Dispute sent for review.')}><label>What is wrong?<input name="statement" required /></label><button>Raise dispute</button></form></details>}
      {evidence(c.id)}
    </section>))}
    {managed.length > 0 && <h2>Claims on houses you run</h2>}
    {managed.map(c => <section className="tag" key={c.id}><p>{c.student}, {c.name} room {c.room}: {c.status.replaceAll('_', ' ').toLowerCase()}</p>
      {c.status === 'PENDING_VERIFICATION' && <button onClick={async () => { try { await api(`claims/${c.id}/acknowledge`, {}, 'POST'); setNote('Acknowledged.'); load(); } catch (x) { setNote((x as Error).message); } }}>Yes, this student lives here</button>}
      {evidence(c.id)}</section>)}
    <form onSubmit={run(f => api('student-profile', f), 'Student details saved.')}><h2>Your student details</h2>
      <label>Institution<input name="institution" required /></label><label>Matric number<input name="matricNo" required /></label><button>Save details</button></form>
    <form onSubmit={run(async f => setBeds(await api(`beds/${encodeURIComponent(String(f.code))}`)), '')}><h2>Claim the room you live in</h2>
      <label>Property code<input name="code" required /></label><button>Find beds</button></form>
    {beds.length > 0 && <form onSubmit={run(f => api('claims', f), 'Claim sent for verification.')}>
      <label>Bed<select name="bedspaceId">{beds.map(b => <option key={b.id} value={b.id}>{b.name}, room {b.room}, bed {b.bed}</option>)}</select></label>
      <label>Moved in<input name="startDate" type="date" required /></label><label>Rent ends<input name="endDate" type="date" required /></label><button>Send claim</button></form>}
  </>);
}
