const express = require('express');
const { hashPassword, verifyPassword } = require('../db');
const {
  createSession,
  getSessionAdmin,
  requireAuth,
  setSessionCookie,
  clearSessionCookie,
} = require('../auth');

function createAuthRouter(db) {
  const router = express.Router();
  const auth = requireAuth(db);

  router.get('/auth/status', async (_req, res) => {
    const row = await db.get('SELECT COUNT(*) AS count FROM admins');
    return res.json({ needsSetup: Number(row.count) === 0 });
  });

  router.post('/auth/setup', async (req, res) => {
    const row = await db.get('SELECT COUNT(*) AS count FROM admins');
    if (Number(row.count) > 0) {
      return res.status(403).json({ error: 'Admin account is already configured.' });
    }

    const username = String(req.body?.username || '').trim();
    const displayName = String(req.body?.displayName || 'Shop Admin').trim();
    const password = String(req.body?.password || '');

    if (!username || username.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }

    const info = await db.run(
      'INSERT INTO admins (username, display_name, password_hash) VALUES (?, ?, ?)',
      username,
      displayName || 'Shop Admin',
      hashPassword(password)
    );
    const adminId = info.lastInsertRowid;

    const session = await createSession(db, adminId);
    setSessionCookie(res, session.token);

    return res.status(201).json({
      admin: {
        id: adminId,
        username,
        displayName: displayName || 'Shop Admin',
      },
    });
  });

  router.post('/auth/login', async (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const whereClause =
      db.dialect === 'postgres' ? 'LOWER(username) = LOWER(?)' : 'username = ?';
    const admin = await db.get(
      `SELECT id, username, display_name, password_hash FROM admins WHERE ${whereClause}`,
      username
    );

    if (!admin || !verifyPassword(password, admin.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const session = await createSession(db, Number(admin.id));
    setSessionCookie(res, session.token);

    return res.json({
      admin: {
        id: Number(admin.id),
        username: admin.username,
        displayName: admin.display_name,
      },
    });
  });

  router.post('/auth/logout', async (req, res) => {
    const admin = await getSessionAdmin(db, req);
    if (admin?.token) {
      await db.run('DELETE FROM sessions WHERE token = ?', admin.token);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  router.get('/auth/me', async (req, res) => {
    const admin = await getSessionAdmin(db, req);
    if (!admin) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    return res.json({
      admin: {
        id: admin.id,
        username: admin.username,
        displayName: admin.displayName,
      },
    });
  });

  router.put('/auth/password', auth, async (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const displayName = String(req.body?.displayName || '').trim();

    if (!currentPassword || newPassword.length < 6) {
      return res.status(400).json({
        error: 'Current password is required and new password must be at least 6 characters.',
      });
    }

    const admin = await db.get('SELECT id, password_hash FROM admins WHERE id = ?', req.admin.id);
    if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const nextHash = hashPassword(newPassword);
    if (displayName) {
      await db.run(
        'UPDATE admins SET password_hash = ?, display_name = ? WHERE id = ?',
        nextHash,
        displayName,
        req.admin.id
      );
    } else {
      await db.run('UPDATE admins SET password_hash = ? WHERE id = ?', nextHash, req.admin.id);
    }

    return res.json({ ok: true, message: 'Password updated successfully.' });
  });

  router.get('/settings', auth, async (_req, res) => {
    const settings = await db.get('SELECT * FROM shop_settings WHERE id = 1');
    return res.json({ settings });
  });

  router.put('/settings', auth, async (req, res) => {
    const shopName = String(req.body?.shop_name || '').trim();
    const tagline = String(req.body?.tagline || '').trim();
    const address = String(req.body?.address || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const gstin = String(req.body?.gstin || '').trim();

    if (!shopName) {
      return res.status(400).json({ error: 'Shop name is required.' });
    }

    await db.run(
      `UPDATE shop_settings
       SET shop_name = ?, tagline = ?, address = ?, phone = ?, gstin = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = 1`,
      shopName,
      tagline,
      address,
      phone,
      gstin
    );

    const settings = await db.get('SELECT * FROM shop_settings WHERE id = 1');
    return res.json({ settings });
  });

  return router;
}

module.exports = { createAuthRouter };
