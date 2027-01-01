// Kobo and basis points (100 = 1%). The student pays rent plus charges.
export type Fees = { chargeFlat: number; chargeBps: number; agentFlat: number; agentBps: number; shareBps: number };
export function quote(rent: number, f: Fees, hasAgent: boolean) {
  const part = (flat: number, bps: number) => flat + Math.round((rent * bps) / 10_000);
  const serviceCharge = part(f.chargeFlat, f.chargeBps);
  const agentFee = hasAgent ? part(f.agentFlat, f.agentBps) : 0;
  const agentShare = Math.round((agentFee * f.shareBps) / 10_000);
  return { rent, serviceCharge, agentFee, total: rent + serviceCharge + agentFee, nexaEarns: serviceCharge + agentShare, agentEarns: agentFee - agentShare };
}
