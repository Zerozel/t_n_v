-- Promotion money is kept apart from rent and ledger tables. Balances are always calculated, never stored.
ALTER TABLE files ADD COLUMN sha256 text;
CREATE TABLE promo_settings (id int PRIMARY KEY CHECK (id=1), status text NOT NULL DEFAULT 'OFF' CHECK (status IN ('ACTIVE','PAUSED','OFF')),
  reward bigint NOT NULL DEFAULT 0 CHECK (reward>=0), min_withdrawal bigint NOT NULL DEFAULT 100000 CHECK (min_withdrawal>0));
INSERT INTO promo_settings (id) VALUES (1);
CREATE TABLE promo_deposits (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount bigint NOT NULL CHECK (amount>0), reference text NOT NULL UNIQUE, admin_id uuid NOT NULL REFERENCES users, at timestamptz NOT NULL DEFAULT now());
CREATE TABLE promo_submissions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users, property_id uuid REFERENCES properties,
  name text NOT NULL, address text NOT NULL, area text NOT NULL, details text, lodge_key text, reward bigint NOT NULL CHECK (reward>0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')), reason text, reviewed_by uuid REFERENCES users, reviewed_at timestamptz, at timestamptz NOT NULL DEFAULT now(), CHECK (reviewed_by<>user_id));
CREATE UNIQUE INDEX one_claim_per_new_lodge ON promo_submissions (lodge_key) WHERE status<>'REJECTED' AND lodge_key IS NOT NULL;
CREATE UNIQUE INDEX one_claim_per_user_house ON promo_submissions (user_id, property_id) WHERE status<>'REJECTED' AND property_id IS NOT NULL;
CREATE TABLE promo_media (submission_id uuid NOT NULL REFERENCES promo_submissions, file_id uuid NOT NULL REFERENCES files, kind text NOT NULL CHECK (kind IN ('FRONT','INTERIOR','VIDEO')), sha256 text NOT NULL, PRIMARY KEY (submission_id,file_id));
CREATE TABLE promo_banks (user_id uuid PRIMARY KEY REFERENCES users, bank_code text NOT NULL, bank_name text NOT NULL, account_enc bytea NOT NULL, last4 text NOT NULL, account_name text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','VERIFIED','REJECTED')), reviewed_by uuid REFERENCES users);
CREATE TABLE promo_withdrawals (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users, amount bigint NOT NULL CHECK (amount>0),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','PROCESSING','SUCCESSFUL','FAILED','REJECTED')), reference text UNIQUE, note text, at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX one_open_withdrawal ON promo_withdrawals (user_id) WHERE status IN ('PENDING','APPROVED','PROCESSING');
CREATE TRIGGER promo_deposits_frozen BEFORE UPDATE OR DELETE ON promo_deposits FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER promo_sub_nodelete BEFORE DELETE ON promo_submissions FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER promo_wd_nodelete BEFORE DELETE ON promo_withdrawals FOR EACH ROW EXECUTE FUNCTION forbid_change();
CREATE TRIGGER n_submission AFTER UPDATE ON promo_submissions FOR EACH ROW EXECUTE FUNCTION notify_status('lodge submission');
CREATE TRIGGER n_withdrawal AFTER INSERT OR UPDATE ON promo_withdrawals FOR EACH ROW EXECUTE FUNCTION notify_status('reward withdrawal');
