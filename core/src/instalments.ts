export const DEADLINE_MS = 14 * 86_400_000;
export type Plan = { status: string; price: number; paid: number; deadline: number | null };
// Money is always counted. It is flagged when it cannot go towards this room.
export function applyInstalment(p: Plan, amount: number, paidAt: number, bedTaken: boolean) {
  const paid = p.paid + amount, bad = (status: string) => ({ ...p, paid, status, flagged: true });
  if (p.status !== 'PAYING') return bad(p.status);
  if (p.deadline !== null && paidAt > p.deadline) return bad('LAPSED');
  if (bedTaken) return bad('DISPLACED');
  if (paid > p.price) return bad('PAYING');
  return { ...p, paid, deadline: p.deadline ?? paidAt + DEADLINE_MS, status: paid === p.price ? 'CONFIRMED' : 'PAYING', flagged: false };
}
