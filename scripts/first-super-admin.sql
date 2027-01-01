-- Run once: psql "$DATABASE_URL" -v email=you@example.com -f scripts/first-super-admin.sql
-- The person must already have signed up and verified their email.
INSERT INTO user_roles (user_id, role)
SELECT id, r::role_name FROM users, unnest(ARRAY['SUPER_ADMIN','ADMIN']) r WHERE email = :'email' AND verified_at IS NOT NULL
ON CONFLICT DO NOTHING;
