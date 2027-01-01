import { Body, Controller, Get, Param, Post, Req, BadRequestException, NotFoundException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can, type Actor } from '../../core/src/access.ts';
import { transition } from '../../core/src/occupancy.ts';
// Is the caller the landlord or an approved manager of the house this bed is in?
async function runs(a: Actor, bedId: string) {
  const [x] = await db.$queryRaw<any[]>`SELECT 1 FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id WHERE b.id=${bedId}::uuid AND (p.landlord_id=${a.id}::uuid OR EXISTS
    (SELECT 1 FROM property_authorizations m WHERE m.property_id=p.id AND m.user_id=${a.id}::uuid AND m.kind='MANAGER' AND m.approved_by IS NOT NULL AND (m.valid_to IS NULL OR m.valid_to>=current_date)))`;
  return !!x;
}
async function claimFor(a: Actor, id: string) {
  const [c] = await db.$queryRaw<any[]>`SELECT * FROM occupancy_claims WHERE id=${id}::uuid`;
  if (!c) throw new NotFoundException();
  const manages = await runs(a, c.bedspace_id);
  allow(c.student_id === a.id || manages || can(a, 'claim.confirm'));
  return { c, manages };
}
@Controller()
export class ExtrasController {
  @Post('claims/:id/evidence') async addEvidence(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'statement'); await claimFor(a, id);
    if (b.fileId) { const [f] = await db.$queryRaw<any[]>`SELECT 1 FROM files WHERE id=${b.fileId}::uuid AND owner_id=${a.id}::uuid`; if (!f) throw new NotFoundException(); }
    await db.$executeRaw`INSERT INTO evidence (claim_id,file_id,statement,submitted_by) VALUES (${id}::uuid,${b.fileId || null}::uuid,${b.statement},${a.id}::uuid)`;
    return { ok: true };
  }
  // Only admins see everyone's evidence; others see what they sent.
  @Get('claims/:id/evidence') async evidence(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req); await claimFor(a, id);
    return db.$queryRaw`SELECT e.id,e.statement,e.file_id AS file,u.full_name AS "from" FROM evidence e JOIN users u ON u.id=e.submitted_by LEFT JOIN disputes d ON d.id=e.dispute_id
      WHERE (e.claim_id=${id}::uuid OR d.claim_id=${id}::uuid) AND (${can(a, 'claim.confirm')} OR e.submitted_by=${a.id}::uuid)`;
  }
  @Post('claims/:id/acknowledge') async acknowledge(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req), { c, manages } = await claimFor(a, id); allow(manages && c.student_id !== a.id);
    if (c.status !== 'PENDING_VERIFICATION') throw new BadRequestException('nothing to acknowledge');
    transition({ status: c.status, recordedBy: c.recorded_by, studentId: c.student_id }, 'LANDLORD_ACKNOWLEDGED', a);
    await db.$executeRaw`UPDATE occupancy_claims SET status='LANDLORD_ACKNOWLEDGED' WHERE id=${id}::uuid AND status='PENDING_VERIFICATION'`;
    return { ok: true };
  }
  @Get('managed/claims') async managed(@Req() req: any) {
    const a = await actor(req);
    return db.$queryRaw`SELECT c.id,c.status,u.full_name AS student,p.name,r.code AS room FROM occupancy_claims c JOIN users u ON u.id=c.student_id JOIN bedspaces b ON b.id=c.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE p.landlord_id=${a.id}::uuid OR EXISTS (SELECT 1 FROM property_authorizations m WHERE m.property_id=p.id AND m.user_id=${a.id}::uuid AND m.kind='MANAGER' AND m.approved_by IS NOT NULL) LIMIT 100`;
  }
  @Post('inspections') async ask(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'bedspaceId', 'preferredAt');
    const n = await db.$executeRaw`INSERT INTO inspections (student_id,bedspace_id,preferred_at,note) SELECT ${a.id}::uuid,b.id,${b.preferredAt}::timestamptz,${b.note || null}
      FROM bedspaces b JOIN rooms r ON r.id=b.room_id WHERE b.id=${b.bedspaceId}::uuid AND r.listed AND ${b.preferredAt}::timestamptz>now()
      AND (SELECT count(*) FROM inspections WHERE student_id=${a.id}::uuid AND status IN ('REQUESTED','SCHEDULED'))<5`;
    if (!n) throw new BadRequestException('pick a future time; five open visits at most');
    return { ok: true };
  }
  @Get('inspections') async visits(@Req() req: any) {
    const a = await actor(req), all = can(a, 'property.verify');
    return db.$queryRaw`SELECT i.id,i.status,i.preferred_at AS at,i.note,p.name,r.code AS room,u.full_name AS student,(i.student_id<>${a.id}::uuid) AS staff
      FROM inspections i JOIN users u ON u.id=i.student_id JOIN bedspaces b ON b.id=i.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE ${all} OR i.student_id=${a.id}::uuid OR p.landlord_id=${a.id}::uuid OR EXISTS (SELECT 1 FROM property_authorizations m WHERE m.property_id=p.id AND m.user_id=${a.id}::uuid AND m.approved_by IS NOT NULL) ORDER BY i.preferred_at DESC LIMIT 100`;
  }
  @Post('inspections/:id') async update(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req);
    const [i] = await db.$queryRaw<any[]>`SELECT student_id,bedspace_id,status FROM inspections WHERE id=${id}::uuid`;
    if (!i) throw new NotFoundException();
    const staff = can(a, 'property.verify') || await runs(a, i.bedspace_id);
    allow(staff || (i.student_id === a.id && b?.status === 'CANCELLED'));
    if (!['SCHEDULED', 'DONE', 'CANCELLED'].includes(b?.status) || ['DONE', 'CANCELLED'].includes(i.status)) throw new BadRequestException();
    await db.$executeRaw`UPDATE inspections SET status=${b.status} WHERE id=${id}::uuid`;
    return { ok: true };
  }
  @Get('houses/:id/facilities') async facilities(@Param('id') id: string) {
    const [p] = await db.$queryRaw<any[]>`SELECT facilities FROM properties WHERE id=${id}::uuid AND listed`;
    return p?.facilities ?? [];
  }
  @Post('admin/houses/:id/details') async details(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'property.verify'));
    const list = String(b?.facilities ?? '').split(',').map(s => s.trim()).filter(Boolean).slice(0, 20);
    if (list.length) await db.$executeRaw`UPDATE properties SET facilities=${list} WHERE id=${id}::uuid`;
    if (b?.managerEmail) {
      const n = await db.$executeRaw`INSERT INTO property_authorizations (property_id,user_id,kind,approved_by,valid_from) SELECT ${id}::uuid,u.id,'MANAGER',${a.id}::uuid,current_date FROM users u
        JOIN user_roles r ON r.user_id=u.id AND r.role='PROPERTY_MANAGER' WHERE u.email=${b.managerEmail}::citext AND u.id<>${a.id}::uuid`;
      if (!n) throw new BadRequestException('give that person the property manager role first');
    }
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'property.details','property',${id}::uuid)`;
    return { ok: true };
  }
  // Totals only, no personal data, so the student union may see them.
  @Get('insights') async insights(@Req() req: any) {
    const a = await actor(req); allow(can(a, 'property.verify') || a.roles.includes('SUG_REPRESENTATIVE'));
    const [row] = await db.$queryRaw<any[]>`SELECT (SELECT count(*)::int FROM properties WHERE listed) AS "Listed houses", (SELECT count(*)::int FROM bedspaces) AS "Beds",
      (SELECT count(*)::int FROM occupancies WHERE status='ACTIVE') AS "Occupied beds", (SELECT count(*)::int FROM bookings WHERE status IN ('CONFIRMED','ACTIVATED')) AS "Paid bookings",
      (SELECT count(*)::int FROM disputes WHERE status='OPEN') AS "Open disputes", (SELECT count(*)::int FROM reports WHERE resolved_at IS NULL) AS "Open reports",
      (SELECT count(*)::int FROM provider_profiles WHERE status='VERIFIED') AS "Verified providers"`;
    return row;
  }
}
