'use client';
import { use, useEffect, useState } from 'react';
import { api } from '../../../lib/api';
type Room = { bedspace_id: string; bed: string; room: string; room_type: string; is_shared: boolean; name: string; area: string; property: string; photos: string[]; agentName: string | null; quote: { rent: number; serviceCharge: number; agentFee: number; total: number } };
const naira = (k: number) => `₦${(k / 100).toLocaleString('en-NG')}`;
export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [r, setR] = useState<Room | null>(null);
  const [note, setNote] = useState('');
  const [agentId, setAgentId] = useState('');
  const load = (code: string) => api(`listings/${id}?agent=${encodeURIComponent(code)}`).then(x => { setR(x); setNote(code && !x.agentName ? 'That agent ID is not valid.' : ''); }).catch(() => setNote('This room is not available.'));
  useEffect(() => { const code = new URLSearchParams(location.search).get('agent') ?? ''; setAgentId(code); load(code); }, [id]);
  const [facilities, setFacilities] = useState<string[]>([]);
  useEffect(() => { if (r?.property) api(`houses/${r.property}/facilities`).then(setFacilities).catch(() => {}); }, [r?.property]);
  const needSignIn = () => {
    if (sessionStorage.getItem('access')) return false;
    location.assign(`/login?next=${encodeURIComponent(`/rooms/${id}${agentId ? `?agent=${encodeURIComponent(agentId.trim())}` : ''}`)}`);
    return true;
  };
  async function book(first?: number) {
    if (needSignIn()) return;
    try { location.assign((await api('bookings', { bedspaceId: id, firstAmountKobo: first, agentId })).checkoutUrl); } catch (e) { setNote((e as Error).message); }
  }
  return (<><p role="status">{note}</p>{r && (<>
    <h1>{r.name}</h1><p>{r.room_type} in {r.area}. Room {r.room}, bed {r.bed}{r.is_shared ? ', shared room' : ''}.</p>
    {r.photos.map(p => <img key={p} src={`/api/photos/${p}`} alt={r.name} style={{ width: '100%', marginBottom: '.5rem', borderRadius: '.35rem' }} />)}
    {facilities.length > 0 && <p>Facilities: {facilities.join(', ')}</p>}
    <details><summary>Ask to inspect this room</summary><form onSubmit={async e => { e.preventDefault(); const d = new FormData(e.currentTarget);
      try { await api('inspections', { bedspaceId: id, preferredAt: new Date(String(d.get('at'))).toISOString(), note: d.get('note') }); setNote('Visit requested.'); } catch (x) { setNote((x as Error).message); } }}>
      <label>Preferred time<input name="at" type="datetime-local" required /></label><label>Note<input name="note" /></label><button>Request visit</button></form></details>
    <section className="tag"><p>Rent for one year: {naira(r.quote.rent)}</p><p>Service charge: {naira(r.quote.serviceCharge)}</p>{r.quote.agentFee > 0 && <p>Agent fee: {naira(r.quote.agentFee)}</p>}<p className="price">{naira(r.quote.total)}</p></section>
    <label>Agent ID. Did an agent share this room or show it to you? Leave blank if not.<input value={agentId} onChange={e => setAgentId(e.target.value)} onBlur={() => load(agentId.trim())} /></label>
    {r.agentName && <p>Agent: {r.agentName}</p>}
    <button onClick={() => book()}>Book and pay in full</button>
    <form onSubmit={e => { e.preventDefault(); book(Math.round(Number(new FormData(e.currentTarget).get('first')) * 100)); }}>
      <label>Or pay a first part (₦). The room is not reserved, and you have 14 days to finish.<input name="first" type="number" min="100" required /></label><button>Start instalments</button></form>
  </>)}</>);
}
