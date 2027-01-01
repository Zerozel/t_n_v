import { Body, Controller, Get, Param, Post, Req, BadRequestException, Headers, ConflictException, UnauthorizedException, BadGatewayException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { db, actor, allow, need, secret } from './common.ts';
import { validSignature, settle, HOLD_MS } from '../../core/src/payments.ts';
import { can } from '../../core/src/access.ts';
import { shouldSplit } from '../../core/src/split.ts';
import { findAgent } from './agents.ts';
import { quote } from '../../core/src/fees.ts';
import { currentFees } from './fees.ts';
import { applyInstalment } from '../../core/src/instalments.ts';
export async function paystack(path: string, body?: object) {
  const res = await fetch(`https://api.paystack.co${path}`, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${secret('PAYSTACK_SECRET_KEY')}`, 'Content-Type': 'application/json' } });
  const json: any = await res.json();
  if (!res.ok || !json.status) throw new BadGatewayException('payment provider error');
  return json.data;
}
// Shared by the webhook and the reconciliation job. Safe to call repeatedly.
export async function recordPayment(ref: string, payload: unknown) {
  const v = await paystack(`/transaction/verify/${encodeURIComponent(ref)}`);
  if (v.status !== 'success' || v.currency !== 'NGN') return;
  await db.$transaction(async tx => {
    const [bk] = await tx.$queryRaw<any[]>`SELECT k.bedspace_id FROM payment_intents i JOIN bookings k ON k.id=i.booking_id WHERE i.reference=${ref}`;
    if (!bk) return;
    // Lock the bed first so two payments for it are handled one at a time.
    await tx.$queryRaw`SELECT id FROM bedspaces WHERE id=${bk.bedspace_id}::uuid FOR UPDATE`;
    const [i] = await tx.$queryRaw<any[]>`SELECT i.id,i.amount,i.split,i.status AS intent,k.* FROM payment_intents i JOIN bookings k ON k.id=i.booking_id WHERE i.reference=${ref} FOR UPDATE`;
    if (i.intent !== 'PENDING') return;
    await tx.$executeRaw`INSERT INTO provider_events (provider,event_id,payload) VALUES ('paystack',${String(v.id)},${JSON.stringify(payload)}::jsonb) ON CONFLICT DO NOTHING`;
    const bookingId = (await tx.$queryRaw<any[]>`SELECT booking_id FROM payment_intents WHERE id=${i.id}::uuid`)[0].booking_id;
    const renewal = !!i.occupancy_id;
    const [taken] = await tx.$queryRaw<any[]>`SELECT 1 FROM bookings WHERE bedspace_id=${bk.bedspace_id}::uuid AND status='CONFIRMED' AND id<>${bookingId}::uuid
      UNION ALL SELECT 1 FROM occupancies WHERE bedspace_id=${bk.bedspace_id}::uuid AND status='ACTIVE' AND id IS DISTINCT FROM ${i.occupancy_id}::uuid`;
    const paidAt = Date.parse(v.paid_at), amount: number = v.amount;
    let status: string, flagged: boolean, deadline: Date | null = i.pay_deadline;
    if (i.status === 'HELD' || i.status === 'EXPIRED') {
      const r = settle({ amount: Number(i.amount), currency: 'NGN', status: 'PENDING' }, { status: taken ? 'EXCEPTION' : i.status, expiresAt: i.hold_expires_at.getTime() },
        { ok: true, amount, currency: 'NGN', paidAt });
      status = r.hold.status; flagged = r.intent.status === 'EXCEPTION';
    } else {
      const r = applyInstalment({ status: i.status, price: Number(i.price), paid: Number(i.paid), deadline: i.pay_deadline?.getTime() ?? null }, amount, paidAt, !!taken);
      status = r.status; flagged = r.flagged || amount !== Number(i.amount); deadline = r.deadline ? new Date(r.deadline) : null;
    }
    await tx.$executeRaw`UPDATE payment_intents SET status=${flagged ? 'EXCEPTION' : 'SUCCEEDED'} WHERE id=${i.id}::uuid`;
    await tx.$executeRaw`UPDATE bookings SET status=${status}, paid=paid+${amount}::bigint, pay_deadline=${deadline}, hold_expires_at=coalesce(${deadline},hold_expires_at) WHERE id=${bookingId}::uuid`;
    if (status === 'CONFIRMED') {
      // A completed payment takes the room from anyone still paying in parts.
      await tx.$executeRaw`UPDATE bookings SET status='DISPLACED' WHERE bedspace_id=${bk.bedspace_id}::uuid AND status='PAYING' AND id<>${bookingId}::uuid`;
      if (renewal) await renew(tx, i.occupancy_id, bookingId, Number(i.rent));
    }
    // Money received is always recorded, including flagged payments.
    const fees = i.split ? Number(i.service_charge) + Number(i.agent_fee) : 0;
    const lines: [string, number][] = i.split
      ? [['paystack_clearing', amount], ['landlord_settled', -(amount - fees)], ['fee_income', -fees]]
      : [['paystack_clearing', amount], ['held_funds', -amount]];
    const [t] = await tx.$queryRaw<any[]>`INSERT INTO ledger_transactions (intent_id,kind) VALUES (${i.id}::uuid,'receipt') RETURNING id`;
    for (const [code, value] of lines.filter(l => l[1] !== 0)) {
      await tx.$executeRaw`INSERT INTO ledger_accounts (code) VALUES (${code}) ON CONFLICT DO NOTHING`;
      await tx.$executeRaw`INSERT INTO ledger_entries (txn_id,account_id,amount) SELECT ${t.id}::uuid, id, ${value}::bigint FROM ledger_accounts WHERE code=${code}`;
    }
  });
}
// Renewals run for one year from the current end date.
async function renew(tx: any, occupancyId: string, bookingId: string, rent: number) {
  const [o] = await tx.$queryRaw`SELECT end_date::text AS e, (end_date+interval '1 year')::date::text AS n FROM occupancies WHERE id=${occupancyId}::uuid FOR UPDATE`;
  const [prev] = await tx.$queryRaw`SELECT id FROM tenancy_periods WHERE occupancy_id=${occupancyId}::uuid ORDER BY end_date DESC LIMIT 1`;
  await tx.$executeRaw`INSERT INTO tenancy_periods (occupancy_id,previous_id,start_date,end_date,rent) VALUES (${occupancyId}::uuid,${prev?.id ?? null}::uuid,${o.e}::date,${o.n}::date,${rent}::bigint)`;
  await tx.$executeRaw`UPDATE occupancies SET end_date=${o.n}::date WHERE id=${occupancyId}::uuid`;
  await tx.$executeRaw`UPDATE bookings SET status='ACTIVATED' WHERE id=${bookingId}::uuid`;
}
async function checkout(userId: string, reference: string, amount: number) {
  const [u] = await db.$queryRaw<any[]>`SELECT email::text AS email FROM users WHERE id=${userId}::uuid`;
  // Only a single full payment is split. Instalments are held until complete.
  const [k] = await db.$queryRaw<any[]>`SELECT k.status,k.price::int AS price,(k.service_charge+k.agent_fee)::int AS fees,l.paystack_subaccount AS sub FROM payment_intents i JOIN bookings k ON k.id=i.booking_id
    JOIN bedspaces b ON b.id=k.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id JOIN landlord_profiles l ON l.user_id=p.landlord_id WHERE i.reference=${reference}`;
  const split = !!k && shouldSplit(k.status, amount, k.price, k.sub);
  if (split) await db.$executeRaw`UPDATE payment_intents SET split=true WHERE reference=${reference}`;
  const data = await paystack('/transaction/initialize', { email: u.email, amount, reference,
    ...(split ? { subaccount: k.sub, bearer: 'account', ...(k.fees > 0 ? { transaction_charge: k.fees } : {}) } : {}) });
  return { reference, checkoutUrl: data.authorization_url };
}
const MIN_KOBO = 10_000;
async function newBooking(studentId: string, bedId: string, first: number | null, occupancyId: string | null, agentCode = '') {
  const reference = randomUUID();
  const amount = await db.$transaction(async tx => {
    const [bed] = await tx.$queryRaw<any[]>`SELECT b.id FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE b.id=${bedId}::uuid AND (${occupancyId}::uuid IS NOT NULL OR (r.listed AND p.listed AND r.out_of_service IS NULL)) FOR UPDATE OF b`;
    await tx.$executeRaw`UPDATE bookings SET status='EXPIRED' WHERE status='HELD' AND hold_expires_at<=now()`;
    const [taken] = await tx.$queryRaw<any[]>`SELECT 1 FROM occupancies WHERE bedspace_id=${bedId}::uuid AND status='ACTIVE' AND id IS DISTINCT FROM ${occupancyId}::uuid
      UNION ALL SELECT 1 FROM bookings WHERE bedspace_id=${bedId}::uuid AND status IN ('HELD','CONFIRMED')
      UNION ALL SELECT 1 FROM occupancy_claims c WHERE c.bedspace_id=${bedId}::uuid AND c.recorded_by<>c.student_id AND c.status IN ('PENDING_VERIFICATION','LANDLORD_ACKNOWLEDGED','DISPUTED')`;
    const [p] = await tx.$queryRaw<any[]>`SELECT amount FROM price_history WHERE bedspace_id=${bedId}::uuid AND effective_from<=current_date ORDER BY effective_from DESC, created_at DESC LIMIT 1`;
    if (!bed || taken || !p) throw new ConflictException('not available');
    // The student names the agent. A wrong ID is an error, never silently dropped. Renewals carry no agent fee.
    const found = !occupancyId && agentCode.trim() ? await findAgent(tx, agentCode) : undefined;
    if (!occupancyId && agentCode.trim() && (!found || found.id === studentId)) throw new BadRequestException('that agent ID is not valid');
    const agent: string | null = found?.id ?? null;
    const q = quote(Number(p.amount), await currentFees(tx), !!agent);
    if (first !== null && (!Number.isSafeInteger(first) || first < MIN_KOBO || first >= q.total)) throw new BadRequestException('enter an amount below the total, at least ₦100');
    const due = first ?? q.total;
    const [k] = await tx.$queryRaw<any[]>`INSERT INTO bookings (student_id,bedspace_id,price,rent,service_charge,agent_fee,agent_id,agent_earns,status,occupancy_id,hold_expires_at)
      VALUES (${studentId}::uuid,${bedId}::uuid,${q.total}::bigint,${q.rent}::bigint,${q.serviceCharge}::bigint,${q.agentFee}::bigint,${agent}::uuid,${q.agentEarns}::bigint,${first === null ? 'HELD' : 'PAYING'},${occupancyId}::uuid,${new Date(Date.now() + HOLD_MS)}) RETURNING id`;
    await tx.$executeRaw`INSERT INTO payment_intents (booking_id,amount,reference,idempotency_key) VALUES (${k.id}::uuid,${due}::bigint,${reference},${reference})`;
    return due;
  });
  return checkout(studentId, reference, amount);
}
@Controller()
export class PaymentsController {
  @Post('bookings') async book(@Req() req: any, @Body() b: any) {
    const a = await actor(req); allow(a.roles.includes('STUDENT')); need(b, 'bedspaceId');
    return newBooking(a.id, b.bedspaceId, b.firstAmountKobo ?? null, null, String(b.agentId ?? ''));
  }
  @Post('bookings/:id/pay') async pay(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'amountKobo');
    const reference = randomUUID(), amount = b.amountKobo;
    const [k] = await db.$queryRaw<any[]>`SELECT price-paid AS due FROM bookings WHERE id=${id}::uuid AND student_id=${a.id}::uuid AND status='PAYING' AND coalesce(pay_deadline,hold_expires_at)>now()`;
    if (!k || !Number.isSafeInteger(amount) || amount > Number(k.due) || amount < Math.min(MIN_KOBO, Number(k.due))) throw new BadRequestException('payment not accepted');
    await db.$executeRaw`INSERT INTO payment_intents (booking_id,amount,reference,idempotency_key) VALUES (${id}::uuid,${amount}::bigint,${reference},${reference})`;
    return checkout(a.id, reference, amount);
  }
  @Post('occupancies/:id/renew') async renewal(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req);
    const [o] = await db.$queryRaw<any[]>`SELECT bedspace_id FROM occupancies WHERE id=${id}::uuid AND student_id=${a.id}::uuid AND status='ACTIVE' AND NOT disputed`;
    if (!o) throw new ConflictException('no tenancy to renew');
    return newBooking(a.id, o.bedspace_id, null, id);
  }
  @Get('banks') async banks(@Req() req: any) {
    await actor(req);
    return (await paystack('/bank?country=nigeria&perPage=100')).map((b: any) => ({ code: b.code, name: b.name }));
  }
  // The account number goes to Paystack and is not stored. Set once; a change needs support.
  @Post('mine/payout-account') async payout(@Req() req: any, @Body() b: any) {
    const a = await actor(req); allow(a.roles.includes('LANDLORD')); need(b, 'bankCode', 'accountNumber', 'businessName');
    const [l] = await db.$queryRaw<any[]>`SELECT paystack_subaccount AS sub FROM landlord_profiles WHERE user_id=${a.id}::uuid`;
    if (!l || l.sub) throw new ConflictException(l ? 'already set, contact support to change it' : 'add a property first');
    const s = await paystack('/subaccount', { business_name: b.businessName, settlement_bank: b.bankCode, account_number: b.accountNumber, percentage_charge: 0 });
    await db.$executeRaw`UPDATE landlord_profiles SET paystack_subaccount=${s.subaccount_code} WHERE user_id=${a.id}::uuid AND paystack_subaccount IS NULL`;
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'payout_account.set','user',${a.id}::uuid)`;
    return { ok: true, accountName: s.account_name ?? null };
  }
  // Records a transfer made outside the app for money Nexa Verse held.
  @Post('bookings/:id/paid-out') async paidOut(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'payout.record')); need(b, 'reference');
    const n = await db.$executeRaw`UPDATE bookings SET paid_out_at=now(), payout_reference=${b.reference} WHERE id=${id}::uuid AND paid_out_at IS NULL AND status IN ('CONFIRMED','ACTIVATED')`;
    if (!n) throw new ConflictException('nothing to record');
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,'payout.record','booking',${id}::uuid,${b.reference})`;
    return { ok: true };
  }
  @Post('bookings/:id/agent-paid') async agentPaid(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'payout.record')); need(b, 'reference');
    const n = await db.$executeRaw`UPDATE bookings SET agent_paid_at=now(), agent_paid_reference=${b.reference} WHERE id=${id}::uuid AND agent_paid_at IS NULL AND agent_earns>0 AND status IN ('CONFIRMED','ACTIVATED')`;
    if (!n) throw new ConflictException('nothing to record');
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,'agent.paid','booking',${id}::uuid,${b.reference})`;
    return { ok: true };
  }
  @Get('mine/earnings') async earnings(@Req() req: any) {
    const a = await actor(req); allow(a.roles.includes('AGENT'));
    return db.$queryRaw`SELECT p.name,k.agent_earns::text AS kobo,k.status,k.agent_paid_at AS "paidAt" FROM bookings k JOIN bedspaces b ON b.id=k.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE k.agent_id=${a.id}::uuid AND k.status IN ('CONFIRMED','ACTIVATED') ORDER BY k.hold_expires_at DESC LIMIT 100`;
  }
  @Get('mine/payments') async mine(@Req() req: any) {
    const a = await actor(req);
    const bookings = await db.$queryRaw`SELECT id,status,price::text AS price,paid::text AS paid,pay_deadline AS deadline FROM bookings WHERE student_id=${a.id}::uuid ORDER BY hold_expires_at DESC LIMIT 30`;
    const tenancies = await db.$queryRaw`SELECT id,end_date::text AS "end" FROM occupancies WHERE student_id=${a.id}::uuid AND status='ACTIVE'`;
    return { bookings, tenancies };
  }
  @Post('webhooks/paystack') async webhook(@Req() req: any, @Headers('x-paystack-signature') sig = '') {
    if (!req.rawBody || !validSignature(req.rawBody, sig, secret('PAYSTACK_SECRET_KEY'))) throw new UnauthorizedException();
    if (req.body.event !== 'charge.success') return { ok: true };
    const ref = String(req.body.data.reference);
    await recordPayment(ref, req.body);
    return { ok: true };
  }
}
