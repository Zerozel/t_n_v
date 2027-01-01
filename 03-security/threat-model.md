# Threat model (Stage 1, awaiting approval)

**Protect:** identity documents, bank details, occupancy rights, money, audit history.
**Trust boundaries:** client → API; API → database and file storage; Paystack → webhook; admin → API.

| Threat | Control | Test |
|---|---|---|
| Reading others' records by changing IDs | Role and record-relationship check on every endpoint | AT02 |
| Account takeover | Argon2id, rate limits, rotating refresh tokens with reuse revocation, admin MFA | Stage 2 |
| Private file exposure | Private by default; short-lived signed URL after permission check | AT18, AT17 |
| Fake landlord or property | Authority evidence, independent verification before listing | AT04 |
| Double allocation, including races | Exclusion and unique constraints, transactions | AT01, AT15 |
| Forged, replayed or altered payment | Signature check, unique event ID, server-side verification and amount | AT05, AT06, AT16 |
| Paid but not allocated | Keep payment, mark EXCEPTION, reconcile | AT11, AT14 |
| Insider rewrites history | Append-only triggers, separate duties, audit reason | Stage 2, 7 |
| Malicious upload | Type, size and content checks; random storage names | Stage 3 |
| Scraping and abuse | Rate limits, pagination, contact details withheld | Stage 6, 10 |

**Not enforced by the schema:** the API must connect as a database role that does not own the tables (so it cannot disable triggers); separation of duties, status transitions and field encryption belong in the backend; `bookings` must also be checked against active occupancies inside one locked transaction.

**Residual risks:** collusion between field officer and landlord; stolen admin device; legal review of data protection is still open (Q11).
