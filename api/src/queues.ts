import { Controller, Get, Param, Req } from '@nestjs/common';
import { db, actor, allow } from './common.ts';
import { can } from '../../core/src/access.ts';
@Controller()
export class QueuesController {
  @Get('mine/properties') async mine(@Req() req: any) {
    const a = await actor(req); allow(a.roles.includes('LANDLORD'));
    return db.$queryRaw`SELECT p.id,p.name,p.address,p.area,p.code,p.verification::text AS verification,count(r.id)::int AS rooms FROM properties p LEFT JOIN rooms r ON r.property_id=p.id WHERE p.landlord_id=${a.id}::uuid GROUP BY p.id ORDER BY p.name`;
  }
  // Claims the caller made as a student, or on the caller's properties.
  @Get('mine/claims') async claims(@Req() req: any) {
    const a = await actor(req);
    return db.$queryRaw`SELECT c.id,c.status,c.start_date::text AS start,c.end_date::text AS "end",p.name,r.code AS room,b.label AS bed
      FROM occupancy_claims c JOIN bedspaces b ON b.id=c.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE c.student_id=${a.id}::uuid OR p.landlord_id=${a.id}::uuid ORDER BY c.start_date DESC LIMIT 50`;
  }
  // Beds in a verified property, found by its code. No occupant details.
  @Get('beds/:code') async beds(@Req() req: any, @Param('code') code: string) {
    await actor(req);
    return db.$queryRaw`SELECT b.id,p.name,r.code AS room,b.label AS bed FROM bedspaces b JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id
      WHERE p.code=${code} AND p.verification='VERIFIED' ORDER BY r.code,b.label LIMIT 200`;
  }
  @Get('categories') categories() { return db.$queryRaw`SELECT id,name::text AS name FROM service_categories WHERE active ORDER BY name`; }
  @Get('mine/provider') async provider(@Req() req: any) {
    const a = await actor(req);
    const [p] = await db.$queryRaw<any[]>`SELECT display_name,status FROM provider_profiles WHERE user_id=${a.id}::uuid`;
    return { profile: p ?? null };
  }
  @Get('admin/queue') async queue(@Req() req: any) {
    const a = await actor(req); allow(can(a, 'property.verify'));
    const [authorities, properties, claims, disputes, providers, bookings, exceptions, overdue, documents, payouts, serviceDisputes, agentPayouts, agents, reports] = await Promise.all([
      db.$queryRaw`SELECT x.id,p.name AS label,x.evidence_file AS file FROM property_authorizations x JOIN properties p ON p.id=x.property_id WHERE x.approved_by IS NULL LIMIT 50`,
      db.$queryRaw`SELECT id,name AS label FROM properties WHERE verification IN ('DRAFT','PENDING') LIMIT 50`,
      db.$queryRaw`SELECT c.id,u.full_name||', '||c.start_date||' to '||c.end_date AS label FROM occupancy_claims c JOIN users u ON u.id=c.student_id WHERE c.status IN ('PENDING_VERIFICATION','LANDLORD_ACKNOWLEDGED','DISPUTED') LIMIT 50`,
      db.$queryRaw`SELECT d.id,e.statement AS label FROM disputes d JOIN evidence e ON e.dispute_id=d.id WHERE d.status='OPEN' LIMIT 50`,
      db.$queryRaw`SELECT id,display_name AS label FROM provider_profiles WHERE status='SUBMITTED' LIMIT 50`,
      db.$queryRaw`SELECT k.id,u.full_name AS label FROM bookings k JOIN users u ON u.id=k.student_id WHERE k.status='CONFIRMED' LIMIT 50`,
      db.$queryRaw`SELECT i.id,CASE WHEN i.split THEN 'ALREADY SENT TO LANDLORD. ' ELSE '' END||'Refund or allocate: '||u.full_name||', ref '||i.reference AS label FROM payment_intents i JOIN bookings k ON k.id=i.booking_id JOIN users u ON u.id=k.student_id WHERE i.status='EXCEPTION' AND k.refunded_at IS NULL AND k.moved_at IS NULL AND k.status NOT IN ('DISPLACED','LAPSED','CANCELLED')
        UNION ALL SELECT k.id,'Offer another room or refund: '||u.full_name||' ('||k.status||'), paid ₦'||(k.paid/100) FROM bookings k JOIN users u ON u.id=k.student_id WHERE k.status IN ('DISPLACED','LAPSED','CANCELLED') AND k.paid>0 AND k.refunded_at IS NULL LIMIT 50`,
      db.$queryRaw`SELECT o.id,u.full_name||', ended '||o.end_date AS label FROM occupancies o JOIN users u ON u.id=o.student_id WHERE o.status='ACTIVE' AND o.end_date<current_date LIMIT 50`,
      db.$queryRaw`SELECT d.id,p.display_name||': '||d.kind AS label,d.file_id AS file FROM provider_documents d JOIN provider_profiles p ON p.id=d.provider_id WHERE p.status='SUBMITTED' LIMIT 200`,
      db.$queryRaw`SELECT k.id,'Pay '||u.full_name||' ₦'||(k.rent/100) AS label FROM bookings k JOIN bedspaces b ON b.id=k.bedspace_id JOIN rooms r ON r.id=b.room_id JOIN properties p ON p.id=r.property_id JOIN users u ON u.id=p.landlord_id
        WHERE k.status IN ('CONFIRMED','ACTIVATED') AND k.paid_out_at IS NULL AND EXISTS (SELECT 1 FROM payment_intents i WHERE i.booking_id=k.id AND i.status IN ('SUCCEEDED','EXCEPTION') AND NOT i.split) LIMIT 100`,
      db.$queryRaw`SELECT q.id,s.title||': '||coalesce(q.message,'') AS label FROM service_requests q JOIN services s ON s.id=q.service_id WHERE q.status='DISPUTED' LIMIT 50`,
      db.$queryRaw`SELECT k.id,'Pay agent '||u.full_name||' ₦'||(k.agent_earns/100) AS label FROM bookings k JOIN users u ON u.id=k.agent_id WHERE k.agent_earns>0 AND k.agent_paid_at IS NULL AND k.status IN ('CONFIRMED','ACTIVATED') LIMIT 100`,
      db.$queryRaw`SELECT g.user_id AS id,u.full_name||', '||u.email AS label FROM agent_profiles g JOIN users u ON u.id=g.user_id WHERE g.approved_at IS NULL LIMIT 50`,
      db.$queryRaw`SELECT r.id,p.display_name||': '||r.reason AS label FROM reports r JOIN provider_profiles p ON p.id=r.entity_id WHERE r.resolved_at IS NULL LIMIT 50`,
    ]);
    return { authorities, properties, claims, disputes, providers, bookings, exceptions, overdue, documents, payouts, serviceDisputes, agentPayouts, agents, reports };
  }
}
