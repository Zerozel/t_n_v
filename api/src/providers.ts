import { Body, Controller, Param, Post, Req, BadRequestException, NotFoundException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can } from '../../core/src/access.ts';
@Controller('providers')
export class ProvidersController {
  @Post() async create(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'displayName', 'area');
    return db.$transaction(async tx => {
      const [p] = await tx.$queryRaw<any[]>`INSERT INTO provider_profiles (user_id,display_name,about,area) VALUES (${a.id}::uuid,${b.displayName},${b.about ?? null},${b.area}) RETURNING id,status`;
      await tx.$executeRaw`INSERT INTO user_roles (user_id,role) VALUES (${a.id}::uuid,'SERVICE_PROVIDER') ON CONFLICT DO NOTHING`;
      return p;
    });
  }
  @Post('categories') async category(@Req() req: any, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'provider.verify')); need(b, 'name');
    const [c] = await db.$queryRaw<any[]>`INSERT INTO service_categories (name) VALUES (${b.name}) RETURNING id`;
    return c;
  }
  @Post('me/services') async addService(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'categoryId', 'title');
    const rows = await db.$queryRaw<any[]>`INSERT INTO services (provider_id,category_id,title,description)
      SELECT id, ${b.categoryId}::uuid, ${b.title}, ${b.description ?? null} FROM provider_profiles WHERE user_id=${a.id}::uuid RETURNING id`;
    if (!rows.length) throw new NotFoundException();
    return rows[0];
  }
  @Post('me/documents') async document(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'fileId', 'kind');
    if (!['GOVERNMENT_ID', 'STUDENT_ID', 'WORK_SAMPLE'].includes(b.kind)) throw new BadRequestException();
    const n = await db.$executeRaw`INSERT INTO provider_documents (provider_id,file_id,kind)
      SELECT p.id,f.id,${b.kind} FROM provider_profiles p JOIN files f ON f.id=${b.fileId}::uuid AND f.owner_id=p.user_id WHERE p.user_id=${a.id}::uuid`;
    if (!n) throw new NotFoundException();
    return { ok: true };
  }
  @Post('me/submit') async submit(@Req() req: any) {
    const a = await actor(req);
    const docs = await db.$queryRaw<any[]>`SELECT d.kind FROM provider_documents d JOIN provider_profiles p ON p.id=d.provider_id WHERE p.user_id=${a.id}::uuid`;
    const required = ['GOVERNMENT_ID', 'WORK_SAMPLE', ...(a.roles.includes('STUDENT') ? ['STUDENT_ID'] : [])];
    const missing = required.filter(k => !docs.some(d => d.kind === k));
    if (missing.length) throw new BadRequestException(`upload first: ${missing.join(', ').replaceAll('_', ' ').toLowerCase()}`);
    const n = await db.$executeRaw`UPDATE provider_profiles SET status='SUBMITTED' WHERE user_id=${a.id}::uuid AND status IN ('DRAFT','MORE_INFO_REQUIRED')`;
    if (!n) throw new BadRequestException('cannot submit');
    return { ok: true };
  }
  @Post(':id/decision') async decide(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'provider.verify')); need(b, 'decision', 'reason');
    if (!['VERIFIED', 'REJECTED', 'MORE_INFO_REQUIRED', 'SUSPENDED'].includes(b.decision)) throw new BadRequestException();
    return db.$transaction(async tx => {
      const n = await tx.$executeRaw`UPDATE provider_profiles SET status=${b.decision} WHERE id=${id}::uuid AND user_id<>${a.id}::uuid AND (status IN ('SUBMITTED','PENDING_VERIFICATION') OR (status='VERIFIED' AND ${b.decision}='SUSPENDED'))`;
      if (!n) throw new NotFoundException();
      await tx.$executeRaw`INSERT INTO provider_verifications (provider_id,decision,decided_by,reason) VALUES (${id}::uuid,${b.decision},${a.id}::uuid,${b.reason})`;
      return { ok: true };
    });
  }
}
