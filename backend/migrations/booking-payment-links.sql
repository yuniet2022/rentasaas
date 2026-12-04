CREATE TABLE IF NOT EXISTS booking_payment_links (
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  provider TEXT NOT NULL CHECK (provider IN ('paypal','mercadopago','webpay')),
  url TEXT NOT NULL,
  PRIMARY KEY (booking_id, provider)
);
