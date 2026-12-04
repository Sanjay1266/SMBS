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
    try {
      const row = await db.get('SELECT COUNT(*) AS count FROM admins');
      return res.status(200).json({ needsSetup: Number(row?.count || 0) === 0 });
    } catch (err) {
      console.error('[Auth Status Error]', err);
      return res.status(500).json({ error: 'Unable to check authentication status right now.' });
    }
  });

  router.post('/auth/setup', async (req, res) => {
    try {
      const row = await db.get('SELECT COUNT(*) AS count FROM admins');
      if (Number(row?.count || 0) > 0) {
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
    } catch (err) {
      console.error('[Auth Setup Error]', err);
      return res.status(500).json({ error: 'Unable to complete admin setup. Please try again.' });
    }
  });

  router.post('/auth/login', async (req, res) => {
    try {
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

      return res.status(200).json({
        admin: {
          id: Number(admin.id),
          username: admin.username,
          displayName: admin.display_name,
        },
      });
    } catch (err) {
      console.error('[Auth Login Error]', err);
      return res.status(500).json({
        error: 'Unable to sign in right now due to a server error. Please try again.',
      });
    }
  });

  router.post('/auth/logout', async (req, res) => {
    try {
      const admin = await getSessionAdmin(db, req);
      if (admin?.token) {
        await db.run('DELETE FROM sessions WHERE token = ?', admin.token);
      }
      clearSessionCookie(res);
      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error('[Auth Logout Error]', err);
      clearSessionCookie(res);
      return res.status(500).json({ error: 'Unable to complete logout cleanly.' });
    }
  });

  router.get('/auth/me', async (req, res) => {
    try {
      const admin = await getSessionAdmin(db, req);
      if (!admin) {
        return res.status(401).json({ error: 'Not authenticated' });
      }
      return res.status(200).json({
        admin: {
          id: admin.id,
          username: admin.username,
          displayName: admin.displayName,
        },
      });
    } catch (err) {
      console.error('[Auth Me Error]', err);
      return res.status(500).json({ error: 'Unable to verify session right now.' });
    }
  });

  router.put('/auth/password', auth, async (req, res) => {
    try {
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

      return res.status(200).json({ ok: true, message: 'Password updated successfully.' });
    } catch (err) {
      console.error('[Auth Password Error]', err);
      return res.status(500).json({ error: 'Unable to update password right now.' });
    }
  });

  router.get('/settings', auth, async (_req, res) => {
    try {
      const settings = await db.get('SELECT * FROM shop_settings WHERE id = 1');
      return res.status(200).json({ settings });
    } catch (err) {
      console.error('[Settings Get Error]', err);
      return res.status(500).json({ error: 'Unable to load shop settings.' });
    }
  });

  router.put('/settings', auth, async (req, res) => {
    try {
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
      return res.status(200).json({ settings });
    } catch (err) {
      console.error('[Settings Update Error]', err);
      return res.status(500).json({ error: 'Unable to save shop settings.' });
    }
  });

  return router;
}

module.exports = { createAuthRouter };
