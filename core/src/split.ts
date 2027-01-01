// Money reaches a landlord directly only when one payment covers the whole bill.
export const shouldSplit = (status: string, amount: number, price: number, subaccount: string | null) =>
  !!subaccount && status === 'HELD' && amount === price;
