CREATE TABLE IF NOT EXISTS workspaces (
    id uuid PRIMARY KEY, name text NOT NULL, revision bigint NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS operators (
    id uuid PRIMARY KEY, workspace uuid NOT NULL REFERENCES workspaces(id),
    name text NOT NULL, email text UNIQUE, password text, role text NOT NULL CHECK (role IN ('Owner','Operator'))
);
CREATE TABLE IF NOT EXISTS sessions (
    token text PRIMARY KEY, operator uuid NOT NULL REFERENCES operators(id),
    expires timestamptz NOT NULL DEFAULT now() + interval '12 hours'
);
CREATE TABLE IF NOT EXISTS invites (
    code text PRIMARY KEY, workspace uuid NOT NULL REFERENCES workspaces(id),
    expires timestamptz NOT NULL DEFAULT now() + interval '24 hours'
);
CREATE TABLE IF NOT EXISTS cases (
    id uuid PRIMARY KEY, workspace uuid NOT NULL REFERENCES workspaces(id),
    number bigint GENERATED ALWAYS AS IDENTITY (START WITH 1042), title text NOT NULL,
    source text NOT NULL, transcript text NOT NULL, translation text NOT NULL DEFAULT '',
    location text NOT NULL DEFAULT '', language text NOT NULL DEFAULT 'English',
    priority text NOT NULL, evidence jsonb NOT NULL, dropped boolean NOT NULL,
    state text NOT NULL DEFAULT 'Open', created timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE cases ADD COLUMN IF NOT EXISTS assignee uuid REFERENCES operators(id);
CREATE INDEX IF NOT EXISTS workspace_cases ON cases(workspace, created DESC);
CREATE TABLE IF NOT EXISTS audit (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, workspace uuid NOT NULL REFERENCES workspaces(id),
    subject uuid NOT NULL REFERENCES cases(id), actor uuid NOT NULL REFERENCES operators(id),
    action text NOT NULL, note text NOT NULL, created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workspace_audit ON audit(workspace, id DESC);
