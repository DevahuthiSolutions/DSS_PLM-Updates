// ============================================================
// DSS PLM — Change Actions Route  (DB-per-Tenant)
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, camelizeRow, camelizeRows, addActivity, addAuditEntry, createNotification } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const sync = require('../services/indexSyncService');
const router = express.Router();
router.use(authMiddleware);

const ALLOWED = {
  draft:       ['in_work'],
  in_work:     ['in_approval', 'draft'],
  in_approval: ['approved', 'draft'],
  approved:    ['completed'],
  completed:   [],
};

async function checkCRAutoComplete(pool, crId, io) {
  try {
    const { rows: cas } = await pool.query(`SELECT status FROM change_actions WHERE cr_id=$1 AND deleted_at IS NULL`, [crId]);
    if (!cas.length) return;
    if (cas.every(c => c.status === 'completed')) {
      const { rows: [cr] } = await pool.query(`UPDATE change_requests SET status='completed', updated_at=NOW() WHERE id=$1 AND status='approved' RETURNING *`, [crId]);
      if (cr) {
        if (cr.initiator_id) await createNotification(pool, cr.initiator_id, 'change', 'CR Completed', `${crId} auto-completed`, '/change');
        if (cr.approver_id)  await createNotification(pool, cr.approver_id,  'change', 'CR Completed', `${crId} auto-completed`, '/change');
        if (io) io.to('change').emit('cr:updated', camelizeRow(cr));

        // ── ENOVIA behaviour: CR completion advances linked issues to In Approval ──
        let linkedIssues = [];
        try {
          const raw = cr.linked_issues;
          linkedIssues = raw ? (typeof raw === 'string' ? JSON.parse(raw) : raw) : [];
        } catch {}
        // Also include directly linked issue via linked_issue_id
        if (cr.linked_issue_id && !linkedIssues.find(i => i.id === cr.linked_issue_id)) {
          linkedIssues = [...linkedIssues, { id: cr.linked_issue_id }];
        }
        if (Array.isArray(linkedIssues) && linkedIssues.length > 0) {
          for (const iss of linkedIssues) {
            try {
              // Only advance issues that are currently 'in_work' (not already completed/in_approval)
              const { rows: [updated] } = await pool.query(
                `UPDATE change_management_issues SET status='in_approval', updated_at=NOW() WHERE id=$1 AND status='in_work' AND deleted_at IS NULL RETURNING id, assignee_id, title`,
                [iss.id]
              );
              if (updated) {
                if (updated.assignee_id) {
                  await createNotification(pool, updated.assignee_id, 'issues', 'Issue Ready for Approval', `${updated.id} — linked CR ${crId} has completed. Please review and close this issue.`, '/issues');
                }
                if (io) io.to('issues').emit('issue:updated', { id: updated.id, status: 'in_approval' });
              }
            } catch (e) { console.error('Issue advance on CR complete:', e.message); }
          }
        }
      }
    }
  } catch (e) { console.error('checkCRAutoComplete:', e.message); }
}

// Background job — called from server.js setInterval
// Needs to iterate all tenant pools; for now skips (tables auto-update via queries)
async function markOverdueCAs() {
  // No-op in multi-tenant mode — overdue status checked per-request via due_date comparison
}
router.markOverdueCAs = markOverdueCAs;

router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { cr_id, status, assignee_id, is_overdue, page = 1, limit = 50 } = req.query;
    const conds = ['ca.deleted_at IS NULL']; const vals = [];
    if (cr_id)      { vals.push(cr_id);      conds.push(`ca.cr_id=$${vals.length}`); }
    if (status)     { vals.push(status);     conds.push(`ca.status=$${vals.length}`); }
    if (assignee_id){ vals.push(assignee_id); conds.push(`ca.assignee_id=$${vals.length}`); }
    if (!status && !assignee_id && !cr_id) {
      vals.push(req.user.id); conds.push(`ca.assignee_id=$${vals.length}`);
      conds.push(`ca.status IN ('draft','in_work','in_approval','approved')`);
    }
    if (is_overdue !== undefined) { vals.push(is_overdue === 'true'); conds.push(`ca.is_overdue=$${vals.length}`); }
    vals.push(parseInt(limit));
    vals.push((parseInt(page)-1)*parseInt(limit));
    const { rows } = await pool.query(
      `SELECT ca.*, cr.title AS cr_title, cr.status AS cr_status FROM change_actions ca LEFT JOIN change_requests cr ON ca.cr_id=cr.id WHERE ${conds.join(' AND ')} ORDER BY ca.due_date ASC NULLS LAST, ca.updated_at DESC LIMIT $${vals.length-1} OFFSET $${vals.length}`,
      vals
    );
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ca] } = await pool.query(
      `SELECT ca.*, cr.title AS cr_title, cr.status AS cr_status FROM change_actions ca LEFT JOIN change_requests cr ON ca.cr_id=cr.id WHERE ca.id=$1 AND ca.deleted_at IS NULL`, [req.params.id]
    );
    if (!ca) return res.status(404).json({ error: 'Not found' });
    res.json(camelizeRow(ca));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { title, description = '', assignee = '', assignee_id = '', verifier = '', verifier_id = '', due_date, fast_track, fast_track_reason = '' } = req.body;
    let { cr_id } = req.body;

    if (!title)    return res.status(400).json({ error: 'title is required' });
    if (!due_date) return res.status(400).json({ error: 'due_date is required' });

    // ── Fast-Track CA: create a proper visible Fast-Track CR ──
    if (fast_track || !cr_id) {
      if (!fast_track_reason || fast_track_reason.trim().length < 5) {
        return res.status(400).json({ error: 'A reason for fast-tracking is required (min 5 characters)' });
      }
      const year = new Date().getFullYear();
      const { rows: [{ cnt: crCnt }] } = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM change_requests WHERE id LIKE $1`, [`CR-${year}-%`]
      );
      const ftCrId = `CR-${year}-${String(crCnt+1).padStart(3,'0')}`;
      const { rows: [ftCr] } = await pool.query(
        `INSERT INTO change_requests
           (id, title, description, priority, status, initiator, initiator_id, approver, approver_id,
            linked_parts, linked_documents, linked_issue_id, fast_track, fast_track_reason)
         VALUES ($1,$2,$3,'Medium','approved',$4,$5,$4,$5,'[]','[]','', TRUE, $6) RETURNING *`,
        [ftCrId, fast_track_reason.trim(), fast_track_reason.trim(), req.user.name, req.user.id, fast_track_reason.trim()]
      );
      cr_id = ftCrId;
      await addAuditEntry(pool, req.user.name, 'change', 'CREATE', ftCrId,
        `Fast-Track CR auto-created: ${fast_track_reason.trim()}`, req.ip||'', null, { status: 'approved', fast_track: true });
      req.io.to('change').emit('cr:created', camelizeRow(ftCr));
    } else {
      // Linked to existing CR — must be approved
      const { rows: [cr] } = await pool.query(`SELECT status FROM change_requests WHERE id=$1 AND deleted_at IS NULL`, [cr_id]);
      if (!cr) return res.status(404).json({ error: `CR ${cr_id} not found` });
      if (cr.status !== 'approved') return res.status(400).json({ error: `Cannot create CA: CR ${cr_id} is '${cr.status}'. CR must be 'approved'.` });
    }

    const { rows: [{ cnt }] } = await pool.query(`SELECT COUNT(*)::int AS cnt FROM change_actions WHERE cr_id=$1`, [cr_id]);
    const id = `CA-${cr_id}-${String(cnt+1).padStart(2,'0')}`;
    const { rows: [ca] } = await pool.query(
      `INSERT INTO change_actions (id,cr_id,title,description,assignee,assignee_id,verifier,verifier_id,due_date,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft') RETURNING *`,
      [id, cr_id, title.trim(), description, assignee, assignee_id, verifier, verifier_id, due_date]
    );
    if (assignee_id) await createNotification(pool, assignee_id, 'change', 'New CA Assigned', `CA ${id}: ${title} — due ${due_date}`, `change`, true);
    await addActivity(pool, 'change', `${req.user.name} created ${fast_track ? 'Fast-Track ' : ''}CA ${id}`, req.user.name, 'change');
    await addAuditEntry(pool, req.user.name, 'change', 'CREATE', id, `CA created for ${cr_id}${fast_track ? ' (Fast-Track)' : ''}`, req.ip||'');
    sync.onChangeActionChanged(ca, req.user.tenantDbName).catch(() => {});
    req.io.to('change').emit('ca:created', camelizeRow(ca));
    res.status(201).json(camelizeRow(ca));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ca] } = await pool.query(`SELECT * FROM change_actions WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!ca) return res.status(404).json({ error: 'Not found' });
    const allowed = ['title','description','assignee','assignee_id','verifier','verifier_id','due_date'];
    const sets = ['updated_at=NOW()']; const vals = [];
    for (const f of allowed) { if (req.body[f] !== undefined) { vals.push(req.body[f]); sets.push(`${f}=$${vals.length}`); } }
    vals.push(req.params.id);
    const { rows: [updated] } = await pool.query(`UPDATE change_actions SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
    if (req.body.assignee_id && req.body.assignee_id !== ca.assignee_id) {
      if (ca.assignee_id) await createNotification(pool, ca.assignee_id, 'change', 'CA Reassigned', `CA ${req.params.id} was reassigned`, `change`, true);
      await createNotification(pool, req.body.assignee_id, 'change', 'CA Assigned', `CA ${req.params.id}: ${updated.title}`, `change`, true);
    }
    sync.onChangeActionChanged(updated, req.user.tenantDbName).catch(() => {});
    req.io.to('change').emit('ca:updated', camelizeRow(updated));
    res.json(camelizeRow(updated));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/transition', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { to, comment = '', completionNotes } = req.body;
    const { rows: [ca] } = await pool.query(`SELECT * FROM change_actions WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!ca) return res.status(404).json({ error: 'Not found' });
    if (!(ALLOWED[ca.status]||[]).includes(to)) return res.status(400).json({ error: `Cannot move CA from '${ca.status}' to '${to}'` });
    if (to === 'in_approval') {
      const notes = completionNotes || ca.completion_notes || '';
      if (notes.trim().length < 10) return res.status(400).json({ error: 'Completion Notes required (min 10 characters)' });
    }
    if (to === 'approved' && ca.status === 'in_approval' && !ca.verifier_id && !ca.verifier) return res.status(400).json({ error: 'A verifier must be assigned before approving' });
    if (to === 'draft' && ca.status === 'in_approval' && comment.trim().length < 10) return res.status(400).json({ error: 'Rejection reason required (min 10 characters)' });
    const sets = ['status=$1','updated_at=NOW()']; const vals = [to];
    if (completionNotes) { vals.push(completionNotes.trim()); sets.push(`completion_notes=$${vals.length}`); }
    vals.push(req.params.id);
    const { rows: [updated] } = await pool.query(`UPDATE change_actions SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
    if (comment.trim()) await pool.query(`INSERT INTO change_management_comments(record_type,record_id,author,author_id,body) VALUES('ca',$1,$2,$3,$4)`, [req.params.id, req.user.name, req.user.id, comment.trim()]);
    await addAuditEntry(pool, req.user.name, 'change', 'TRANSITION', req.params.id, `${ca.status} → ${to}`, req.ip||'');
    if (to === 'completed') await checkCRAutoComplete(pool, ca.cr_id, req.io);
    sync.onChangeActionChanged(updated, req.user.tenantDbName).catch(() => {});
    req.io.to('change').emit('ca:updated', camelizeRow(updated));
    res.json(camelizeRow(updated));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ca] } = await pool.query(`SELECT * FROM change_actions WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!ca) return res.status(404).json({ error: 'Not found' });
    if (ca.status === 'completed') return res.status(403).json({ error: 'Completed CAs cannot be deleted.' });
    await pool.query(`UPDATE change_actions SET deleted_at=NOW() WHERE id=$1`, [req.params.id]);
    sync.onEntityDeleted('plm_change_actions', req.params.id).catch(() => {});
    req.io.to('change').emit('ca:deleted', { id: req.params.id });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id/force', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`UPDATE change_actions SET deleted_at=NOW() WHERE id=$1`, [req.params.id]);
    await addAuditEntry(pool, req.user.name, 'change', 'FORCE_DELETE', req.params.id, `CA force-deleted by admin`, req.ip||'');
    req.io.to('change').emit('ca:deleted', { id: req.params.id });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:id/history', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(`SELECT * FROM audit_logs WHERE object_ref=$1 ORDER BY created_at DESC LIMIT 100`, [req.params.id]);
    res.json(rows.map(r => ({
      id: r.id, userName: r.user_name, action: r.action, detail: r.detail,
      prevStatus: r.previous_value ? (typeof r.previous_value === 'string' ? JSON.parse(r.previous_value) : r.previous_value)?.status : null,
      newStatus:  r.new_value      ? (typeof r.new_value      === 'string' ? JSON.parse(r.new_value)      : r.new_value)?.status      : null,
      createdAt: r.created_at, ipAddress: r.ip_address,
    })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:id/comments', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(`SELECT * FROM change_management_comments WHERE record_type='ca' AND record_id=$1 ORDER BY created_at ASC`, [req.params.id]);
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/comments', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { body } = req.body;
    if (!body || !body.trim()) return res.status(400).json({ error: 'Comment body required' });
    const { rows: [c] } = await pool.query(`INSERT INTO change_management_comments(record_type,record_id,author,author_id,body) VALUES('ca',$1,$2,$3,$4) RETURNING *`, [req.params.id, req.user.name, req.user.id, body.trim()]);
    res.status(201).json(camelizeRow(c));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
