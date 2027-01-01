'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
type S = { id: string; title: string; description: string | null; display_name: string; area: string; pictures: string[] };
export default function Services() {
  const [list, setList] = useState<S[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { api('services').then(setList).catch(e => setNote(e.message)); }, []);
  async function ask(e: React.FormEvent<HTMLFormElement>, serviceId: string) {
    e.preventDefault();
    if (!sessionStorage.getItem('access')) { location.assign('/login?next=/services'); return; }
    try { await api('services/requests', { serviceId, message: new FormData(e.currentTarget).get('message') }); setNote('Request sent. Payment is arranged directly with the provider.'); }
    catch (err) { setNote((err as Error).message); }
  }
  return (<><h1>Services near you</h1><p role="status">{note}</p>
    <form onSubmit={e => { e.preventDefault(); api(`services?q=${encodeURIComponent(String(new FormData(e.currentTarget).get('q')))}`).then(setList).catch(x => setNote(x.message)); }}><label>Search by service, provider or area<input name="q" /></label><button>Search</button></form>
    {list?.length === 0 && <p>No verified services yet.</p>}
    {list?.map(s => (<section className="tag" key={s.id}><h2>{s.title}</h2><p>{s.display_name}, {s.area}</p><p>{s.description}</p>
      {s.pictures.map(id => <img key={id} src={`/api/portfolio/${id}`} alt={`Work by ${s.display_name}`} style={{ width: '100%', marginBottom: '.5rem' }} />)}
      <details><summary>Report this provider</summary><form onSubmit={async e => { e.preventDefault(); try { await api('reports', { serviceId: s.id, reason: new FormData(e.currentTarget).get('reason') }); setNote('Report sent.'); } catch (x) { setNote((x as Error).message); } }}><label>What happened?<input name="reason" required /></label><button>Send report</button></form></details>
      <form onSubmit={e => ask(e, s.id)}><label>Message<input name="message" required /></label><button>Send request</button></form></section>))}
  </>);
}
