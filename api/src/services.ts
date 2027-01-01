import { Body, Controller, Get, Param, Query, Post, Req, NotFoundException, ConflictException } from '@nestjs/common';
import { db, actor, need } from './common.ts';
import { options } from '../../core/src/requests.ts';
@Controller('services')
export class ServicesController {
  @Get() list(@Query('q') q = '') {
    const like = '%' + q + '%';
    return db.$queryRaw`SELECT s.id,s.title,s.description,p.display_name,p.area,(SELECT coalesce(array_agg(file_id::text),'{}') FROM portfolio_items WHERE provider_id=p.id) AS pictures FROM services s JOIN provider_profiles p ON p.id=s.provider_id JOIN service_categories c ON c.id=s.category_id WHERE p.status='VERIFIED' AND (s.title ILIKE ${like} OR p.area ILIKE ${like} OR c.name::text ILIKE ${like} OR p.display_name ILIKE ${like}) LIMIT 50`;
  }
  // Requests the caller sent or received. Contact details appear only once accepted.
  @Get('requests') async mine(@Req() req: any) {
    const a = await actor(req);
    const rows = await db.$queryRaw<any[]>`SELECT q.id,q.status,q.message,s.title,CASE WHEN p.user_id=${a.id}::uuid THEN 'provider' ELSE 'requester' END AS side,
      CASE WHEN q.status IN ('ACCEPTED','CONFIRMED','COMPLETED','DISPUTED') THEN (CASE WHEN p.user_id=${a.id}::uuid THEN r.email ELSE o.email END)::text END AS contact
      FROM service_requests q JOIN services s ON s.id=q.service_id JOIN provider_profiles p ON p.id=s.provider_id JOIN users r ON r.id=q.requester_id JOIN users o ON o.id=p.user_id
      WHERE q.requester_id=${a.id}::uuid OR p.user_id=${a.id}::uuid ORDER BY q.id LIMIT 100`;
    return rows.map(r => ({ ...r, options: options(r.status, r.side) }));
  }
  @Post('requests/:id/status') async move(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'status');
    return db.$transaction(async tx => {
      const [q] = await tx.$queryRaw<any[]>`SELECT q.status,q.requester_id,p.user_id FROM service_requests q JOIN services s ON s.id=q.service_id JOIN provider_profiles p ON p.id=s.provider_id WHERE q.id=${id}::uuid FOR UPDATE OF q`;
      if (!q || (q.requester_id !== a.id && q.user_id !== a.id)) throw new NotFoundException();
      if (!options(q.status, q.user_id === a.id ? 'provider' : 'requester').includes(b.status)) throw new ConflictException('that change is not allowed');
      await tx.$executeRaw`UPDATE service_requests SET status=${b.status} WHERE id=${id}::uuid`;
      await tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,'service_request.status','service_request',${id}::uuid,${b.status})`;
      return { ok: true };
    });
  }
  @Post('requests') async request(@Req() req: any, @Body() b: any) {
    const a = await actor(req); need(b, 'serviceId');
    const rows = await db.$queryRaw<any[]>`INSERT INTO service_requests (requester_id,service_id,message)
      SELECT ${a.id}::uuid, s.id, ${b.message ?? null} FROM services s JOIN provider_profiles p ON p.id=s.provider_id
      WHERE s.id=${b.serviceId}::uuid AND p.status='VERIFIED' RETURNING id,status`;
    if (!rows.length) throw new NotFoundException();
    return rows[0];
  }
}
