'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '../lib/api';
type Room = { bedspace_id: string; name: string; area: string; room_type: string; total_kobo: string; photo: string | null };
type Service = { id: string; title: string; display_name: string; area: string; pictures: string[] };
const img = { width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', borderRadius: '.35rem' } as const;
export default function Featured() {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [services, setServices] = useState<Service[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api('listings').then(x => setRooms(x.slice(0, 6))).catch(() => setFailed(true));
    api('services').then(x => setServices(x.slice(0, 6))).catch(() => setFailed(true));
  }, []);
  return (<>
    {failed && <p role="status">Some listings did not load. Refresh the page to try again.</p>}
    <h2>Rooms available now</h2>
    {rooms?.length === 0 && <p>No rooms are free right now. Check again soon.</p>}
    <div className="doors">{rooms?.map(r => <Link className="tag" key={r.bedspace_id} href={`/rooms/${r.bedspace_id}`}>
      {r.photo && <img style={img} src={`/api/photos/${r.photo}`} alt={r.name} />}
      <p className="price">₦{(Number(r.total_kobo) / 100).toLocaleString('en-NG')}</p><h3>{r.name}</h3><p>{r.room_type} in {r.area}</p></Link>)}</div>
    <p><Link href="/rooms">See all rooms</Link></p>
    <h2>Services</h2>
    {services?.length === 0 && <p>No approved services yet.</p>}
    <div className="doors">{services?.map(s => <Link className="tag" key={s.id} href="/services">
      {s.pictures[0] && <img style={img} src={`/api/portfolio/${s.pictures[0]}`} alt={`Work by ${s.display_name}`} />}
      <h3>{s.title}</h3><p>{s.display_name}, {s.area}</p></Link>)}</div>
    <p><Link href="/services">See all services</Link></p>
  </>);
}
