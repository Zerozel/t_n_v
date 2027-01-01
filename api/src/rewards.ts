import { Body, Controller, Get, Param, Post, Query, Req, BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { db, actor, allow, need } from './common.ts';
import { seal, open } from './totp.ts';
import { paystack } from './payments.ts';
import { can } from '../../core/src/access.ts';
import { balance, canMove, lodgeKey } from '../../core/src/promo.ts';
async function member(req: any) { const a = await actor(req); allow(a.roles.includes('STUDENT') || a.roles.includes('AGENT')); return a; }
async function admin(req: any) { const a = await actor(req); allow(can(a, 'payout.record')); return a; }
// Every money change locks this one row first, so two actions can never spend the same naira.
const lock = async (tx: any) => (await tx.$queryRaw`SELECT status,reward::int AS reward,min_withdrawal::int AS min FROM promo_settings WHERE id=1 FOR UPDATE`)[0];
const log = (tx: any, who: string, action: string, id: string | null, reason: string | null = null) =>
  tx.$executeRaw`INSERT INTO audit_logs (actor_id,action,entity,entity_id,reason) VALUES (${who}::uuid,${action},'promotion',${id}::uuid,${reason})`;
async function wallet(tx: any, userId: string) {
  const subs = await tx.$queryRaw`SELECT id,name,status,reward::int AS reward,reason,at FROM promo_submissions WHERE user_id=${userId}::uuid ORDER BY at DESC`;
  const withdrawals = await tx.$queryRaw`SELECT id,amount::int AS amount,status,note,at FROM promo_withdrawals WHERE user_id=${userId}::uuid ORDER BY at DESC`;
  const total = (s: string) => subs.filter((x: any) => x.status === s).reduce((n: number, x: any) => n + x.reward, 0);
  const earned = total('APPROVED');
  return { earned, pending: total('PENDING'), available: balance(earned, withdrawals), withdrawn: withdrawals.filter((w: any) => w.status === 'SUCCESSFUL').reduce((n: number, w: any) => n + w.amount, 0), submissions: subs, withdrawals };
}
@Controller('rewards')
export class RewardsController {
  @Get() async mine(@Req() req: any) {
    const a = await member(req);
    const [s] = await db.$queryRaw<any[]>`SELECT status,reward::int AS reward,min_withdrawal::int AS min FROM promo_settings WHERE id=1`;
    const [bank] = await db.$queryRaw<any[]>`SELECT bank_name AS "bankName",last4,account_name AS "accountName",status FROM promo_banks WHERE user_id=${a.id}::uuid`;
    return { ...s, bank: bank ?? null, ...(await wallet(db, a.id)) };
  }
  @Get('houses') async houses(@Req() req: any, @Query('q') q = '') {
    await member(req);
    return db.$queryRaw`SELECT id,name,area FROM properties WHERE listed AND (name ILIKE ${'%' + q + '%'} OR area ILIKE ${'%' + q + '%'}) ORDER BY name LIMIT 20`;
  }
  @Post('submissions') async submit(@Req() req: any, @Body() b: any) {
    const a = await member(req);
    const media: { fileId: string; kind: string }[] = Array.isArray(b?.media) ? b.media : [];
    if (b?.consent !== true) throw new BadRequestException('confirm that the pictures are yours to share');
    if (!media.length || media.length > 20) throw new BadRequestException('add between 1 and 20 files');
    if (!b.propertyId) { need(b, 'name', 'address', 'area'); if (!media.some(m => m.kind === 'FRONT') || !media.some(m => m.kind === 'INTERIOR')) throw new BadRequestException('add a front photo and an inside photo'); }
    return db.$transaction(async tx => {
      const s = await lock(tx);
      if (s.status !== 'ACTIVE' || s.reward <= 0) throw new ConflictException('the promotion is not running');
      const [{ n }] = await tx.$queryRaw<any[]>`SELECT count(*)::int AS n FROM promo_submissions WHERE user_id=${a.id}::uuid AND status='PENDING'`;
      if (n >= 5) throw new ConflictException('wait for your earlier submissions to be reviewed');
      let { name, address, area } = b, key: string | null = null;
      if (b.propertyId) {
        const [p] = await tx.$queryRaw<any[]>`SELECT name,address,area FROM properties WHERE id=${b.propertyId}::uuid AND listed`;
        if (!p) throw new NotFoundException();
        ({ name, address, area } = p);
      } else {
        key = lodgeKey(name, address);
        const known = await tx.$queryRaw<any[]>`SELECT name,address FROM properties`;
        if (known.some(p => lodgeKey(p.name, p.address) === key)) throw new ConflictException('this lodge is already on Nexa Verse. Add to it instead.');
      }
      const [row] = await tx.$queryRaw<any[]>`INSERT INTO promo_submissions (user_id,property_id,name,address,area,details,lodge_key,reward)
        VALUES (${a.id}::uuid,${b.propertyId || null}::uuid,${name},${address},${area},${b.details || null},${key},${s.reward}::bigint) RETURNING id`;
      for (const m of media) {
        const [f] = await tx.$queryRaw<any[]>`SELECT sha256,mime FROM files WHERE id=${m.fileId}::uuid AND owner_id=${a.id}::uuid`;
        if (!f?.sha256 || (m.kind === 'VIDEO') !== f.mime.startsWith('video/') || (m.kind !== 'VIDEO' && !f.mime.startsWith('image/'))) throw new BadRequestException('photos must be JPEG or PNG and videos MP4, MOV or WebM');
        const [used] = await tx.$queryRaw<any[]>`SELECT 1 FROM promo_media m JOIN promo_submissions s ON s.id=m.submission_id WHERE m.sha256=${f.sha256} AND s.status<>'REJECTED'`;
        if (used) throw new ConflictException('one of these files has already been submitted');
        await tx.$executeRaw`INSERT INTO promo_media (submission_id,file_id,kind,sha256) VALUES (${row.id}::uuid,${m.fileId}::uuid,${m.kind},${f.sha256})`;
      }
      return { id: row.id };
    });
  }
  @Post('bank') async bank(@Req() req: any, @Body() b: any) {
    const a = await member(req); need(b, 'bankCode', 'bankName', 'accountNumber');
    if (!/^\d{10}$/.test(b.accountNumber)) throw new BadRequestException('enter a 10-digit account number');
    // The account name comes from the bank through Paystack, not from the user.
    const r = await paystack(`/bank/resolve?account_number=${b.accountNumber}&bank_code=${encodeURIComponent(b.bankCode)}`);
    await db.$transaction(async tx => {
      await lock(tx);
      const [w] = await tx.$queryRaw<any[]>`SELECT 1 FROM promo_withdrawals WHERE user_id=${a.id}::uuid AND status IN ('PENDING','APPROVED','PROCESSING')`;
      if (w) throw new ConflictException('finish your open withdrawal first');
      await tx.$executeRaw`INSERT INTO promo_banks (user_id,bank_code,bank_name,account_enc,last4,account_name) VALUES (${a.id}::uuid,${b.bankCode},${b.bankName},${seal(Buffer.from(b.accountNumber))},${b.accountNumber.slice(-4)},${r.account_name})
        ON CONFLICT (user_id) DO UPDATE SET bank_code=EXCLUDED.bank_code,bank_name=EXCLUDED.bank_name,account_enc=EXCLUDED.account_enc,last4=EXCLUDED.last4,account_name=EXCLUDED.account_name,status='PENDING',reviewed_by=NULL`;
      await log(tx, a.id, 'promo.bank.set', null);
    });
    return { accountName: r.account_name };
  }
  @Post('withdrawals') async withdraw(@Req() req: any, @Body() b: any) {
    const a = await member(req), amount = Number(b?.amount);
    return db.$transaction(async tx => {
      const s = await lock(tx);
      const [bank] = await tx.$queryRaw<any[]>`SELECT 1 FROM promo_banks WHERE user_id=${a.id}::uuid AND status='VERIFIED'`;
      if (!bank) throw new ConflictException('your bank account is not verified yet');
      const w = await wallet(tx, a.id);
      if (!Number.isInteger(amount) || amount < s.min || amount > w.available) throw new BadRequestException('check the amount against your balance and the minimum');
      await tx.$executeRaw`INSERT INTO promo_withdrawals (user_id,amount) VALUES (${a.id}::uuid,${amount}::bigint)`;
      return { ok: true };
    });
  }
}
@Controller('admin/rewards')
export class RewardsAdminController {
  @Get() async overview(@Req() req: any) {
    await admin(req);
    const [totals] = await db.$queryRaw<any[]>`SELECT s.status,s.reward::int AS reward,s.min_withdrawal::int AS min,
      (SELECT coalesce(sum(amount),0)::int FROM promo_deposits) AS deposited,
      (SELECT coalesce(sum(reward),0)::int FROM promo_submissions WHERE status='APPROVED') AS awarded,
      (SELECT coalesce(sum(reward),0)::int FROM promo_submissions WHERE status='PENDING') AS pending,
      (SELECT coalesce(sum(amount),0)::int FROM promo_withdrawals WHERE status='SUCCESSFUL') AS paid,
      (SELECT count(DISTINCT user_id)::int FROM promo_submissions) AS participants,
      (SELECT count(*)::int FROM promo_submissions) AS submissions,
      (SELECT count(*)::int FROM promo_submissions WHERE status='APPROVED') AS approved,
      (SELECT count(*)::int FROM promo_submissions WHERE status='REJECTED') AS rejected FROM promo_settings s WHERE id=1`;
    const submissions = await db.$queryRaw<any[]>`SELECT s.id,s.name,s.address,s.area,s.details,s.status,s.reason,s.property_id AS existing,u.full_name AS "by",
      (SELECT json_agg(json_build_object('file',file_id,'kind',kind)) FROM promo_media WHERE submission_id=s.id) AS media FROM promo_submissions s JOIN users u ON u.id=s.user_id ORDER BY (s.status='PENDING') DESC,s.at DESC LIMIT 100`;
    const participants = await db.$queryRaw`SELECT u.full_name AS name,u.email::text AS email,count(*)::int AS submissions,coalesce(sum(s.reward) FILTER (WHERE s.status='APPROVED'),0)::int AS earned FROM promo_submissions s JOIN users u ON u.id=s.user_id GROUP BY u.id ORDER BY earned DESC LIMIT 100`;
    const banks = (await db.$queryRaw<any[]>`SELECT b.user_id AS id,u.full_name AS "by",b.bank_name AS "bankName",b.account_name AS "accountName",b.status,b.account_enc FROM promo_banks b JOIN users u ON u.id=b.user_id ORDER BY (b.status='PENDING') DESC LIMIT 100`)
      .map(({ account_enc, ...x }) => ({ ...x, account: open(Buffer.from(account_enc)).toString() }));
    const withdrawals = await db.$queryRaw`SELECT w.id,w.amount::int AS amount,w.status,w.reference,w.at,u.full_name AS "by",u.id AS "userId" FROM promo_withdrawals w JOIN users u ON u.id=w.user_id ORDER BY w.at DESC LIMIT 100`;
    const history = await db.$queryRaw`SELECT * FROM (SELECT 'Deposit' AS type,amount::int AS amount,at,reference AS note FROM promo_deposits
      UNION ALL SELECT 'Reward',reward::int,reviewed_at,name FROM promo_submissions WHERE status='APPROVED'
      UNION ALL SELECT 'Withdrawal '||lower(status),amount::int,at,coalesce(reference,'') FROM promo_withdrawals) h ORDER BY at DESC LIMIT 200`;
    return { ...totals, available: totals.deposited - totals.awarded, submissionList: submissions, participantList: participants, banks, withdrawals, history };
  }
  // Records money the business has set aside. It does not move money.
  @Post('deposits') async deposit(@Req() req: any, @Body() b: any) {
    const a = await admin(req); need(b, 'reference');
    const kobo = Math.round(Number(b.naira) * 100);
    if (!Number.isSafeInteger(kobo) || kobo <= 0 || kobo > 1_000_000_000) throw new BadRequestException('check the amount');
    await db.$executeRaw`INSERT INTO promo_deposits (amount,reference,admin_id) VALUES (${kobo}::bigint,${b.reference},${a.id}::uuid)`;
    await log(db, a.id, 'promo.deposit', null, `${kobo} kobo, ${b.reference}`);
    return { ok: true };
  }
  @Post('settings') async settings(@Req() req: any, @Body() b: any) {
    const a = await admin(req), reward = Math.round(Number(b?.reward) * 100), min = Math.round(Number(b?.min) * 100);
    if (!['ACTIVE', 'PAUSED', 'OFF'].includes(b?.status) || !Number.isSafeInteger(reward) || reward < 0 || reward > 10_000_000 || !Number.isSafeInteger(min) || min <= 0 || min > 100_000_000) throw new BadRequestException();
    await db.$executeRaw`UPDATE promo_settings SET status=${b.status},reward=${reward}::bigint,min_withdrawal=${min}::bigint WHERE id=1`;
    await log(db, a.id, 'promo.settings', null, `${b.status}, reward ${reward}, minimum ${min}`);
    return { ok: true };
  }
  @Post('submissions/:id') async review(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req), approve = b?.decision === 'APPROVED';
    if (!approve && (b?.decision !== 'REJECTED' || !b.reason)) throw new BadRequestException('give a reason to reject');
    await db.$transaction(async tx => {
      await lock(tx);
      const [s] = await tx.$queryRaw<any[]>`SELECT *,reward::int AS kobo FROM promo_submissions WHERE id=${id}::uuid FOR UPDATE`;
      if (!s || s.status !== 'PENDING') throw new ConflictException('already reviewed');
      allow(s.user_id !== a.id);
      let house: string | null = s.property_id;
      if (approve) {
        const [{ left }] = await tx.$queryRaw<any[]>`SELECT ((SELECT coalesce(sum(amount),0) FROM promo_deposits)-(SELECT coalesce(sum(reward),0) FROM promo_submissions WHERE status='APPROVED'))::int AS left`;
        if (left < s.kobo) throw new ConflictException('not enough money in the promotion pool');
        // A new lodge becomes a draft house for the team to finish in onboarding. It is not published.
        if (!house) house = (await tx.$queryRaw<any[]>`INSERT INTO properties (code,name,address,area) VALUES (${'NX-' + randomUUID().slice(0, 8).toUpperCase()},${s.name},${s.address},${s.area}) RETURNING id`)[0].id;
        await tx.$executeRaw`INSERT INTO property_media (property_id,file_id) SELECT ${house}::uuid,file_id FROM promo_media WHERE submission_id=${id}::uuid AND kind<>'VIDEO' ON CONFLICT DO NOTHING`;
      }
      await tx.$executeRaw`UPDATE promo_submissions SET status=${b.decision},reason=${b.reason || null},reviewed_by=${a.id}::uuid,reviewed_at=now() WHERE id=${id}::uuid`;
      await log(tx, a.id, 'promo.submission.' + b.decision, id, b.reason || null);
    });
    return { ok: true };
  }
  @Post('banks/:id') async verifyBank(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req); allow(id !== a.id);
    if (!['VERIFIED', 'REJECTED'].includes(b?.status)) throw new BadRequestException();
    await db.$executeRaw`UPDATE promo_banks SET status=${b.status},reviewed_by=${a.id}::uuid WHERE user_id=${id}::uuid AND status='PENDING'`;
    await log(db, a.id, 'promo.bank.' + b.status, id);
    return { ok: true };
  }
  // The transfer itself is made by an admin at the bank; its reference is recorded here.
  @Post('withdrawals/:id') async move(@Req() req: any, @Param('id') id: string, @Body() b: any) {
    const a = await admin(req);
    await db.$transaction(async tx => {
      await lock(tx);
      const [w] = await tx.$queryRaw<any[]>`SELECT user_id,status FROM promo_withdrawals WHERE id=${id}::uuid FOR UPDATE`;
      if (!w || !canMove(w.status, b?.status)) throw new ConflictException('that change is not allowed');
      allow(w.user_id !== a.id);
      if (b.status === 'SUCCESSFUL' && !b.reference) throw new BadRequestException('enter the transfer reference');
      await tx.$executeRaw`UPDATE promo_withdrawals SET status=${b.status},reference=coalesce(${b.reference || null},reference),note=${b.note || null} WHERE id=${id}::uuid`;
      await log(tx, a.id, 'promo.withdrawal.' + b.status, id, b.reference || b.note || null);
    });
    return { ok: true };
  }
}
