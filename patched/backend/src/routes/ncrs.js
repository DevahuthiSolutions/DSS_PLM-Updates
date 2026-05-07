// ============================================================
// DSS PLM — Non-Conformance Reports Route  (DB-per-Tenant)
// Includes: Document↔NCR bidirectional linking
//
// Changes:
//  - isAdminUser() helper for user-scoped visibility.
//  - GET /: non-admins only see NCRs they are assignee or assigned to.
//  - POST /: notifies assigneeId when set.
//  - PUT /:id: notifies assigneeId when changed.
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, addActivity, addAuditEntry, createNotification } = require('../utils/db');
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
  id:              r.id,
  title:           r.title,
  severity:        r.severity,
  status:          r.status,
  assignee:        r.assignee,
  assigneeId:      r.assignee_id,
  partId:          r.part_id,
  date:            r.ncr_date,
  qty:             r.qty,
  disposition:     r.disposition,
  description:     r.description,
  linkedCapa:      r.linked_capa,
  linkedDocuments: Array.isArray(r.linked_documents)
    ? r.linked_documents
    : (r.linked_documents ? JSON.parse(r.linked_documents) : []),
  createdAt:       r.created_at,
  updatedAt:       r.updated_at,
});

// ── Bidirectional sync: documents.linked_ncrs ─────────────────
// Keeps documents.linked_ncrs in sync when NCR's linked_documents changes.
async function syncDocumentBacklinks(pool, ncrId, oldDocIds = [], newDocIds = []) {
  const removed = oldDocIds.filter(id => !newDocIds.includes(id));
  const added   = newDocIds.filter(id => !oldDocIds.includes(id));

  for (const docId of removed) {
    await pool.query(
      `UPDATE documents
         SET linked_ncrs = (
           SELECT COALESCE(
             jsonb_agg(elem) FILTER (WHERE elem #>> '{}' != $1), '[]'::jsonb
           ) FROM jsonb_array_elements(COALESCE(linked_ncrs,'[]'::jsonb)) AS elem
         ), updated_at = NOW()
       WHERE id = $2`,
      [ncrId, docId]
    ).catch(() => {});
  }

  for (const docId of added) {
    // Only add if not already present
    await pool.query(
      `UPDATE documents
         SET linked_ncrs = CASE
           WHEN COALESCE(linked_ncrs,'[]'::jsonb) @> $1::jsonb THEN linked_ncrs
           ELSE COALESCE(linked_ncrs,'[]'::jsonb) || $1::jsonb
         END,
         updated_at = NOW()
       WHERE id = $2`,
      [JSON.stringify([ncrId]), docId]
    ).catch(() => {});
  }
}

// ── GET all NCRs ──────────────────────────────────────────────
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

    // User-scoped visibility: non-admins only see NCRs they are assignee or assigned to
    if (!isAdminUser(req.user)) {
      params.push(req.user.id);
      const p = params.length;
      conditions.push(`(assignee_id = $${p} OR assigned_users @> jsonb_build_array($${p}::text))`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const { rows } = await pool.query(
      `SELECT * FROM non_conformance_reports ${where} ORDER BY updated_at DESC`, params
    );
    res.json(rows.map(toApi));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET single NCR (enriched with linked doc + CAPA details) ──
router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ncr] } = await pool.query(
      `SELECT * FROM non_conformance_reports WHERE id = $1`, [req.params.id]
    );
    if (!ncr) return res.status(404).json({ error: 'Not found' });

    const result = toApi(ncr);

    // Enrich: fetch full details of linked documents
    if (result.linkedDocuments.length > 0) {
      const { rows: docs } = await pool.query(
        `SELECT id, document_number, title, type, lifecycle_state, rev, source_capa_id
           FROM documents WHERE id = ANY($1::text[])`,
        [result.linkedDocuments]
      );
      result.linkedDocumentDetails = docs.map(d => ({
        id:             d.id,
        documentNumber: d.document_number,
        title:          d.title,
        type:           d.type,
        lifecycleState: d.lifecycle_state,
        rev:            d.rev,
        sourceCapaId:   d.source_capa_id,
      }));
    } else {
      result.linkedDocumentDetails = [];
    }

    // Enrich: fetch CAPA details if linked
    if (result.linkedCapa) {
      const { rows: [capa] } = await pool.query(
        `SELECT id, capa_number, title, status, phase, severity, actual_close_date
           FROM capas WHERE id = $1 OR capa_number = $1 LIMIT 1`,
        [result.linkedCapa]
      );
      result.linkedCapaDetail = capa
        ? { id: capa.id, capaNumber: capa.capa_number, title: capa.title,
            status: capa.status, phase: capa.phase, severity: capa.severity,
            actualCloseDate: capa.actual_close_date }
        : null;
    }

    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST create NCR ───────────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum"
         FROM non_conformance_reports WHERE id LIKE 'NCR-%'`
    );
    const id = `NCR-${String(maxNum + 1).padStart(3, '0')}`;

    const linkedDocs = Array.isArray(req.body.linkedDocuments)
      ? req.body.linkedDocuments
      : (req.body.linkedDocuments
          ? String(req.body.linkedDocuments).split(',').map(s => s.trim()).filter(Boolean)
          : []);

    const { rows: [ncr] } = await pool.query(
      `INSERT INTO non_conformance_reports
         (id, title, severity, status, assignee, assignee_id, part_id,
          ncr_date, qty, disposition, description, linked_capa, linked_documents)
       VALUES ($1,$2,$3,'open',$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        id,
        req.body.title,
        req.body.severity    || 'Major',
        req.body.assignee    || '',
        req.body.assigneeId  || req.body.assignee_id || '',
        req.body.partId      || req.body.part_id     || '',
        req.body.date        || req.body.ncr_date    || new Date().toISOString().slice(0, 10),
        req.body.qty         || 1,
        req.body.disposition || 'Hold',
        req.body.description || '',
        req.body.linkedCapa  || req.body.linked_capa || '',
        JSON.stringify(linkedDocs),
      ]
    );

    // Sync backlinks to documents
    await syncDocumentBacklinks(pool, ncr.id, [], linkedDocs);

    // Notify assignee when set
    if (ncr.assignee_id) {
      await createNotification(
        pool, ncr.assignee_id, 'assignment',
        `NCR assigned: ${ncr.title}`,
        `You have been assigned to NCR ${ncr.id}: ${ncr.title}`,
        `quality/${ncr.id}`
      );
    }

    await addActivity(pool, 'quality', `${req.user.name} created ${ncr.id} — ${ncr.severity} NCR`, req.user.name, 'quality');
    await addAuditEntry(pool, req.user.name, 'Quality', 'Create', ncr.id, `New NCR: ${ncr.title}`, req.ip, null, null);
    sync.onNCRChanged(ncr, req.user.tenantDbName).catch(() => {});
    req.io.emit('ncr:created', toApi(ncr));
    res.status(201).json(toApi(ncr));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT update NCR ────────────────────────────────────────────
router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(
      `SELECT * FROM non_conformance_reports WHERE id = $1`, [req.params.id]
    );
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const fieldMap = {
      title:        'title',
      severity:     'severity',
      status:       'status',
      assignee:     'assignee',
      assigneeId:   'assignee_id',
      assignee_id:  'assignee_id',
      partId:       'part_id',
      part_id:      'part_id',
      date:         'ncr_date',
      ncr_date:     'ncr_date',
      qty:          'qty',
      disposition:  'disposition',
      description:  'description',
      linkedCapa:   'linked_capa',
      linked_capa:  'linked_capa',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }

    // Handle linked_documents with bidirectional sync
    let newLinkedDocs = null;
    if (req.body.linkedDocuments !== undefined) {
      newLinkedDocs = Array.isArray(req.body.linkedDocuments)
        ? req.body.linkedDocuments
        : (req.body.linkedDocuments
            ? String(req.body.linkedDocuments).split(',').map(s => s.trim()).filter(Boolean)
            : []);
      params.push(JSON.stringify(newLinkedDocs));
      sets.push(`linked_documents = $${params.length}`);
    }

    params.push(req.params.id);
    const { rows: [ncr] } = await pool.query(
      `UPDATE non_conformance_reports SET ${sets.join(', ')}
         WHERE id = $${params.length} RETURNING *`,
      params
    );

    // Bidirectional sync when linked_documents changed
    if (newLinkedDocs !== null) {
      const oldDocs = Array.isArray(existing.linked_documents)
        ? existing.linked_documents
        : (existing.linked_documents ? JSON.parse(existing.linked_documents) : []);
      await syncDocumentBacklinks(pool, ncr.id, oldDocs, newLinkedDocs);
    }

    // Notify when assigneeId changes
    const newAssigneeId = req.body.assigneeId || req.body.assignee_id;
    if (newAssigneeId && newAssigneeId !== existing.assignee_id) {
      await createNotification(
        pool, newAssigneeId, 'assignment',
        `NCR assigned: ${ncr.title}`,
        `You have been assigned to NCR ${ncr.id}: ${ncr.title}`,
        `quality/${ncr.id}`
      );
    }

    if (existing.status !== ncr.status) {
      await addAuditEntry(pool, req.user.name, 'Quality', 'Status Change', ncr.id,
        `NCR: ${existing.status} → ${ncr.status}`, req.ip, null, null);
    }

    sync.onNCRChanged(ncr, req.user.tenantDbName).catch(() => {});
    req.io.emit('ncr:updated', toApi(ncr));
    res.json(toApi(ncr));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE NCR ────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ncr] } = await pool.query(
      `DELETE FROM non_conformance_reports WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!ncr) return res.status(404).json({ error: 'Not found' });

    // Clean up backlinks in documents
    const linkedDocs = Array.isArray(ncr.linked_documents)
      ? ncr.linked_documents
      : (ncr.linked_documents ? JSON.parse(ncr.linked_documents) : []);
    await syncDocumentBacklinks(pool, ncr.id, linkedDocs, []);

    sync.onEntityDeleted('plm_ncr', ncr.id).catch(() => {});
    req.io.emit('ncr:deleted', { id: ncr.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
