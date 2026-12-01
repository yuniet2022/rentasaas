ALTER TABLE properties ADD COLUMN IF NOT EXISTS rate_currency VARCHAR(3)
  CHECK (rate_currency IN ('USD', 'CLP'));
