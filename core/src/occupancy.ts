import { can, type Actor } from './access.ts';
export type ClaimStatus = 'CLAIMED'|'PENDING_VERIFICATION'|'LANDLORD_ACKNOWLEDGED'|'CONFIRMED'|'DISPUTED'|'REJECTED_WITH_REASON';
const next: Record<ClaimStatus, ClaimStatus[]> = {
  CLAIMED: ['PENDING_VERIFICATION','DISPUTED','REJECTED_WITH_REASON'],
  PENDING_VERIFICATION: ['LANDLORD_ACKNOWLEDGED','CONFIRMED','DISPUTED','REJECTED_WITH_REASON'],
  LANDLORD_ACKNOWLEDGED: ['CONFIRMED','DISPUTED','REJECTED_WITH_REASON'],
  DISPUTED: ['CONFIRMED','REJECTED_WITH_REASON'],
  CONFIRMED: ['DISPUTED'], REJECTED_WITH_REASON: [],
};
export function transition(c: { status: ClaimStatus; recordedBy: string; studentId: string }, to: ClaimStatus, actor: Actor, reason?: string) {
  if (!next[c.status].includes(to)) throw new Error(`invalid transition ${c.status} -> ${to}`);
  if (to === 'CONFIRMED' || to === 'REJECTED_WITH_REASON') {
    if (!can(actor, 'claim.confirm') || actor.id === c.recordedBy || actor.id === c.studentId) throw new Error('not allowed');
    if (to === 'REJECTED_WITH_REASON' && !reason?.trim()) throw new Error('reason required');
  }
  return { ...c, status: to };
}
