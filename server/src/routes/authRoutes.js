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

  router.get('/auth/status', (_req, res) => {
    const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
    return res.json({ needsSetup: adminCount === 0 });
  });

  router.post('/auth/setup', (req, res) => {
    const adminCount = db.prepare('SELECT COUNT(*) AS count FROM admins').get().count;
    if (adminCount > 0) {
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

    const info = db
      .prepare('INSERT INTO admins (username, display_name, password_hash) VALUES (?, ?, ?)')
      .run(username, displayName || 'Shop Admin', hashPassword(password));
    const adminId = Number(info.lastInsertRowid);

    const session = createSession(db, adminId);
    setSessionCookie(res, session.token);

    return res.status(201).json({
      admin: {
        id: adminId,
        username,
        displayName: displayName || 'Shop Admin',
      },
    });
  });

  router.post('/auth/login', (req, res) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '');

    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are required.' });
    }

    const admin = db
      .prepare('SELECT id, username, display_name, password_hash FROM admins WHERE username = ?')
      .get(username);

    if (!admin || !verifyPassword(password, admin.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password.' });
    }

    const session = createSession(db, admin.id);
    setSessionCookie(res, session.token);

    return res.json({
      admin: {
        id: admin.id,
        username: admin.username,
        displayName: admin.display_name,
      },
    });
  });

  router.post('/auth/logout', (req, res) => {
    const admin = getSessionAdmin(db, req);
    if (admin?.token) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(admin.token);
    }
    clearSessionCookie(res);
    return res.json({ ok: true });
  });

  router.get('/auth/me', (req, res) => {
    const admin = getSessionAdmin(db, req);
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

  router.put('/auth/password', auth, (req, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    const displayName = String(req.body?.displayName || '').trim();

    if (!currentPassword || newPassword.length < 6) {
      return res.status(400).json({
        error: 'Current password is required and new password must be at least 6 characters.',
      });
    }

    const admin = db.prepare('SELECT id, password_hash FROM admins WHERE id = ?').get(req.admin.id);
    if (!admin || !verifyPassword(currentPassword, admin.password_hash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }

    const nextHash = hashPassword(newPassword);
    if (displayName) {
      db.prepare('UPDATE admins SET password_hash = ?, display_name = ? WHERE id = ?').run(
        nextHash,
        displayName,
        req.admin.id
      );
    } else {
      db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(nextHash, req.admin.id);
    }

    return res.json({ ok: true, message: 'Password updated successfully.' });
  });

  router.get('/settings', auth, (_req, res) => {
    const settings = db.prepare('SELECT * FROM shop_settings WHERE id = 1').get();
    return res.json({ settings });
  });

  router.put('/settings', auth, (req, res) => {
    const shopName = String(req.body?.shop_name || '').trim();
    const tagline = String(req.body?.tagline || '').trim();
    const address = String(req.body?.address || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const gstin = String(req.body?.gstin || '').trim();

    if (!shopName) {
      return res.status(400).json({ error: 'Shop name is required.' });
    }

    db.prepare(`
      UPDATE shop_settings
      SET shop_name = ?, tagline = ?, address = ?, phone = ?, gstin = ?, updated_at = datetime('now')
      WHERE id = 1
    `).run(shopName, tagline, address, phone, gstin);

    const settings = db.prepare('SELECT * FROM shop_settings WHERE id = 1').get();
    return res.json({ settings });
  });

  return router;
}

module.exports = { createAuthRouter };
