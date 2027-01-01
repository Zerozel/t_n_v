'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
type Me = { code: string; approved: boolean };
type Room = { bedspace_id: string; name: string; area: string; room_type: string };
type Earn = { name: string; kobo: string; paidAt: string | null };
export default function Agent() {
  const [me, setMe] = useState<Me | null>(null);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [earnings, setEarnings] = useState<Earn[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => { api('mine/agent').then(setMe).catch(e => setNote(e.message)); api('listings').then(setRooms).catch(() => {}); api('mine/earnings').then(setEarnings).catch(() => {}); }, []);
  async function share(room: Room) {
    const url = `${location.origin}/rooms/${room.bedspace_id}?agent=${me!.code}`;
    try { if (navigator.share) await navigator.share({ title: room.name, url }); else { await navigator.clipboard.writeText(url); setNote('Link copied.'); } }
    catch { setNote(url); }
  }
  return (<><h1>Agent</h1><a href="/rewards" className="tag"><strong>Earn Rewards: Help Us Discover More Lodges!</strong></a><p role="status">{note}</p>
    {me && <section className="tag"><p className="price">{me.code}</p><p>{me.approved ? 'Students enter this ID when they pay.' : 'Waiting for admin approval. Your ID does not work yet.'}</p></section>}
    {me?.approved && <><h2>Share a room</h2>{rooms.map(r => <section className="tag" key={r.bedspace_id}><h2>{r.name}</h2><p>{r.room_type} in {r.area}</p><button onClick={() => share(r)}>Share link</button></section>)}</>}
    <h2>Your earnings</h2>{earnings.length === 0 && <p>No earnings yet.</p>}
    {earnings.map((x, i) => <p key={i}>{x.name}: ₦{(Number(x.kobo) / 100).toLocaleString('en-NG')}, {x.paidAt ? 'paid' : 'not yet paid'}</p>)}
  </>);
}
