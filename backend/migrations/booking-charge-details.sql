ALTER TABLE bookings ADD COLUMN IF NOT EXISTS charge_currency VARCHAR(3)
  CHECK (charge_currency IN ('USD', 'CLP'));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_collector VARCHAR(20)
  CHECK (payment_collector IN ('lodging', 'booking', 'unknown'));
