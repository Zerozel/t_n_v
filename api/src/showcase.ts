import { Body, Controller, Get, Param, Post, Req, BadRequestException, ConflictException, NotFoundException, StreamableFile } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { db, actor, allow, need, secret } from './common.ts';
import { can } from '../../core/src/access.ts';
@Controller()
export class ShowcaseController {
  @Post('providers/me/profile') async edit(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'displayName', 'area');
    const n = await db.$executeRaw`UPDATE provider_profiles SET display_name=${b.displayName}, area=${b.area}, about=${b.about || null} WHERE user_id=${a.id}::uuid`;
    if (!n) throw new NotFoundException();
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,'provider.edit','user',${a.id}::uuid,${b.displayName})`;
    return { ok: true };
  }
  @Post('providers/me/portfolio') async add(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'fileId');
    const n = await db.$executeRaw`INSERT INTO portfolio_items (provider_id,file_id,caption) SELECT p.id,f.id,${b.caption || null} FROM provider_profiles p JOIN files f ON f.id=${b.fileId}::uuid AND f.owner_id=p.user_id AND f.mime LIKE 'image/%'
      WHERE p.user_id=${a.id}::uuid AND (SELECT count(*) FROM portfolio_items WHERE provider_id=p.id)<12`;
    if (!n) throw new BadRequestException('use a JPEG or PNG; 12 pictures at most');
    return { ok: true };
  }
  // Public, but only for verified providers. Never serves identity documents.
  @Get('portfolio/:id') async photo(@Param('id') id: string) {
    const [f] = await db.$queryRaw<any[]>`SELECT f.storage_key,f.mime FROM portfolio_items i JOIN files f ON f.id=i.file_id JOIN provider_profiles p ON p.id=i.provider_id
      WHERE f.id=${id}::uuid AND p.status='VERIFIED' AND NOT EXISTS (SELECT 1 FROM provider_documents d WHERE d.file_id=f.id AND d.kind<>'WORK_SAMPLE')`;
    if (!f) throw new NotFoundException();
    return new StreamableFile(await readFile(join(secret('FILE_DIR'), f.storage_key)), { type: f.mime });
  }
  @Post('reports') async report(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'serviceId', 'reason');
    const n = await db.$executeRaw`INSERT INTO reports (reporter_id,entity,entity_id,reason) SELECT ${a.id}::uuid,'provider',provider_id,${String(b.reason).slice(0, 1000)} FROM services s
      WHERE s.id=${b.serviceId}::uuid AND NOT EXISTS (SELECT 1 FROM reports r WHERE r.reporter_id=${a.id}::uuid AND r.entity_id=s.provider_id AND r.resolved_at IS NULL)`;
    if (!n) throw new ConflictException('you have already reported this provider');
    return { ok: true };
  }
  @Post('reports/:id/resolve') async resolve(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'provider.verify')); need(b, 'reason', 'action');
    await db.$transaction(async tx => {
      const [r] = await tx.$queryRaw<any[]>`UPDATE reports SET resolved_at=now(), resolved_by=${a.id}::uuid, resolution=${b.reason} WHERE id=${id}::uuid AND resolved_at IS NULL RETURNING entity_id`;
      if (!r) throw new NotFoundException();
      if (b.action === 'SUSPEND') await tx.$executeRaw`UPDATE provider_profiles SET status='SUSPENDED' WHERE id=${r.entity_id}::uuid`;
      await tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,${b.action === 'SUSPEND' ? 'report.suspend' : 'report.dismiss'},'provider',${r.entity_id}::uuid,${b.reason})`;
    });
    return { ok: true };
  }
}
