ALTER TABLE landlord_profiles ADD COLUMN paystack_subaccount text;
ALTER TABLE payment_intents ADD COLUMN split boolean NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN paid_out_at timestamptz, ADD COLUMN payout_reference text;
CREATE TABLE provider_documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), provider_id uuid NOT NULL REFERENCES provider_profiles,
  file_id uuid NOT NULL REFERENCES files, kind text NOT NULL CHECK (kind IN ('GOVERNMENT_ID','STUDENT_ID','WORK_SAMPLE')), at timestamptz NOT NULL DEFAULT now());
