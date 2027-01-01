import { Body, Controller, Get, Param, Post, Req, Res, BadRequestException, NotFoundException, StreamableFile } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { db, actor, allow, need, secret } from './common.ts';
import { can } from '../../core/src/access.ts';
async function admin(req: any) { const a = await actor(req); allow(can(a, 'property.verify')); return a; }
async function progress(id: string) {
  const [p] = await db.$queryRaw<any[]>`SELECT p.id,p.name,p.address,p.area,p.listed,p.verification::text AS verification,p.visited_on::text AS "visitedOn",p.visit_notes AS "visitNotes",u.full_name AS landlord,
    (SELECT count(*)::int FROM rooms WHERE property_id=p.id) AS rooms,
    (SELECT count(*)::int FROM property_media WHERE property_id=p.id) AS photos,
    EXISTS (SELECT 1 FROM property_documents WHERE property_id=p.id AND kind='OWNERSHIP') OR EXISTS (SELECT 1 FROM property_authorizations WHERE property_id=p.id AND approved_by IS NOT NULL) AS ownership,
    EXISTS (SELECT 1 FROM property_documents WHERE property_id=p.id AND kind='UTILITY_BILL') AS bill
    FROM properties p LEFT JOIN users u ON u.id=p.landlord_id WHERE p.id=${id}::uuid`;
  if (!p) throw new NotFoundException();
  const required = [!p.address && 'address', !p.area && 'area', !p.landlord && 'landlord', !p.rooms && 'rooms'].filter(Boolean);
  const checks = [!p.ownership && 'ownership document', !p.bill && 'utility bill', !p.visitedOn && 'staff visit'].filter(Boolean);
  return { ...p, required, checks };
}
const touch = (id: string, who: string, action: string, reason: string | null = null) => db.$transaction([
  db.$executeRaw`UPDATE properties SET updated_at=now() WHERE id=${id}::uuid`,
  db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${who}::uuid,${action},'property',${id}::uuid,${reason})`,
]);
@Controller('admin/onboarding')
export class OnboardingController {
  @Get() async list(@Req() req: any) {
    await admin(req);
    const ids = await db.$queryRaw<any[]>`SELECT id FROM properties WHERE NOT listed ORDER BY updated_at DESC LIMIT 50`;
    return Promise.all(ids.map(x => progress(x.id)));
  }
  @Get(':id') async one(@Req() req: any, @Param('id') id: string) { await admin(req); return progress(id); }
  @Post() async start(@Req() req: any, @Body() b: any) {
    const a = await admin(req); need(b, 'name');
    const [p] = await db.$queryRaw<any[]>`INSERT INTO properties (code,name,address,area) VALUES (${'NX-' + randomUUID().slice(0, 8).toUpperCase()},${b.name},'','') RETURNING id`;
    await touch(p.id, a.id, 'onboarding.start');
    return p;
  }
  // Any subset of fields may be saved; blanks leave the stored value alone.
  @Post(':id') async save(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req);
    await db.$executeRaw`UPDATE properties SET address=coalesce(${b.address || null},address), area=coalesce(${b.area || null},area),
      visited_on=coalesce(${b.visitedOn || null}::date,visited_on), visit_notes=coalesce(${b.visitNotes || null},visit_notes) WHERE id=${id}::uuid AND NOT listed`;
    await touch(id, a.id, 'onboarding.save');
    return progress(id);
  }
  // The landlord can claim the account later with "Forgot password".
  @Post(':id/landlord') async landlord(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req); need(b, 'fullName', 'email');
    await db.$transaction(async tx => {
      await tx.$executeRaw`INSERT INTO users (full_name,email,phone,password_hash) VALUES (${b.fullName},${b.email},${b.phone || null},'!') ON CONFLICT (email) DO NOTHING`;
      const [u] = await tx.$queryRaw<any[]>`SELECT id FROM users WHERE email=${b.email}::citext`;
      await tx.$executeRaw`INSERT INTO user_roles (user_id,role) VALUES (${u.id}::uuid,'LANDLORD') ON CONFLICT DO NOTHING`;
      await tx.$executeRaw`INSERT INTO landlord_profiles (user_id) VALUES (${u.id}::uuid) ON CONFLICT DO NOTHING`;
      await tx.$executeRaw`UPDATE properties SET landlord_id=${u.id}::uuid WHERE id=${id}::uuid AND NOT listed`;
    });
    await touch(id, a.id, 'onboarding.landlord');
    return progress(id);
  }
  // Adds a run of identical rooms at once. Existing room numbers are skipped, so retrying is safe.
  @Post(':id/rooms') async rooms(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req); need(b, 'from', 'roomType', 'beds', 'price');
    const from = Number(b.from), to = Number(b.to || b.from), kobo = Math.round(Number(b.price) * 100);
    const beds = [...new Set(String(b.beds).split(',').map(s => s.trim()).filter(Boolean))];
    if (!Number.isInteger(from) || !Number.isInteger(to) || to < from || to - from >= 100 || !Number.isSafeInteger(kobo) || kobo <= 0 || !beds.length || beds.length > 12) throw new BadRequestException('check room numbers, beds and price');
    await db.$transaction(async tx => {
      for (let n = from; n <= to; n++) {
        const [r] = await tx.$queryRaw<any[]>`INSERT INTO rooms (property_id,code,room_type,is_shared) VALUES (${id}::uuid,${(b.prefix || '') + n},${b.roomType},${beds.length > 1}) ON CONFLICT (property_id,code) DO NOTHING RETURNING id`;
        if (!r) continue;
        for (const label of beds) {
          const [bed] = await tx.$queryRaw<any[]>`INSERT INTO bedspaces (room_id,label) VALUES (${r.id}::uuid,${label}) RETURNING id`;
          await tx.$executeRaw`INSERT INTO price_history (bedspace_id,amount,effective_from,approved_by) VALUES (${bed.id}::uuid,${kobo}::bigint,current_date,${a.id}::uuid)`;
        }
      }
    }, { timeout: 60_000 });
    await touch(id, a.id, 'onboarding.rooms');
    return progress(id);
  }
  @Post(':id/documents') async document(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req); need(b, 'fileId', 'kind');
    const n = b.kind === 'PHOTO'
      ? await db.$executeRaw`INSERT INTO property_media (property_id,file_id) SELECT ${id}::uuid,id FROM files WHERE id=${b.fileId}::uuid AND owner_id=${a.id}::uuid AND mime LIKE 'image/%'`
      : await db.$executeRaw`INSERT INTO property_documents (property_id,file_id,kind) SELECT ${id}::uuid,id,${b.kind} FROM files WHERE id=${b.fileId}::uuid AND owner_id=${a.id}::uuid`;
    if (!n) throw new BadRequestException('photos must be JPEG or PNG');
    await touch(id, a.id, 'onboarding.document');
    return progress(id);
  }
  @Get(':id/tenants') async tenants(@Req() req: any, @Param('id') id: string) {
    await admin(req);
    const beds = await db.$queryRaw`SELECT b.id,r.code||' '||b.label AS label FROM bedspaces b JOIN rooms r ON r.id=b.room_id WHERE r.property_id=${id}::uuid ORDER BY r.code,b.label`;
    const tenants = await db.$queryRaw`SELECT c.id,u.full_name AS name,r.code||' '||b.label AS bed,c.status,c.end_date::text AS "end" FROM occupancy_claims c JOIN users u ON u.id=c.student_id JOIN bedspaces b ON b.id=c.bedspace_id JOIN rooms r ON r.id=b.room_id WHERE r.property_id=${id}::uuid ORDER BY r.code,b.label`;
    return { beds, tenants };
  }
  // Records a student already living there. A different admin must confirm it.
  @Post(':id/tenants') async addTenant(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req); need(b, 'bedspaceId', 'fullName', 'email', 'institution', 'matricNo', 'startDate', 'endDate');
    const rent = b.rent ? Math.round(Number(b.rent) * 100) : null;
    if (rent !== null && (!Number.isSafeInteger(rent) || rent <= 0)) throw new BadRequestException('check the rent');
    await db.$transaction(async tx => {
      const [bed] = await tx.$queryRaw<any[]>`SELECT b.id FROM bedspaces b JOIN rooms r ON r.id=b.room_id WHERE b.id=${b.bedspaceId}::uuid AND r.property_id=${id}::uuid FOR UPDATE OF b`;
      if (!bed) throw new NotFoundException();
      await tx.$executeRaw`INSERT INTO users (full_name,email,password_hash) VALUES (${b.fullName},${b.email},'!') ON CONFLICT (email) DO NOTHING`;
      const [u] = await tx.$queryRaw<any[]>`SELECT id FROM users WHERE email=${b.email}::citext`;
      await tx.$executeRaw`INSERT INTO user_roles (user_id,role) VALUES (${u.id}::uuid,'STUDENT') ON CONFLICT DO NOTHING`;
      await tx.$executeRaw`INSERT INTO student_profiles (user_id,institution,matric_no) VALUES (${u.id}::uuid,${b.institution},${b.matricNo}) ON CONFLICT (user_id) DO NOTHING`;
      const [dup] = await tx.$queryRaw<any[]>`SELECT 1 FROM occupancy_claims WHERE student_id=${u.id}::uuid AND bedspace_id=${bed.id}::uuid AND status<>'REJECTED_WITH_REASON'`;
      if (dup) throw new BadRequestException('this tenant is already recorded for that bed');
      await tx.$executeRaw`INSERT INTO occupancy_claims (student_id,bedspace_id,start_date,end_date,agreed_rent,recorded_by,status)
        VALUES (${u.id}::uuid,${bed.id}::uuid,${b.startDate}::date,${b.endDate}::date,${rent}::bigint,${a.id}::uuid,'PENDING_VERIFICATION')`;
    });
    await touch(id, a.id, 'onboarding.tenant');
    return this.tenants(req, id);
  }
  @Post(':id/publish') async publish(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req), p = await progress(id), reason = String(b?.reason ?? '').trim() || null;
    if (p.required.length) throw new BadRequestException(`still needed: ${p.required.join(', ')}`);
    if (p.checks.length && !reason) throw new BadRequestException(`missing ${p.checks.join(', ')}. Add them, or give a reason to approve without them.`);
    const n = await db.$executeRaw`UPDATE properties SET verification='VERIFIED', listed=true WHERE id=${id}::uuid AND landlord_id<>${a.id}::uuid`;
    if (!n) throw new BadRequestException('you cannot approve your own property');
    await db.$executeRaw`UPDATE rooms SET verification='VERIFIED', listed=true WHERE property_id=${id}::uuid AND verification IN ('DRAFT','PENDING','VERIFIED')`;
    await touch(id, a.id, 'property.verify', reason);
    return progress(id);
  }
}
@Controller('photos')
export class PhotosController {
  // Public, but only for photos of listed properties.
  @Get(':id') async photo(@Param('id') id: string) {
    const [f] = await db.$queryRaw<any[]>`SELECT f.storage_key,f.mime FROM files f JOIN property_media m ON m.file_id=f.id JOIN properties p ON p.id=m.property_id WHERE f.id=${id}::uuid AND p.listed`;
    if (!f) throw new NotFoundException();
    return new StreamableFile(await readFile(join(secret('FILE_DIR'), f.storage_key)), { type: f.mime });
  }
}
