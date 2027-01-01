import { Body, Controller, Post, Req, UnauthorizedException, BadRequestException } from '@nestjs/common';
import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { db, need, secret, actor } from './common.ts';
import { seal, open, base32, checkTotp } from './totp.ts';
import { sendMail } from './mail.ts';
const sha = (t: string) => createHash('sha256').update(t).digest('hex');
async function tokens(tx: any, userId: string, family: string = randomUUID(), mfa = false) {
  const refresh = randomBytes(32).toString('base64url');
  await tx.$executeRaw`INSERT INTO sessions (user_id,family_id,token_hash,expires_at,mfa) VALUES (${userId}::uuid,${family}::uuid,${sha(refresh)},now()+${mfa ? '12 hours' : '30 days'}::interval,${mfa})`;
  return { access: jwt.sign({ sub: userId, mfa }, secret('JWT_SECRET'), { expiresIn: '15m' }), refresh };
}
async function sendToken(userId: string, email: string, purpose: string, minutes: number) {
  const token = randomBytes(32).toString('base64url');
  await db.$executeRaw`INSERT INTO one_time_tokens (token_hash,user_id,purpose,expires_at) VALUES (${sha(token)},${userId}::uuid,${purpose},${new Date(Date.now() + minutes * 60_000)})`;
  await sendMail(email, purpose, token);
}
async function useToken(tx: any, token: string, purpose: string): Promise<string> {
  const [t] = await tx.$queryRaw`UPDATE one_time_tokens SET used_at=now() WHERE token_hash=${sha(token)} AND purpose=${purpose} AND used_at IS NULL AND expires_at>now() RETURNING user_id`;
  if (!t) throw new BadRequestException('invalid or expired link');
  return t.user_id;
}
@Controller('auth')
export class AuthController {
  @Post('register') async register(@Body() b: any) {
    need(b, 'fullName', 'email', 'password', 'role');
    if (!['STUDENT', 'LANDLORD', 'SERVICE_PROVIDER', 'AGENT'].includes(b.role) || b.password.length < 10) throw new BadRequestException();
    const hash = await argon2.hash(b.password, { type: argon2.argon2id });
    const out = await db.$transaction(async tx => {
      const [u] = await tx.$queryRaw<any[]>`INSERT INTO users (full_name,email,password_hash) VALUES (${b.fullName},${b.email},${hash}) RETURNING id`;
      await tx.$executeRaw`INSERT INTO user_roles (user_id,role) VALUES (${u.id}::uuid,${b.role}::role_name)`;
      return { id: u.id };
    });
    await sendToken(out.id, b.email, 'VERIFY', 24 * 60);
    return out;
  }
  @Post('login') async login(@Body() b: any) {
    need(b, 'email', 'password');
    const [u] = await db.$queryRaw<any[]>`SELECT id,password_hash,mfa_secret_enc,verified_at FROM users WHERE email=${b.email}::citext AND status='ACTIVE'`;
    if (!u || !u.password_hash.startsWith('$argon2') || !(await argon2.verify(u.password_hash, b.password))) throw new UnauthorizedException();
    if (!u.verified_at) throw new UnauthorizedException('verify your email first');
    if (!u.mfa_secret_enc) return tokens(db, u.id);
    const step = checkTotp(open(Buffer.from(u.mfa_secret_enc)), String(b.code ?? ''));
    const fresh = step !== null && await db.$executeRaw`UPDATE users SET mfa_last_step=${step}::bigint WHERE id=${u.id}::uuid AND (mfa_last_step IS NULL OR mfa_last_step<${step}::bigint)`;
    if (!fresh) throw new UnauthorizedException('new code required');
    return tokens(db, u.id, undefined, true);
  }
  @Post('verify-email') async verifyEmail(@Body() b: any) {
    need(b, 'token');
    await db.$transaction(async tx => {
      const id = await useToken(tx, b.token, 'VERIFY');
      await tx.$executeRaw`UPDATE users SET verified_at=now() WHERE id=${id}::uuid`;
    });
    return { ok: true };
  }
  // Same answer whether or not the account exists. Also resends verification.
  @Post('forgot-password') async forgot(@Body() b: any) {
    need(b, 'email');
    const [u] = await db.$queryRaw<any[]>`SELECT id,verified_at FROM users WHERE email=${b.email}::citext AND status='ACTIVE'`;
    if (u) await sendToken(u.id, b.email, u.verified_at ? 'RESET' : 'VERIFY', u.verified_at ? 30 : 24 * 60);
    return { ok: true };
  }
  @Post('reset-password') async reset(@Body() b: any) {
    need(b, 'token', 'password');
    if (b.password.length < 10) throw new BadRequestException();
    const hash = await argon2.hash(b.password, { type: argon2.argon2id });
    await db.$transaction(async tx => {
      const id = await useToken(tx, b.token, 'RESET');
      await tx.$executeRaw`UPDATE users SET password_hash=${hash} WHERE id=${id}::uuid`;
      await tx.$executeRaw`UPDATE sessions SET revoked_at=now() WHERE user_id=${id}::uuid`;
    });
    return { ok: true };
  }
  // First-time admin enrolment. TODO: confirm a code before saving, and block code reuse.
  @Post('mfa/enrol') async enrol(@Req() req: any) {
    const a = await actor(req);
    if (!a.roles.some(r => ['ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN'].includes(r))) throw new UnauthorizedException();
    const key = randomBytes(20);
    const n = await db.$executeRaw`UPDATE users SET mfa_secret_enc=${seal(key)} WHERE id=${a.id}::uuid AND mfa_secret_enc IS NULL`;
    if (!n) throw new BadRequestException('already enrolled');
    return { secret: base32(key) };
  }
  @Post('logout') async logout(@Body() b: any) {
    need(b, 'refresh');
    await db.$executeRaw`UPDATE sessions SET revoked_at=now() WHERE family_id=(SELECT family_id FROM sessions WHERE token_hash=${sha(b.refresh)})`;
    return { ok: true };
  }
  @Post('refresh') async refresh(@Body() b: any) {
    need(b, 'refresh');
    const out = await db.$transaction(async tx => {
      const [s] = await tx.$queryRaw<any[]>`SELECT *, expires_at>now() AS live FROM sessions WHERE token_hash=${sha(b.refresh)} FOR UPDATE`;
      if (!s || !s.live) return null;
      if (s.revoked_at) { await tx.$executeRaw`UPDATE sessions SET revoked_at=now() WHERE family_id=${s.family_id}::uuid`; return null; }
      await tx.$executeRaw`UPDATE sessions SET revoked_at=now() WHERE id=${s.id}::uuid`;
      return tokens(tx, s.user_id, s.family_id, s.mfa);
    });
    if (!out) throw new UnauthorizedException();
    return out;
  }
}
