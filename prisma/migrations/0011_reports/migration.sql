ALTER TABLE reports ADD COLUMN resolved_at timestamptz, ADD COLUMN resolved_by uuid REFERENCES users, ADD COLUMN resolution text;
