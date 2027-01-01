import { Body, Controller, Param, Post, Req, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can } from '../../core/src/access.ts';
import { transition } from '../../core/src/occupancy.ts';
const audit = (tx: any, who: string, action: string, entity: string, id: string, reason: string | null = null) =>
  tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${who}::uuid,${action},${entity},${id}::uuid,${reason})`;
@Controller()
export class CasesController {
  // Paid booking -> occupancy and first tenancy period.
  @Post('bookings/:id/activate') async activate(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'claim.confirm')); need(b, 'startDate', 'endDate');
    return db.$transaction(async tx => {
      const [k] = await tx.$queryRaw<any[]>`SELECT * FROM bookings WHERE id=${id}::uuid FOR UPDATE`;
      if (!k || k.status !== 'CONFIRMED') throw new ConflictException('booking is not paid and confirmed');
      const [o] = await tx.$queryRaw<any[]>`INSERT INTO occupancies (student_id,bedspace_id,start_date,end_date) VALUES (${k.student_id}::uuid,${k.bedspace_id}::uuid,${b.startDate}::date,${b.endDate}::date) RETURNING id`;
      await tx.$executeRaw`INSERT INTO tenancy_periods (occupancy_id,start_date,end_date,rent) VALUES (${o.id}::uuid,${b.startDate}::date,${b.endDate}::date,${k.rent})`;
      await tx.$executeRaw`UPDATE bookings SET status='ACTIVATED' WHERE id=${id}::uuid`;
      await audit(tx, a.id, 'booking.activate', 'occupancy', o.id);
      return { occupancyId: o.id };
    });
  }
  @Post('occupancies/:id/exit') async exit(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'claim.confirm')); need(b, 'exitDate', 'reason');
    return db.$transaction(async tx => {
      const n = await tx.$executeRaw`UPDATE occupancies SET status='TERMINATED', end_date=${b.exitDate}::date WHERE id=${id}::uuid AND status='ACTIVE'`;
      if (!n) throw new NotFoundException();
      await audit(tx, a.id, 'occupancy.exit', 'occupancy', id, b.reason);
      return { ok: true };
    });
  }
  // The claim's student or the property's landlord may dispute.
  @Post('claims/:id/disputes') async open(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'statement');
    return db.$transaction(async tx => {
      const [c] = await tx.$queryRaw<any[]>`SELECT c.*, p.landlord_id FROM occupancy_claims c JOIN bedspaces bs ON bs.id=c.bedspace_id JOIN rooms r ON r.id=bs.room_id JOIN properties p ON p.id=r.property_id WHERE c.id=${id}::uuid FOR UPDATE OF c`;
      if (!c) throw new NotFoundException();
      allow(can(a, 'tenancy.read', { studentId: c.student_id, landlordId: c.landlord_id }));
      if (c.status !== 'DISPUTED') {
        transition({ status: c.status, recordedBy: c.recorded_by, studentId: c.student_id }, 'DISPUTED', a);
        await tx.$executeRaw`UPDATE occupancy_claims SET status='DISPUTED' WHERE id=${id}::uuid`;
        await tx.$executeRaw`UPDATE occupancies SET disputed=true WHERE claim_id=${id}::uuid`;
      }
      const [d] = await tx.$queryRaw<any[]>`INSERT INTO disputes (claim_id,opened_by) VALUES (${id}::uuid,${a.id}::uuid) RETURNING id`;
      await tx.$executeRaw`INSERT INTO evidence (dispute_id,statement,submitted_by) VALUES (${d.id}::uuid,${b.statement},${a.id}::uuid)`;
      return { disputeId: d.id };
    });
  }
  @Post('disputes/:id/resolve') async resolve(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'dispute.resolve')); need(b, 'outcome', 'reason');
    if (!['CONFIRMED', 'REJECTED_WITH_REASON'].includes(b.outcome)) throw new BadRequestException();
    return db.$transaction(async tx => {
      const [d] = await tx.$queryRaw<any[]>`SELECT d.opened_by,d.status,c.id AS claim,c.recorded_by,c.student_id,c.status AS claim_status FROM disputes d JOIN occupancy_claims c ON c.id=d.claim_id WHERE d.id=${id}::uuid FOR UPDATE`;
      if (!d || d.status !== 'OPEN') throw new ConflictException();
      allow(d.opened_by !== a.id);
      transition({ status: d.claim_status, recordedBy: d.recorded_by, studentId: d.student_id }, b.outcome, a, b.reason);
      // Two different admins must choose the same outcome.
      await tx.$executeRaw`INSERT INTO dispute_votes (dispute_id,admin_id,outcome,reason) VALUES (${id}::uuid,${a.id}::uuid,${b.outcome},${b.reason})
        ON CONFLICT (dispute_id,admin_id) DO UPDATE SET outcome=EXCLUDED.outcome, reason=EXCLUDED.reason`;
      await audit(tx, a.id, 'dispute.vote', 'dispute', id, `${b.outcome}: ${b.reason}`);
      const [{ n }] = await tx.$queryRaw<any[]>`SELECT count(*)::int AS n FROM dispute_votes WHERE dispute_id=${id}::uuid AND outcome=${b.outcome}`;
      if (n < 2) return { ok: true, waiting: 'second admin' };
      const [occ] = await tx.$queryRaw<any[]>`SELECT id FROM occupancies WHERE claim_id=${d.claim}::uuid AND status='ACTIVE'`;
      // An already-allocated tenancy must be ended through the exit step, not silently by a rejection.
      if (occ && b.outcome !== 'CONFIRMED') throw new ConflictException('record the exit first');
      // An unallocated claim stays DISPUTED here; confirm it via claims/:id/confirm, which allocates.
      if (occ || b.outcome !== 'CONFIRMED') await tx.$executeRaw`UPDATE occupancy_claims SET status=${b.outcome}, decision_reason=${b.reason} WHERE id=${d.claim}::uuid`;
      await tx.$executeRaw`UPDATE occupancies SET disputed=false WHERE claim_id=${d.claim}::uuid`;
      await tx.$executeRaw`UPDATE disputes SET status='RESOLVED', resolution=${b.reason}, resolved_by=${a.id}::uuid WHERE id=${id}::uuid`;
      await audit(tx, a.id, 'dispute.resolve', 'dispute', id, b.reason);
      return { ok: true };
    });
  }
}
