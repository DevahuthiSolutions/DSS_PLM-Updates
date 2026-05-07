// ============================================================
// DSS PLM — Auth Route  (Multi-Tenant / DB-per-Tenant)
// ============================================================
'use strict';

const express  = require('express');
const jwt      = require('jsonwebtoken');
const bcrypt   = require('bcryptjs');
const { platformQuery, getTenantPool, addAuditEntry, createNotification } = require('../utils/db');
const { JWT_SECRET, authMiddleware } = require('../middleware/auth');
const { BCRYPT_ROUNDS, JWT_EXPIRY }  = require('../config/constants');
const router = express.Router();

// ── Module label map for notification messages ────────────────
const MODULE_LABELS = {
  documents: 'Document Management', parts: 'Parts Catalog & BOM',
  change: 'Change Management', issues: 'Issue Tracker',
  quality: 'Quality / NCR', capa: 'CAPA Management',
  projects: 'Projects', programs: 'Programs', audit: 'Audit & Compliance',
};

async function sendWelcomeNotification(pool, user, permissions) {
  try {
    const hasAll = Array.isArray(permissions) && permissions.includes('all');
    const isAdmin = hasAll || user.role === 'System Administrator';

    let message;
    if (isAdmin) {
      message = 'You have full System Administrator access — all modules, user management, workflows, and configuration are available to you.';
    } else {
      const perms = Array.isArray(permissions) ? permissions : [];
      if (perms.length === 0) {
        message = 'Your account is active. No specific modules have been assigned yet. Please contact your System Administrator.';
      } else {
        const labels = perms.map(p => MODULE_LABELS[p] || p).filter(Boolean);
        message = `You have been granted access to: ${labels.join(', ')}.`;
      }
    }

    await createNotification(pool, user.id, 'access', 'Welcome back, ' + user.name, message);
  } catch { /* non-critical */ }
}

// ── Helpers ──────────────────────────────────────────────────
async function verifyPassword(plain, stored) {
  if (!stored) return false;
  // If stored hash starts with '$2b$' or '$2a$' it's bcrypt
  if (stored.startsWith('$2b$') || stored.startsWith('$2a$')) {
    return bcrypt.compare(plain, stored);
  }
  // Legacy plain-text password — compare then migrate in place
  return plain === stored;
}

async function migratePasswordIfNeeded(pool, userId, plain, stored) {
  if (!stored || stored.startsWith('$2b$') || stored.startsWith('$2a$')) return;
  const hashed = await bcrypt.hash(plain, BCRYPT_ROUNDS);
  await pool.query(`UPDATE users SET password = $1, updated_at = NOW() WHERE id = $2`, [hashed, userId]);
}

// GET /api/auth/tenant?code=ACME
router.get('/tenant', async (req, res) => {
  try {
    const { code } = req.query;
    if (!code) return res.status(400).json({ error: 'code is required' });
    const { rows: [tenant] } = await platformQuery(
      `SELECT id, name, code FROM tenants WHERE UPPER(code) = UPPER($1) AND status = 'active' LIMIT 1`,
      [code]
    );
    if (!tenant) return res.status(404).json({ error: 'Company code not found. Please check and try again.' });
    res.json({ id: tenant.id, name: tenant.name, code: tenant.code });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password, tenantCode } = req.body;
    if (!tenantCode || !email || !password) {
      return res.status(400).json({ error: 'Company code, email and password are required' });
    }

    const { rows: [tenant] } = await platformQuery(
      `SELECT * FROM tenants WHERE UPPER(code) = UPPER($1) AND status = 'active' LIMIT 1`,
      [tenantCode]
    );
    if (!tenant) return res.status(401).json({ error: 'Invalid company code' });

    const pool = await getTenantPool(tenant.db_name);

    const { rows: [user] } = await pool.query(
      `SELECT * FROM users WHERE (email = $1 OR name = $1) LIMIT 1`,
      [email]
    );
    if (!user) return res.status(401).json({ error: 'Invalid credentials' });
    if (user.status !== 'active') return res.status(403).json({ error: 'Account inactive' });

    const valid = await verifyPassword(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

    // Migrate plain-text password to bcrypt hash on first successful login
    await migratePasswordIfNeeded(pool, user.id, password, user.password);

    await pool.query(
      `UPDATE users SET last_login = NOW(), updated_at = NOW() WHERE id = $1`,
      [user.id]
    );

    const isSuperAdmin    = user.is_super_admin === true;
    const enabledServices = tenant.enabled_services || [];
    const userPermissions = user.permissions || [];

    const payload = {
      id: user.id, name: user.name, role: user.role, email: user.email,
      tenantId: tenant.id, tenantName: tenant.name, tenantCode: tenant.code,
      tenantDbName: tenant.db_name, isSuperAdmin, enabledServices,
      permissions: userPermissions,
    };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRY });

    await addAuditEntry(pool, user.name, 'Auth', 'Login', user.email,
      `Login from IP ${req.ip} (tenant: ${tenant.code})`, req.ip, null, null);

    // Send a welcome notification listing the user's accessible modules
    await sendWelcomeNotification(pool, user, userPermissions);

    res.json({
      token,
      user: {
        id: user.id, name: user.name, email: user.email, role: user.role,
        dept: user.dept, avatar: user.avatar,
        permissions: userPermissions,
        tenantId: tenant.id, tenantName: tenant.name, tenantCode: tenant.code,
        isSuperAdmin, enabledServices,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/logout
router.post('/logout', (_req, res) => res.json({ success: true }));

// GET /api/auth/me
router.get('/me', authMiddleware, async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [user] } = await pool.query(
      `SELECT id, name, email, role, dept, avatar, permissions, status, is_super_admin
       FROM users WHERE id = $1 LIMIT 1`,
      [req.user.id]
    );
    if (!user) return res.status(404).json({ error: 'User not found' });

    const { rows: [tenant] } = await platformQuery(
      'SELECT * FROM tenants WHERE id = $1', [req.user.tenantId]
    );
    res.json({
      id: user.id, name: user.name, email: user.email, role: user.role,
      dept: user.dept, avatar: user.avatar, permissions: user.permissions,
      tenantId:        req.user.tenantId,
      tenantName:      tenant?.name           || req.user.tenantName,
      tenantCode:      tenant?.code           || req.user.tenantCode,
      tenantDbName:    req.user.tenantDbName,
      isSuperAdmin:    user.is_super_admin === true,
      enabledServices: tenant?.enabled_services || [],
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
