import { Body, Controller, Get, Param, Post, Req, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can } from '../../core/src/access.ts';
import { quote } from '../../core/src/fees.ts';
import { DEADLINE_MS } from '../../core/src/instalments.ts';
import { currentFees } from './fees.ts';
@Controller()
export class ResolveController {
  @Get('mine/receipts') async receipts(@Req() req: any) {
    const a = await actor(req);
    return db.$queryRaw`SELECT i.reference,i.amount::text AS kobo,e.received_at AS at,p.name,r.code AS room,b.label AS bed,u.full_name AS student
      FROM payment_intents i JOIN bookings k ON k.id=i.booking_id JOIN users u ON u.id=k.student_id JOIN bedspaces b ON b.id=k.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      LEFT JOIN LATERAL (SELECT received_at FROM provider_events WHERE payload->'data'->>'reference'=i.reference ORDER BY received_at LIMIT 1) e ON true
      WHERE k.student_id=${a.id}::uuid AND i.status IN ('SUCCEEDED','EXCEPTION') ORDER BY e.received_at DESC NULLS LAST LIMIT 50`;
  }
  // Cancelling does not refund by itself: any money paid goes to an admin to decide.
  @Post('bookings/:id/cancel') async cancel(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req);
    const n = await db.$executeRaw`UPDATE bookings SET status='CANCELLED' WHERE id=${id}::uuid AND student_id=${a.id}::uuid AND status IN ('HELD','PAYING')`;
    if (!n) throw new ConflictException('this booking cannot be cancelled');
    return { ok: true };
  }
  // Records a refund already sent. Money that went straight to a landlord is not in held funds.
  @Post('bookings/:id/refunded') async refunded(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'refund.approve') || can(a, 'payout.record')); need(b, 'reference');
    await db.$transaction(async tx => {
      const [k] = await tx.$queryRaw<any[]>`SELECT paid::int AS paid,status,refunded_at,paid_out_at FROM bookings WHERE id=${id}::uuid FOR UPDATE`;
      if (!k || k.refunded_at || k.paid_out_at || !k.paid || !['DISPLACED', 'LAPSED', 'CANCELLED'].includes(k.status)) throw new ConflictException('nothing to refund');
      const [{ held }] = await tx.$queryRaw<any[]>`SELECT coalesce(sum(amount),0)::int AS held FROM payment_intents WHERE booking_id=${id}::uuid AND NOT split AND status IN ('SUCCEEDED','EXCEPTION')`;
      await tx.$executeRaw`UPDATE bookings SET refunded_at=now(), refund_reference=${b.reference} WHERE id=${id}::uuid`;
      if (held > 0) {
        const [t] = await tx.$queryRaw<any[]>`INSERT INTO ledger_transactions (kind) VALUES ('refund') RETURNING id`;
        await tx.$executeRaw`INSERT INTO ledger_entries (txn_id,account_id,amount) SELECT ${t.id}::uuid,id,CASE code WHEN 'held_funds' THEN ${held}::bigint ELSE -${held}::bigint END FROM ledger_accounts WHERE code IN ('held_funds','paystack_clearing')`;
      }
      await tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,'refund.record','booking',${id}::uuid,${b.reference})`;
    });
    return { ok: true };
  }
  // Moves a part-payer who lost their room, after they have agreed to the new one.
  @Post('bookings/:id/move') async move(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'property.verify')); need(b, 'bedspaceId');
    await db.$transaction(async tx => {
      const [k] = await tx.$queryRaw<any[]>`SELECT * FROM bookings WHERE id=${id}::uuid FOR UPDATE`;
      if (!k || !['DISPLACED', 'LAPSED'].includes(k.status) || k.refunded_at) throw new ConflictException('this booking cannot be moved');
      const [bed] = await tx.$queryRaw<any[]>`SELECT b.id FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id WHERE b.id=${b.bedspaceId}::uuid AND r.listed AND p.listed AND r.out_of_service IS NULL FOR UPDATE OF b`;
      const [taken] = await tx.$queryRaw<any[]>`SELECT 1 FROM occupancies WHERE bedspace_id=${b.bedspaceId}::uuid AND status='ACTIVE'
        UNION ALL SELECT 1 FROM bookings WHERE bedspace_id=${b.bedspaceId}::uuid AND status IN ('HELD','CONFIRMED')
        UNION ALL SELECT 1 FROM occupancy_claims WHERE bedspace_id=${b.bedspaceId}::uuid AND recorded_by<>student_id AND status IN ('PENDING_VERIFICATION','LANDLORD_ACKNOWLEDGED','DISPUTED')`;
      const [p] = await tx.$queryRaw<any[]>`SELECT amount FROM price_history WHERE bedspace_id=${b.bedspaceId}::uuid AND effective_from<=current_date ORDER BY effective_from DESC,created_at DESC LIMIT 1`;
      if (!bed || !p) throw new NotFoundException('bed not available');
      if (taken) throw new ConflictException('bed not available');
      const q = quote(Number(p.amount), await currentFees(tx), !!k.agent_id), paid = Number(k.paid);
      if (paid > q.total) throw new BadRequestException('they paid more than this room costs: choose another or refund');
      const done = paid === q.total, deadline = done ? null : new Date(Date.now() + DEADLINE_MS);
      await tx.$executeRaw`UPDATE bookings SET bedspace_id=${bed.id}::uuid, price=${q.total}::bigint, rent=${q.rent}::bigint, service_charge=${q.serviceCharge}::bigint, agent_fee=${q.agentFee}::bigint, agent_earns=${q.agentEarns}::bigint,
        status=${done ? 'CONFIRMED' : 'PAYING'}, pay_deadline=${deadline}, hold_expires_at=coalesce(${deadline},hold_expires_at), moved_at=now() WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'booking.move','booking',${id}::uuid)`;
    });
    return { ok: true };
  }
  @Get('admin/free-beds') async free(@Req() req: any) {
    const a = await actor(req); allow(can(a, 'property.verify'));
    return db.$queryRaw`SELECT b.id,p.name||', room '||r.code||' '||b.label AS label FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE p.listed AND r.listed AND r.out_of_service IS NULL AND NOT EXISTS (SELECT 1 FROM occupancies o WHERE o.bedspace_id=b.id AND o.status='ACTIVE')
      AND NOT EXISTS (SELECT 1 FROM bookings k WHERE k.bedspace_id=b.id AND k.status IN ('HELD','CONFIRMED')) ORDER BY 2 LIMIT 300`;
  }
}
