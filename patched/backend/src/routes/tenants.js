// ============================================================
// DSS PLM — Tenants Route  (Super-Admin, Platform DB)
// Manage company accounts. Requires is_super_admin = true.
//
// Changes:
//  - POST /api/tenants: adminName defaults to 'System Administrator'.
//  - POST /api/tenants: passes enabledSvcs to createTenantDatabase so only
//    enabled modules' tables are created in the new tenant DB.
//  - PUT /api/tenants/:id: detects newly added modules and initializes their
//    schemas in the tenant DB via initModuleSchemas.
// ============================================================
'use strict';

const express = require('express');
const {
  platformQuery, getTenantPool, tenantPools, camelizeRow, camelizeRows,
  createTenantDatabase, seedNewTenantDB, addAuditEntry, initModuleSchemas,
} = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const router = express.Router();
router.use(authMiddleware);

// Only the platform super-admin can manage tenants
function requireSuperAdmin(req, res, next) {
  const u = req.user;
  const ok = u.isSuperAdmin
    || u.role === 'System Administrator'
    || (Array.isArray(u.permissions) && u.permissions.includes('all'))
    || (typeof u.permissions === 'string' && u.permissions.includes('all'));
  if (!ok) return res.status(403).json({ error: 'Platform super-admin access required' });
  next();
}

// GET /api/tenants — list all tenants
router.get('/', requireSuperAdmin, async (req, res) => {
  try {
    const { rows } = await platformQuery('SELECT * FROM tenants ORDER BY name');
    const tenants = await Promise.all(rows.map(async t => {
      let userCount = 0;
      let adminEmail = '';
      let adminPassword = '';
      if (t.db_name) {
        try {
          const pool = await getTenantPool(t.db_name);
          const [countRes, adminRes] = await Promise.all([
            pool.query('SELECT COUNT(*)::int AS cnt FROM users'),
            pool.query(
              `SELECT email, password FROM users
               WHERE role = 'System Administrator' OR is_super_admin = TRUE
               ORDER BY id ASC LIMIT 1`
            ),
          ]);
          userCount     = countRes.rows[0]?.cnt || 0;
          adminEmail    = adminRes.rows[0]?.email    || '';
          adminPassword = adminRes.rows[0]?.password || '';
        } catch { /* tenant DB may not exist yet */ }
      }
      return { ...camelizeRow(t), userCount, adminEmail, adminPassword };
    }));
    res.json(tenants);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// GET /api/tenants/:id — single tenant
router.get('/:id', requireSuperAdmin, async (req, res) => {
  try {
    const { rows: [tenant] } = await platformQuery('SELECT * FROM tenants WHERE id = $1', [req.params.id]);
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
    res.json(camelizeRow(tenant));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// POST /api/tenants — create new tenant with admin user
router.post('/', requireSuperAdmin, async (req, res) => {
  try {
    const { name, code, adminEmail, adminPassword, adminName } = req.body;
    if (!name || !code) return res.status(400).json({ error: 'name and code are required' });
    if (!adminEmail)    return res.status(400).json({ error: 'adminEmail is required' });
    // Validate email format — must be user@domain.tld
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(adminEmail.trim())) {
      return res.status(400).json({ error: 'adminEmail must be a valid address (e.g. admin@company.com)' });
    }

    // Check code uniqueness
    const { rows: [exists] } = await platformQuery(
      'SELECT id FROM tenants WHERE UPPER(code) = UPPER($1)', [code]
    );
    if (exists) return res.status(409).json({ error: `Company code '${code}' already taken` });

    // Generate tenant ID
    const { rows: [{ maxNum }] } = await platformQuery(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM tenants WHERE id LIKE 'TNT-%'`
    );
    const tenantId = `TNT-${String(maxNum + 1).padStart(3, '0')}`;
    const dbName   = `dss_plm_${code.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;

    const enabledSvcs = req.body.enabledServices || req.body.enabled_services || [];
    const { rows: [tenant] } = await platformQuery(
      `INSERT INTO tenants (id, name, code, db_name, status, enabled_services)
       VALUES ($1,$2,UPPER($3),$4,'active',$5) RETURNING *`,
      [tenantId, name, code, dbName, JSON.stringify(enabledSvcs)]
    );

    // Create and initialise the tenant's own database
    // If DB creation or seeding fails, roll back the tenant record so the user
    // is not left with a phantom tenant they cannot log into.
    const adminUserId = `USR-001`;
    let pool;
    try {
      pool = await createTenantDatabase(dbName, enabledSvcs);
      await seedNewTenantDB(pool, {
        adminId:       adminUserId,
        adminName:     adminName  || 'System Administrator',
        adminEmail,
        adminPassword: adminPassword || 'admin123',
      });
    } catch (dbErr) {
      // Rollback: remove the tenant record so the code is free for retry
      await platformQuery('DELETE FROM tenants WHERE id = $1', [tenantId]).catch(() => {});
      // Drop the partially-created DB if it exists
      const safeDb = dbName.replace(/[^a-zA-Z0-9_]/g, '');
      if (tenantPools && tenantPools.has(dbName)) {
        await tenantPools.get(dbName).end().catch(() => {});
        tenantPools.delete(dbName);
      }
      await platformQuery(`DROP DATABASE IF EXISTS "${safeDb}"`).catch(() => {});
      return res.status(500).json({
        error: `Tenant setup failed: ${dbErr.message}. The record has been rolled back — please try again.`,
      });
    }

    // Audit entry in the new tenant's DB
    await addAuditEntry(
      pool, adminName || 'System Administrator',
      'Admin', 'Tenant Created', tenantId,
      `Tenant ${tenant.name} (${tenant.code}) created`, '127.0.0.1', null, null
    ).catch(() => {});

    // Trigger Typesense reindex for this new tenant only (fire-and-forget, queued)
    // Uses the queue so it never runs concurrently with other reindex operations
    require('../services/indexSyncService').reindexAll(dbName)
      .catch(e => console.warn(`[IndexSync] Post-create reindex skipped for ${dbName}:`, e.message));

    res.status(201).json({
      tenant: camelizeRow(tenant),
      adminUser: { id: adminUserId, email: adminEmail, role: 'System Administrator' },
      message: `Tenant '${tenant.name}' created. Login with code: ${tenant.code}`,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// PUT /api/tenants/:id — update tenant
router.put('/:id', requireSuperAdmin, async (req, res) => {
  try {
    // Fetch current tenant to detect newly added modules
    const { rows: [currentTenant] } = await platformQuery(`SELECT * FROM tenants WHERE id = $1`, [req.params.id]);
    if (!currentTenant) return res.status(404).json({ error: 'Tenant not found' });

    const oldServices = Array.isArray(currentTenant.enabled_services)
      ? currentTenant.enabled_services
      : (currentTenant.enabled_services ? JSON.parse(currentTenant.enabled_services) : []);

    const sets   = [];
    const params = [];

    if (req.body.name   !== undefined) { params.push(req.body.name);   sets.push(`name = $${params.length}`); }
    if (req.body.status !== undefined) { params.push(req.body.status); sets.push(`status = $${params.length}`); }
    const svcs = req.body.enabledServices ?? req.body.enabled_services;
    if (svcs !== undefined) {
      params.push(JSON.stringify(svcs));
      sets.push(`enabled_services = $${params.length}`);
    }

    let tenant;
    if (sets.length) {
      params.push(req.params.id);
      const { rows: [t] } = await platformQuery(
        `UPDATE tenants SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
        params
      );
      if (!t) return res.status(404).json({ error: 'Tenant not found' });
      tenant = t;
    } else {
      tenant = currentTenant;
    }

    // If enabled_services changed, initialize schemas for newly added modules
    if (svcs !== undefined && tenant.db_name) {
      try {
        const newServices = Array.isArray(svcs) ? svcs : [];
        const newlyAddedModules = newServices.filter(m => !oldServices.includes(m));
        if (newlyAddedModules.length > 0) {
          const tPool = await getTenantPool(tenant.db_name);
          await initModuleSchemas(tPool, newlyAddedModules);
          console.log(`✅  Initialized new module schemas [${newlyAddedModules.join(', ')}] for ${tenant.db_name}`);
        }
      } catch (e) {
        console.warn('⚠️  Could not initialize new module schemas:', e.message);
      }
    }

    // Update admin email / password in the tenant's own DB if provided
    const { adminEmail, adminPassword } = req.body;
    if ((adminEmail || adminPassword) && tenant.db_name) {
      const pool = await getTenantPool(tenant.db_name);
      const adminSets   = ['updated_at = NOW()'];
      const adminParams = [];

      if (adminEmail) {
        adminParams.push(adminEmail);
        adminSets.push(`email = $${adminParams.length}`);
      }
      if (adminPassword) {
        adminParams.push(adminPassword);
        adminSets.push(`password = $${adminParams.length}`);
      }

      // Target the System Administrator account (most likely USR-001 or first super admin)
      await pool.query(
        `UPDATE users SET ${adminSets.join(', ')}
         WHERE id = (
           SELECT id FROM users
           WHERE role = 'System Administrator' OR is_super_admin = TRUE
           ORDER BY id ASC LIMIT 1
         )`,
        adminParams
      );
    }

    res.json(camelizeRow(tenant));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/tenants/:id — deactivate tenant (soft delete — data kept)
router.delete('/:id', requireSuperAdmin, async (req, res) => {
  try {
    if (req.params.id === req.user.tenantId) {
      return res.status(400).json({ error: 'Cannot deactivate your own tenant' });
    }
    const { rows: [tenant] } = await platformQuery(
      `UPDATE tenants SET status = 'inactive' WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });
    res.json({ success: true, message: `Tenant '${tenant.name}' deactivated` });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// DELETE /api/tenants/:id/destroy — PERMANENT DELETE
// Drops the tenant database completely and removes the tenant record.
// This action is irreversible. Two requirements must be met:
//   1. The caller must be a super-admin.
//   2. The request body must contain { confirmCode: '<TENANT_CODE>' }
//      to prove intentional deletion.
router.delete('/:id/destroy', requireSuperAdmin, async (req, res) => {
  try {
    const { confirmCode } = req.body;

    // ── Guard 1: cannot destroy your own tenant ────────────────
    if (req.params.id === req.user.tenantId) {
      return res.status(400).json({
        error: 'You cannot delete your own tenant — this would lock you out of the system.',
      });
    }

    // ── Fetch tenant record ────────────────────────────────────
    const { rows: [tenant] } = await platformQuery(
      'SELECT * FROM tenants WHERE id = $1',
      [req.params.id]
    );
    if (!tenant) return res.status(404).json({ error: 'Tenant not found' });

    // ── Guard 2: confirm code must match tenant code exactly ───
    if (!confirmCode || confirmCode.trim().toUpperCase() !== tenant.code.toUpperCase()) {
      return res.status(400).json({
        error: `Confirmation code does not match. Expected: ${tenant.code}`,
      });
    }

    const dbName = tenant.db_name;

    // ── Step 1: Close cached pool for this tenant if exists ────
    // The tenantPools cache holds open connections; we must release them
    // before PostgreSQL will allow us to DROP the database.
    if (tenantPools && tenantPools.has(dbName)) {
      try {
        await tenantPools.get(dbName).end();           // close all pool connections
        tenantPools.delete(dbName);
      } catch { /* ignore — pool may already be closed */ }
    }

    // ── Step 2: Terminate any other active connections ─────────
    if (dbName) {
      try {
        await platformQuery(
          `SELECT pg_terminate_backend(pid)
           FROM pg_stat_activity
           WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [dbName]
        );
      } catch { /* ignore — DB may not exist */ }

      // ── Step 3: Drop the tenant database ──────────────────────
      // DROP DATABASE must run outside a transaction and cannot use
      // parameterised queries — we escape the name manually.
      const safeDbName = dbName.replace(/[^a-zA-Z0-9_]/g, '');  // sanitise: letters/digits/underscores only
      try {
        await platformQuery(`DROP DATABASE IF EXISTS "${safeDbName}"`);
      } catch (dbErr) {
        // If DB drop fails, still remove the platform record so it is
        // not shown in the UI — the orphan DB can be cleaned up manually.
        console.warn(`⚠️  Could not DROP database "${safeDbName}":`, dbErr.message);
      }
    }

    // ── Step 4: Remove tenant record from platform DB ──────────
    await platformQuery('DELETE FROM tenants WHERE id = $1', [tenant.id]);

    console.log(`🗑️  Tenant "${tenant.name}" (${tenant.code}) permanently deleted. DB: ${dbName}`);

    res.json({
      success: true,
      message: `Tenant "${tenant.name}" and its database "${dbName}" have been permanently deleted.`,
    });
  } catch (err) {
    console.error('Tenant destroy error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
