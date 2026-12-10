const { createClient } = require('@supabase/supabase-js');
const { isSupabaseStorageConfigured } = require('./supabaseStorage');

const REALTIME_TABLES = [
  'shop_settings',
  'products',
  'stock_movements',
  'customers',
  'sales',
  'sale_items',
  'customer_payments',
  'banana_intakes',
  'banana_intake_items',
  'banana_settlements',
];

function createRealtimeHub(db) {
  const clients = new Set();
  let supabaseClient = null;
  let supabaseChannel = null;
  let supabaseStatus = 'disabled';

  function broadcast(payload) {
    const data = `event: change\ndata: ${JSON.stringify({
      ...payload,
      ts: Date.now(),
    })}\n\n`;
    for (const res of clients) {
      try {
        res.write(data);
      } catch {
        clients.delete(res);
      }
    }
  }

  function startSupabaseListener() {
    if (process.env.VERCEL || db.dialect !== 'postgres' || !isSupabaseStorageConfigured()) {
      return;
    }

    try {
      supabaseClient = createClient(
        String(process.env.SUPABASE_URL || '').trim(),
        String(process.env.SUPABASE_SECRET_KEY || '').trim(),
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
          },
        }
      );
      const channel = supabaseClient.channel('smbs-all-tables');

      for (const table of REALTIME_TABLES) {
        channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table },
          (payload) => {
            broadcast({
              source: 'supabase',
              table,
              eventType: payload.eventType,
            });
          }
        );
      }

      supabaseChannel = channel.subscribe((status) => {
        supabaseStatus = status;
      });
    } catch (err) {
      supabaseStatus = `error: ${err.message}`;
      console.warn('[SMBS Realtime] Failed to subscribe to Supabase Realtime:', err.message);
    }
  }

  // Fallback/instant broadcast on successful API writes (covers SQLite mode & immediate UI updates)
  function apiMutationNotifier(req, res, next) {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      return next();
    }

    res.on('finish', () => {
      if (res.statusCode < 200 || res.statusCode >= 300) return;
      const p = req.path || '';
      if (p.startsWith('/products')) {
        broadcast({ source: 'api', table: 'products', eventType: req.method });
        if (p.includes('/stock')) {
          broadcast({ source: 'api', table: 'stock_movements', eventType: req.method });
        }
      } else if (p.startsWith('/customers')) {
        broadcast({ source: 'api', table: 'customers', eventType: req.method });
        if (p.endsWith('/pay')) {
          broadcast({ source: 'api', table: 'customer_payments', eventType: req.method });
        }
      } else if (p.startsWith('/sales')) {
        broadcast({ source: 'api', table: 'sales', eventType: req.method });
        broadcast({ source: 'api', table: 'products', eventType: 'UPDATE' });
        broadcast({ source: 'api', table: 'stock_movements', eventType: 'INSERT' });
        broadcast({ source: 'api', table: 'customers', eventType: 'UPDATE' });
      } else if (p.startsWith('/banana')) {
        broadcast({ source: 'api', table: 'banana_intakes', eventType: req.method });
        broadcast({ source: 'api', table: 'banana_intake_items', eventType: req.method });
        broadcast({ source: 'api', table: 'banana_settlements', eventType: req.method });
        broadcast({ source: 'api', table: 'customers', eventType: 'UPDATE' });
      } else if (p.startsWith('/settings')) {
        broadcast({ source: 'api', table: 'shop_settings', eventType: 'UPDATE' });
      }
    });

    next();
  }

  function sseHandler(req, res) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    clients.add(res);
    res.write(
      `event: connected\ndata: ${JSON.stringify({
        ok: true,
        dialect: db.dialect,
        supabaseStatus,
        tables: REALTIME_TABLES,
      })}\n\n`
    );

    const keepalive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepalive);
        clients.delete(res);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(keepalive);
      clients.delete(res);
    });
  }

  async function close() {
    for (const res of clients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    clients.clear();
    if (supabaseClient && supabaseChannel) {
      await supabaseClient.removeChannel(supabaseChannel);
      await supabaseClient.realtime.disconnect();
    }
  }

  startSupabaseListener();

  return {
    REALTIME_TABLES,
    apiMutationNotifier,
    sseHandler,
    getStatus: () => ({
      clients: clients.size,
      supabaseStatus,
      tables: REALTIME_TABLES,
    }),
    close,
  };
}

module.exports = { createRealtimeHub, REALTIME_TABLES };
