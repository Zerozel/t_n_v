export type Side = 'provider' | 'requester';
const moves: Record<string, Partial<Record<Side, string[]>>> = {
  REQUESTED: { provider: ['IN_DISCUSSION', 'ACCEPTED', 'REJECTED'], requester: ['CANCELLED'] },
  IN_DISCUSSION: { provider: ['ACCEPTED', 'REJECTED'], requester: ['CANCELLED'] },
  ACCEPTED: { provider: ['CANCELLED', 'DISPUTED'], requester: ['CONFIRMED', 'CANCELLED', 'DISPUTED'] },
  CONFIRMED: { provider: ['CANCELLED', 'DISPUTED'], requester: ['COMPLETED', 'CANCELLED', 'DISPUTED'] },
  COMPLETED: { provider: ['DISPUTED'], requester: ['DISPUTED'] },
};
export const options = (status: string, side: Side): string[] => moves[status]?.[side] ?? [];
