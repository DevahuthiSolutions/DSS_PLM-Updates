// ============================================================
// DSS PLM — Engineering Change Requests Route  (DB-per-Tenant)
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, camelizeRow, addActivity, addAuditEntry } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const sync = require('../services/indexSyncService');
const router = express.Router();
router.use(authMiddleware);

const toApi = r => ({
  id:          r.id,
  title:       r.title,
  priority:    r.priority,
  status:      r.status,
  partId:      r.part_id,
  requestedBy: r.requested_by,
  date:        r.requested_date,
  type:        r.type,
  description: r.description,
  impact:      r.impact,
  createdAt:   r.created_at,
  updatedAt:   r.updated_at,
});

router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, status, priority } = req.query;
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
    if (priority && priority !== 'all') {
      params.push(priority);
      conditions.push(`priority = $${params.length}`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT * FROM engineering_change_requests ${where} ORDER BY updated_at DESC`, params
    );
    res.json(rows.map(toApi));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ecr] } = await pool.query(
      `SELECT * FROM engineering_change_requests WHERE id = $1`, [req.params.id]
    );
    if (!ecr) return res.status(404).json({ error: 'ECR not found' });
    res.json(toApi(ecr));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const year = new Date().getFullYear();
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 3), '') AS INTEGER)), 0) AS "maxNum" FROM engineering_change_requests WHERE id LIKE 'ECR-${year}-%'`
    );
    const id = `ECR-${year}-${String(maxNum + 1).padStart(3, '0')}`;

    const { rows: [ecr] } = await pool.query(
      `INSERT INTO engineering_change_requests
        (id, title, priority, status, part_id, requested_by, requested_date, type, description, impact)
       VALUES ($1,$2,$3,'draft',$4,$5,CURRENT_DATE,$6,$7,$8)
       RETURNING *`,
      [
        id,
        req.body.title,
        req.body.priority || 'Medium',
        req.body.partId   || req.body.part_id || '',
        req.user.name,
        req.body.type     || 'Design Change',
        req.body.description || '',
        req.body.impact   || '',
      ]
    );

    await addActivity(pool, 'change', `${req.user.name} created ${ecr.id} — ${ecr.title}`, req.user.name, 'change');
    await addAuditEntry(pool, req.user.name, 'Change', 'Create', ecr.id, `New ECR: ${ecr.title}`, req.ip, null, null);
    sync.onECRChanged(ecr, req.user.tenantDbName).catch(() => {});
    req.io.emit('ecr:created', toApi(ecr));
    res.status(201).json(toApi(ecr));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(
      `SELECT * FROM engineering_change_requests WHERE id = $1`, [req.params.id]
    );
    if (!existing) return res.status(404).json({ error: 'ECR not found' });

    const fieldMap = {
      title: 'title', priority: 'priority', status: 'status',
      partId: 'part_id', part_id: 'part_id',
      type: 'type', description: 'description', impact: 'impact',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }

    params.push(req.params.id);
    const { rows: [ecr] } = await pool.query(
      `UPDATE engineering_change_requests SET ${sets.join(', ')}
       WHERE id = $${params.length} RETURNING *`,
      params
    );

    if (existing.status !== ecr.status) {
      await addActivity(pool, 'change', `${ecr.id} moved to ${ecr.status} by ${req.user.name}`, req.user.name, 'change');
      await addAuditEntry(pool, req.user.name, 'Change', 'Status Change', ecr.id, `ECR: ${existing.status} → ${ecr.status}`, req.ip, null, null);
    }

    sync.onECRChanged(ecr, req.user.tenantDbName).catch(() => {});
    req.io.emit('ecr:updated', toApi(ecr));
    res.json(toApi(ecr));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ecr] } = await pool.query(
      `DELETE FROM engineering_change_requests WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!ecr) return res.status(404).json({ error: 'Not found' });
    sync.onEntityDeleted('plm_ecr', ecr.id).catch(() => {});
    req.io.emit('ecr:deleted', { id: ecr.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
