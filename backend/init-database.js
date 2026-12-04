const fs = require('node:fs/promises');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const { pool } = require('./db');

async function initialize() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255) {
    throw new Error('Set ADMIN_EMAIL to a valid email address');
  }
  if (!password || password.length < 16 || Buffer.byteLength(password) > 72) {
    throw new Error('Set ADMIN_PASSWORD to at least 16 characters and at most 72 UTF-8 bytes');
  }

  const schema = await fs.readFile(path.join(__dirname, 'database.sql'), 'utf8');
  const whatsappSchema = await fs.readFile(path.join(__dirname, 'migrations/whatsapp-reservations.sql'), 'utf8');
  const accountsSchema = await fs.readFile(path.join(__dirname, 'migrations/account-profiles.sql'), 'utf8');
  const approvalSchema = await fs.readFile(path.join(__dirname, 'migrations/owner-approval.sql'), 'utf8');
  const archiveSchema = await fs.readFile(path.join(__dirname, 'migrations/property-archive.sql'), 'utf8');
  const chargeDetailsSchema = await fs.readFile(path.join(__dirname, 'migrations/booking-charge-details.sql'), 'utf8');
  const rateCurrencySchema = await fs.readFile(path.join(__dirname, 'migrations/property-rate-currency.sql'), 'utf8');
  const ownerCurrencySchema = await fs.readFile(path.join(__dirname, 'migrations/owner-currency.sql'), 'utf8');
  const ownerStripeSchema = await fs.readFile(path.join(__dirname, 'migrations/owner-stripe-connect.sql'), 'utf8');
  const guestStripeSchema = await fs.readFile(path.join(__dirname, 'migrations/guest-stripe-checkout.sql'), 'utf8');
  const guestStripeProductionSchema = await fs.readFile(path.join(__dirname, 'migrations/guest-stripe-production.sql'), 'utf8');
  const ownerWhatsAppSchema = await fs.readFile(path.join(__dirname, 'migrations/owner-whatsapp.sql'), 'utf8');
  const paymentLinksSchema = await fs.readFile(path.join(__dirname, 'migrations/booking-payment-links.sql'), 'utf8');
  const passwordHash = await bcrypt.hash(password, 12);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(schema);
    await client.query(whatsappSchema);
    await client.query(accountsSchema);
    await client.query(approvalSchema);
    await client.query(archiveSchema);
    await client.query(chargeDetailsSchema);
    await client.query(rateCurrencySchema);
    await client.query(ownerCurrencySchema);
    await client.query(ownerStripeSchema);
    await client.query(guestStripeSchema);
    await client.query(guestStripeProductionSchema);
    await client.query(ownerWhatsAppSchema);
    await client.query(paymentLinksSchema);
    await client.query(
      'INSERT INTO users (first_name, last_name, email, password, role) VALUES ($1, $2, $3, $4, $5)',
      ['Admin', 'LiftyLife', email, passwordHash, 'admin']
    );
    await client.query('COMMIT');
    console.log('Database initialized and administrator created');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

initialize()
  .catch((error) => {
    console.error('Database initialization failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
