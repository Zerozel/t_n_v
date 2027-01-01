ALTER TABLE properties ADD COLUMN agent_id uuid REFERENCES users;
ALTER TABLE bookings ADD COLUMN agent_id uuid REFERENCES users, ADD COLUMN agent_earns bigint NOT NULL DEFAULT 0, ADD COLUMN agent_paid_at timestamptz, ADD COLUMN agent_paid_reference text;
