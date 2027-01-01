CREATE TABLE fee_settings (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, charge_flat bigint NOT NULL CHECK (charge_flat>=0), charge_bps int NOT NULL CHECK (charge_bps BETWEEN 0 AND 10000),
  agent_flat bigint NOT NULL CHECK (agent_flat>=0), agent_bps int NOT NULL CHECK (agent_bps BETWEEN 0 AND 10000), share_bps int NOT NULL CHECK (share_bps BETWEEN 0 AND 10000),
  set_by uuid REFERENCES users, at timestamptz NOT NULL DEFAULT now());
INSERT INTO fee_settings (charge_flat,charge_bps,agent_flat,agent_bps,share_bps) VALUES (0,0,0,0,0);
CREATE TRIGGER fee_settings_frozen BEFORE UPDATE OR DELETE ON fee_settings FOR EACH ROW EXECUTE FUNCTION forbid_change();
ALTER TABLE bookings ADD COLUMN rent bigint, ADD COLUMN service_charge bigint NOT NULL DEFAULT 0, ADD COLUMN agent_fee bigint NOT NULL DEFAULT 0;
UPDATE bookings SET rent=price;
ALTER TABLE bookings ALTER COLUMN rent SET NOT NULL, ADD CHECK (price=rent+service_charge+agent_fee);
CREATE TABLE dispute_votes (dispute_id uuid REFERENCES disputes, admin_id uuid REFERENCES users, outcome text NOT NULL, reason text NOT NULL, PRIMARY KEY (dispute_id, admin_id));
