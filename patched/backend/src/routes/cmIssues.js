// ============================================================
// DSS PLM — CM Issues Route  (DB-per-Tenant)
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, camelizeRow, camelizeRows, addActivity, addAuditEntry, createNotification } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const sync = require('../services/indexSyncService');
const router = express.Router();
router.use(authMiddleware);

const SLA = {
  Critical: { response: 1,  resolve: 2  },
  High:     { response: 5,  resolve: 10 },
  Medium:   { response: 15, resolve: 30 },
  Low:      { response: 60, resolve: 90 },
};
const daysMs  = d => d * 24 * 60 * 60 * 1000;
const addDays = (base, d) => new Date(new Date(base).getTime() + daysMs(d)).toISOString();

function slaStatus(resolveDeadline) {
  if (!resolveDeadline) return 'on_track';
  const rem = new Date(resolveDeadline).getTime() - Date.now();
  if (rem < 0) return 'breached';
  const total = new Date(resolveDeadline).getTime() - (Date.now() - daysMs(30));
  if (total > 0 && rem / total < 0.20) return 'at_risk';
  return 'on_track';
}

// Background job no-op in multi-tenant mode
async function updateIssueSLAStatuses() {}
router.updateIssueSLAStatuses = updateIssueSLAStatuses;

const ALLOWED = {
  draft:       ['todo'],
  todo:        ['in_work', 'draft'],
  in_work:     ['in_approval', 'todo'],
  in_approval: ['completed', 'in_work'],
  completed:   ['todo'],
};

// Analytics — MUST be before /:id
router.get('/analytics/summary', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: bySev }  = await pool.query(`SELECT severity, COUNT(*)::int cnt FROM change_management_issues WHERE deleted_at IS NULL AND status!='completed' GROUP BY severity`);
    const { rows: byMod }  = await pool.query(`SELECT module, COUNT(*)::int cnt FROM change_management_issues WHERE deleted_at IS NULL AND status!='completed' GROUP BY module`);
    const { rows: byStat } = await pool.query(`SELECT status, COUNT(*)::int cnt FROM change_management_issues WHERE deleted_at IS NULL GROUP BY status`);
    const { rows: sla }    = await pool.query(`SELECT COUNT(*)::int total, SUM(CASE WHEN sla_status='breached' THEN 1 ELSE 0 END)::int breached FROM change_management_issues WHERE deleted_at IS NULL AND status!='completed'`);
    const { rows: monthly }= await pool.query(`SELECT TO_CHAR(created_at,'YYYY-MM') AS "month", COUNT(*)::int AS "count" FROM change_management_issues WHERE deleted_at IS NULL AND created_at >= NOW()-INTERVAL '6 months' GROUP BY 1 ORDER BY 1`);
    const bySeverity = { Critical:0, High:0, Medium:0, Low:0 };
    bySev.forEach(r => { bySeverity[r.severity] = r.cnt; });
    const byModule = {}; byMod.forEach(r => { byModule[r.module] = r.cnt; });
    const byStatus = {}; byStat.forEach(r => { byStatus[r.status] = r.cnt; });
    const total = sla[0].total || 0; const breached = sla[0].breached || 0;
    res.json({ bySeverity, byModule, byStatus, slaComplianceRate: total > 0 ? Math.round(((total-breached)/total)*100) : 100, monthlyVolume: monthly });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { status, severity, module: mod, sla_status, q, page = 1, limit = 100 } = req.query;
    const conds = ['deleted_at IS NULL']; const vals = [];
    if (status)     { vals.push(status);     conds.push(`status=$${vals.length}`); }
    if (severity)   { vals.push(severity);   conds.push(`severity=$${vals.length}`); }
    if (mod)        { vals.push(mod);        conds.push(`module=$${vals.length}`); }
    if (sla_status) { vals.push(sla_status); conds.push(`sla_status=$${vals.length}`); }
    if (q)          { vals.push(`%${q}%`);   conds.push(`(title ILIKE $${vals.length} OR id ILIKE $${vals.length})`); }
    vals.push(parseInt(limit));
    vals.push((parseInt(page)-1)*parseInt(limit));
    const { rows } = await pool.query(`SELECT * FROM change_management_issues WHERE ${conds.join(' AND ')} ORDER BY updated_at DESC LIMIT $${vals.length-1} OFFSET $${vals.length}`, vals);
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [issue] } = await pool.query(`SELECT * FROM change_management_issues WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!issue) return res.status(404).json({ error: 'Not found' });
    let linkedCr = null;
    if (issue.linked_cr_id) {
      const { rows: [cr] } = await pool.query(`SELECT id,title,status FROM change_requests WHERE id=$1`, [issue.linked_cr_id]);
      linkedCr = cr ? camelizeRow(cr) : null;
    }
    const { rows: [{ cnt }] } = await pool.query(`SELECT COUNT(*)::int cnt FROM change_management_comments WHERE record_type='issue' AND record_id=$1`, [req.params.id]);
    res.json({ ...camelizeRow(issue), linkedCr, commentCount: cnt });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { title, description = '', severity = 'Medium', module: mod = 'general', assignee = '', assignee_id = '' } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ error: 'Title is required' });
    const { rows: [{ cnt }] } = await pool.query(`SELECT COUNT(*)::int cnt FROM change_management_issues`);
    const id = `ISS-${String(cnt+1).padStart(3,'0')}`;
    const sla = SLA[severity] || SLA.Medium;
    const now = new Date().toISOString();
    const { rows: [issue] } = await pool.query(
      `INSERT INTO change_management_issues (id,title,description,severity,status,assignee,assignee_id,module,sla_response_due,sla_resolve_due,sla_status) VALUES ($1,$2,$3,$4,'draft',$5,$6,$7,$8,$9,'on_track') RETURNING *`,
      [id, title.trim(), description, severity, assignee, assignee_id, mod, addDays(now, sla.response), addDays(now, sla.resolve)]
    );
    if (assignee_id) await createNotification(pool, assignee_id, 'issues', 'Issue Assigned', `${id}: ${title} (${severity})`, `issues`, true);
    await addActivity(pool, 'issues', `${req.user.name} raised ${id}: ${title}`, req.user.name, 'issues');
    await addAuditEntry(pool, req.user.name, 'issues', 'CREATE', id, `Issue created: ${title}`, req.ip||'');
    sync.onCMIssueChanged(issue, req.user.tenantDbName).catch(() => {});
    req.io.to('issues').emit('issue:created', camelizeRow(issue));
    res.status(201).json(camelizeRow(issue));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query(`SELECT * FROM change_management_issues WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    const allowed = ['title','description','severity','assignee','assignee_id','reviewer','reviewer_id','module','linked_cr_id','linked_part_id','linked_doc_id'];
    const sets = ['updated_at=NOW()']; const vals = [];
    for (const f of allowed) { if (req.body[f] !== undefined) { vals.push(req.body[f]); sets.push(`${f}=$${vals.length}`); } }
    if (req.body.severity && req.body.severity !== existing.severity) {
      const sla = SLA[req.body.severity] || SLA.Medium;
      vals.push(addDays(existing.created_at, sla.response)); sets.push(`sla_response_due=$${vals.length}`);
      vals.push(addDays(existing.created_at, sla.resolve));  sets.push(`sla_resolve_due=$${vals.length}`);
    }
    vals.push(req.params.id);
    const { rows: [updated] } = await pool.query(`UPDATE change_management_issues SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
    sync.onCMIssueChanged(updated, req.user.tenantDbName).catch(() => {});
    req.io.to('issues').emit('issue:updated', camelizeRow(updated));
    res.json(camelizeRow(updated));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/transition', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { to, comment = '', resolutionSummary, reopenReason } = req.body;
    const { rows: [issue] } = await pool.query(`SELECT * FROM change_management_issues WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!issue) return res.status(404).json({ error: 'Not found' });
    if (!(ALLOWED[issue.status]||[]).includes(to)) return res.status(400).json({ error: `Cannot move Issue from '${issue.status}' to '${to}'` });
    if (to === 'completed') {
      const summary = resolutionSummary || issue.resolution_summary || '';
      if (summary.trim().length < 10) return res.status(400).json({ error: 'Resolution Summary required (min 10 characters)' });
    }
    if (to === 'in_work' && issue.status === 'in_approval' && comment.trim().length < 10) return res.status(400).json({ error: 'Reason required to demote from In Approval (min 10 characters)' });
    if (to === 'todo' && issue.status === 'completed') {
      if (!reopenReason || reopenReason.trim().length < 5) return res.status(400).json({ error: 'Re-open reason required' });
    }
    const sets = ['status=$1','updated_at=NOW()']; const vals = [to];
    if (to === 'completed') { vals.push((resolutionSummary||issue.resolution_summary).trim()); sets.push(`resolution_summary=$${vals.length}`); sets.push('completed_at=NOW()'); }
    if (to === 'todo' && issue.status === 'completed') { vals.push(reopenReason.trim()); sets.push(`reopen_reason=$${vals.length}`); sets.push('completed_at=NULL'); }
    vals.push(slaStatus(issue.sla_resolve_due)); sets.push(`sla_status=$${vals.length}`);
    vals.push(req.params.id);
    const { rows: [updated] } = await pool.query(`UPDATE change_management_issues SET ${sets.join(',')} WHERE id=$${vals.length} RETURNING *`, vals);
    if (comment.trim()) await pool.query(`INSERT INTO change_management_comments(record_type,record_id,author,author_id,body) VALUES('issue',$1,$2,$3,$4)`, [req.params.id, req.user.name, req.user.id, comment.trim()]);
    await addAuditEntry(pool, req.user.name, 'issues', 'TRANSITION', req.params.id, `${issue.status} → ${to}`, req.ip||'');
    sync.onCMIssueChanged(updated, req.user.tenantDbName).catch(() => {});
    req.io.to('issues').emit('issue:updated', camelizeRow(updated));
    res.json(camelizeRow(updated));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/promote-to-cr', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [issue] } = await pool.query(`SELECT * FROM change_management_issues WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!issue) return res.status(404).json({ error: 'Not found' });
    const year = new Date().getFullYear();
    const { rows: [{ cnt }] } = await pool.query(`SELECT COUNT(*)::int cnt FROM change_requests WHERE id LIKE $1`, [`CR-${year}-%`]);
    const crId = `CR-${year}-${String(cnt+1).padStart(3,'0')}`;
    const { rows: [cr] } = await pool.query(
      `INSERT INTO change_requests (id,title,description,priority,status,initiator,initiator_id,linked_issue_id,linked_parts,linked_documents) VALUES ($1,$2,$3,'Medium','draft',$4,$5,$6,'[]','[]') RETURNING *`,
      [crId, issue.title, issue.description, req.user.name, req.user.id, issue.id]
    );
    await pool.query(`UPDATE change_management_issues SET linked_cr_id=$1,updated_at=NOW() WHERE id=$2`, [crId, issue.id]);
    const { rows: [updIssue] } = await pool.query(`SELECT * FROM change_management_issues WHERE id=$1`, [issue.id]);
    req.io.to('change').emit('cr:created', camelizeRow(cr));
    req.io.to('issues').emit('issue:updated', camelizeRow(updIssue));
    sync.onCRChanged(cr, req.user.tenantDbName).catch(() => {});
    sync.onCMIssueChanged(updIssue, req.user.tenantDbName).catch(() => {});
    res.status(201).json({ cr: camelizeRow(cr), issue: camelizeRow(updIssue) });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [issue] } = await pool.query(`SELECT * FROM change_management_issues WHERE id=$1 AND deleted_at IS NULL`, [req.params.id]);
    if (!issue) return res.status(404).json({ error: 'Not found' });
    if (issue.status === 'completed') return res.status(403).json({ error: 'Completed issues cannot be deleted.' });
    await pool.query(`UPDATE change_management_issues SET deleted_at=NOW() WHERE id=$1`, [req.params.id]);
    sync.onEntityDeleted('plm_issues', req.params.id).catch(() => {});
    req.io.to('issues').emit('issue:deleted', { id: req.params.id });
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:id/force', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`UPDATE change_management_issues SET deleted_at=NOW() WHERE id=$1`, [req.params.id]);
    await addAuditEntry(pool, req.user.name, 'issues', 'FORCE_DELETE', req.params.id, `Issue force-deleted by admin`, req.ip||'');
    req.io.to('issues').emit('issue:deleted', { id: req.params.id });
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
    const { rows } = await pool.query(`SELECT * FROM change_management_comments WHERE record_type='issue' AND record_id=$1 ORDER BY created_at ASC`, [req.params.id]);
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:id/comments', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { body } = req.body;
    if (!body || !body.trim()) return res.status(400).json({ error: 'Comment body required' });
    const { rows: [c] } = await pool.query(`INSERT INTO change_management_comments(record_type,record_id,author,author_id,body) VALUES('issue',$1,$2,$3,$4) RETURNING *`, [req.params.id, req.user.name, req.user.id, body.trim()]);
    // @mention notifications
    const mentions = (body.match(/@(\w+)/g) || []);
    if (mentions.length) {
      const { rows: users } = await pool.query(`SELECT id,name FROM users WHERE status='active'`);
      for (const m of mentions) {
        const n = m.slice(1).toLowerCase();
        const u = users.find(x => x.name.toLowerCase().replace(/\s+/g,'').includes(n));
        if (u) await createNotification(pool, u.id, 'issues', 'Mentioned in Comment', `${req.user.name} mentioned you on ${req.params.id}`, '/issues');
      }
    }
    req.io.to('issues').emit('issue:comment', camelizeRow(c));
    res.status(201).json(camelizeRow(c));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
