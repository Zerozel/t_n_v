// Role AND relationship to the record are both required. Deny by default.
export type Role = 'STUDENT'|'LANDLORD'|'PROPERTY_MANAGER'|'SERVICE_PROVIDER'|'AGENT'|'ADMIN'|'FINANCE_ADMIN'|'SUG_REPRESENTATIVE'|'SUPER_ADMIN';
export type Actor = { id: string; roles: Role[]; mfa?: boolean };
export type Rec = { studentId?: string; landlordId?: string; managerIds?: string[] };
export type Action = 'tenancy.read'|'property.edit'|'claim.confirm'|'refund.approve'|'property.verify'|'provider.verify'|'dispute.resolve'|'fees.edit'|'payout.record'|'user.manage';
const privileged = (a: Actor, r: Role) => a.roles.includes(r) && a.mfa === true;
export function can(a: Actor, action: Action, rec: Rec = {}): boolean {
  const landlord = a.roles.includes('LANDLORD') && rec.landlordId === a.id;
  const manager = a.roles.includes('PROPERTY_MANAGER') && !!rec.managerIds?.includes(a.id);
  switch (action) {
    case 'tenancy.read': return (a.roles.includes('STUDENT') && rec.studentId === a.id) || landlord || manager || privileged(a, 'ADMIN');
    case 'property.edit': return landlord || manager || privileged(a, 'ADMIN');
    case 'property.verify':
    case 'provider.verify':
    case 'dispute.resolve':
    case 'fees.edit':
    case 'user.manage':
    case 'claim.confirm': return privileged(a, 'ADMIN');
    case 'refund.approve': return privileged(a, 'FINANCE_ADMIN');
    case 'payout.record': return privileged(a, 'ADMIN') || privileged(a, 'FINANCE_ADMIN');
    default: return false;
  }
}
