ALTER TABLE guest_stripe_checkouts ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'test'
  CHECK (mode IN ('test', 'live'));
ALTER TABLE guest_stripe_checkouts ADD COLUMN IF NOT EXISTS payment_intent_id TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
    WHERE conrelid='guest_stripe_checkouts'::regclass AND conname='guest_stripe_checkouts_booking_mode_key') THEN
    ALTER TABLE guest_stripe_checkouts DROP CONSTRAINT guest_stripe_checkouts_pkey;
    ALTER TABLE guest_stripe_checkouts ADD CONSTRAINT guest_stripe_checkouts_booking_mode_key PRIMARY KEY (booking_id, mode);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS guest_stripe_payment_intent ON guest_stripe_checkouts (payment_intent_id)
  WHERE payment_intent_id IS NOT NULL;
