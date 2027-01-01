import { Controller, Get, Param, Post, Req, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { db, actor, allow } from './common.ts';
import { can } from '../../core/src/access.ts';
export async function findAgent(tx: any, code: string) {
  const [g] = await tx.$queryRaw`SELECT u.id,u.full_name AS name FROM agent_profiles g JOIN users u ON u.id=g.user_id JOIN user_roles r ON r.user_id=u.id AND r.role='AGENT'
    WHERE g.code=${code.trim()}::citext AND g.approved_at IS NOT NULL AND u.status='ACTIVE'`;
  return g as { id: string; name: string } | undefined;
}
@Controller()
export class AgentsController {
  @Get('mine/agent') async me(@Req() req: any) {
    const a = await actor(req); allow(a.roles.includes('AGENT'));
    await db.$executeRaw`INSERT INTO agent_profiles (user_id,code) VALUES (${a.id}::uuid,${'NXA-' + randomUUID().slice(0, 6).toUpperCase()}) ON CONFLICT (user_id) DO NOTHING`;
    const [g] = await db.$queryRaw<any[]>`SELECT code::text AS code, approved_at IS NOT NULL AS approved FROM agent_profiles WHERE user_id=${a.id}::uuid`;
    return g;
  }
  @Post('agents/:id/approve') async approve(@Req() req: any, @Param('id') id: string) {
    const a = await actor(req); allow(can(a, 'user.manage') && id !== a.id);
    const n = await db.$executeRaw`UPDATE agent_profiles SET approved_by=${a.id}::uuid, approved_at=now() WHERE user_id=${id}::uuid AND approved_at IS NULL`;
    if (!n) throw new NotFoundException();
    await db.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id) VALUES (${a.id}::uuid,'agent.approve','user',${id}::uuid)`;
    return { ok: true };
  }
}
