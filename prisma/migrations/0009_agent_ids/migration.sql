-- The code works only once an admin has approved the agent. properties.agent_id (0008) is no longer used.
CREATE TABLE agent_profiles (user_id uuid PRIMARY KEY REFERENCES users, code citext NOT NULL UNIQUE, approved_by uuid REFERENCES users, approved_at timestamptz);
