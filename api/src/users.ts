import { Body, Controller, Get, Param, Post, Query, Req, BadRequestException } from '@nestjs/common';
import { db, actor, allow, need } from './common.ts';
import { can } from '../../core/src/access.ts';
const PRIVILEGED = ['ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN'];
@Controller('admin/users')
export class UsersController {
  @Get() async find(@Req() req: any, @Query('q') q = '') {
    const a = await actor(req); allow(can(a, 'user.manage'));
    return db.$queryRaw`SELECT u.id,u.full_name AS name,u.email::text AS email,u.status,coalesce(string_agg(r.role::text,', '),'') AS roles
      FROM users u LEFT JOIN user_roles r ON r.user_id=u.id WHERE u.email::text ILIKE ${'%' + q + '%'} OR u.full_name ILIKE ${'%' + q + '%'} GROUP BY u.id ORDER BY u.created_at DESC LIMIT 50`;
  }
  @Post(':id/status') async status(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'user.manage') && id !== a.id); need(b, 'status', 'reason');
    if (!['ACTIVE', 'SUSPENDED'].includes(b.status)) throw new BadRequestException();
    const [t] = await db.$queryRaw<any[]>`SELECT 1 FROM user_roles WHERE user_id=${id}::uuid AND role::text IN ('ADMIN','FINANCE_ADMIN','SUPER_ADMIN')`;
    allow(!t || a.roles.includes('SUPER_ADMIN'));
    await db.$transaction([
      db.$executeRaw`UPDATE users SET status=${b.status} WHERE id=${id}::uuid`,
      db.$executeRaw`UPDATE sessions SET revoked_at=now() WHERE user_id=${id}::uuid AND revoked_at IS NULL`,
      db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,${'user.' + b.status.toLowerCase()},'user',${id}::uuid,${b.reason})`,
    ]);
    return { ok: true };
  }
  @Post(':id/roles/remove') async revoke(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'role', 'reason');
    allow(can(a, 'user.manage') && id !== a.id && (!PRIVILEGED.includes(b.role) || a.roles.includes('SUPER_ADMIN')));
    await db.$transaction([
      db.$executeRaw`DELETE FROM user_roles WHERE user_id=${id}::uuid AND role=${b.role}::role_name`,
      db.$executeRaw`UPDATE sessions SET revoked_at=now() WHERE user_id=${id}::uuid AND revoked_at IS NULL`,
      db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,${'role.remove.' + b.role},'user',${id}::uuid,${b.reason})`,
    ]);
    return { ok: true };
  }
  // Only a super admin hands out admin roles, and never to themselves.
  @Post(':id/roles') async grant(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); need(b, 'role', 'reason');
    allow(can(a, 'user.manage') && id !== a.id && (!PRIVILEGED.includes(b.role) || a.roles.includes('SUPER_ADMIN')));
    await db.$transaction([
      db.$executeRaw`INSERT INTO user_roles (user_id,role,granted_by) VALUES (${id}::uuid,${b.role}::role_name,${a.id}::uuid) ON CONFLICT DO NOTHING`,
      db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,${'role.grant.' + b.role},'user',${id}::uuid,${b.reason})`,
    ]);
    return { ok: true };
  }
}
@Controller('admin')
export class ControlsController {
  @Get('houses') async houses(@Req() req: any) {
    const a = await actor(req); allow(can(a, 'property.verify'));
    return db.$queryRaw`SELECT id,name,listed FROM properties ORDER BY name LIMIT 200`;
  }
  // Removes the house from listings. Existing tenancies and money are untouched.
  @Post('houses/:id/suspend') async suspend(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'property.verify')); need(b, 'reason');
    await db.$transaction([
      db.$executeRaw`UPDATE properties SET verification='SUSPENDED', listed=false WHERE id=${id}::uuid`,
      db.$executeRaw`UPDATE rooms SET listed=false WHERE property_id=${id}::uuid`,
      db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${a.id}::uuid,'property.suspend','property',${id}::uuid,${b.reason})`,
    ]);
    return { ok: true };
  }
  @Get('activity') async activity(@Req() req: any) {
    const a = await actor(req); allow(can(a, 'user.manage'));
    return db.$queryRaw`SELECT l.id::text AS id,l.at,l.action,l.reason,u.full_name AS who FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id ORDER BY l.id DESC LIMIT 100`;
  }
}
