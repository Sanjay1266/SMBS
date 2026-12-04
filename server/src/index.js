const fs = require('node:fs');
const path = require('node:path');

const envPath = path.resolve(__dirname, '../../.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const { initDatabase } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT || 3001);
const HOST = process.env.HOST || '127.0.0.1';

async function start() {
  const db = await initDatabase();
  const app = createApp(db);

  app.listen(PORT, HOST, () => {
    console.log(`SMBS Agro-Shop server listening at http://${HOST}:${PORT} (db: ${db.dialect})`);
  });
}

start().catch((err) => {
  console.error('Failed to start SMBS server:', err);
  process.exit(1);
});
