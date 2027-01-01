'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, request } from '../../../lib/api';
const naira = (k: number) => `₦${(k / 100).toLocaleString('en-NG')}`;
const tabs = ['Funding', 'Configuration', 'Submissions', 'Participants', 'Bank accounts', 'Withdrawals', 'History'];
const next: Record<string, string[]> = { PENDING: ['APPROVED', 'REJECTED'], APPROVED: ['PROCESSING', 'REJECTED'], PROCESSING: ['SUCCESSFUL', 'FAILED'] };
export default function AdminRewards() {
  const [d, setD] = useState<any>(null);
  const [tab, setTab] = useState(tabs[0]);
  const [preview, setPreview] = useState<Record<string, { url: string; video: boolean }>>({});
  const [note, setNote] = useState('');
  const load = useCallback(() => api('admin/rewards').then(setD).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const send = (path: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter));
    try { await api(`admin/rewards/${path}`, data); setNote('Saved.'); load(); } catch (x) { setNote((x as Error).message); }
  };
  async function show(file: string, video: boolean) {
    try { const url = URL.createObjectURL(await (await request(`files/${file}`)).blob()); setPreview(p => ({ ...p, [file]: { url, video } })); } catch (x) { setNote((x as Error).message); }
  }
  const media = { width: '100%', marginBottom: '.5rem' };
  return (<><h1>Rewards</h1><p role="status">{note}</p>{d && (<>
    <section className="tag"><p className="price">{naira(d.available)} left</p><p>Deposited {naira(d.deposited)}, awarded {naira(d.awarded)}, paid out {naira(d.paid)}, waiting for review {naira(d.pending)}.</p>
      <p>{d.participants} participants, {d.submissions} submissions, {d.approved} approved, {d.rejected} rejected, {d.withdrawals.filter((w: any) => next[w.status]).length} open withdrawals.</p></section>
    <label>Section<select value={tab} onChange={e => setTab(e.target.value)}>{tabs.map(t => <option key={t}>{t}</option>)}</select></label>
    {tab === 'Funding' && <form onSubmit={send('deposits')}><p>This records money you have set aside. It does not move money.</p><label>Amount (₦)<input name="naira" type="number" min="1" required /></label><label>Bank or internal reference<input name="reference" required /></label><button>Add to pool</button></form>}
    {tab === 'Configuration' && <form onSubmit={send('settings')}><label>Promotion<select name="status" defaultValue={d.status}><option value="ACTIVE">Active</option><option value="PAUSED">Paused</option><option value="OFF">Off</option></select></label>
      <label>Reward per approved submission (₦)<input name="reward" type="number" min="0" step="0.01" defaultValue={d.reward / 100} required /></label><label>Minimum withdrawal (₦)<input name="min" type="number" min="1" step="0.01" defaultValue={d.min / 100} required /></label><button>Save</button></form>}
    {tab === 'Submissions' && d.submissionList.map((s: any) => <section className="tag" key={s.id}><h2>{s.name}</h2><p>{s.address}, {s.area}. By {s.by}. {s.existing ? 'Adds to a listed lodge.' : 'New lodge.'} {s.status.toLowerCase()}.</p><p>{s.details}</p>
      {s.media?.map((m: any) => preview[m.file] ? (preview[m.file].video ? <video key={m.file} src={preview[m.file].url} controls style={media} /> : <img key={m.file} src={preview[m.file].url} alt={m.kind} style={media} />) : <button key={m.file} onClick={() => show(m.file, m.kind === 'VIDEO')}>Preview {m.kind.toLowerCase()}</button>)}
      {s.status === 'PENDING' && <form onSubmit={send(`submissions/${s.id}`)}><label>Reason, needed to reject<input name="reason" /></label><button name="decision" value="APPROVED">Approve and pay reward</button><button name="decision" value="REJECTED">Reject</button></form>}</section>)}
    {tab === 'Participants' && d.participantList.map((p: any) => <p key={p.email}>{p.name} ({p.email}): {p.submissions} sent, {naira(p.earned)} earned</p>)}
    {tab === 'Bank accounts' && d.banks.map((b: any) => <section className="tag" key={b.id}><p>{b.by}: {b.accountName}, {b.bankName}, {b.account}. {b.status.toLowerCase()}.</p>
      {b.status === 'PENDING' && <form onSubmit={send(`banks/${b.id}`)}><button name="status" value="VERIFIED">Verify</button><button name="status" value="REJECTED">Reject</button></form>}</section>)}
    {tab === 'Withdrawals' && d.withdrawals.map((w: any) => { const bank = d.banks.find((b: any) => b.id === w.userId); return <section className="tag" key={w.id}><p>{w.by}: {naira(w.amount)}, {w.status.toLowerCase()}. {bank && `${bank.bankName} ${bank.account}, ${bank.accountName}`}</p>
      {next[w.status] && <form onSubmit={send(`withdrawals/${w.id}`)}>{w.status === 'PROCESSING' && <label>Transfer reference<input name="reference" /></label>}<label>Note to user<input name="note" /></label>{next[w.status].map(s => <button key={s} name="status" value={s}>Mark {s.toLowerCase()}</button>)}</form>}</section>; })}
    {tab === 'History' && d.history.map((h: any, i: number) => <p key={i}>{new Date(h.at).toLocaleDateString('en-NG')}: {h.type}, {naira(h.amount)} {h.note}</p>)}
  </>)}</>);
}
