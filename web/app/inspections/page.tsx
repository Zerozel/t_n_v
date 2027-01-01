'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
type V = { id: string; status: string; at: string; note: string | null; name: string; room: string; student: string; staff: boolean };
export default function Visits() {
  const [list, setList] = useState<V[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(() => api('inspections').then(setList).catch(e => setNote(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const set = (id: string, status: string) => api(`inspections/${id}`, { status }).then(load).catch(e => setNote(e.message));
  return (<><h1>Room visits</h1><p role="status">{note}</p>
    {list.length === 0 && <p>No visits yet. Ask for one from a room page.</p>}
    {list.map(v => <section className="tag" key={v.id}><h2>{v.name}, room {v.room}</h2><p>{v.student}, {new Date(v.at).toLocaleString('en-NG')}. {v.status.toLowerCase()}.</p><p>{v.note}</p>
      {!['DONE', 'CANCELLED'].includes(v.status) && <>{v.staff && <><button onClick={() => set(v.id, 'SCHEDULED')}>Confirm time</button><button onClick={() => set(v.id, 'DONE')}>Mark as done</button></>}<button onClick={() => set(v.id, 'CANCELLED')}>Cancel visit</button></>}</section>)}
  </>);
}
