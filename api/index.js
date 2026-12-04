const { initDatabase } = require('../server/src/db');
const { createApp } = require('../server/src/app');

let appPromise = null;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const db = await initDatabase();
      return createApp(db);
    })().catch((err) => {
      appPromise = null;
      throw err;
    });
  }
  return appPromise;
}

module.exports = async (req, res) => {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (err) {
    console.error('[SMBS Serverless Init Error]', err);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: 'Server database is not configured or temporarily unavailable.',
      })
    );
  }
};
