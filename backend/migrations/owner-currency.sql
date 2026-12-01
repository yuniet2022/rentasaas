ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_currency VARCHAR(3)
  CHECK (preferred_currency IN ('USD', 'CLP'));
