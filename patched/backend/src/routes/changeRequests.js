// ============================================================
// DSS PLM — Change Requests Route  (DB-per-Tenant)
//
// Changes:
//  - isAdminUser() helper for user-scoped visibility.
//  - GET /: non-admins only see CRs they initiated, approve, or are assigned to.
//  - POST /: notifies approver when CR created.
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, camelizeRow, camelizeRows, addActivity, addAuditEntry, createNotification } = require('../utils/db');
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

const ALLOWED = {
  draft:       ['in_work'],
  in_work:     ['in_approval', 'draft'],
  in_approval: ['approved', 'draft'],
  approved:    [],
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
      }
    }
  } catch (e) { console.error('checkCRAutoComplete:', e.message); }
}
router.checkCRAutoComplete = checkCRAutoComplete;

router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { status, priority, q, page = 1, limit = 25 } = req.query;
    const conds = ['deleted_at IS NULL']; const vals = [];
    if (status)   { vals.push(status);   conds.push(`status=$${vals.length}`); }
    if (priority) { vals.push(priority); conds.push(`priority=$${vals.length}`); }
    if (q)        { vals.push(`%${q}%`); conds.push(`(title ILIKE $${vals.length} OR id ILIKE $${vals.length})`); }

    // User-scoped visibility: non-admins only see CRs they initiated, approve, or are assigned to
    if (!isAdminUser(req.user)) {
      vals.push(req.user.id);
      const p = vals.length;
      conds.push(`(initiator_id=$${p} OR approver_id=$${p} OR assigned_users @> jsonb_build_array($${p}::text))`);
    }

    vals.push(parseInt(limit));
    vals.push((parseInt(page)-1)*parseInt(limit));
    const { rows } = await pool.query(`SELECT * FROM change_requests WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC LIMIT $${vals.length-1} OFFSET $${vals.length}`, vals);
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [cr] } = await pool.query(`SELECT * FROM change_requests WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!cr) return res.status(404).json({ error: 'Not found' });
    const { rows: cas } = await pool.query(`SELECT id,title,assignee,status,due_date,is_overdue FROM change_actions WHERE cr_id=$1 AND deleted_at IS NULL ORDER BY created_at ASC`, [req.params.id]);
    let linkedIssue = null;
    if (cr.linked_issue_id) {
      const { rows: [iss] } = await pool.query(`SELECT id,title,status FROM change_management_issues WHERE id=$1`, [cr.linked_issue_id]);
      linkedIssue = iss ? camelizeRow(iss) : null;
    }
    res.json({ ...camelizeRow(cr), changeActions: camelizeRows(cas), linkedIssue });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { title, description = '', priority = 'Medium', approver = '', approver_id = '' } = req.body;
    if (!title || !title.trim())           return res.status(400).json({ error: 'Title is required' });
    if (!description || !description.trim()) return res.status(400).json({ error: 'Description is required' });
    if (!approver_id)                      return res.status(400).json({ error: 'Approver is required' });
    const year = new Date().getFullYear();
    const { rows: [{ cnt }] } = await pool.query(`SELECT COUNT(*)::int AS cnt FROM change_requests WHERE id LIKE $1`, [`CR-${year}-%`]);
    const id = `CR-${year}-${String(cnt+1).padStart(3,'0')}`;
    const { rows: [cr] } = await pool.query(
      `INSERT INTO change_requests (id,title,description,priority,status,initiator,initiator_id,approver,approver_id,linked_parts,linked_documents,linked_issue_id) VALUES ($1,$2,$3,$4,'draft',$5,$6,$7,$8,'[]','[]','') RETURNING *`,
      [id, title.trim(), description, priority, req.user.name, req.user.id, approver, approver_id]
    );
    // Notify approver when assigned
    if (approver_id) {
      await createNotification(
        pool, approver_id, 'assignment',
        `CR assigned for approval: ${title}`,
        `You are the approver for change request ${id}: ${title}`,
        `change/${id}`
      );
    }

    await addActivity(pool, 'change', `${req.user.name} created CR ${id}`, req.user.name, 'change');
    await addAuditEntry(pool, req.user.name, 'change', 'CREATE', id, `CR created: ${title}`, req.ip||'', null, { status: 'draft' });
    sync.onCRChanged(cr, req.user.tenantDbName).catch(() => {});
    req.io.to('change').emit('cr:created', camelizeRow(cr));
    res.status(201).json(camelizeRow(cr));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(`SELECT * FROM change_requests WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const allowed = ['title','description','priority','approver','approver_id','linked_issue_id'];
    const sets = ['updated_at=NOW()']; const vals = [];
    for (const f of allowed) { if (req.body[f] !== undefined) { vals.push(req.body[f]); sets.push(`${f}=$${vals.length}`); } }
    if (req.body.linked_parts !== undefined)     { vals.push(JSON.stringify(req.body.linked_parts));     sets.push(`linked_parts=$${vals.length}`); }
    if (req.body.linked_documents !== undefined) { vals.push(JSON.stringify(req.body.linked_documents)); sets.push(`linked_documents=$${vals.length}`); }
    if (req.body.linked_issues !== undefined)    { vals.push(JSON.stringify(req.body.linked_issues));    sets.push(`linked_issues=$${vals.length}`); }
    if (req.body.linked_cad !== undefined)       { vals.push(JSON.stringify(req.body.linked_cad));       sets.push(`linked_cad=$${vals.length}`); }
    vals.push(req.params.id);
    const { rows: [cr] } = await pool.query(`UPDATE change_requests SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
    sync.onCRChanged(cr, req.user.tenantDbName).catch(() => {});
    req.io.to('change').emit('cr:updated', camelizeRow(cr));
    res.json(camelizeRow(cr));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/transition', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { to, comment = '' } = req.body;
    const { rows: [cr] } = await pool.query(`SELECT * FROM change_requests WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!cr) return res.status(404).json({ error: 'Not found' });
    if (!(ALLOWED[cr.status]||[]).includes(to)) return res.status(400).json({ error: `Cannot move from '${cr.status}' to '${to}'` });
    const isRejection = (to === 'draft' && cr.status === 'in_approval');
    if (isRejection && comment.trim().length < 10) return res.status(400).json({ error: 'Rejection requires a reason of at least 10 characters' });
    if (to === 'completed') return res.status(400).json({ error: 'A CR completes automatically when all Change Actions reach Completed.' });
    const sets = ['status=$1','updated_at=NOW()']; const vals = [to];
    if (isRejection) sets.push('revision=revision+1');
    vals.push(req.params.id);
    const { rows: [updated] } = await pool.query(`UPDATE change_requests SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
    if (comment.trim()) await pool.query(`INSERT INTO change_management_comments(record_type,record_id,author,author_id,body) VALUES('cr',$1,$2,$3,$4)`, [req.params.id, req.user.name, req.user.id, comment.trim()]);
    if (to === 'in_approval' && updated.approver_id)  await createNotification(pool, updated.approver_id,  'change', 'CR Awaiting Your Approval', `${req.params.id}: ${updated.title}`, `change`, true);
    if (to === 'approved'    && updated.initiator_id) await createNotification(pool, updated.initiator_id, 'change', 'CR Approved', `${req.params.id} approved`, `change`, false);
    if (isRejection          && updated.initiator_id) await createNotification(pool, updated.initiator_id, 'change', 'CR Rejected', `${req.params.id} rejected: ${comment}`, `change`, false);
    // AUTO: CR approved → move linked Issue from draft/todo → in_work
    if (to === 'approved' && updated.linked_issue_id) {
      const { rows: [linkedIssue] } = await pool.query(
        `UPDATE change_management_issues SET status='in_work', updated_at=NOW() WHERE id=$1 AND status IN ('draft','todo') AND deleted_at IS NULL RETURNING *`,
        [updated.linked_issue_id]
      );
      if (linkedIssue) {
        await addAuditEntry(pool, 'system', 'issues', 'TRANSITION', linkedIssue.id, `Auto: draft/todo → in_work (CR ${req.params.id} approved)`, '');
        if (linkedIssue.assignee_id) await createNotification(pool, linkedIssue.assignee_id, 'issues', 'Issue Now In Work', `${linkedIssue.id} moved to In Work — linked CR ${req.params.id} was approved`, '/issues');
        req.io.to('issues').emit('issue:updated', camelizeRow(linkedIssue));
      }
    }
    await addAuditEntry(pool, req.user.name, 'change', 'TRANSITION', req.params.id, `${cr.status} → ${to}`, req.ip||'', { status: cr.status }, { status: to });
    sync.onCRChanged(updated, req.user.tenantDbName).catch(() => {});
    req.io.to('change').emit('cr:updated', camelizeRow(updated));
    req.io.to('change').emit('cr:moved',   camelizeRow(updated));
    res.json(camelizeRow(updated));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [cr] } = await pool.query(`SELECT * FROM change_requests WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!cr) return res.status(404).json({ error: 'Not found' });
    if (cr.status === 'completed') return res.status(403).json({ error: 'Completed CRs cannot be deleted.' });
    await pool.query(`UPDATE change_requests SET deleted_at=NOW() WHERE id=$1`, [req.params.id]);
    await pool.query(`UPDATE change_actions SET deleted_at=NOW() WHERE cr_id=$1 AND deleted_at IS NULL`, [req.params.id]);
    sync.onEntityDeleted('plm_ecr', req.params.id).catch(() => {});
    req.io.to('change').emit('cr:deleted', { id: req.params.id });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id/force', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`UPDATE change_requests SET deleted_at=NOW() WHERE id=$1`, [req.params.id]);
    await pool.query(`UPDATE change_actions SET deleted_at=NOW() WHERE cr_id=$1`, [req.params.id]);
    await addAuditEntry(pool, req.user.name, 'change', 'FORCE_DELETE', req.params.id, `CR force-deleted by admin`, req.ip||'');
    req.io.to('change').emit('cr:deleted', { id: req.params.id });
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
    const { rows } = await pool.query(`SELECT * FROM change_management_comments WHERE record_type='cr' AND record_id=$1 ORDER BY created_at ASC`, [req.params.id]);
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/comments', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { body } = req.body;
    if (!body || !body.trim()) return res.status(400).json({ error: 'Comment body required' });
    const { rows: [c] } = await pool.query(`INSERT INTO change_management_comments(record_type,record_id,author,author_id,body) VALUES('cr',$1,$2,$3,$4) RETURNING *`, [req.params.id, req.user.name, req.user.id, body.trim()]);
    res.status(201).json(camelizeRow(c));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
