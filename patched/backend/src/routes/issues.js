// ============================================================
// DSS PLM — Issues Route  (DB-per-Tenant)
//
// Changes:
//  - isAdminUser() helper for user-scoped visibility.
//  - GET /: non-admins only see issues they are assignee or assigned to.
//  - POST /: notifies assigneeId when set.
//  - PUT /:id: notifies assigneeId when changed.
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, addActivity, createNotification } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const sync = require('../services/indexSyncService');
const router = express.Router();
router.use(authMiddleware);

// ── Admin check helper ────────────────────────────────────────
function isAdminUser(user) {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  if (user.role === 'System Administrator') return true;
  const perms = Array.isArray(user.permissions) ? user.permissions : [];
  return perms.includes('all');
}

const toApi = r => ({
  id: r.id, title: r.title, severity: r.severity, status: r.status,
  assignee: r.assignee, assigneeId: r.assignee_id, module: r.module,
  created: r.created_date, description: r.description,
  linkedEcr: r.linked_ecr, createdAt: r.created_at, updatedAt: r.updated_at,
});

router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, status, severity } = req.query;
    const conditions = [];
    const params     = [];

    if (q) {
      params.push(`%${q}%`);
      const p = params.length;
      conditions.push(`(title ILIKE $${p} OR id ILIKE $${p})`);
    }
    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    if (severity && severity !== 'all') {
      params.push(severity);
      conditions.push(`severity = $${params.length}`);
    }

    // User-scoped visibility: non-admins only see issues they are assignee or assigned to
    if (!isAdminUser(req.user)) {
      params.push(req.user.id);
      const p = params.length;
      conditions.push(`(assignee_id = $${p} OR assigned_users @> jsonb_build_array($${p}::text))`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT * FROM issues ${where} ORDER BY updated_at DESC`, params
    );
    res.json(rows.map(toApi));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [issue] } = await pool.query(
      `SELECT * FROM issues WHERE id = $1`, [req.params.id]
    );
    if (!issue) return res.status(404).json({ error: 'Not found' });
    res.json(toApi(issue));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM issues WHERE id LIKE 'ISS-%'`
    );
    const id = `ISS-${String(maxNum + 1).padStart(3, '0')}`;

    const { rows: [issue] } = await pool.query(
      `INSERT INTO issues (id, title, severity, status, assignee, assignee_id, module, created_date, description, linked_ecr)
       VALUES ($1,$2,$3,'open',$4,$5,$6,CURRENT_DATE,$7,$8)
       RETURNING *`,
      [
        id,
        req.body.title,
        req.body.severity   || 'Medium',
        req.body.assignee   || '',
        req.body.assigneeId || req.body.assignee_id || '',
        req.body.module     || 'general',
        req.body.description || '',
        req.body.linkedEcr  || req.body.linked_ecr || '',
      ]
    );

    // Notify assignee when set
    if (issue.assignee_id) {
      await createNotification(
        pool, issue.assignee_id, 'assignment',
        `Issue assigned: ${issue.title}`,
        `You have been assigned to issue ${issue.id}: ${issue.title}`,
        `issues/${issue.id}`
      );
    }

    await addActivity(pool, 'change', `${req.user.name} raised ${issue.id} — ${issue.title}`, req.user.name, 'issues');
    sync.onIssueChanged(issue, req.user.tenantDbName).catch(() => {});
    req.io.emit('issue:created', toApi(issue));
    res.status(201).json(toApi(issue));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const fieldMap = {
      title: 'title', severity: 'severity', status: 'status',
      assignee: 'assignee', assigneeId: 'assignee_id', assignee_id: 'assignee_id',
      module: 'module', description: 'description',
      linkedEcr: 'linked_ecr', linked_ecr: 'linked_ecr',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }

    // Fetch existing to detect assignee change
    const { rows: [existingIssue] } = await pool.query(
      `SELECT assignee_id FROM issues WHERE id = $1`, [req.params.id]
    );

    params.push(req.params.id);
    const { rows: [issue] } = await pool.query(
      `UPDATE issues SET ${sets.join(', ')}
       WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (!issue) return res.status(404).json({ error: 'Not found' });

    // Notify when assigneeId changes
    const newAssigneeId = req.body.assigneeId || req.body.assignee_id;
    if (newAssigneeId && newAssigneeId !== existingIssue?.assignee_id) {
      await createNotification(
        pool, newAssigneeId, 'assignment',
        `Issue assigned: ${issue.title}`,
        `You have been assigned to issue ${issue.id}: ${issue.title}`,
        `issues/${issue.id}`
      );
    }

    sync.onIssueChanged(issue, req.user.tenantDbName).catch(() => {});
    req.io.emit('issue:updated', toApi(issue));
    res.json(toApi(issue));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [issue] } = await pool.query(
      `DELETE FROM issues WHERE id = $1 RETURNING *`, [req.params.id]
    );
    if (!issue) return res.status(404).json({ error: 'Not found' });
    sync.onEntityDeleted('plm_issues', issue.id).catch(() => {});
    req.io.emit('issue:deleted', { id: issue.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
