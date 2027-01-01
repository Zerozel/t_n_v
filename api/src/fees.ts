import { Body, Controller, Post, Req, BadRequestException } from '@nestjs/common';
import { db, actor, allow } from './common.ts';
import { can } from '../../core/src/access.ts';
import type { Fees } from '../../core/src/fees.ts';
export async function currentFees(tx: any): Promise<Fees> {
  const [f] = await tx.$queryRaw`SELECT charge_flat::int AS "chargeFlat", charge_bps AS "chargeBps", agent_flat::int AS "agentFlat", agent_bps AS "agentBps", share_bps AS "shareBps" FROM fee_settings ORDER BY id DESC LIMIT 1`;
  if (!f) throw new BadRequestException('fees are not set yet');
  return f;
}
@Controller('admin/fees')
export class FeesController {
  // Every change is a new row, so past fees stay on record.
  @Post() async set(@Req() req: any, @Body() b: any) {
    const a = await actor(req); allow(can(a, 'fees.edit'));
    const n = ['chargeFlat', 'chargePercent', 'agentFlat', 'agentPercent', 'sharePercent'].map(k => Math.round(Number(b?.[k]) * 100));
    if (n.some(v => !Number.isSafeInteger(v) || v < 0) || n[1] > 10_000 || n[3] > 10_000 || n[4] > 10_000 || n[0] > 2_000_000_000 || n[2] > 2_000_000_000) throw new BadRequestException();
    await db.$executeRaw`INSERT INTO fee_settings (charge_flat,charge_bps,agent_flat,agent_bps,share_bps,set_by) VALUES (${n[0]}::bigint,${n[1]}::int,${n[2]}::bigint,${n[3]}::int,${n[4]}::int,${a.id}::uuid)`;
    return { ok: true };
  }
}
