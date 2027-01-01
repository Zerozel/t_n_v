'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, request } from '../../lib/api';
type Item = { id: string; label: string; file?: string };
const sections: [string, string][] = [['authorities', 'Ownership proof'], ['properties', 'Properties'], ['claims', 'Occupancy claims'], ['disputes', 'Disputes'], ['documents', 'Provider documents'], ['providers', 'Service providers'], ['payouts', 'Landlords to pay'], ['reports', 'Reported providers'], ['serviceDisputes', 'Service disputes'], ['agents', 'Agents to approve'], ['agentPayouts', 'Agents to pay'], ['bookings', 'Paid bookings'], ['exceptions', 'Payment problems'], ['overdue', 'Tenancies past their end date']];
export default function Admin() {
  const [queue, setQueue] = useState<Record<string, Item[]>>({});
  const [note, setNote] = useState('');
  const [freeBeds, setFreeBeds] = useState<Item[]>([]);
  useEffect(() => { api('admin/free-beds').then(setFreeBeds).catch(() => {}); }, []);
  const [proof, setProof] = useState<Record<string, { id: string; from: string; statement: string; file: string | null }[]>>({});
  const load = useCallback(() => api('admin/queue').then(setQueue).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function act(e: React.FormEvent<HTMLFormElement>, path: string) {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter));
    try { await api(path, body, 'POST'); setNote('Saved.'); load(); } catch (err) { setNote((err as Error).message); }
  }
  async function download(id: string) {
    try { const url = URL.createObjectURL(await (await request(`files/${id}`)).blob()); const a = document.createElement('a'); a.href = url; a.download = 'evidence'; a.click(); URL.revokeObjectURL(url); }
    catch (err) { setNote((err as Error).message); }
  }
  const reason = <label>Reason<input name="reason" required /></label>;
  function form(kind: string, i: Item) {
    if (kind === 'authorities') return <form onSubmit={e => act(e, `authorities/${i.id}/approve`)}><button type="button" onClick={() => download(i.file!)}>Download proof</button><button>Approve proof</button></form>;
    if (kind === 'properties') return <a href={`/admin/onboard#${i.id}`}>Open checklist</a>;
    if (kind === 'claims') return <><button type="button" onClick={async () => { const list = await api(`claims/${i.id}/evidence`); setProof({ ...proof, [i.id]: list }); }}>View evidence</button>
      {proof[i.id]?.map(x => <p key={x.id}>{x.from}: {x.statement} {x.file && <button type="button" onClick={() => download(x.file!)}>Download</button>}</p>)}<form onSubmit={e => act(e, `claims/${i.id}/confirm`)}><button>Confirm claim</button></form></>;
    if (kind === 'disputes') return <form onSubmit={e => act(e, `disputes/${i.id}/resolve`)}>{reason}<button name="outcome" value="CONFIRMED">Uphold claim</button><button name="outcome" value="REJECTED_WITH_REASON">Reject claim</button></form>;
    if (kind === 'providers') return <form onSubmit={e => act(e, `providers/${i.id}/decision`)}>{reason}<button name="decision" value="VERIFIED">Verify provider</button><button name="decision" value="REJECTED">Reject provider</button></form>;
    if (kind === 'documents') return <button type="button" onClick={() => download(i.file!)}>Download document</button>;
    if (kind === 'payouts') return <form onSubmit={e => act(e, `bookings/${i.id}/paid-out`)}><label>Bank transfer reference<input name="reference" required /></label><button>Mark as paid</button></form>;
    if (kind === 'serviceDisputes') return <p>Contact both sides. Service payments happen outside Nexa Verse.</p>;
    if (kind === 'reports') return <form onSubmit={e => act(e, `reports/${i.id}/resolve`)}>{reason}<button name="action" value="DISMISS">Dismiss report</button><button name="action" value="SUSPEND">Suspend provider</button></form>;
    if (kind === 'agents') return <form onSubmit={e => act(e, `agents/${i.id}/approve`)}><button>Approve agent</button></form>;
    if (kind === 'agentPayouts') return <form onSubmit={e => act(e, `bookings/${i.id}/agent-paid`)}><label>Bank transfer reference<input name="reference" required /></label><button>Mark as paid</button></form>;
    if (kind === 'exceptions') return i.label.startsWith('Offer') ? <>
      <form onSubmit={e => act(e, `bookings/${i.id}/move`)}><label>Room the student agreed to<select name="bedspaceId">{freeBeds.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}</select></label><button>Move student</button></form>
      <form onSubmit={e => act(e, `bookings/${i.id}/refunded`)}><label>Refund reference, after sending it<input name="reference" required /></label><button>Record refund</button></form></>
      : <p>Resolve with Paystack. Keep a record of what you did.</p>;
    if (kind === 'overdue') return <form onSubmit={e => act(e, `occupancies/${i.id}/exit`)}><label>Exit date<input name="exitDate" type="date" required /></label>{reason}<button>Record exit</button></form>;
    return <form onSubmit={e => act(e, `bookings/${i.id}/activate`)}><label>Start<input name="startDate" type="date" required /></label><label>End<input name="endDate" type="date" required /></label><button>Start tenancy</button></form>;
  }
  async function enrol() {
    try { setNote(`Add this key to your authenticator app, then sign in again with its code: ${(await api('auth/mfa/enrol', {})).secret}`); }
    catch (err) { setNote((err as Error).message); }
  }
  return (<><h1>Waiting for review</h1><p role="status">{note}</p>
    <p><a href="/admin/onboard">Add houses</a> · <a href="/admin/users">Manage users</a> · <a href="/admin/controls">Houses and activity</a> · <a href="/insights">Totals</a> · <a href="/admin/rewards">Rewards</a> · <a href="/inspections">Visits</a></p>
    <button onClick={enrol}>Set up login codes</button>
    <form onSubmit={e => act(e, 'admin/fees')}><h2>Fees</h2><p>Each fee is a flat amount plus a percentage of rent.</p>
      {[['chargeFlat', 'Nexa Verse charge (₦)'], ['chargePercent', 'Nexa Verse charge (%)'], ['agentFlat', 'Agent fee (₦)'], ['agentPercent', 'Agent fee (%)'], ['sharePercent', 'Nexa Verse share of agent fee (%)']].map(([n, l]) =>
        <label key={n}>{l}<input name={n} type="number" min="0" step="0.01" defaultValue="0" required /></label>)}
      <button>Save fees</button></form>
    <form onSubmit={e => act(e, 'providers/categories')}><label>New service category<input name="name" required /></label><button>Add category</button></form>
    {sections.map(([kind, title]) => !!queue[kind]?.length && (<div key={kind}><h2>{title}</h2>
      {queue[kind].map(i => <section className="tag" key={i.id}><p>{i.label}</p>{form(kind, i)}</section>)}</div>))}
  </>);
}
