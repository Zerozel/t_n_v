ALTER TABLE properties ADD COLUMN facilities text[] NOT NULL DEFAULT '{}';
CREATE TABLE inspections (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), student_id uuid NOT NULL REFERENCES users, bedspace_id uuid NOT NULL REFERENCES bedspaces,
  preferred_at timestamptz NOT NULL, note text, status text NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','SCHEDULED','DONE','CANCELLED')));
CREATE TABLE notifications (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, user_id uuid NOT NULL REFERENCES users, dedupe text UNIQUE,
  subject text NOT NULL, sent_at timestamptz, attempts int NOT NULL DEFAULT 0);
CREATE FUNCTION notify_status() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE r jsonb := to_jsonb(NEW); BEGIN
  IF TG_OP='UPDATE' AND to_jsonb(OLD)->>'status' = r->>'status' THEN RETURN NEW; END IF;
  INSERT INTO notifications (user_id,subject) VALUES (coalesce(r->>'student_id', r->>'requester_id', r->>'user_id')::uuid,
    'Your ' || TG_ARGV[0] || ' is now: ' || lower(replace(r->>'status','_',' ')));
  RETURN NEW; END $$;
CREATE TRIGGER n_booking AFTER UPDATE ON bookings FOR EACH ROW EXECUTE FUNCTION notify_status('booking');
CREATE TRIGGER n_claim AFTER UPDATE ON occupancy_claims FOR EACH ROW EXECUTE FUNCTION notify_status('room claim');
CREATE TRIGGER n_inspect AFTER UPDATE ON inspections FOR EACH ROW EXECUTE FUNCTION notify_status('inspection');
CREATE TRIGGER n_provider AFTER UPDATE ON provider_profiles FOR EACH ROW EXECUTE FUNCTION notify_status('provider application');
CREATE TRIGGER n_request AFTER UPDATE ON service_requests FOR EACH ROW EXECUTE FUNCTION notify_status('service request');
