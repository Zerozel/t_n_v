import { Body, Controller, Get, Param, Post, Req, BadRequestException, NotFoundException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can } from '../../core/src/access.ts';
async function owned(a: any, propertyId?: string) {
  const [p] = propertyId ? await db.$queryRaw<any[]>`SELECT landlord_id FROM properties WHERE id=${propertyId}::uuid` : [];
  allow(!!p && can(a, 'property.edit', { landlordId: p.landlord_id }));
}
@Controller()
export class RegistryController {
  @Post('properties/:id/rooms') async addRoom(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'code', 'roomType', 'beds', 'priceKobo');
    const [p] = await db.$queryRaw<any[]>`SELECT landlord_id FROM properties WHERE id=${id}::uuid`;
    allow(!!p && can(a, 'property.edit', { landlordId: p.landlord_id }));
    if (!Array.isArray(b.beds) || !b.beds.length || !Number.isSafeInteger(b.priceKobo) || b.priceKobo <= 0) throw new BadRequestException();
    return db.$transaction(async tx => {
      const [r] = await tx.$queryRaw<any[]>`INSERT INTO rooms (property_id,code,room_type,is_shared) VALUES (${id}::uuid,${b.code},${b.roomType},${b.beds.length > 1}) RETURNING id`;
      const beds: string[] = [];
      for (const label of b.beds) {
        const [bed] = await tx.$queryRaw<any[]>`INSERT INTO bedspaces (room_id,label) VALUES (${r.id}::uuid,${String(label)}) RETURNING id`;
        await tx.$executeRaw`INSERT INTO price_history (bedspace_id,amount,effective_from,approved_by) VALUES (${bed.id}::uuid,${b.priceKobo}::bigint,current_date,${a.id}::uuid)`;
        beds.push(bed.id);
      }
      return { roomId: r.id, bedspaceIds: beds };
    });
  }
  @Post('properties/:id/authority') async authority(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'fileId');
    const rows = await db.$queryRaw<any[]>`INSERT INTO property_authorizations (property_id,user_id,kind,evidence_file,valid_from)
      SELECT p.id, ${a.id}::uuid, 'OWNER', f.id, current_date FROM properties p JOIN files f ON f.id=${b.fileId}::uuid AND f.owner_id=${a.id}::uuid
      WHERE p.id=${id}::uuid AND p.landlord_id=${a.id}::uuid RETURNING id`;
    if (!rows.length) throw new NotFoundException();
    return rows[0];
  }
  @Post('authorities/:id/approve') async approve(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req); allow(can(a, 'property.verify'));
    return db.$transaction(async tx => {
      const n = await tx.$executeRaw`UPDATE property_authorizations SET approved_by=${a.id}::uuid WHERE id=${id}::uuid AND user_id<>${a.id}::uuid AND approved_by IS NULL`;
      if (!n) throw new NotFoundException();
      await tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'authority.approve','property_authorization',${id}::uuid)`;
      return { ok: true };
    });
  }
  // Changing the address sends the property back for review.
  @Post('properties/:id') async edit(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'name', 'address', 'area');
    await owned(a, id);
    await db.$executeRaw`UPDATE properties SET name=${b.name}, area=${b.area},
      listed=CASE WHEN address=${b.address} THEN listed ELSE false END, verification=CASE WHEN address=${b.address} THEN verification ELSE 'PENDING'::verification END,
      address=${b.address} WHERE id=${id}::uuid`;
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'property.edit','property',${id}::uuid)`;
    return { ok: true };
  }
  @Get('properties/:id/beds') async beds(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req); await owned(a, id);
    return db.$queryRaw`SELECT b.id,r.id AS room_id,r.code AS room,b.label AS bed,r.out_of_service FROM bedspaces b JOIN rooms r ON r.id=b.room_id WHERE r.property_id=${id}::uuid ORDER BY r.code,b.label`;
  }
  // A new price applies to new bookings only. Earlier prices stay on record.
  @Post('beds/:id/price') async price(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req);
    const [x] = await db.$queryRaw<any[]>`SELECT r.property_id FROM bedspaces b JOIN rooms r ON r.id=b.room_id WHERE b.id=${id}::uuid`;
    await owned(a, x?.property_id);
    const kobo = Number(b?.priceKobo);
    if (!Number.isSafeInteger(kobo) || kobo <= 0) throw new BadRequestException();
    await db.$executeRaw`INSERT INTO price_history (bedspace_id,amount,effective_from,approved_by) VALUES (${id}::uuid,${kobo}::bigint,current_date,${a.id}::uuid)`;
    return { ok: true };
  }
  @Post('rooms/:id/availability') async availability(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req);
    const [r] = await db.$queryRaw<any[]>`SELECT property_id FROM rooms WHERE id=${id}::uuid`;
    await owned(a, r?.property_id);
    const state: string | null = b?.state || null;
    if (state && !['MAINTENANCE', 'UNAVAILABLE'].includes(state)) throw new BadRequestException();
    await db.$executeRaw`UPDATE rooms SET out_of_service=${state} WHERE id=${id}::uuid`;
    return { ok: true };
  }
  @Post('student-profile') async profile(@Req() req: any, @Body() b: any) {
    const a = await actor(req); allow(a.roles.includes('STUDENT')); need(b, 'institution', 'matricNo');
    await db.$executeRaw`INSERT INTO student_profiles (user_id,institution,matric_no) VALUES (${a.id}::uuid,${b.institution},${b.matricNo})`;
    return { ok: true };
  }
  // A student claims their own room, or the landlord records a sitting tenant. Never confirms.
  @Post('claims') async claim(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'bedspaceId', 'startDate', 'endDate');
    const [bed] = await db.$queryRaw<any[]>`SELECT p.landlord_id FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id WHERE b.id=${b.bedspaceId}::uuid`;
    if (!bed) throw new NotFoundException();
    const self = a.roles.includes('STUDENT') && !b.studentId;
    allow(self || (!!b.studentId && can(a, 'property.edit', { landlordId: bed.landlord_id })));
    const [c] = await db.$queryRaw<any[]>`INSERT INTO occupancy_claims (student_id,bedspace_id,start_date,end_date,recorded_by,status)
      VALUES (${self ? a.id : b.studentId}::uuid,${b.bedspaceId}::uuid,${b.startDate}::date,${b.endDate}::date,${a.id}::uuid,'PENDING_VERIFICATION') RETURNING id,status`;
    return c;
  }
}
