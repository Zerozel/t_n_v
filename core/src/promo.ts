const moves: Record<string, string[]> = { PENDING: ['APPROVED', 'REJECTED'], APPROVED: ['PROCESSING', 'REJECTED'], PROCESSING: ['SUCCESSFUL', 'FAILED'] };
export const canMove = (from: string, to: string) => !!moves[from]?.includes(to);
export const lodgeKey = (name: string, address: string) => [name, address].map(s => s.toLowerCase().replace(/[^a-z0-9]/g, '')).join('|');
// Money is reserved from the moment of request and returns only if the withdrawal fails or is rejected.
export const balance = (earned: number, withdrawals: { amount: number; status: string }[]) =>
  earned - withdrawals.filter(w => !['FAILED', 'REJECTED'].includes(w.status)).reduce((n, w) => n + w.amount, 0);
