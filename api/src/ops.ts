import { Catch, Controller, Get, ArgumentsHost, ConflictException, BadRequestException } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { db } from './common.ts';
import { sendMail } from './mail.ts';
import { recordPayment } from './payments.ts';
@Controller('health')
export class HealthController {
  @Get() async health() { await db.$queryRaw`SELECT 1`; return { ok: true }; }
}
// Turns expected database rejections into clear answers instead of server errors.
@Catch()
export class ErrorFilter extends BaseExceptionFilter {
  catch(e: any, host: ArgumentsHost) {
    const code = e?.meta?.code;
    if (code === '23505' || code === '23P01') return super.catch(new ConflictException('That already exists or overlaps another record.'), host);
    if (['22P02', '22007', '23503', '23514'].includes(code)) return super.catch(new BadRequestException('Some details are not valid.'), host);
    super.catch(e, host);
  }
}
let running = false;
// Recovers from missed webhooks. Single API instance assumed.
export async function sweep() {
  if (running) return;
  running = true;
  try {
    const pending = await db.$queryRaw<any[]>`SELECT i.reference FROM payment_intents i JOIN bookings k ON k.id=i.booking_id
      WHERE i.status='PENDING' AND k.hold_expires_at>now()-interval '3 days' ORDER BY k.hold_expires_at DESC LIMIT 100`;
    for (const p of pending) await recordPayment(p.reference, { source: 'reconciliation', data: { reference: p.reference } }).catch(e => console.error('[reconcile]', p.reference, e.message));
    await db.$executeRaw`UPDATE bookings SET status='EXPIRED' WHERE status='HELD' AND hold_expires_at<=now()`;
    await db.$executeRaw`UPDATE bookings SET status='LAPSED' WHERE status='PAYING' AND coalesce(pay_deadline,hold_expires_at)<now()`;
    await db.$executeRaw`INSERT INTO notifications (user_id,dedupe,subject) SELECT student_id,'due:'||id,'Your instalments must be completed by '||pay_deadline::date FROM bookings
      WHERE status='PAYING' AND pay_deadline<now()+interval '3 days' ON CONFLICT (dedupe) DO NOTHING`;
    const mail = await db.$queryRaw<any[]>`SELECT n.id::int AS id,n.subject,u.email::text AS email FROM notifications n JOIN users u ON u.id=n.user_id WHERE n.sent_at IS NULL AND n.attempts<5 AND u.email IS NOT NULL ORDER BY n.id LIMIT 50`;
    for (const m of mail) {
      const ok = await sendMail(m.email, m.subject, `${m.subject}. Sign in to Nexa Verse for details.`).then(() => true, () => false);
      await db.$executeRaw`UPDATE notifications SET attempts=attempts+1, sent_at=CASE WHEN ${ok} THEN now() END WHERE id=${m.id}`;
    }
    await db.$executeRaw`DELETE FROM one_time_tokens WHERE expires_at<now()-interval '7 days'`;
    await db.$executeRaw`DELETE FROM sessions WHERE expires_at<now()`;
  } catch (e) { console.error('[sweep]', e); }
  finally { running = false; }
}
export function startJobs() { setInterval(sweep, 5 * 60_000).unref(); }
