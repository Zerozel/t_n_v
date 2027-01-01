'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
type Bed = { id: string; room_id: string; room: string; bed: string; out_of_service: string | null };
type P = { address: string; area: string; id: string; name: string; code: string; verification: string; rooms: number };
export default function Landlord() {
  const [list, setList] = useState<P[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(() => api('mine/properties').then(setList).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const [banks, setBanks] = useState<{ code: string; name: string }[]>([]);
  useEffect(() => { api('banks').then(setBanks).catch(() => {}); }, []);
  const [beds, setBeds] = useState<Bed[]>([]);
  const showBeds = (id: string) => api(`properties/${id}/beds`).then(setBeds).catch(e => setNote(e.message));
  const run = (work: (f: FormData) => Promise<unknown>, done: string) => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const form = e.currentTarget;
    try { await work(new FormData(form)); form.reset(); setNote(done); load(); } catch (err) { setNote((err as Error).message); }
  };
  return (<><h1>Your properties</h1><p role="status">{note}</p>
    {list.length === 0 && <p>Add your first property below.</p>}
    {list.map(p => (<section className="tag" key={p.id}>
      <h2>{p.name}</h2><p>Code {p.code}. Status: {p.verification.toLowerCase()}. Rooms: {p.rooms}.</p>
      <details><summary>Add a room</summary>
        <form onSubmit={run(f => api(`properties/${p.id}/rooms`, { code: f.get('code'), roomType: f.get('roomType'), beds: String(f.get('beds')).split(',').map(s => s.trim()).filter(Boolean), priceKobo: Math.round(Number(f.get('price')) * 100) }), 'Room added.')}>
          <label>Room number<input name="code" required /></label><label>Room type<input name="roomType" required /></label>
          <label>Bed labels, separated by commas<input name="beds" defaultValue="A" required /></label>
          <label>Price per bed (₦)<input name="price" type="number" min="1" required /></label><button>Add room</button></form></details>
      <details><summary>Edit property</summary>
        <form onSubmit={async e => { e.preventDefault(); try { await api(`properties/${p.id}`, Object.fromEntries(new FormData(e.currentTarget))); setNote('Saved. A new address needs review again.'); load(); } catch (err) { setNote((err as Error).message); } }}>
          <label>Name<input name="name" defaultValue={p.name} required /></label><label>Address<input name="address" defaultValue={p.address} required /></label><label>Area<input name="area" defaultValue={p.area} required /></label><button>Save changes</button></form></details>
      <button onClick={() => showBeds(p.id)}>Manage prices and availability</button>
      <details><summary>Send proof of ownership</summary>
        <form onSubmit={run(async f => { const file = await api('files', f); await api(`properties/${p.id}/authority`, { fileId: file.id }); }, 'Proof sent for review.')}>
          <label>PDF or photo, up to 5 MB<input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required /></label><button>Send proof</button></form></details>
    </section>))}
    {beds.map(b => (<section className="tag" key={b.id}><h2>Room {b.room}, bed {b.bed}</h2><p>{b.out_of_service ? b.out_of_service.toLowerCase() : 'in service'}</p>
      <form onSubmit={run(f => api(`beds/${b.id}/price`, { priceKobo: Math.round(Number(f.get('price')) * 100) }), 'Price updated.')}><label>New price (₦)<input name="price" type="number" min="1" required /></label><button>Update price</button></form>
      <form onSubmit={run(f => api(`rooms/${b.room_id}/availability`, { state: f.get('state') }), 'Room updated.')}><label>Room status<select name="state"><option value="">In service</option><option value="MAINTENANCE">Maintenance</option><option value="UNAVAILABLE">Unavailable</option></select></label><button>Set status</button></form></section>))}
    <form onSubmit={run(f => api('properties', Object.fromEntries(f)), 'Property added.')}><h2>Add a property</h2>
      <label>Property code<input name="code" required /></label><label>Name<input name="name" required /></label>
      <label>Address<input name="address" required /></label><label>Area<input name="area" required /></label><button>Add property</button></form>
    <form onSubmit={run(f => api('mine/payout-account', Object.fromEntries(f)), 'Bank account connected.')}><h2>Where your rent is paid</h2>
      <label>Account name or business name<input name="businessName" required /></label>
      <label>Bank<select name="bankCode" required>{banks.map(b => <option key={b.code} value={b.code}>{b.name}</option>)}</select></label>
      <label>Account number<input name="accountNumber" inputMode="numeric" pattern="[0-9]{10}" required /></label><button>Connect account</button></form>
  </>);
}
