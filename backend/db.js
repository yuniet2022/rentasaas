const { Pool } = require('pg');
require('dotenv').config();

const localConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'liftylife',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password',
};

const config = process.env.DATABASE_URL
  ? { connectionString: process.env.DATABASE_URL }
  : localConfig;

if (process.env.DATABASE_CA_CERT) {
  if (config.connectionString) {
    const url = new URL(config.connectionString);
    for (const option of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert']) {
      url.searchParams.delete(option);
    }
    config.connectionString = url.toString();
  }
  config.ssl = {
    ca: process.env.DATABASE_CA_CERT,
    rejectUnauthorized: true,
  };
}

const pool = new Pool(config);

// Test connection
pool.on('connect', () => {
  console.log('Connected to PostgreSQL database');
});

pool.on('error', (err) => {
  console.error('PostgreSQL connection error:', err);
});

module.exports = {
  query: (text, params) => pool.query(text, params),
  pool
};
