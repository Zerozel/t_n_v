'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api';
type P = { id: string; name: string; address: string; area: string; landlord: string | null; rooms: number; photos: number; ownership: boolean; bill: boolean; visitedOn: string | null; visitNotes: string | null; required: string[]; checks: string[]; listed: boolean };
type Tenants = { beds: { id: string; label: string }[]; tenants: { id: string; name: string; bed: string; status: string; end: string }[] };
export default function Onboard() {
  const [t, setT] = useState<Tenants>({ beds: [], tenants: [] });
  const [list, setList] = useState<P[]>([]);
  const [p, setP] = useState<P | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const fail = (e: Error) => setNote(e.message);
  const open = useCallback((id: string) => api(`admin/onboarding/${id}`).then(x => { setP(x); history.replaceState(null, '', `#${id}`); }).catch(fail), []);
  const loadList = useCallback(() => api('admin/onboarding').then(setList).catch(fail), []);
  useEffect(() => { loadList(); if (location.hash) open(location.hash.slice(1)); }, [loadList, open]);
  const id = p?.id, roomCount = p?.rooms;
  useEffect(() => { if (id) api(`admin/onboarding/${id}/tenants`).then(setT).catch(fail); }, [id, roomCount]);
  const step = (work: (f: FormData) => Promise<unknown>) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; setBusy(true); setNote('');
    try { await work(new FormData(form)); form.reset(); setNote('Saved. You can leave and come back any time.'); }
    catch (err) { fail(err as Error); } finally { setBusy(false); }
  };
  const save = (path: string) => step(async f => { setP(await api(`admin/onboarding/${p!.id}${path}`, Object.fromEntries(f))); });
  const upload = (kind: string) => step(async f => {
    for (const file of f.getAll('file')) { const body = new FormData(); body.append('file', file); const { id } = await api('files', body); await api(`admin/onboarding/${p!.id}/documents`, { fileId: id, kind }); }
    await open(p!.id);
  });
  const files = (title: string, kind: string, done: string) => <form onSubmit={upload(kind)}><label>{title} <small>{done}</small><input name="file" type="file" multiple accept={kind === 'PHOTO' ? 'image/jpeg,image/png' : '.pdf,.jpg,.jpeg,.png'} required /></label><button disabled={busy}>Upload</button></form>;
  if (!p) return (<><h1>Add houses</h1><p role="status">{note}</p>
    <form onSubmit={step(async f => { const { id } = await api('admin/onboarding', Object.fromEntries(f)); await open(id); })}><label>House name<input name="name" required /></label><button disabled={busy}>Start a new house</button></form>
    <h2>Continue a house</h2>
    {list.map(x => <section className="tag" key={x.id}><h2>{x.name}</h2><p>{7 - x.required.length - x.checks.length} of 7 done</p><button onClick={() => open(x.id)}>Continue</button></section>)}
  </>);
  return (<><button onClick={() => { setP(null); history.replaceState(null, '', location.pathname); loadList(); }}>Back to all houses</button>
    <h1>{p.name}</h1><p role="status">{note}</p>
    <p>{p.listed ? 'Published.' : [...p.required, ...p.checks].length ? `Still to do: ${[...p.required, ...p.checks].join(', ')}.` : 'Ready to publish.'}</p>
    <form key={`a${p.id}${p.address}`} onSubmit={save('')}><h2>1. Location</h2><label>Address<input name="address" defaultValue={p.address} /></label><label>Area<input name="area" defaultValue={p.area} /></label><button disabled={busy}>Save location</button></form>
    <form onSubmit={save('/landlord')}><h2>2. Landlord</h2><p>{p.landlord ?? 'Not added yet'}</p><label>Full name<input name="fullName" required /></label><label>Email<input name="email" type="email" required /></label><label>Phone<input name="phone" type="tel" /></label><button disabled={busy}>Save landlord</button></form>
    <form onSubmit={save('/rooms')}><h2>3. Rooms</h2><p>{p.rooms} added</p><label>Prefix, if any<input name="prefix" /></label><label>First room number<input name="from" type="number" required /></label><label>Last room number<input name="to" type="number" /></label>
      <label>Room type<input name="roomType" required /></label><label>Bed labels, separated by commas<input name="beds" defaultValue="A" required /></label><label>Price per bed per year (₦)<input name="price" type="number" min="1" required /></label><button disabled={busy}>Add rooms</button></form>
    <h2>4. Photos and documents</h2>
    {files('Photos of the house', 'PHOTO', `${p.photos} uploaded`)}
    {files('Ownership document', 'OWNERSHIP', p.ownership ? 'done' : 'needed')}
    {files('Utility bill', 'UTILITY_BILL', p.bill ? 'done' : 'needed')}
    <form key={`v${p.id}${p.visitedOn}`} onSubmit={save('')}><h2>5. Staff visit</h2><label>Date visited<input name="visitedOn" type="date" defaultValue={p.visitedOn ?? ''} /></label><label>Notes<input name="visitNotes" defaultValue={p.visitNotes ?? ''} /></label><button disabled={busy}>Save visit</button></form>
    <h2>Current tenants, if any</h2><p>Add them before publishing so their beds are not offered. A second admin confirms each one.</p>
    {t.tenants.map(x => <p key={x.id}>{x.name}, bed {x.bed}, until {x.end}: {x.status.replaceAll('_', ' ').toLowerCase()}</p>)}
    {t.beds.length > 0 && <form onSubmit={step(async f => setT(await api(`admin/onboarding/${p.id}/tenants`, Object.fromEntries(f))))}>
      <label>Bed<select name="bedspaceId">{t.beds.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label>
      <label>Full name<input name="fullName" required /></label><label>Email<input name="email" type="email" required /></label>
      <label>Institution<input name="institution" required /></label><label>Matric number<input name="matricNo" required /></label>
      <label>Moved in<input name="startDate" type="date" required /></label><label>Rent ends<input name="endDate" type="date" required /></label>
      <label>Rent paid per year (₦)<input name="rent" type="number" min="1" /></label><button disabled={busy}>Add tenant</button></form>}
    {!p.listed && <form onSubmit={save('/publish')}><h2>6. Publish</h2>{p.checks.length > 0 && <label>Reason for approving without {p.checks.join(', ')}<input name="reason" /></label>}<button disabled={busy || p.required.length > 0}>Publish house</button></form>}
  </>);
}
