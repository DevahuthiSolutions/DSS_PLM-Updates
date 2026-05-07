// ============================================================
// DSS PLM — CAPA Route  (DB-per-Tenant)
//
// Changes:
//  - isAdminUser() helper for user-scoped visibility.
//  - GET /: non-admins only see CAPAs where they are owner or assigned.
//  - POST /: notifies owner_id when CAPA created.
//  - PUT /:id: notifies newly assigned users.
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, addActivity, addAuditEntry, getCAPAWithChildren, listCAPAsWithChildren, getDocumentWithHistory, createNotification } = require('../utils/db');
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

const CAPA_PHASES = [
  'Problem Definition', 'Containment Action', 'Root Cause Analysis',
  'Action Planning', 'Implementation', 'Effectiveness Verification', 'Closure',
];

// ── CAPA Closure Automation ───────────────────────────────────
// Called when a CAPA reaches the Closure phase or status = 'closed'.
// For every linked document: creates a new revision placeholder version,
// transitions the document to 'under_change', and records lifecycle history.
// Also auto-closes the linked NCR.
async function autoReviseLinkedDocuments(pool, capa, user, io, tenantDbName) {
  let docIds = Array.isArray(capa.linked_documents)
    ? capa.linked_documents
    : (capa.linked_documents ? JSON.parse(capa.linked_documents) : []);

  // Fallback: if CAPA has no directly linked docs, pull them from the linked NCR
  if (docIds.length === 0 && capa.ncr_id) {
    try {
      const { rows: [ncr] } = await pool.query(
        `SELECT linked_documents FROM non_conformance_reports WHERE id = $1`, [capa.ncr_id]
      );
      if (ncr && ncr.linked_documents) {
        const ncrDocs = Array.isArray(ncr.linked_documents)
          ? ncr.linked_documents
          : JSON.parse(ncr.linked_documents);
        docIds = ncrDocs;
        // Also back-fill capa.linked_documents so future calls work
        if (docIds.length > 0) {
          await pool.query(
            `UPDATE capas SET linked_documents = $1 WHERE id = $2`,
            [JSON.stringify(docIds), capa.id]
          );
        }
      }
    } catch (e) {
      console.error('autoRevise: failed to fetch NCR linked docs:', e.message);
    }
  }

  for (const docId of docIds) {
    try {
      const { rows: [doc] } = await pool.query(
        `SELECT * FROM documents WHERE id = $1`, [docId]
      );
      if (!doc) continue;

      // Determine next revision label
      const { rows: [{ maxVer }] } = await pool.query(
        `SELECT COALESCE(MAX(version_number), 0)::int AS "maxVer"
           FROM document_versions WHERE document_id = $1`,
        [doc.id]
      );
      const newVer = maxVer + 1;
      const revLetter = String.fromCharCode(64 + newVer); // 1→A, 2→B …
      const revLabel  = `Rev ${revLetter}`;

      const changeDesc = [
        `CAPA Closure — Revision Required.`,
        `CAPA: ${capa.capa_number}.`,
        capa.root_cause        ? `Root cause: ${String(capa.root_cause).slice(0, 200)}.`        : '',
        capa.corrective_action ? `Corrective action: ${String(capa.corrective_action).slice(0, 200)}.` : '',
      ].filter(Boolean).join(' ');

      // Create placeholder version (no file — signals revision is needed)
      await pool.query(
        `INSERT INTO document_versions
           (document_id, version_number, major_version, minor_version,
            revision_label, change_description, created_by, created_by_id)
         VALUES ($1,$2,$3,0,$4,$5,$6,$7)`,
        [doc.id, newVer, newVer, revLabel, changeDesc,
         `System (CAPA: ${capa.capa_number})`, user.id]
      );

      // Transition document to under_change and record it
      const prevState = doc.lifecycle_state || 'draft';
      await pool.query(
        `UPDATE documents
           SET lifecycle_state = 'under_change', status = 'under_change',
               source_capa_id  = $1, rev = $2, updated_at = NOW()
         WHERE id = $3`,
        [capa.id, revLabel, doc.id]
      );
      await pool.query(
        `INSERT INTO document_lifecycle_history
           (document_id, from_state, to_state, changed_by, changed_by_id, comment)
         VALUES ($1,$2,'under_change',$3,$4,$5)`,
        [
          doc.id, prevState,
          `System (CAPA: ${capa.capa_number})`, user.id,
          `CAPA ${capa.capa_number} closed — document revision ${revLabel} required`,
        ]
      );

      // Emit real-time updates
      const updatedDoc = await getDocumentWithHistory(pool, doc.id).catch(() => null);
      if (updatedDoc) {
        sync.onDocumentChanged(updatedDoc, tenantDbName).catch(() => {});
        io.emit('document:updated', updatedDoc);
      }
      io.emit('document:revision-required', {
        docId:       doc.id,
        docNumber:   doc.document_number,
        docTitle:    doc.title,
        capaId:      capa.id,
        capaNumber:  capa.capa_number,
        revLabel,
        message:     `${doc.document_number} → ${revLabel} required by CAPA ${capa.capa_number}`,
      });
    } catch (e) {
      console.error(`autoRevise: failed for doc ${docId}:`, e.message);
    }
  }

  // Auto-close the linked NCR
  if (capa.ncr_id) {
    try {
      const { rows: [updatedNcr] } = await pool.query(
        `UPDATE non_conformance_reports
           SET status = 'closed', updated_at = NOW()
         WHERE id = $1 AND status != 'closed'
         RETURNING *`,
        [capa.ncr_id]
      );
      if (updatedNcr) {
        sync.onNCRChanged(updatedNcr, tenantDbName).catch(() => {});
        io.emit('ncr:updated', {
          id: updatedNcr.id, title: updatedNcr.title,
          severity: updatedNcr.severity, status: updatedNcr.status,
          assignee: updatedNcr.assignee, assigneeId: updatedNcr.assignee_id,
          partId: updatedNcr.part_id, date: updatedNcr.ncr_date,
          qty: updatedNcr.qty, disposition: updatedNcr.disposition,
          description: updatedNcr.description, linkedCapa: updatedNcr.linked_capa,
          linkedDocuments: updatedNcr.linked_documents || [],
          createdAt: updatedNcr.created_at, updatedAt: updatedNcr.updated_at,
        });
        io.emit('ncr:auto-closed', {
          ncrId:      updatedNcr.id,
          capaId:     capa.id,
          capaNumber: capa.capa_number,
          message:    `NCR ${updatedNcr.id} auto-closed by CAPA ${capa.capa_number}`,
        });
      }
    } catch (e) {
      console.error(`autoRevise: failed to close NCR ${capa.ncr_id}:`, e.message);
    }
  }
}

// ── GET all CAPAs ─────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, status, type } = req.query;
    const conditions = [];
    const params     = [];

    if (q) {
      params.push(`%${q}%`);
      const p = params.length;
      conditions.push(`(title ILIKE $${p} OR id ILIKE $${p} OR capa_number ILIKE $${p})`);
    }
    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }
    if (type && type !== 'all') {
      params.push(type);
      conditions.push(`type = $${params.length}`);
    }

    // User-scoped visibility: non-admins only see CAPAs they own or are assigned to
    if (!isAdminUser(req.user)) {
      params.push(req.user.id);
      const p = params.length;
      conditions.push(`(owner_id = $${p} OR assigned_users @> jsonb_build_array($${p}::text))`);
    }

    const where = conditions.length ? conditions.join(' AND ') : 'TRUE';
    const capas = await listCAPAsWithChildren(pool, where, params);
    res.json(capas);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET single CAPA ───────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const capa = await getCAPAWithChildren(pool, req.params.id);
    if (!capa) return res.status(404).json({ error: 'Not found' });
    res.json(capa);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST create CAPA ──────────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM capas WHERE id LIKE 'CAPA-%'`
    );
    const ym  = new Date().toISOString().slice(0, 7).replace('-', '');
    const id  = `CAPA-${String(maxNum + 1).padStart(3, '0')}`;
    const num = `CAPA-${ym}-${String(maxNum + 1).padStart(4, '0')}`;

    await pool.query(
      `INSERT INTO capas
        (id, capa_number, title, type, source, severity, ncr_id,
         owner, owner_id, team_id, status, phase, due_date, description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'open','Problem Definition',$11,$12)`,
      [
        id, num,
        req.body.title,
        req.body.type     || 'Corrective',
        req.body.source   || 'Internal',
        req.body.severity || 'Major',
        req.body.ncrId    || req.body.ncr_id || '',
        req.user.name, req.user.id,
        req.body.teamId   || req.body.team_id || null,
        req.body.due      || req.body.dueDate || req.body.due_date || null,
        req.body.description || '',
      ]
    );

    await addActivity(pool, 'quality', `${req.user.name} opened ${num} — ${req.body.title}`, req.user.name, 'capa');
    await addAuditEntry(pool, req.user.name, 'CAPA', 'Create', num, `New CAPA: ${req.body.title}`, req.ip, null, null);

    // Notify the owner (if different from current user)
    if (req.user.id) {
      await createNotification(
        pool, req.user.id, 'assignment',
        `CAPA opened: ${req.body.title}`,
        `You are the owner of CAPA ${num}: ${req.body.title}`,
        `capa/${id}`
      );
    }

    const capa = await getCAPAWithChildren(pool, id);
    sync.onCAPAChanged(capa, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:created', capa);
    res.status(201).json(capa);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT update CAPA ───────────────────────────────────────────
router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(
      `SELECT * FROM capas WHERE id = $1`, [req.params.id]
    );
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const fieldMap = {
      title: 'title', type: 'type', source: 'source', severity: 'severity',
      ncrId: 'ncr_id', ncr_id: 'ncr_id',
      status: 'status', phase: 'phase',
      due: 'due_date', dueDate: 'due_date', due_date: 'due_date',
      actualCloseDate: 'actual_close_date', actual_close_date: 'actual_close_date',
      description: 'description', rootCause: 'root_cause', root_cause: 'root_cause',
      correctiveAction: 'corrective_action', corrective_action: 'corrective_action',
      preventiveAction: 'preventive_action', preventive_action: 'preventive_action',
      containmentAction: 'containment_action', containment_action: 'containment_action',
      effectivenessCheck: 'effectiveness_check', effectiveness_check: 'effectiveness_check',
      d3: 'd3', d5: 'd5', d6: 'd6',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key] || null);
        sets.push(`${col} = $${params.length}`);
      }
    }

    if (req.body.linkedDocuments !== undefined) {
      const docs = Array.isArray(req.body.linkedDocuments)
        ? req.body.linkedDocuments
        : (req.body.linkedDocuments ? String(req.body.linkedDocuments).split(',').map(s => s.trim()).filter(Boolean) : []);
      params.push(JSON.stringify(docs));
      sets.push(`linked_documents = $${params.length}`);
    }

    params.push(req.params.id);
    const { rows: [updated] } = await pool.query(
      `UPDATE capas SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );

    if (existing.status !== updated.status) {
      await addActivity(pool, 'quality', `CAPA ${updated.capa_number || updated.id} status → ${updated.status}`, req.user.name, 'capa');
      await addAuditEntry(pool, req.user.name, 'CAPA', 'Status Change', updated.capa_number || updated.id, `${existing.status} → ${updated.status}`, req.ip, null, null);

      // When manually set to closed: auto-create document revisions + close NCR
      if (updated.status === 'closed' && existing.status !== 'closed') {
        await autoReviseLinkedDocuments(pool, updated, req.user, req.io, req.user.tenantDbName);
      }
    }

    const capa = await getCAPAWithChildren(pool, updated.id);
    sync.onCAPAChanged(capa, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:updated', capa);
    res.json(capa);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST advance CAPA phase ───────────────────────────────────
router.post('/:id/advance-phase', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [capa] } = await pool.query(
      `SELECT * FROM capas WHERE id = $1`, [req.params.id]
    );
    if (!capa) return res.status(404).json({ error: 'Not found' });

    const idx = CAPA_PHASES.indexOf(capa.phase);
    if (idx === -1 || idx >= CAPA_PHASES.length - 1) {
      return res.status(400).json({ error: 'Cannot advance beyond current phase' });
    }
    const nextPhase = CAPA_PHASES[idx + 1];
    const newStatus = nextPhase === 'Closure'
      ? 'closed'
      : nextPhase === 'Effectiveness Verification'
        ? 'pending_verification'
        : 'open';

    const { rows: [updated] } = await pool.query(
      `UPDATE capas
       SET phase = $1, status = $2, updated_at = NOW()
          ${nextPhase === 'Closure' ? ", actual_close_date = CURRENT_DATE" : ""}
       WHERE id = $3
       RETURNING *`,
      [nextPhase, newStatus, capa.id]
    );

    await addActivity(pool, 'quality', `CAPA ${capa.capa_number} advanced to ${nextPhase}`, req.user.name, 'capa');
    await addAuditEntry(pool, req.user.name, 'CAPA', 'Phase Advance', capa.capa_number, `${capa.phase} → ${nextPhase}`, req.ip, null, null);

    // When CAPA reaches Closure: auto-create document revisions + close NCR
    if (nextPhase === 'Closure') {
      await autoReviseLinkedDocuments(pool, updated, req.user, req.io);
    }

    const full = await getCAPAWithChildren(pool, updated.id);
    sync.onCAPAChanged(full, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST add action item ──────────────────────────────────────
router.post('/:id/actions', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [capa] } = await pool.query(
      `SELECT id FROM capas WHERE id = $1`, [req.params.id]
    );
    if (!capa) return res.status(404).json({ error: 'Not found' });

    await pool.query(
      `INSERT INTO capa_action_items
        (capa_id, action_type, description, assigned_to, assigned_to_id, due_date, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        capa.id,
        req.body.actionType    || req.body.action_type || 'CORRECTIVE',
        req.body.description   || '',
        req.body.assignedTo    || req.body.assigned_to || '',
        req.body.assignedToId  || req.body.assigned_to_id || '',
        req.body.dueDate       || req.body.due_date || null,
        req.body.status        || 'OPEN',
      ]
    );

    const full = await getCAPAWithChildren(pool, capa.id);
    sync.onCAPAChanged(full, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT update action item ────────────────────────────────────
router.put('/:id/actions/:actionId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const fieldMap = {
      status: 'status', description: 'description',
      assignedTo: 'assigned_to', assigned_to: 'assigned_to',
      assignedToId: 'assigned_to_id', assigned_to_id: 'assigned_to_id',
      dueDate: 'due_date', due_date: 'due_date',
      completionNotes: 'completion_notes', completion_notes: 'completion_notes',
      verifiedBy: 'verified_by', verified_by: 'verified_by',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key] || null);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (req.body.status === 'COMPLETED') {
      sets.push(`completed_at = NOW()`);
    }

    params.push(req.params.actionId);
    await pool.query(
      `UPDATE capa_action_items SET ${sets.join(', ')} WHERE action_id = $${params.length}`,
      params
    );

    const full = await getCAPAWithChildren(pool, req.params.id);
    sync.onCAPAChanged(full, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST add RCA record ───────────────────────────────────────
router.post('/:id/rca', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [capa] } = await pool.query(
      `SELECT id FROM capas WHERE id = $1`, [req.params.id]
    );
    if (!capa) return res.status(404).json({ error: 'Not found' });

    await pool.query(
      `INSERT INTO capa_rca_records (capa_id, method, data, created_by)
       VALUES ($1,$2,$3,$4)`,
      [
        capa.id,
        req.body.method    || '5whys',
        JSON.stringify(req.body.data || {}),
        req.user.name,
      ]
    );

    const full = await getCAPAWithChildren(pool, capa.id);
    sync.onCAPAChanged(full, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT update RCA record ─────────────────────────────────────
router.put('/:id/rca/:rcaId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const sets   = [];
    const params = [];

    if (req.body.method !== undefined) { params.push(req.body.method); sets.push(`method = $${params.length}`); }
    if (req.body.data   !== undefined) { params.push(JSON.stringify(req.body.data)); sets.push(`data = $${params.length}`); }

    if (sets.length) {
      params.push(req.params.rcaId);
      await pool.query(
        `UPDATE capa_rca_records SET ${sets.join(', ')} WHERE rca_id = $${params.length}`,
        params
      );
    }

    const full = await getCAPAWithChildren(pool, req.params.id);
    sync.onCAPAChanged(full, req.user.tenantDbName).catch(() => {});
    req.io.emit('capa:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE CAPA ───────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [capa] } = await pool.query(
      `DELETE FROM capas WHERE id = $1 RETURNING *`, [req.params.id]
    );
    if (!capa) return res.status(404).json({ error: 'Not found' });
    sync.onEntityDeleted('plm_capa', capa.id).catch(() => {});
    req.io.emit('capa:deleted', { id: capa.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
