CREATE TABLE IF NOT EXISTS owner_whatsapp_accounts (
  owner_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  phone_number_id VARCHAR(30) NOT NULL UNIQUE,
  display_phone VARCHAR(35) NOT NULL,
  access_token_encrypted TEXT NOT NULL,
  template_name VARCHAR(100) NOT NULL,
  template_language VARCHAR(10) NOT NULL
);

ALTER TABLE booking_whatsapp_messages ADD COLUMN IF NOT EXISTS sender_owner_id INTEGER REFERENCES users(id);
UPDATE booking_whatsapp_messages m SET status='failed'
FROM bookings b JOIN properties p ON p.id=b.property_id
WHERE m.booking_id=b.id AND m.sender_owner_id IS NULL AND p.owner_id IS NOT NULL AND m.status='pending';
