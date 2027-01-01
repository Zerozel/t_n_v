import { Body, Controller, Get, Param, Query, Post, Req, ConflictException, NotFoundException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can } from '../../core/src/access.ts';
import { transition } from '../../core/src/occupancy.ts';
import { findAgent } from './agents.ts';
import { quote } from '../../core/src/fees.ts';
import { currentFees } from './fees.ts';
@Controller()
export class AccommodationController {
  @Get('listings/:id') async listing(@Param('id') id: string, @Query('agent') code = '') {
    const [r] = await db.$queryRaw<any[]>`SELECT b.id AS bedspace_id,b.label AS bed,r.code AS room,r.room_type,r.is_shared,p.id AS property,p.name,p.area,
      (SELECT amount::int FROM price_history WHERE bedspace_id=b.id AND effective_from<=current_date ORDER BY effective_from DESC,created_at DESC LIMIT 1) AS rent
      FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id WHERE b.id=${id}::uuid AND p.listed AND r.listed AND r.out_of_service IS NULL AND NOT EXISTS (SELECT 1 FROM occupancy_claims c WHERE c.bedspace_id=b.id AND c.recorded_by<>c.student_id AND c.status IN ('PENDING_VERIFICATION','LANDLORD_ACKNOWLEDGED','DISPUTED'))`;
    if (!r?.rent) throw new NotFoundException();
    const photos = await db.$queryRaw<any[]>`SELECT file_id FROM property_media WHERE property_id=${r.property}::uuid LIMIT 12`;
    const agent = code ? await findAgent(db, code) : undefined;
    return { ...r, photos: photos.map(x => x.file_id), agentName: agent?.name ?? null, quote: quote(r.rent, await currentFees(db), !!agent) };
  }
  @Get('listings') async listings(@Query('area') area = '', @Query('max') max = '') {
    const maxKobo = Number(max) > 0 ? Math.round(Number(max) * 100) : null;
    const fees = await currentFees(db);
    const rows = await db.$queryRaw<any[]>`SELECT b.id AS bedspace_id, p.name, p.area, r.room_type, pr.amount::text AS price_kobo, (SELECT file_id FROM property_media WHERE property_id=p.id LIMIT 1) AS photo
      FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      JOIN LATERAL (SELECT amount FROM price_history WHERE bedspace_id=b.id AND effective_from<=current_date ORDER BY effective_from DESC, created_at DESC LIMIT 1) pr ON true
      WHERE p.area ILIKE ${'%' + area + '%'} AND (${maxKobo}::bigint IS NULL OR pr.amount<=${maxKobo}::bigint) AND p.listed AND r.listed AND r.out_of_service IS NULL
      AND NOT EXISTS (SELECT 1 FROM occupancy_claims c WHERE c.bedspace_id=b.id AND c.recorded_by<>c.student_id AND c.status IN ('PENDING_VERIFICATION','LANDLORD_ACKNOWLEDGED','DISPUTED'))
      AND NOT EXISTS (SELECT 1 FROM occupancies o WHERE o.bedspace_id=b.id AND o.status='ACTIVE')
      AND NOT EXISTS (SELECT 1 FROM bookings k WHERE k.bedspace_id=b.id AND (k.status='CONFIRMED' OR (k.status='HELD' AND k.hold_expires_at>now()))) LIMIT 50`;
    return rows.map(r => ({ ...r, total_kobo: String(quote(Number(r.price_kobo), fees, false).total) }));
  }
  @Post('properties') async create(@Req() req: any, @Body() b: any) {
    const a = await actor(req); allow(a.roles.includes('LANDLORD')); need(b, 'code', 'name', 'address', 'area');
    await db.$executeRaw`INSERT INTO landlord_profiles (user_id) VALUES (${a.id}::uuid) ON CONFLICT DO NOTHING`;
    const [p] = await db.$queryRaw<any[]>`INSERT INTO properties (code,name,address,area,landlord_id) VALUES (${b.code},${b.name},${b.address},${b.area},${a.id}::uuid) RETURNING id,verification::text`;
    return p; // Draft until independently verified
  }
  @Post('claims/:id/confirm') async confirm(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req); allow(can(a, 'claim.confirm'));
    return db.$transaction(async tx => {
      const [c] = await tx.$queryRaw<any[]>`SELECT *, start_date::text AS s, end_date::text AS e FROM occupancy_claims WHERE id=${id}::uuid FOR UPDATE`;
      if (!c) throw new NotFoundException();
      if (!c.e) throw new ConflictException('end date required');
      transition({ status: c.status, recordedBy: c.recorded_by, studentId: c.student_id }, 'CONFIRMED', a);
      await tx.$queryRaw`SELECT id FROM bedspaces WHERE id=${c.bedspace_id}::uuid FOR UPDATE`;
      const [paid] = await tx.$queryRaw<any[]>`SELECT 1 FROM bookings WHERE bedspace_id=${c.bedspace_id}::uuid AND status IN ('HELD','CONFIRMED')`;
      if (paid) throw new ConflictException('bedspace has a live booking: open a dispute');
      await tx.$executeRaw`INSERT INTO occupancies (student_id,bedspace_id,claim_id,start_date,end_date) VALUES (${c.student_id}::uuid,${c.bedspace_id}::uuid,${c.id}::uuid,${c.s}::date,${c.e}::date)`;
      if (c.agreed_rent) await tx.$executeRaw`INSERT INTO tenancy_periods (occupancy_id,start_date,end_date,rent) SELECT id,start_date,end_date,${c.agreed_rent}::bigint FROM occupancies WHERE claim_id=${c.id}::uuid`;
      await tx.$executeRaw`UPDATE occupancy_claims SET status='CONFIRMED' WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'claim.confirm','occupancy_claim',${id}::uuid)`;
      return { ok: true };
    });
  }
}
