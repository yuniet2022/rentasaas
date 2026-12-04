CREATE TABLE IF NOT EXISTS owner_stripe_accounts (
  owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('test', 'live')),
  account_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (owner_id, mode)
);
