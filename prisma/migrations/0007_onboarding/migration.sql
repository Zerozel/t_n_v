ALTER TABLE properties ADD COLUMN visited_on date, ADD COLUMN visit_notes text, ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE property_documents (property_id uuid NOT NULL REFERENCES properties, file_id uuid NOT NULL REFERENCES files,
  kind text NOT NULL CHECK (kind IN ('OWNERSHIP','UTILITY_BILL')), PRIMARY KEY (property_id, file_id));
ALTER TABLE sessions ADD COLUMN mfa boolean NOT NULL DEFAULT false;
