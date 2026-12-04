CREATE TABLE IF NOT EXISTS guest_stripe_checkouts (
  booking_id INTEGER PRIMARY KEY REFERENCES bookings(id),
  account_id TEXT NOT NULL,
  request_key UUID NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency VARCHAR(3) NOT NULL CHECK (currency IN ('USD', 'CLP')),
  session_id TEXT UNIQUE,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'expired', 'paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guest_stripe_checkout_pending
  ON guest_stripe_checkouts (checked_at) WHERE state = 'pending' AND session_id IS NOT NULL;
