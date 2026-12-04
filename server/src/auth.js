const crypto = require('node:crypto');

const SESSION_COOKIE_NAME = 'smbs_session';
const SESSION_TTL_DAYS = 7;

function parseCookies(req) {
  if (req.cookies && typeof req.cookies === 'object') return req.cookies;
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const key = part.slice(0, idx).trim();
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      out[key] = val;
    }
  }
  return out;
}

async function createSession(db, adminId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400 * 1000).toISOString();
  await db.run('DELETE FROM sessions WHERE expires_at <= ?', new Date().toISOString());
  await db.run('INSERT INTO sessions (token, admin_id, expires_at) VALUES (?, ?, ?)', token, adminId, expiresAt);
  return { token, expiresAt };
}

async function getSessionAdmin(db, req) {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = cookies[SESSION_COOKIE_NAME] || bearerToken;
  if (!token) return null;

  const row = await db.get(
    `SELECT s.token, s.expires_at, a.id, a.username, a.display_name
     FROM sessions s
     JOIN admins a ON a.id = s.admin_id
     WHERE s.token = ?`,
    token
  );

  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    await db.run('DELETE FROM sessions WHERE token = ?', token);
    return null;
  }

  return {
    token: row.token,
    id: Number(row.id),
    username: row.username,
    displayName: row.display_name,
  };
}

function requireAuth(db) {
  return async (req, res, next) => {
    try {
      const admin = await getSessionAdmin(db, req);
      if (!admin) {
        return res.status(401).json({ error: 'Authentication required. Please log in as admin.' });
      }
      req.admin = admin;
      next();
    } catch (err) {
      next(err);
    }
  };
}

function getCookieOptions() {
  const sameSiteRaw = String(process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase();
  const sameSite = ['lax', 'strict', 'none'].includes(sameSiteRaw) ? sameSiteRaw : 'lax';
  const secure =
    process.env.COOKIE_SECURE === 'true' ||
    process.env.COOKIE_SECURE === '1' ||
    sameSite === 'none';

  return {
    httpOnly: true,
    sameSite,
    secure,
    path: '/',
  };
}

function setSessionCookie(res, token) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    ...getCookieOptions(),
    maxAge: SESSION_TTL_DAYS * 86400 * 1000,
  });
}

function clearSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions());
}

module.exports = {
  SESSION_COOKIE_NAME,
  createSession,
  getSessionAdmin,
  requireAuth,
  setSessionCookie,
  clearSessionCookie,
};
