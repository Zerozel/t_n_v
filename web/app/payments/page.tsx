'use client';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
type Data = { bookings: { id: string; status: string; price: string; paid: string; deadline: string | null }[]; tenancies: { id: string; end: string }[] };
const naira = (k: string | number) => `₦${(Number(k) / 100).toLocaleString('en-NG')}`;
export default function Payments() {
  const [data, setData] = useState<Data | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => { api('mine/payments').then(setData).catch(e => setNote(e.message)); }, []);
  async function go(path: string, body: object) {
    try { location.assign((await api(path, body, 'POST')).checkoutUrl); } catch (e) { setNote((e as Error).message); }
  }
  return (<><h1>Your payments</h1><a href="/rewards" className="tag"><strong>Earn Rewards: Help Us Discover More Lodges!</strong></a><p role="status">{note}</p>
    {data?.tenancies.map(t => <section className="tag" key={t.id}><h2>Your room</h2><p>Rent ends {t.end}.</p><button onClick={() => go(`occupancies/${t.id}/renew`, {})}>Renew for one year</button></section>)}
    {data?.bookings.length === 0 && <p>No payments yet. Choose a room to get started.</p>}
    {data?.bookings.map(b => (<section className="tag" key={b.id}>
      <p className="price">{naira(b.paid)} of {naira(b.price)}</p><p>{b.status.toLowerCase()}{b.deadline && b.status === 'PAYING' ? `. Finish by ${new Date(b.deadline).toLocaleDateString('en-NG')}` : ''}</p>
      {b.status === 'PAYING' && <form onSubmit={e => { e.preventDefault(); go(`bookings/${b.id}/pay`, { amountKobo: Math.round(Number(new FormData(e.currentTarget).get('amount')) * 100) }); }}>
        <label>Amount (₦)<input name="amount" type="number" step="0.01" max={(Number(b.price) - Number(b.paid)) / 100} required /></label><button>Pay</button></form>}
      {(b.status === 'PAYING' || b.status === 'HELD') && <button onClick={async () => { try { await api(`bookings/${b.id}/cancel`, {}, 'POST'); setData(await api('mine/payments')); setNote('Cancelled. An admin will decide on any money paid.'); } catch (e) { setNote((e as Error).message); } }}>Cancel booking</button>}
    </section>))}
    <p><a href="/receipts">View receipts</a></p>
  </>);
}
