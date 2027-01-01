# Decisions and conflict resolutions

The source documents disagreed in places. These are **proposed** resolutions; the owner should confirm or change them.

| # | Topic | Resolution |
|---|---|---|
| D1 | Stack | React + TypeScript + Vite, NestJS (Fastify), PostgreSQL, Prisma, Redis/BullMQ, R2, Paystack. Replaces the earlier Next.js / Drizzle / Express options. |
| D2 | Architecture | Modular monolith. No microservices. |
| D3 | Sessions | Short-lived access tokens, rotating refresh tokens, Argon2id, secure cookies. |
| D4 | Name | Display name "The Nexa Verse"; code identifier `nexaverse`. |
| D5 | Identity | Nexa Verse is the parent. Accommodation is one product inside it. |
| D6 | Roles | STUDENT, LANDLORD, PROPERTY_MANAGER, SERVICE_PROVIDER, AGENT, ADMIN, FINANCE_ADMIN, SUG_REPRESENTATIVE, SUPER_ADMIN. A user can hold several. "Property contributor" is a permission, not a role. |
| D7 | Renewal | The occupancy continues; each renewal adds a new linked tenancy period. Nothing is overwritten. |
| D8 | Room status | Keep occupancy status, verification status and listing visibility as separate fields. |
| D9 | Booking names | `bookings` = accommodation. `service_requests` = services. Never share a table. |
| D10 | Service request status | Backend: REQUESTED, IN_DISCUSSION, ACCEPTED, CONFIRMED, COMPLETED, CANCELLED, REJECTED, DISPUTED. UI labels: REQUESTED = Pending, REJECTED = Declined, CONFIRMED = In Progress. |
| D11 | Provider status | DRAFT, SUBMITTED, PENDING_VERIFICATION (shown "Under Review"), MORE_INFO_REQUIRED, VERIFIED (shown "Approved"), REJECTED, SUSPENDED, INACTIVE. |
| D12 | Money | Rent goes through Paystack. Service and goods payments happen off-platform and never enter the rent ledger. |
| D13 | Build order | Accommodation core first (occupancy before payments), then services, marketplace and public site. |

## Additions needed in the data model
The source entity lists cover accommodation only. Also model: `provider_profiles`, `service_categories`, `services`, `portfolio_items`, `provider_verifications`, `provider_payment_details` (encrypted), `service_requests`, `analytics_events`, `marketplace_listings`, `announcements`, `reports`.

## Owner decisions, 1 Jan 2027 (override earlier proposals; not yet built unless PROGRESS says so)
- Full rent payments split to the landlord automatically through Paystack.
- Instalments are flexible. Money is held until the rent is complete, then paid to the landlord. Deadline: 2 weeks from the first instalment.
- A part-payer does not hold the room: someone paying in full can take it. The part-payer is offered another room or a refund.
- Refunds are decided case by case by an admin.
- Students pay the agent fee. Admin sets the fee and the Nexa Verse commission (a share of that fee) from the dashboard.
- Listing evidence: ownership document, staff visit, utility bill. One admin may approve without all of them, with a written reason.
- Room disputes need two admins to agree.
- Service provider verification: government ID, samples of past work, and student ID for student providers.

Open: legal advice on holding instalment money; recovery of refunds after a landlord has been paid.
- Nexa Verse takes a service charge on every booking AND renewal, with or without an agent. Admin sets it and the agent fee.
- Assumed: the student pays the service charge on top of rent; the Nexa Verse share of an agent fee is in addition to the service charge.
- Agents register, are approved by an admin and get an ID. They share links that fill it in; students are asked for an agent ID when paying (blank if none). Agent fee applies to new bookings with a valid ID, not renewals (assumed).
