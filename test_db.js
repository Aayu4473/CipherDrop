const pool = require('./db');

async function checkConnection() {
    try {
        const result = await pool.query('SELECT table_name FROM information_schema.tables WHERE table_schema = \'public\';');
        console.log('--- DATABASE CONNECTION SUCCESSFUL ---');
        console.log('Tables found in database:');
        result.rows.forEach(row => console.log(' ->', row.table_name));
        process.exit(0);
    } catch (err) {
        console.error('Database Connection Error:', err.message);
        process.exit(1);
    }
}

checkConnection();