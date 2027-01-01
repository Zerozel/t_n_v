# Handoff: from this code to launch

State: starter code. Only `core/` tests have ever run. The API and web app have never been installed or built, so expect errors.
 
## Path (do in order, commit after each)
1. **Install.** Node 22, PostgreSQL 16. `cd core && npm test`; `cd ../api && npm install`; `cd ../web && npm install`. Commit the lockfiles.
2. **Database.** Set `DATABASE_URL` to the owner user, then from `api/`: `npx prisma migrate deploy --schema ../prisma/schema.prisma`. Then run `scripts/app-role.sql`.
3. **Prisma client.** `npx prisma db pull` and `npx prisma generate` with `--schema ../prisma/schema.prisma`. Fix the client output path if the API cannot import it.
4. **Configure.** Copy `api/.env.example` to `api/.env` (nexa_app user, random JWT_SECRET, `openssl rand -hex 32` for MFA_KEY, Paystack TEST key).
5. **Build and start.** `api`: `npm run build && npm start`. `web`: `npm run dev` (port 3001).
6. **First admins.** Sign up two people, verify, run `scripts/first-super-admin.sql` for each, set up login codes on the Admin page, then set fees.
7. **Walk every flow** with test money: onboarding, tenants, booking, instalments, agent ID, renewal, dispute, refund, move, services, visits. Write an automated test for each.
8. **Harden.** httpOnly cookies instead of sessionStorage (with CSRF protection), object storage and malware scan, block reuse of TOTP at enrolment, check Paystack subaccount and split fields against current docs.
9. **Launch.** HTTPS host, one API instance, scheduled `scripts/backup.sh` and a tested restore, alerts, privacy policy and terms, legal advice on holding money, independent security review. See OPERATIONS.md.

## Not built
Goods marketplace, announcements, homepage, Android app (all after MVP). SMS sign-in.

## If you use an AI tool
Claude Code or Copilot: open the repository and send one step at a time:
"Read HANDOFF.md, AGENTS.md, DECISIONS.md and PROGRESS.md. Do step N only. Do not add features, change money rules, use live keys or deploy. Run what you change, and record it in PROGRESS.md."

Check its work: it must show commands it ran and their output. Never paste secrets into a chat.

## If you run it yourself
Follow the steps above. When something fails, give the exact command and full error to your AI tool.

## Rewards promotion (migration 0014)
Test in this order: record a deposit, set reward and minimum, set Active, submit as a student, approve, add and verify bank, withdraw, mark failed, then successful. Also try: duplicate lodge, reused photo, empty pool, two approvals at once.
Check that videos up to 30 MB upload through the web proxy (if not, send uploads straight to the API). Duplicate media detection catches identical files only. Videos need storage and bandwidth budget.
