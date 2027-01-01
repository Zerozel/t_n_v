-- Stage 1. NOT YET RUN against PostgreSQL. Money is in kobo (bigint).
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE FUNCTION forbid_change() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION '% on % is not allowed', TG_OP, TG_TABLE_NAME; END $$;

-- Identity
CREATE TYPE role_name AS ENUM ('STUDENT','LANDLORD','PROPERTY_MANAGER','SERVICE_PROVIDER','AGENT','ADMIN','FINANCE_ADMIN','SUG_REPRESENTATIVE','SUPER_ADMIN');
CREATE TABLE users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), full_name text NOT NULL, email citext UNIQUE, phone text UNIQUE,
  password_hash text NOT NULL, verified_at timestamptz, mfa_secret_enc bytea, status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now(), CHECK (email IS NOT NULL OR phone IS NOT NULL));
CREATE TABLE user_roles (user_id uuid REFERENCES users, role role_name, granted_by uuid REFERENCES users, PRIMARY KEY (user_id, role));
CREATE TABLE role_permissions (role role_name, permission text, PRIMARY KEY (role, permission));
CREATE TABLE sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users, family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, revoked_at timestamptz);
CREATE TABLE one_time_tokens (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, purpose text NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz);
CREATE TABLE audit_logs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor_id uuid REFERENCES users, action text NOT NULL,
  entity text NOT NULL, entity_id uuid, before jsonb, after jsonb, reason text, request_id text, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE student_profiles (user_id uuid PRIMARY KEY REFERENCES users, institution text NOT NULL, matric_no citext NOT NULL, verified_at timestamptz, UNIQUE (institution, matric_no));
CREATE TABLE landlord_profiles (user_id uuid PRIMARY KEY REFERENCES users, identity_verified_at timestamptz, payout_details_enc bytea);

-- Files: private unless explicitly public
CREATE TABLE files (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES users, storage_key text NOT NULL UNIQUE,
  mime text NOT NULL, bytes bigint NOT NULL, is_public boolean NOT NULL DEFAULT false);

-- Property: verification and visibility are separate; occupancy is derived (D8)
CREATE TYPE verification AS ENUM ('DRAFT','PENDING','VERIFIED','REJECTED','SUSPENDED','DISPUTED','INACTIVE');
CREATE TABLE properties (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, name text NOT NULL, address text NOT NULL, area text NOT NULL,
  lat numeric(9,6), lng numeric(9,6), landlord_id uuid REFERENCES landlord_profiles, verification verification NOT NULL DEFAULT 'DRAFT',
  listed boolean NOT NULL DEFAULT false, CHECK (NOT listed OR (verification='VERIFIED' AND landlord_id IS NOT NULL)));
CREATE TABLE property_authorizations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid NOT NULL REFERENCES properties, user_id uuid NOT NULL REFERENCES users,
  kind text NOT NULL CHECK (kind IN ('OWNER','MANAGER')), evidence_file uuid REFERENCES files, approved_by uuid REFERENCES users, valid_from date NOT NULL, valid_to date);
CREATE TABLE buildings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid NOT NULL REFERENCES properties, code text NOT NULL, UNIQUE (property_id, code), UNIQUE (id, property_id));
CREATE TABLE rooms (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), property_id uuid NOT NULL REFERENCES properties, building_id uuid, floor int,
  code text NOT NULL, room_type text NOT NULL, is_shared boolean NOT NULL DEFAULT false, verification verification NOT NULL DEFAULT 'DRAFT',
  listed boolean NOT NULL DEFAULT false, out_of_service text CHECK (out_of_service IN ('MAINTENANCE','UNAVAILABLE')),
  UNIQUE (property_id, code), FOREIGN KEY (building_id, property_id) REFERENCES buildings (id, property_id),
  CHECK (NOT listed OR verification='VERIFIED'));
-- Every room has at least one bedspace; a single room has exactly one.
CREATE TABLE bedspaces (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), room_id uuid NOT NULL REFERENCES rooms, label text NOT NULL, UNIQUE (room_id, label));
CREATE FUNCTION check_shared() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  PERFORM 1 FROM rooms WHERE id=NEW.room_id FOR UPDATE;
  IF NOT (SELECT is_shared FROM rooms WHERE id=NEW.room_id) AND EXISTS (SELECT 1 FROM bedspaces WHERE room_id=NEW.room_id AND id<>NEW.id)
  THEN RAISE EXCEPTION 'room is not shared'; END IF; RETURN NEW; END $$;
CREATE TRIGGER bedspace_shared BEFORE INSERT OR UPDATE ON bedspaces FOR EACH ROW EXECUTE FUNCTION check_shared();
CREATE TABLE property_media (property_id uuid NOT NULL REFERENCES properties, room_id uuid REFERENCES rooms, file_id uuid NOT NULL REFERENCES files, PRIMARY KEY (property_id, file_id));
CREATE TABLE price_history (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bedspace_id uuid NOT NULL REFERENCES bedspaces, amount bigint NOT NULL CHECK (amount>0),
  effective_from date NOT NULL, approved_by uuid NOT NULL REFERENCES users, created_at timestamptz NOT NULL DEFAULT now());

-- Occupancy. Claims may conflict; confirmed occupancies may not.
CREATE TABLE occupancy_claims (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL REFERENCES student_profiles, bedspace_id uuid NOT NULL REFERENCES bedspaces,
  start_date date NOT NULL, end_date date, agreed_rent bigint CHECK (agreed_rent>0), recorded_by uuid NOT NULL REFERENCES users,
  status text NOT NULL DEFAULT 'CLAIMED' CHECK (status IN ('CLAIMED','PENDING_VERIFICATION','LANDLORD_ACKNOWLEDGED','CONFIRMED','DISPUTED','REJECTED_WITH_REASON')),
  decision_reason text, CHECK (status<>'REJECTED_WITH_REASON' OR decision_reason IS NOT NULL));
CREATE TABLE occupancies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL REFERENCES student_profiles, bedspace_id uuid NOT NULL REFERENCES bedspaces,
  claim_id uuid REFERENCES occupancy_claims, start_date date NOT NULL, end_date date NOT NULL CHECK (end_date>start_date),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','EXPIRED','TERMINATED')), disputed boolean NOT NULL DEFAULT false,
  EXCLUDE USING gist (bedspace_id WITH =, daterange(start_date,end_date,'[)') WITH &&));
-- Holdover: an ACTIVE record blocks the bedspace until exit is processed.
CREATE UNIQUE INDEX one_active_per_bed ON occupancies (bedspace_id) WHERE status='ACTIVE';
CREATE TABLE tenancy_periods (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), occupancy_id uuid NOT NULL REFERENCES occupancies, previous_id uuid UNIQUE REFERENCES tenancy_periods,
  start_date date NOT NULL, end_date date NOT NULL CHECK (end_date>start_date), rent bigint NOT NULL CHECK (rent>0), agreement_file uuid REFERENCES files,
  EXCLUDE USING gist (occupancy_id WITH =, daterange(start_date,end_date,'[)') WITH &&));
CREATE TABLE disputes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id uuid REFERENCES occupancy_claims, occupancy_id uuid REFERENCES occupancies,
  opened_by uuid NOT NULL REFERENCES users, status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','RESOLVED')), resolution text, resolved_by uuid REFERENCES users);
CREATE TABLE evidence (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), claim_id uuid REFERENCES occupancy_claims, dispute_id uuid REFERENCES disputes,
  file_id uuid REFERENCES files, statement text, submitted_by uuid NOT NULL REFERENCES users, CHECK (claim_id IS NOT NULL OR dispute_id IS NOT NULL));

-- Booking and money. Settlement, refund and commission tables wait for Q1, Q2, Q4.
CREATE TABLE bookings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL REFERENCES student_profiles, bedspace_id uuid NOT NULL REFERENCES bedspaces,
  price bigint NOT NULL CHECK (price>0), status text NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD','CONFIRMED','EXPIRED','CANCELLED','EXCEPTION')), hold_expires_at timestamptz NOT NULL);
CREATE UNIQUE INDEX one_hold_per_bed ON bookings (bedspace_id) WHERE status='HELD';
CREATE TABLE payment_intents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES bookings, occupancy_id uuid REFERENCES occupancies,
  amount bigint NOT NULL CHECK (amount>0), reference text NOT NULL UNIQUE, idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SUCCEEDED','FAILED','EXCEPTION')), CHECK (num_nonnulls(booking_id,occupancy_id)=1));
CREATE TABLE provider_events (provider text, event_id text, payload jsonb NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz, PRIMARY KEY (provider,event_id));
CREATE TABLE ledger_accounts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE);
CREATE TABLE ledger_transactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), intent_id uuid REFERENCES payment_intents, kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (intent_id, kind));
CREATE TABLE ledger_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), txn_id uuid NOT NULL REFERENCES ledger_transactions, account_id uuid NOT NULL REFERENCES ledger_accounts, amount bigint NOT NULL CHECK (amount<>0));
CREATE FUNCTION check_balance() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF (SELECT sum(amount) FROM ledger_entries WHERE txn_id=NEW.txn_id)<>0 THEN RAISE EXCEPTION 'unbalanced ledger transaction'; END IF; RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER ledger_balanced AFTER INSERT ON ledger_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_balance();

-- Services (no payments, D12)
CREATE TABLE provider_profiles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL UNIQUE REFERENCES users, display_name text NOT NULL, about text, area text,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','PENDING_VERIFICATION','MORE_INFO_REQUIRED','VERIFIED','REJECTED','SUSPENDED','INACTIVE')));
CREATE TABLE provider_verifications (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_id uuid NOT NULL REFERENCES provider_profiles, file_id uuid REFERENCES files, decision text, decided_by uuid REFERENCES users, reason text);
CREATE TABLE provider_payment_details (provider_id uuid PRIMARY KEY REFERENCES provider_profiles, details_enc bytea NOT NULL);
CREATE TABLE service_categories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name citext NOT NULL UNIQUE, active boolean NOT NULL DEFAULT true);
CREATE TABLE services (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_id uuid NOT NULL REFERENCES provider_profiles, category_id uuid NOT NULL REFERENCES service_categories, title text NOT NULL, description text);
CREATE TABLE portfolio_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_id uuid NOT NULL REFERENCES provider_profiles, file_id uuid NOT NULL REFERENCES files, caption text);
CREATE TABLE service_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), requester_id uuid NOT NULL REFERENCES users, service_id uuid NOT NULL REFERENCES services, message text,
  status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','IN_DISCUSSION','ACCEPTED','CONFIRMED','COMPLETED','CANCELLED','REJECTED','DISPUTED')));
CREATE TABLE reports (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reporter_id uuid NOT NULL REFERENCES users, entity text NOT NULL, entity_id uuid NOT NULL, reason text NOT NULL);
CREATE TABLE analytics_events (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, name text NOT NULL, entity_id uuid, at timestamptz NOT NULL DEFAULT now());

-- Append-only and no-delete guards
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['audit_logs','price_history','tenancy_periods','ledger_transactions','ledger_entries','evidence'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t||'_frozen', t); END LOOP;
  FOREACH t IN ARRAY ARRAY['occupancies','occupancy_claims','disputes','bookings','payment_intents','provider_events'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_change()', t||'_nodelete', t); END LOOP;
END $$;
