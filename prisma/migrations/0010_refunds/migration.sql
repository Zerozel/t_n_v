ALTER TABLE bookings ADD COLUMN refunded_at timestamptz, ADD COLUMN refund_reference text, ADD COLUMN moved_at timestamptz;
