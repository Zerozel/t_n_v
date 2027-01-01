import { PrismaClient } from '@prisma/client';
import { BadRequestException, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import jwt from 'jsonwebtoken';
import type { Actor } from '../../core/src/access.ts';
export const db = new PrismaClient();
export function secret(name: string) { const v = process.env[name]; if (!v) throw new Error(`${name} not set`); return v; }
export function need(body: any, ...keys: string[]) { for (const k of keys) if (!body?.[k]) throw new BadRequestException(`${k} is required`); return body; }
// Roles are read from the database on every call, so removal takes effect at once.
export async function actor(req: any): Promise<Actor> {
  let id: string, mfa = false;
  try { const t = jwt.verify(String(req.headers.authorization).replace('Bearer ', ''), secret('JWT_SECRET'), { algorithms: ['HS256'] }) as any; id = t.sub; mfa = t.mfa === true; }
  catch { throw new UnauthorizedException(); }
  const rows = await db.$queryRaw<any[]>`SELECT r.role::text AS role FROM users u LEFT JOIN user_roles r ON r.user_id=u.id WHERE u.id=${id}::uuid AND u.status='ACTIVE'`;
  if (!rows.length) throw new UnauthorizedException();
  return { id, roles: rows.map(r => r.role), mfa };
}
export function allow(ok: boolean) { if (!ok) throw new ForbiddenException(); }
