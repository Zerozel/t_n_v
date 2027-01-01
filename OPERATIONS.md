# Running Nexa Verse

## Before launch (not done)
- Build and run everything; add end-to-end tests; commit lockfiles.
- Choose an email provider (sign-up fails in production without one).
- Run the API as a database user that does not own the tables.
- HTTPS, secrets outside the repository, one API instance, persistent disk for uploads.
- Uptime alert on /health and an alert on error logs.
- Restore a backup once. Independent security review.

## Daily
- Admin queue: payment problems, disputes, tenancies past their end date.
- Confirm last night's backup exists.

## Weekly
- Compare Paystack's transactions with the ledger.

## Monthly
- `npm audit` and apply security patches. Test a restore.
