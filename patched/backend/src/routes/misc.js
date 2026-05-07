// ============================================================
// DSS PLM — Misc Routes  (DB-per-Tenant)
// Users, Teams, Roles, Workflows, WorkflowInstances,
// Audit, Notifications, Activity, Dashboard
// ============================================================
'use strict';

const express  = require('express');
const bcrypt   = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const {
  getTenantPool, camelizeRows, camelizeRow, addAuditEntry, createNotification,
  getTeamsWithMembers,
} = require('../utils/db');

// ── Module label map (used for permission-change notifications) ──
const MODULE_LABELS = {
  documents: 'Document Management', parts: 'Parts Catalog & BOM',
  change: 'Change Management', issues: 'Issue Tracker',
  quality: 'Quality / NCR', capa: 'CAPA Management',
  projects: 'Projects', programs: 'Programs', audit: 'Audit & Compliance',
};
const { authMiddleware } = require('../middleware/auth');
const { BCRYPT_ROUNDS }  = require('../config/constants');
const sync = require('../services/indexSyncService');

// ── Strip password from user object before sending to client ──
function sanitizeUser(u) {
  const { password, ...safe } = u;
  return safe;
}

// ── USERS ─────────────────────────────────────────────────────
const usersRouter = express.Router();
usersRouter.use(authMiddleware);

usersRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT id, name, email, role, dept, status, permissions, avatar,
              last_login, is_super_admin, created_at, updated_at
       FROM users ORDER BY name`
    );
    res.json(camelizeRows(rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

usersRouter.post('/', async (req, res) => {
  try {
    if (!req.body.name || !req.body.email) {
      return res.status(400).json({ error: 'name and email are required' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(req.body.email.trim())) {
      return res.status(400).json({ error: 'email must be a valid address (e.g. user@company.com)' });
    }
    const rawPwd = req.body.password || 'ChangeMe@123';
    const hashed = await bcrypt.hash(rawPwd, BCRYPT_ROUNDS);

    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum"
       FROM users WHERE id LIKE 'USR-%'`
    );
    const id = `USR-${String(maxNum + 1).padStart(3, '0')}`;

    const { rows: [user] } = await pool.query(
      `INSERT INTO users (id, name, email, password, role, dept, status, permissions, avatar)
       VALUES ($1,$2,$3,$4,$5,$6,'active',$7,$8)
       RETURNING id, name, email, role, dept, status, permissions, avatar, last_login, is_super_admin, created_at, updated_at`,
      [
        id, req.body.name, req.body.email, hashed,
        req.body.role || 'Viewer', req.body.dept || '',
        JSON.stringify(req.body.permissions || []),
        (req.body.name?.[0] || 'U').toUpperCase(),
      ]
    );

    await addAuditEntry(pool, req.user.name, 'Users', 'Create User', user.id, `Created user: ${user.name}`, req.ip, null, null);

    // Notify the new user about their access
    const newPerms = req.body.permissions || [];
    const hasAll   = Array.isArray(newPerms) && newPerms.includes('all');
    const accessMsg = hasAll
      ? 'Your account has been created with full System Administrator access. You can manage all modules, users, and settings.'
      : newPerms.length === 0
        ? 'Your account has been created. No modules have been assigned yet — please contact your System Administrator to set up access.'
        : `Your account has been created. You have access to: ${newPerms.map(p => MODULE_LABELS[p] || p).filter(Boolean).join(', ')}.`;
    await createNotification(pool, user.id, 'access', `Welcome to ${req.user.tenantName || 'DSS PLM'}!`, accessMsg);

    const out = camelizeRow(user);
    sync.onUserChanged(user, req.user.tenantDbName).catch(() => {});
    req.io.emit('user:created', out);
    res.status(201).json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

usersRouter.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);

    // ── Guard: cannot change your own status (self-lock-out protection) ──
    if (req.body.status !== undefined && req.params.id === req.user.id) {
      return res.status(400).json({
        error: 'You cannot deactivate your own account. Ask another administrator to do this.',
      });
    }

    // ── Guard: cannot deactivate the last active System Administrator ──
    if (req.body.status === 'inactive') {
      const { rows: [target] } = await pool.query(
        `SELECT role, permissions FROM users WHERE id = $1`, [req.params.id]
      );
      const isTargetAdmin = target?.role === 'System Administrator'
        || (Array.isArray(target?.permissions) && target.permissions.includes('all'))
        || (typeof target?.permissions === 'string' && target.permissions.includes('all'));

      if (isTargetAdmin) {
        const { rows: [{ cnt }] } = await pool.query(
          `SELECT COUNT(*)::int AS cnt FROM users
           WHERE (role = 'System Administrator'
                  OR permissions::text LIKE '%"all"%')
             AND status = 'active'
             AND id != $1`,
          [req.params.id]
        );
        if (cnt === 0) {
          return res.status(400).json({
            error: 'Cannot deactivate the last active System Administrator. Promote another user first.',
          });
        }
      }
    }

    const fieldMap = {
      name: 'name', email: 'email', role: 'role', dept: 'dept',
      status: 'status', teamId: 'team_id', team_id: 'team_id', avatar: 'avatar',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (req.body.permissions !== undefined) {
      params.push(JSON.stringify(req.body.permissions));
      sets.push(`permissions = $${params.length}`);
    }
    if (req.body.password) {
      const hashed = await bcrypt.hash(req.body.password, BCRYPT_ROUNDS);
      params.push(hashed);
      sets.push(`password = $${params.length}`);
    }

    params.push(req.params.id);
    const { rows: [user] } = await pool.query(
      `UPDATE users SET ${sets.join(', ')} WHERE id = $${params.length}
       RETURNING id, name, email, role, dept, status, permissions, avatar, last_login, is_super_admin, created_at, updated_at`,
      params
    );
    if (!user) return res.status(404).json({ error: 'Not found' });

    // If permissions were changed, notify the affected user
    if (req.body.permissions !== undefined) {
      const newPerms = req.body.permissions || [];
      const hasAll   = Array.isArray(newPerms) && newPerms.includes('all');
      const msg = hasAll
        ? 'Your access has been updated to System Administrator — you now have full access to all modules.'
        : newPerms.length === 0
          ? 'Your module access has been updated. No modules are currently assigned — contact your System Administrator.'
          : `Your module access has been updated. You now have access to: ${newPerms.map(p => MODULE_LABELS[p] || p).filter(Boolean).join(', ')}.`;
      await createNotification(pool, req.params.id, 'access', 'Your access permissions have been updated', msg);
    }

    const out = camelizeRow(user);
    sync.onUserChanged(user, req.user.tenantDbName).catch(() => {});
    req.io.emit('user:updated', out);
    res.json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

usersRouter.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: 'Cannot deactivate yourself' });
    }
    const { rows: [user] } = await pool.query(
      `UPDATE users SET status = 'inactive', updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!user) return res.status(404).json({ error: 'Not found' });
    const out = camelizeRow(user);
    sync.onUserChanged(user, req.user.tenantDbName).catch(() => {});
    req.io.emit('user:updated', out);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── TEAMS ─────────────────────────────────────────────────────
const teamsRouter = express.Router();
teamsRouter.use(authMiddleware);

teamsRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    res.json(await getTeamsWithMembers(pool));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

teamsRouter.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM teams WHERE id ~ '^TEAM-[0-9]+'`
    );
    const id = `TEAM-${String(maxNum + 1).padStart(3, '0')}`;

    const { rows: [team] } = await pool.query(
      `INSERT INTO teams (id, name, code, description, type, is_active)
       VALUES ($1,$2,$3,$4,$5, true)
       RETURNING *`,
      [id, req.body.name, req.body.code || '', req.body.description || '', req.body.type || 'custom']
    );

    if (Array.isArray(req.body.members)) {
      for (const m of req.body.members) {
        await pool.query(
          `INSERT INTO team_members (team_id, user_id, user_name, role)
           VALUES ($1,$2,$3,$4) ON CONFLICT (team_id, user_id) DO NOTHING`,
          [id, m.userId, m.userName || '', m.role || 'Contributor']
        );
      }
    }

    res.status(201).json(camelizeRow(team));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

teamsRouter.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const fieldMap = { name: 'name', code: 'code', description: 'description', type: 'type', isActive: 'is_active', is_active: 'is_active' };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    params.push(req.params.id);
    const { rows: [team] } = await pool.query(
      `UPDATE teams SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (!team) return res.status(404).json({ error: 'Not found' });

    // Sync members: replace the entire member list when provided
    if (Array.isArray(req.body.members)) {
      await pool.query(`DELETE FROM team_members WHERE team_id = $1`, [team.id]);
      for (const m of req.body.members) {
        if (!m.userId) continue;
        await pool.query(
          `INSERT INTO team_members (team_id, user_id, user_name, role)
           VALUES ($1,$2,$3,$4) ON CONFLICT (team_id, user_id) DO UPDATE SET user_name=$3, role=$4`,
          [team.id, m.userId, m.userName || '', m.role || 'Contributor']
        );
      }
    }

    // Return team with fresh member list
    const updated = await getTeamsWithMembers(pool);
    const result  = updated.find(t => t.id === team.id) || camelizeRow(team);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST add a single member ──────────────────────────────────
teamsRouter.post('/:id/members', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { userId, userName, role } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    await pool.query(
      `INSERT INTO team_members (team_id, user_id, user_name, role)
       VALUES ($1,$2,$3,$4) ON CONFLICT (team_id, user_id) DO UPDATE SET user_name=$3, role=$4`,
      [req.params.id, userId, userName || '', role || 'Contributor']
    );

    const teams  = await getTeamsWithMembers(pool);
    const result = teams.find(t => t.id === req.params.id);
    if (!result) return res.status(404).json({ error: 'Team not found' });
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE remove a single member ─────────────────────────────
teamsRouter.delete('/:id/members/:userId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(
      `DELETE FROM team_members WHERE team_id = $1 AND user_id = $2`,
      [req.params.id, req.params.userId]
    );
    const teams  = await getTeamsWithMembers(pool);
    const result = teams.find(t => t.id === req.params.id);
    if (!result) return res.status(404).json({ error: 'Team not found' });
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── ROLES (DB-backed CRUD) ─────────────────────────────────────
const rolesRouter = express.Router();
rolesRouter.use(authMiddleware);

rolesRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT * FROM roles WHERE is_active = TRUE ORDER BY is_system DESC, name ASC`
    );
    res.json(camelizeRows(rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

rolesRouter.post('/', async (req, res) => {
  try {
    if (!req.body.name) return res.status(400).json({ error: 'name is required' });
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum"
       FROM roles WHERE id LIKE 'ROLE-%'`
    );
    const id = `ROLE-${String(maxNum + 1).padStart(3, '0')}`;
    const { rows: [role] } = await pool.query(
      `INSERT INTO roles (id, name, code, description, permissions, is_system, is_active)
       VALUES ($1, $2, $3, $4, $5, FALSE, TRUE) RETURNING *`,
      [
        id, req.body.name,
        (req.body.code || req.body.name.toUpperCase().replace(/\s+/g, '_')).slice(0, 50),
        req.body.description || '',
        JSON.stringify(req.body.permissions || {}),
      ]
    );
    await addAuditEntry(pool, req.user.name, 'Roles', 'Create Role', role.id, `Created role: ${role.name}`, req.ip, null, null);
    req.io.emit('role:created', camelizeRow(role));
    res.status(201).json(camelizeRow(role));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

rolesRouter.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(`SELECT * FROM roles WHERE id = $1`, [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Role not found' });
    if (existing.is_system) return res.status(403).json({ error: 'System roles cannot be modified' });

    const sets   = ['updated_at = NOW()'];
    const params = [];
    if (req.body.name        !== undefined) { params.push(req.body.name);                           sets.push(`name = $${params.length}`); }
    if (req.body.description !== undefined) { params.push(req.body.description);                    sets.push(`description = $${params.length}`); }
    if (req.body.permissions !== undefined) { params.push(JSON.stringify(req.body.permissions));    sets.push(`permissions = $${params.length}`); }
    if (req.body.isActive    !== undefined) { params.push(req.body.isActive);                       sets.push(`is_active = $${params.length}`); }

    params.push(req.params.id);
    const { rows: [role] } = await pool.query(
      `UPDATE roles SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    await addAuditEntry(pool, req.user.name, 'Roles', 'Update Role', role.id, `Updated role: ${role.name}`, req.ip, null, null);
    req.io.emit('role:updated', camelizeRow(role));
    res.json(camelizeRow(role));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

rolesRouter.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(`SELECT * FROM roles WHERE id = $1`, [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Role not found' });
    if (existing.is_system) return res.status(403).json({ error: 'System roles cannot be deleted' });
    await pool.query(`UPDATE roles SET is_active = FALSE, updated_at = NOW() WHERE id = $1`, [req.params.id]);
    await addAuditEntry(pool, req.user.name, 'Roles', 'Delete Role', req.params.id, `Deactivated role: ${existing.name}`, req.ip, null, null);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── WORKFLOW TEMPLATES ────────────────────────────────────────
const workflowsRouter = express.Router();
workflowsRouter.use(authMiddleware);

workflowsRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT * FROM workflow_templates ORDER BY name`
    );
    res.json(rows.map(r => ({
      id: r.id, name: r.name, desc: r.description, description: r.description,
      steps: r.steps, stepDefs: r.step_defs, active: r.is_active,
      usedBy: r.used_by, documentTypes: r.document_types, isDefault: r.is_default,
      createdAt: r.created_at, updatedAt: r.updated_at,
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

workflowsRouter.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM workflow_templates WHERE id LIKE 'WF-%'`
    );
    const id = `WF-${String(maxNum + 1).padStart(3, '0')}`;

    const { rows: [wf] } = await pool.query(
      `INSERT INTO workflow_templates (id, name, description, steps, step_defs, is_active, used_by, document_types, is_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING *`,
      [
        id,
        req.body.name,
        req.body.desc || req.body.description || '',
        JSON.stringify(req.body.steps    || []),
        JSON.stringify(req.body.stepDefs || req.body.step_defs || []),
        req.body.active !== undefined ? req.body.active : true,
        req.body.usedBy || req.body.used_by || '',
        JSON.stringify(req.body.documentTypes || req.body.document_types || []),
        req.body.isDefault || false,
      ]
    );

    const out = { id: wf.id, name: wf.name, desc: wf.description, steps: wf.steps,
      stepDefs: wf.step_defs, active: wf.is_active };
    req.io.emit('workflow:created', out);
    res.status(201).json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

workflowsRouter.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const sets   = ['updated_at = NOW()'];
    const params = [];

    if (req.body.name        !== undefined) { params.push(req.body.name);        sets.push(`name = $${params.length}`); }
    if (req.body.desc        !== undefined) { params.push(req.body.desc);        sets.push(`description = $${params.length}`); }
    if (req.body.description !== undefined) { params.push(req.body.description); sets.push(`description = $${params.length}`); }
    if (req.body.active      !== undefined) { params.push(req.body.active);      sets.push(`is_active = $${params.length}`); }
    if (req.body.usedBy      !== undefined) { params.push(req.body.usedBy);      sets.push(`used_by = $${params.length}`); }
    if (req.body.steps       !== undefined) { params.push(JSON.stringify(req.body.steps));    sets.push(`steps = $${params.length}`); }
    if (req.body.stepDefs    !== undefined) { params.push(JSON.stringify(req.body.stepDefs)); sets.push(`step_defs = $${params.length}`); }
    if (req.body.documentTypes !== undefined) { params.push(JSON.stringify(req.body.documentTypes)); sets.push(`document_types = $${params.length}`); }

    params.push(req.params.id);
    const { rows: [wf] } = await pool.query(
      `UPDATE workflow_templates SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (!wf) return res.status(404).json({ error: 'Not found' });
    const out = { id: wf.id, name: wf.name, desc: wf.description, steps: wf.steps,
      stepDefs: wf.step_defs, active: wf.is_active };
    req.io.emit('workflow:updated', out);
    res.json(out);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

workflowsRouter.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`DELETE FROM workflow_templates WHERE id = $1`, [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── WORKFLOW INSTANCES ────────────────────────────────────────
const workflowInstancesRouter = express.Router();
workflowInstancesRouter.use(authMiddleware);

const wfiToApi = r => ({
  id: r.id, templateId: r.template_id, templateName: r.template_name,
  documentId: r.document_id, documentTitle: r.document_title, documentNumber: r.document_number,
  status: r.status, currentStepIndex: r.current_step_index,
  initiatedBy: r.initiated_by, initiatedById: r.initiated_by_id, initiatedAt: r.initiated_at,
  completedAt: r.completed_at, steps: r.steps,
  createdAt: r.created_at, updatedAt: r.updated_at,
});

workflowInstancesRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { status, documentId } = req.query;
    const conditions = [];
    const params     = [];

    if (status) {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    if (documentId) {
      params.push(documentId);
      conditions.push(`document_id = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT * FROM workflow_instances ${where} ORDER BY initiated_at DESC`,
      params
    );
    res.json(rows.map(wfiToApi));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

workflowInstancesRouter.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [inst] } = await pool.query(
      `SELECT * FROM workflow_instances WHERE id = $1`, [req.params.id]
    );
    if (!inst) return res.status(404).json({ error: 'Not found' });
    res.json(wfiToApi(inst));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST approve / reject a workflow step ─────────────────────
workflowInstancesRouter.post('/:id/decide', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { decision, comment, stepIndex } = req.body;

    // Validate required fields
    if (!decision) {
      return res.status(400).json({ error: 'decision is required (APPROVED, REJECTED, or ABSTAINED)' });
    }
    if (!['APPROVED', 'REJECTED', 'ABSTAINED'].includes(decision)) {
      return res.status(400).json({ error: `Invalid decision "${decision}". Must be APPROVED, REJECTED, or ABSTAINED` });
    }
    if ((decision === 'REJECTED' || decision === 'ABSTAINED') && !comment?.trim()) {
      return res.status(400).json({ error: `A comment is required when decision is ${decision}` });
    }

    const { rows: [inst] } = await pool.query(
      `SELECT * FROM workflow_instances WHERE id = $1`, [req.params.id]
    );
    if (!inst) return res.status(404).json({ error: 'Workflow instance not found' });
    if (inst.status !== 'ACTIVE') {
      return res.status(400).json({ error: `Workflow is already ${inst.status} — no further decisions can be recorded` });
    }

    const steps   = Array.isArray(inst.steps) ? inst.steps : JSON.parse(inst.steps || '[]');
    const stepIdx = stepIndex !== undefined ? Number(stepIndex) : inst.current_step_index;
    const step    = steps[stepIdx];
    if (!step) {
      return res.status(400).json({ error: `Step index ${stepIdx} does not exist in this workflow (${steps.length} steps total)` });
    }
    if (step.status !== 'ACTIVE') {
      return res.status(400).json({ error: `Step "${step.stepName}" is ${step.status} — only ACTIVE steps can be acted on` });
    }

    const dec = {
      decisionId:  uuidv4(),
      decidedBy:   req.user.name,
      decidedById: req.user.id,
      decision,
      comment:     comment || '',
      decidedAt:   new Date().toISOString(),
      ipAddress:   req.ip,
    };
    step.decisions = step.decisions || [];
    step.decisions.push(dec);

    const approvedCount = step.decisions.filter(d => d.decision === 'APPROVED').length;
    const hasRejection  = step.decisions.some(d => d.decision === 'REJECTED');
    let   newStatus     = inst.status;
    let   newStepIndex  = inst.current_step_index;

    if (hasRejection) {
      step.status      = 'REJECTED';
      step.completedAt = new Date().toISOString();
      newStatus        = 'REJECTED';
      await pool.query(
        `UPDATE documents SET lifecycle_state = 'draft', status = 'draft',
                current_workflow_id = NULL, updated_at = NOW()
         WHERE id = $1`,
        [inst.document_id]
      );
    } else if (approvedCount >= (step.requiredApprovals || 1)) {
      step.status      = 'APPROVED';
      step.completedAt = new Date().toISOString();
      const nextIdx    = inst.current_step_index + 1;

      if (nextIdx < steps.length) {
        newStepIndex             = nextIdx;
        steps[nextIdx].status    = 'ACTIVE';
        steps[nextIdx].startedAt = new Date().toISOString();
        steps[nextIdx].dueAt     = steps[nextIdx].dueDateOffsetHours
          ? new Date(Date.now() + steps[nextIdx].dueDateOffsetHours * 3600000).toISOString()
          : null;
      } else {
        newStatus = 'COMPLETED';
        await pool.query(
          `UPDATE documents SET lifecycle_state = 'approved', status = 'approved',
                  current_workflow_id = NULL, updated_at = NOW()
           WHERE id = $1`,
          [inst.document_id]
        );
        await addAuditEntry(pool, req.user.name, 'Workflow', 'Workflow Complete', inst.document_number, 'All approvals obtained — document approved', req.ip, null, null);
      }
    }

    const { rows: [updated] } = await pool.query(
      `UPDATE workflow_instances
       SET steps = $1, current_step_index = $2, status = $3,
           completed_at = CASE WHEN $3::text IN ('COMPLETED','REJECTED') THEN NOW() ELSE completed_at END,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [JSON.stringify(steps), newStepIndex, newStatus, inst.id]
    );

    await addAuditEntry(
      pool, req.user.name, 'Workflow',
      decision === 'APPROVED' ? 'Approve Step' : 'Reject Step',
      inst.document_number,
      `Step ${step.stepName}: ${decision}${comment ? ' — ' + comment : ''}`,
      req.ip, null, null
    );

    req.io.emit('workflow:updated', wfiToApi(updated));
    res.json(wfiToApi(updated));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── AUDIT LOGS ────────────────────────────────────────────────
const auditRouter = express.Router();
auditRouter.use(authMiddleware);

auditRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, module, limit = 100 } = req.query;
    const conditions = [];
    const params     = [];

    if (q) {
      params.push(`%${q}%`);
      const p = params.length;
      conditions.push(`(user_name ILIKE $${p} OR object_ref ILIKE $${p} OR detail ILIKE $${p})`);
    }
    if (module && module !== 'all') {
      params.push(`%${module}%`);
      conditions.push(`module ILIKE $${params.length}`);
    }

    params.push(parseInt(limit));
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    res.json(rows.map(r => ({
      id: r.id, user: r.user_name, userId: r.user_id, module: r.module,
      action: r.action, obj: r.object_ref, detail: r.detail,
      ip: r.ip_address, previousValue: r.previous_value, newValue: r.new_value,
      createdAt: r.created_at,
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── NOTIFICATIONS ─────────────────────────────────────────────
const notificationsRouter = express.Router();
notificationsRouter.use(authMiddleware);

notificationsRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    // Only return unread notifications — persistent mark-as-read (req #10)
    const { rows } = await pool.query(
      `SELECT * FROM notifications WHERE user_id = $1 AND is_read = false ORDER BY created_at DESC LIMIT 50`,
      [req.user.id]
    );
    res.json(rows.map(r => ({
      id: r.id, userId: r.user_id, category: r.category, title: r.title,
      message: r.message, link: r.link, isRead: r.is_read,
      requiresAction: r.requires_action || false,
      createdAt: r.created_at,
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

notificationsRouter.put('/mark-all-read', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(
      `UPDATE notifications SET is_read = true WHERE user_id = $1`,
      [req.user.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

notificationsRouter.put('/:id/read', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(
      `UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── ACTIVITY FEED ─────────────────────────────────────────────
const activityRouter = express.Router();
activityRouter.use(authMiddleware);

activityRouter.get('/', async (req, res) => {
  try {
    const pool  = await getTenantPool(req.user.tenantDbName);
    const limit = parseInt(req.query.limit) || 25;
    const { rows } = await pool.query(
      `SELECT * FROM activities ORDER BY created_at DESC LIMIT $1`, [limit]
    );
    res.json(rows.map(r => ({
      id: r.id, type: r.type, text: r.text, user: r.user_name,
      module: r.module, createdAt: r.created_at,
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DASHBOARD ─────────────────────────────────────────────────
// Uses Promise.allSettled so a missing table (tenant has only some
// modules enabled) never crashes the entire dashboard response.
// Each query falls back to [] if the table does not exist.
const dashboardRouter = express.Router();
dashboardRouter.use(authMiddleware);

// Helper: run a pool query and return rows, or [] if the table is missing
async function safeQuery(pool, sql, params = []) {
  try {
    const { rows } = await pool.query(sql, params);
    return rows;
  } catch { return []; }
}

dashboardRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);

    // Run all queries independently — a missing table returns [] instead of throwing
    const [docs, ecrs, ncrs, capas, parts, projects, issues, pendingWfs] = await Promise.all([
      safeQuery(pool, `SELECT lifecycle_state FROM documents`),
      safeQuery(pool, `SELECT status, priority FROM engineering_change_requests`),
      safeQuery(pool, `SELECT status, severity FROM non_conformance_reports`),
      safeQuery(pool, `SELECT status, phase, due_date FROM capas`),
      safeQuery(pool, `SELECT status FROM parts`),
      safeQuery(pool, `SELECT status FROM projects`),
      safeQuery(pool, `SELECT status, severity FROM issues`),
      safeQuery(pool,
        `SELECT id, document_id, document_title, document_number,
                initiated_by, steps, current_step_index
         FROM workflow_instances WHERE status = 'ACTIVE'`
      ),
    ]);

    const capaByStatus = { open: 0, inProgress: 0, pendingVerification: 0, closed: 0, overdue: 0 };
    const capaPhaseDistribution = {};
    const today = new Date();

    capas.forEach(c => {
      const key = c.status === 'in_progress' ? 'inProgress'
                : c.status === 'pending_verification' ? 'pendingVerification'
                : c.status;
      capaByStatus[key] = (capaByStatus[key] || 0) + 1;
      if (c.status !== 'closed' && c.due_date && new Date(c.due_date) < today) capaByStatus.overdue++;
      capaPhaseDistribution[c.phase] = (capaPhaseDistribution[c.phase] || 0) + 1;
    });

    res.json({
      documents: {
        total:    docs.length,
        draft:    docs.filter(d => d.lifecycle_state === 'draft').length,
        review:   docs.filter(d => ['in_review','pending_approval'].includes(d.lifecycle_state)).length,
        approved: docs.filter(d => d.lifecycle_state === 'approved').length,
        released: docs.filter(d => d.lifecycle_state === 'released').length,
        obsolete: docs.filter(d => d.lifecycle_state === 'obsolete').length,
      },
      ecrs: {
        total:    ecrs.length,
        open:     ecrs.filter(e => !['closed','implementing'].includes(e.status)).length,
        critical: ecrs.filter(e => e.priority === 'Critical').length,
      },
      ncrs: {
        total:    ncrs.length,
        open:     ncrs.filter(n => n.status !== 'closed').length,
        critical: ncrs.filter(n => n.severity === 'Critical').length,
      },
      capas: { ...capaByStatus, total: capas.length, capaPhaseDistribution },
      issues: {
        total:    issues.length,
        open:     issues.filter(i => !['closed','resolved'].includes(i.status)).length,
        critical: issues.filter(i => i.severity === 'Critical').length,
      },
      parts: {
        total:    parts.length,
        released: parts.filter(p => p.status === 'released').length,
        inReview: parts.filter(p => p.status === 'review').length,
      },
      projects: {
        total:   projects.length,
        atRisk:  projects.filter(p => p.status === 'at-risk').length,
        delayed: projects.filter(p => p.status === 'delayed').length,
      },
      pendingApprovals: pendingWfs.map(wf => {
        const activeStep = (wf.steps || [])[wf.current_step_index];
        return {
          wfId:           wf.id,
          documentId:     wf.document_id,
          documentTitle:  wf.document_title,
          documentNumber: wf.document_number,
          stepName:       activeStep?.stepName,
          assignees:      activeStep?.assigneeNames,
          initiatedBy:    wf.initiated_by,
          dueAt:          activeStep?.dueAt,
          isOverdue:      activeStep?.dueAt && new Date(activeStep.dueAt) < today,
        };
      }),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GLOBAL SEARCH ─────────────────────────────────────────────
const searchRouter = express.Router();
searchRouter.use(authMiddleware);

searchRouter.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q } = req.query;
    if (!q || q.length < 2) return res.json([]);

    const p = `%${q}%`;
    // Use safeQuery so a missing table (module not enabled for this tenant) returns []
    const [docs, parts, ecrs, ncrs, capas] = await Promise.all([
      safeQuery(pool, `SELECT id, document_number, title FROM documents WHERE (title ILIKE $1 OR document_number ILIKE $1 OR id ILIKE $1) LIMIT 5`, [p]),
      safeQuery(pool, `SELECT id, name FROM parts WHERE (name ILIKE $1 OR id ILIKE $1) LIMIT 3`, [p]),
      safeQuery(pool, `SELECT id, title FROM engineering_change_requests WHERE (title ILIKE $1 OR id ILIKE $1) LIMIT 3`, [p]),
      safeQuery(pool, `SELECT id, title FROM non_conformance_reports WHERE (title ILIKE $1 OR id ILIKE $1) LIMIT 3`, [p]),
      safeQuery(pool, `SELECT id, capa_number, title FROM capas WHERE (title ILIKE $1 OR id ILIKE $1 OR capa_number ILIKE $1) LIMIT 3`, [p]),
    ]);

    res.json([
      ...docs.map(d => ({ id: d.document_number || d.id, title: d.title, module: 'documents' })),
      ...parts.map(d => ({ id: d.id, title: d.name,  module: 'parts' })),
      ...ecrs.map(d  => ({ id: d.id, title: d.title, module: 'change' })),
      ...ncrs.map(d  => ({ id: d.id, title: d.title, module: 'quality' })),
      ...capas.map(d => ({ id: d.capa_number || d.id, title: d.title, module: 'capa' })),
    ]);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── 6W TAGS FACETS ────────────────────────────────────────────
searchRouter.get('/facets', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);

    const [docs, parts, ecrs, ncrs, capas, issues, projects] = await Promise.all([
      pool.query(`SELECT document_number, id, title, type, lifecycle_state, owner, updated_at FROM documents ORDER BY updated_at DESC LIMIT 300`),
      pool.query(`SELECT id, name, class, status, supplier, updated_at FROM parts ORDER BY updated_at DESC LIMIT 200`),
      pool.query(`SELECT id, title, type, priority, status, requested_by, date FROM engineering_change_requests ORDER BY date DESC LIMIT 150`),
      pool.query(`SELECT id, title, severity, status, assignee, ncr_date FROM non_conformance_reports ORDER BY ncr_date DESC LIMIT 150`),
      pool.query(`SELECT id, capa_number, title, type, severity, status, phase, owner FROM capas ORDER BY id DESC LIMIT 150`),
      pool.query(`SELECT id, title, severity, status, module, assignee, created FROM issues ORDER BY created DESC LIMIT 150`),
      pool.query(`SELECT id, code, name, type, status, pm, start_date FROM projects ORDER BY id DESC LIMIT 100`),
    ]);

    // Normalize all items into a flat list with 6W fields
    const now = new Date();
    const whenBucket = (rawDate) => {
      if (!rawDate) return null;
      const d = new Date(rawDate);
      if (isNaN(d)) return null;
      const days = Math.floor((now - d) / 86400000);
      if (days === 0) return 'Today';
      if (days <= 7)  return 'This Week';
      if (days <= 30) return 'This Month';
      if (days <= 90) return 'Last 3 Months';
      return 'Older';
    };

    const items = [
      ...docs.rows.map(d => ({
        id: d.document_number || d.id, rawId: d.id, title: d.title,
        module: 'documents', where: 'Document Management',
        who: d.owner || null, what: d.type || 'Document',
        when: whenBucket(d.updated_at), why: d.lifecycle_state || 'draft', how: null,
      })),
      ...parts.rows.map(d => ({
        id: d.id, rawId: d.id, title: d.name,
        module: 'parts', where: 'Parts Catalog',
        who: d.supplier || null, what: d.class || 'Part',
        when: whenBucket(d.updated_at), why: d.status || null, how: null,
      })),
      ...ecrs.rows.map(d => ({
        id: d.id, rawId: d.id, title: d.title,
        module: 'change', where: 'Change Management',
        who: d.requested_by || null, what: d.type || 'Change Request',
        when: whenBucket(d.date), why: d.status || null, how: d.priority || null,
      })),
      ...ncrs.rows.map(d => ({
        id: d.id, rawId: d.id, title: d.title,
        module: 'quality', where: 'Quality / NCR',
        who: d.assignee || null, what: 'Non-Conformance',
        when: whenBucket(d.ncr_date), why: d.status || null, how: d.severity || null,
      })),
      ...capas.rows.map(d => ({
        id: d.capa_number || d.id, rawId: d.id, title: d.title,
        module: 'capa', where: 'CAPA Management',
        who: d.owner || null, what: d.type || 'CAPA',
        when: null, why: d.status || null, how: d.severity || d.phase || null,
      })),
      ...issues.rows.map(d => ({
        id: d.id, rawId: d.id, title: d.title,
        module: 'issues', where: 'Issue Tracker',
        who: d.assignee || null, what: 'Issue',
        when: whenBucket(d.created), why: d.status || null, how: d.severity || null,
      })),
      ...projects.rows.map(d => ({
        id: d.code || d.id, rawId: d.id, title: d.name,
        module: 'programs', where: 'Programs',
        who: d.pm || null, what: d.type || 'Program',
        when: whenBucket(d.start_date), why: d.status || null, how: null,
      })),
    ];

    // Build facet counts
    const facet = (field) => {
      const m = {};
      items.forEach(i => { const v = i[field]; if (v) m[v] = (m[v] || 0) + 1; });
      return Object.entries(m).map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count).slice(0, 20);
    };
    const whenOrder = ['Today','This Week','This Month','Last 3 Months','Older'];
    const whenFacet = (() => {
      const m = {};
      items.forEach(i => { if (i.when) m[i.when] = (m[i.when] || 0) + 1; });
      return whenOrder.filter(k => m[k]).map(k => ({ value: k, count: m[k] }));
    })();

    res.json({ items, facets: { who: facet('who'), what: facet('what'), when: whenFacet, where: facet('where'), why: facet('why'), how: facet('how') } });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = {
  usersRouter, teamsRouter, rolesRouter, workflowsRouter, workflowInstancesRouter,
  auditRouter, notificationsRouter, activityRouter, dashboardRouter,
};
