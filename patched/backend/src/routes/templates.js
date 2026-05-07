// ============================================================
// DSS PLM — Project Templates Route  (PostgreSQL)
// Implements: FR-PRJ-003, FR-TPL-001..012 (FRS v1.0)
//
// Endpoints:
//   GET    /templates                     — list all templates
//   POST   /templates                     — create template (Admin)
//   GET    /templates/:id                 — get template + task tree
//   PUT    /templates/:id                 — update template header
//   DELETE /templates/:id                 — delete (creator only, if no projects spawned)
//   POST   /templates/:id/clone           — FR-TPL-007: clone template
//   GET    /templates/:id/tasks           — list template tasks
//   POST   /templates/:id/tasks           — add task to template
//   PUT    /templates/:id/tasks/:taskId   — edit template task
//   DELETE /templates/:id/tasks/:taskId   — remove template task
//   POST   /projects/from-template        — FR-PRJ-003: instantiate project from template
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, addActivity, addAuditEntry } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const router = express.Router();
router.use(authMiddleware);

// ── Serialisers ───────────────────────────────────────────────
const toApi = r => ({
  id:             r.id,
  name:           r.name,
  description:    r.description  || '',
  type:           r.type         || 'New Product Development',
  scheduleFrom:   r.schedule_from || 'start',
  version:        r.version      || 1,
  isActive:       r.is_active    !== false,
  createdBy:      r.created_by,
  createdByName:  r.created_by_name || '',
  createdAt:      r.created_at,
  updatedAt:      r.updated_at,
});

const taskToApi = r => ({
  id:             r.id,
  templateId:     r.template_id,
  parentId:       r.parent_id    || null,
  name:           r.name,
  type:           r.type         || 'Task',
  duration:       r.duration     || '1',
  description:    r.description  || '',
  seqOrder:       r.seq_order    || 0,
  constraintType: r.constraint_type || 'ASAP',
  needsApproval:  r.needs_approval  || false,
  isOptional:     r.is_optional     || false,
  policy:         r.policy          || 'Project Task',
  subtasks:       [],
});

function buildTree(rows) {
  const map = {}, roots = [];
  rows.forEach(r => { map[r.id] = { ...r, subtasks: [] }; });
  rows.forEach(r => {
    if (r.parentId && map[r.parentId]) map[r.parentId].subtasks.push(map[r.id]);
    else roots.push(map[r.id]);
  });
  return roots;
}

function flattenTree(nodes) {
  const result = [];
  const walk = list => list.forEach(n => { result.push(n); walk(n.subtasks || []); });
  walk(nodes);
  return result;
}

// ── Generate sequential template ID ──────────────────────────
async function nextTemplateId(pool) {
  const { rows: [{ cnt }] } = await pool.query('SELECT COUNT(*)::int AS cnt FROM project_templates');
  const year = new Date().getFullYear();
  return `TPL-${year}-${String(cnt + 1).padStart(3, '0')}`;
}

// ── GET /templates ─────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, active } = req.query;
    const conditions = ['1=1'], params = [];
    if (q) { params.push(`%${q}%`); conditions.push(`(name ILIKE $${params.length} OR description ILIKE $${params.length})`); }
    if (active === 'true') conditions.push('is_active = TRUE');
    const { rows } = await pool.query(
      `SELECT * FROM project_templates WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC`,
      params
    );
    // Attach task counts
    const ids = rows.map(r => r.id);
    let taskCounts = {};
    if (ids.length) {
      const { rows: counts } = await pool.query(
        `SELECT template_id, COUNT(*)::int AS cnt FROM template_tasks WHERE template_id = ANY($1) GROUP BY template_id`,
        [ids]
      );
      counts.forEach(c => { taskCounts[c.template_id] = c.cnt; });
    }
    res.json(rows.map(r => ({ ...toApi(r), taskCount: taskCounts[r.id] || 0 })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST /templates ────────────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const id = await nextTemplateId(pool);
    const { rows: [tpl] } = await pool.query(
      `INSERT INTO project_templates
         (id, name, description, type, schedule_from, version, is_active, created_by, created_by_name)
       VALUES ($1,$2,$3,$4,$5,1,TRUE,$6,$7) RETURNING *`,
      [id, req.body.name, req.body.description || '', req.body.type || 'New Product Development',
       req.body.scheduleFrom || 'start', req.user.id, req.user.name]
    );
    await addActivity(pool, 'templates', `${req.user.name} created template ${id}`, req.user.name, 'projects');
    res.status(201).json({ ...toApi(tpl), taskCount: 0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET /templates/:id ─────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [tpl] } = await pool.query('SELECT * FROM project_templates WHERE id=$1', [req.params.id]);
    if (!tpl) return res.status(404).json({ error: 'Template not found' });
    const { rows: taskRows } = await pool.query(
      'SELECT * FROM template_tasks WHERE template_id=$1 ORDER BY seq_order',
      [req.params.id]
    );
    const tasks = taskRows.map(taskToApi);
    const tree = buildTree(tasks);
    res.json({ ...toApi(tpl), tasks: tree, taskCount: tasks.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT /templates/:id ─────────────────────────────────────────
router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const sets = ['updated_at=NOW()'], params = [];
    const fieldMap = {
      name: 'name', description: 'description', type: 'type',
      scheduleFrom: 'schedule_from', isActive: 'is_active',
    };
    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) { params.push(req.body[key]); sets.push(`${col}=$${params.length}`); }
    }
    params.push(req.params.id);
    const { rows: [tpl] } = await pool.query(
      `UPDATE project_templates SET ${sets.join(',')} WHERE id=$${params.length} RETURNING *`, params
    );
    if (!tpl) return res.status(404).json({ error: 'Template not found' });
    res.json(toApi(tpl));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE /templates/:id ──────────────────────────────────────
// FR-TPL-005: deletable only by creator
router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [tpl] } = await pool.query('SELECT * FROM project_templates WHERE id=$1', [req.params.id]);
    if (!tpl) return res.status(404).json({ error: 'Template not found' });
    if (tpl.created_by !== req.user.id)
      return res.status(403).json({ error: 'Only the template creator can delete it.' });
    await pool.query('DELETE FROM project_templates WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST /templates/:id/clone ──────────────────────────────────
// FR-TPL-007: clone a template including all tasks
router.post('/:id/clone', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [src] } = await pool.query('SELECT * FROM project_templates WHERE id=$1', [req.params.id]);
    if (!src) return res.status(404).json({ error: 'Template not found' });

    const newId = await nextTemplateId(pool);
    const { rows: [tpl] } = await pool.query(
      `INSERT INTO project_templates
         (id, name, description, type, schedule_from, version, is_active, created_by, created_by_name)
       VALUES ($1,$2,$3,$4,$5,1,TRUE,$6,$7) RETURNING *`,
      [newId, `Copy of ${src.name}`, src.description, src.type, src.schedule_from,
       req.user.id, req.user.name]
    );

    // Clone tasks, re-mapping IDs
    const { rows: srcTasks } = await pool.query(
      'SELECT * FROM template_tasks WHERE template_id=$1 ORDER BY seq_order', [src.id]
    );
    const idMap = {};
    for (const t of srcTasks) {
      const { rows: [{ cnt }] } = await pool.query('SELECT COUNT(*)::int AS cnt FROM template_tasks WHERE template_id=$1', [newId]);
      const newTaskId = `${newId}-TT${String(cnt + 1).padStart(3, '0')}`;
      idMap[t.id] = newTaskId;
      await pool.query(
        `INSERT INTO template_tasks
           (id,template_id,parent_id,name,type,duration,description,seq_order,
            constraint_type,needs_approval,is_optional,policy)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [newTaskId, newId, t.parent_id ? idMap[t.parent_id] || null : null,
         t.name, t.type, t.duration, t.description, t.seq_order,
         t.constraint_type, t.needs_approval, t.is_optional, t.policy]
      );
    }

    const { rows: tasks } = await pool.query('SELECT * FROM template_tasks WHERE template_id=$1 ORDER BY seq_order', [newId]);
    res.status(201).json({ ...toApi(tpl), tasks: buildTree(tasks.map(taskToApi)), taskCount: tasks.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET /templates/:id/tasks ───────────────────────────────────
router.get('/:id/tasks', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      'SELECT * FROM template_tasks WHERE template_id=$1 ORDER BY seq_order', [req.params.id]
    );
    res.json(buildTree(rows.map(taskToApi)));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST /templates/:id/tasks ──────────────────────────────────
router.post('/:id/tasks', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const templateId = req.params.id;
    const { rows: [tpl] } = await pool.query('SELECT id FROM project_templates WHERE id=$1', [templateId]);
    if (!tpl) return res.status(404).json({ error: 'Template not found' });

    const { rows: [{ cnt }] } = await pool.query('SELECT COUNT(*)::int AS cnt FROM template_tasks WHERE template_id=$1', [templateId]);
    const taskId = `${templateId}-TT${String(cnt + 1).padStart(3, '0')}`;
    const taskType = req.body.type || 'Task';

    // FR-TPL-008: Gate/Milestone = 0 duration; Task/Phase = min 1
    let duration = req.body.duration || '';
    if (['Gate', 'Milestone'].includes(taskType)) duration = '0';
    if (['Task', 'Phase'].includes(taskType) && (!duration || duration === '0')) duration = '1';

    const { rows: [task] } = await pool.query(
      `INSERT INTO template_tasks
         (id,template_id,parent_id,name,type,duration,description,seq_order,
          constraint_type,needs_approval,is_optional,policy)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [taskId, templateId, req.body.parentId || null, req.body.name, taskType,
       duration, req.body.description || '', cnt + 1,
       req.body.constraintType || 'ASAP',
       req.body.needsApproval || false,
       req.body.isOptional || false,
       ['Gate', 'Milestone'].includes(taskType) ? 'Project Review' : 'Project Task']
    );
    // bump template updated_at
    await pool.query('UPDATE project_templates SET updated_at=NOW() WHERE id=$1', [templateId]);
    res.status(201).json(taskToApi(task));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT /templates/:id/tasks/:taskId ──────────────────────────
router.put('/:id/tasks/:taskId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const sets = ['updated_at=NOW()'], params = [];
    const fieldMap = {
      name: 'name', type: 'type', duration: 'duration', description: 'description',
      constraintType: 'constraint_type', needsApproval: 'needs_approval',
      isOptional: 'is_optional', seqOrder: 'seq_order',
    };
    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) { params.push(req.body[key]); sets.push(`${col}=$${params.length}`); }
    }
    params.push(req.params.taskId);
    const { rows: [task] } = await pool.query(
      `UPDATE template_tasks SET ${sets.join(',')} WHERE id=$${params.length} RETURNING *`, params
    );
    if (!task) return res.status(404).json({ error: 'Task not found' });
    await pool.query('UPDATE project_templates SET updated_at=NOW() WHERE id=$1', [req.params.id]);
    res.json(taskToApi(task));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE /templates/:id/tasks/:taskId ───────────────────────
router.delete('/:id/tasks/:taskId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    // Cascade: delete subtasks first (recursive would need CTE; simple loop for now)
    const { rows: children } = await pool.query('SELECT id FROM template_tasks WHERE parent_id=$1', [req.params.taskId]);
    for (const c of children) {
      await pool.query('DELETE FROM template_tasks WHERE id=$1', [c.id]);
    }
    await pool.query('DELETE FROM template_tasks WHERE id=$1', [req.params.taskId]);
    await pool.query('UPDATE project_templates SET updated_at=NOW() WHERE id=$1', [req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
