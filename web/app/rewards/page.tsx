'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
const naira = (k: number) => `₦${(k / 100).toLocaleString('en-NG')}`;
export default function Rewards() {
  const [d, setD] = useState<any>(null);
  const [mode, setMode] = useState<'new' | 'existing'>('new');
  const [houses, setHouses] = useState<any[]>([]);
  const [banks, setBanks] = useState<{ code: string; name: string }[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('rewards').then(setD).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); api('banks').then(setBanks).catch(() => {}); api('rewards/houses').then(setHouses).catch(() => {}); }, [load]);
  const run = (work: (f: FormData) => Promise<unknown>, done: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget; setBusy(true); setNote('Sending…');
    try { await work(new FormData(form)); form.reset(); setNote(done); await load(); } catch (x) { setNote((x as Error).message); } finally { setBusy(false); }
  };
  async function submit(f: FormData) {
    const media: { fileId: string; kind: string }[] = [];
    for (const [field, kind] of [['front', 'FRONT'], ['inside', 'INTERIOR'], ['video', 'VIDEO']]) for (const file of f.getAll(field) as File[]) {
      if (!file.size) continue;
      const body = new FormData(); body.append('file', file); media.push({ fileId: (await api('files', body)).id, kind });
    }
    await api('rewards/submissions', { ...(mode === 'existing' ? { propertyId: f.get('propertyId') } : { name: f.get('name'), address: f.get('address'), area: f.get('area') }), details: f.get('details'), consent: f.get('consent') === 'on', media });
  }
  const picker = (label: string, name: string, accept: string, required = false) => <label>{label}<input name={name} type="file" accept={accept} multiple={name !== 'front'} required={required} /></label>;
  return (<><h1>Earn Rewards: Help Us Discover More Lodges!</h1><p role="status">{note}</p>{d && (<>
    <p>{d.status === 'ACTIVE' ? `Earn ${naira(d.reward)} for each submission our team approves. Send clear photos of a lodge, wait for review, then withdraw once you reach ${naira(d.min)}.` : 'New submissions are closed for now. Your balance is safe and you can still withdraw.'}</p>
    <section className="tag"><p className="price">{naira(d.available)}</p><p>available. Earned {naira(d.earned)}, waiting for review {naira(d.pending)}, paid out {naira(d.withdrawn)}.</p></section>
    {d.status === 'ACTIVE' && <><h2>Send a lodge</h2>
      <label>What are you sending?<select value={mode} onChange={e => setMode(e.target.value as 'new' | 'existing')}><option value="new">A lodge that is not listed</option><option value="existing">More about a listed lodge</option></select></label>
      <form onSubmit={run(submit, 'Sent. We will review it and let you know.')}>
        {mode === 'existing' ? <label>Lodge<select name="propertyId" required>{houses.map(h => <option key={h.id} value={h.id}>{h.name}, {h.area}</option>)}</select></label>
          : <><label>Lodge name<input name="name" required /></label><label>Address<input name="address" required /></label><label>Area<input name="area" required /></label></>}
        <label>Anything else we should know<textarea name="details" rows={3} /></label>
        {picker('Front of the building', 'front', 'image/jpeg,image/png', mode === 'new')}
        {picker('Inside photos', 'inside', 'image/jpeg,image/png', mode === 'new')}
        {picker('Short videos, up to 30 MB each', 'video', 'video/mp4,video/quicktime,video/webm')}
        <label><input type="checkbox" name="consent" required style={{ display: 'inline', width: 'auto' }} /> I took these, I had permission, and they do not show people without their consent.</label>
        <button disabled={busy}>Send for review</button></form></>}
    <h2>Your bank account</h2>
    {d.bank && <p>{d.bank.accountName}, {d.bank.bankName}, ending {d.bank.last4}: {d.bank.status.toLowerCase()}.</p>}
    <details><summary>{d.bank ? 'Change account' : 'Add account'}</summary><form onSubmit={run(f => { const code = String(f.get('bankCode')); return api('rewards/bank', { bankCode: code, bankName: banks.find(b => b.code === code)?.name, accountNumber: f.get('accountNumber') }); }, 'Saved. An admin will check it.')}>
      <label>Bank<select name="bankCode" required>{banks.map(b => <option key={b.code} value={b.code}>{b.name}</option>)}</select></label><label>Account number<input name="accountNumber" inputMode="numeric" pattern="[0-9]{10}" required /></label><button disabled={busy}>Save account</button></form></details>
    {d.bank?.status === 'VERIFIED' && d.available >= d.min && <form onSubmit={run(f => api('rewards/withdrawals', { amount: Math.round(Number(f.get('amount')) * 100) }), 'Withdrawal requested.')}><h2>Withdraw</h2><label>Amount (₦)<input name="amount" type="number" step="0.01" min={d.min / 100} max={d.available / 100} required /></label><button disabled={busy}>Request withdrawal</button></form>}
    <h2>Your submissions</h2>{d.submissions.length === 0 && <p>Nothing sent yet.</p>}
    {d.submissions.map((s: any) => <p key={s.id}>{s.name}: {s.status.toLowerCase()}, {naira(s.reward)}{s.reason ? ` (${s.reason})` : ''}</p>)}
    <h2>Your withdrawals</h2>{d.withdrawals.map((w: any) => <p key={w.id}>{naira(w.amount)}: {w.status.toLowerCase()}{w.note ? ` (${w.note})` : ''}</p>)}
  </>)}</>);
}
