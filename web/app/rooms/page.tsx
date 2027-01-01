'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
type Room = { bedspace_id: string; name: string; area: string; room_type: string; price_kobo: string; total_kobo: string; photo: string | null };
export default function Rooms() {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { api('listings').then(setRooms).catch(e => setNote(e.message)); }, []);
  return (<>
    <h1>Available student rooms</h1>
    <form onSubmit={e => { e.preventDefault(); const q = new URLSearchParams(new FormData(e.currentTarget) as unknown as Record<string, string>); api(`listings?${q}`).then(setRooms).catch(x => setNote(x.message)); }}>
      <label>Area<input name="area" /></label><label>Highest rent (₦)<input name="max" type="number" min="1" /></label><button>Search</button></form>
    <p role="status">{note}</p>
    {rooms === null && !note && <p>Loading rooms…</p>}
    {rooms?.length === 0 && <p>No rooms are free right now. Check again soon.</p>}
    {rooms?.map(r => (<section className="tag" key={r.bedspace_id}>
      {r.photo && <img src={`/api/photos/${r.photo}`} alt={`${r.name}`} style={{ width: '100%', borderRadius: '.35rem' }} />}
      <p className="price">₦{(Number(r.price_kobo) / 100).toLocaleString('en-NG')}</p>
      <p>You pay ₦{(Number(r.total_kobo) / 100).toLocaleString('en-NG')}, including all charges.</p>
      <h2><a href={`/rooms/${r.bedspace_id}`}>{r.name}</a></h2><p>{r.room_type} in {r.area}</p>
      <p><a href={`/rooms/${r.bedspace_id}`}>View and book</a></p>
    </section>))}
  </>);
}
