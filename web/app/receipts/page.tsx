'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
type R = { reference: string; kobo: string; at: string | null; name: string; room: string; bed: string; student: string };
export default function Receipts() {
  const [list, setList] = useState<R[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => { api('mine/receipts').then(setList).catch(e => setNote(e.message)); }, []);
  return (<><h1>Receipts</h1><p role="status">{note}</p>
    {list.map(r => <section className="tag" key={r.reference}><p className="price">₦{(Number(r.kobo) / 100).toLocaleString('en-NG')}</p>
      <p>{r.student}. {r.name}, room {r.room}, bed {r.bed}.</p><p>{r.at ? new Date(r.at).toLocaleString('en-NG') : ''}</p><p>Reference: {r.reference}</p></section>)}
    {list.length > 0 && <button onClick={() => window.print()}>Print or save as PDF</button>}
  </>);
}
