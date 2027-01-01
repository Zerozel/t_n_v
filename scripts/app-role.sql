-- Run as the database owner AFTER migrations. The API connects as nexa_app, which cannot alter tables or disable triggers.
-- psql "$OWNER_URL" -v pw="'choose-a-password'" -f scripts/app-role.sql
CREATE ROLE nexa_app LOGIN PASSWORD :pw;
GRANT USAGE ON SCHEMA public TO nexa_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nexa_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nexa_app;
