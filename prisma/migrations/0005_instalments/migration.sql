ALTER TABLE bookings DROP CONSTRAINT bookings_status_check;
ALTER TABLE bookings ADD CONSTRAINT bookings_status_check CHECK (status IN ('HELD','PAYING','CONFIRMED','ACTIVATED','EXPIRED','CANCELLED','DISPLACED','LAPSED','EXCEPTION'));
ALTER TABLE bookings ADD COLUMN paid bigint NOT NULL DEFAULT 0, ADD COLUMN pay_deadline timestamptz, ADD COLUMN occupancy_id uuid REFERENCES occupancies;
CREATE UNIQUE INDEX one_confirmed_per_bed ON bookings (bedspace_id) WHERE status='CONFIRMED';
