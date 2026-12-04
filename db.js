require('dotenv').config();
const { Pool } = require('pg');

const isProduction = Boolean(process.env.DATABASE_URL);

const pool = isProduction
    ? new Pool({
          connectionString: process.env.DATABASE_URL,
          ssl: { rejectUnauthorized: false },
          connectionTimeoutMillis: 10000, // Waits up to 10s for Neon to wake from idle sleep
          idleTimeoutMillis: 30000,
      })
    : new Pool({
          user: 'postgres',
          host: 'localhost',
          database: 'cryptachat_db',
          password: 'postgres123', // Keep your local psql password here if needed
          port: 5432,
      });

module.exports = pool;