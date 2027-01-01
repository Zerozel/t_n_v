'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
export default function Insights() {
  const [data, setData] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  useEffect(() => { api('insights').then(setData).catch(e => setNote(e.message)); }, []);
  return (<><h1>Totals</h1><p role="status">{note}</p>{Object.entries(data).map(([k, v]) => <section className="tag" key={k}><p className="price">{v}</p><p>{k}</p></section>)}</>);
}
