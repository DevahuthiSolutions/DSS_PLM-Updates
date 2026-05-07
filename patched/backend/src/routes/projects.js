// ============================================================
// DSS PLM — Projects Route  (PostgreSQL)  v4
// Implements: FR-PRJ, FR-TSK, FR-SCH, FR-MBR, FR-DSH (FRS v1.0)
//
// Changes:
//  - isAdminUser() helper for user-scoped visibility.
//  - GET /: non-admins only see projects they are PM or assigned to.
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, addActivity, addAuditEntry } = require('../utils/db');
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

// ── Safe auto-increment ID generator (avoids duplicate key on deletion gaps) ──
async function nextProjectId(pool) {
  const year = new Date().getFullYear();
  const prefix = `PRJ-${year}-`;
  const { rows: [{ maxnum }] } = await pool.query(
    `SELECT COALESCE(MAX(CAST(SUBSTRING(id FROM $1) AS INTEGER)), 0) AS maxnum
     FROM projects WHERE id LIKE $2`,
    [String(prefix.length + 1), `${prefix}%`]
  );
  let next = maxnum + 1;
  while (true) {
    const candidate = `${prefix}${String(next).padStart(3, '0')}`;
    const { rows } = await pool.query('SELECT 1 FROM projects WHERE id=$1', [candidate]);
    if (!rows.length) return candidate;
    next++;
  }
}


const PROJECT_STATES = ['Draft','To Do','In Work','In Approval','Completed','Cancelled'];
const TASK_STATES    = ['Draft','To Do','In Work','In Approval','Completed'];

// ── Serialisers ───────────────────────────────────────────────
const toApi = r => ({
  id: r.id, name: r.name, code: r.code, type: r.type,
  title: r.title || '',
  pm: r.pm, pmId: r.pm_id,
  start: r.start_date, end: r.end_date,
  actualStart: r.actual_start || null,
  actualEnd:   r.actual_end   || null,
  progress: r.progress, status: r.status,
  desc: r.description,
  budget: r.budget, spent: r.spent,
  team: r.team, phase: r.phase, milestones: r.milestones,
  lifecycleState: r.lifecycle_state || 'Draft',
  scheduleFrom:   r.schedule_from   || 'start',
  baseCurrency:   r.base_currency   || 'USD',
  createdAt: r.created_at, updatedAt: r.updated_at,
});

const taskToApi = r => ({
  id:             r.id,
  projectId:      r.project_id,
  parentId:       r.parent_id    || null,
  name:           r.name,
  type:           r.type         || 'Task',
  state:          r.state        || 'Draft',
  assignee:       r.assignee     || '',
  progress:       r.progress     || 0,
  duration:       r.duration     || '',
  startDate:      r.start_date   || null,
  endDate:        r.end_date     || null,
  actualStart:    r.actual_start || null,
  actualEnd:      r.actual_end   || null,
  description:    r.description  || '',
  seqOrder:       r.seq_order    || 0,
  constraintType: r.constraint_type || 'ASAP',
  constraintDate: r.constraint_date || null,
  needsApproval:  r.needs_approval  || false,
  isOptional:     r.is_optional     || false,
  ownerId:        r.owner_id        || null,
  policy:         r.policy          || 'Project Task',
  subtasks:       [],
  assignees:      [],
  createdAt:      r.created_at,
  updatedAt:      r.updated_at,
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

function deriveTaskState(task, children) {
  const progress = task.progress || 0;
  const needsApproval = task.needsApproval || task.needs_approval;
  if (children && children.length > 0) {
    // Spec: Summary task state derived from children — non-editable
    if (children.every(c => c.state === 'Completed'))                                          return 'Completed';
    if (children.every(c => ['In Approval','Completed'].includes(c.state)))                    return 'In Approval';
    if (children.some(c => ['In Work','In Approval','Completed'].includes(c.state)))           return 'In Work';
    if (children.some(c => c.state === 'To Do'))                                               return 'To Do';
    return 'Draft';
  }
  // Spec: 100% with needsApproval → In Approval (requires review before Completed)
  if (progress >= 100) return needsApproval ? 'In Approval' : 'Completed';
  // Spec: progress > 0 means In Work
  if (progress > 0 && ['Draft','To Do'].includes(task.state || 'Draft')) return 'In Work';
  return task.state || 'Draft';
}

// ── FR-PRJ-017: Working-day calendar helpers ──────────────────
function isWeekend(date) {
  const d = new Date(date);
  return d.getDay() === 0 || d.getDay() === 6; // Sun=0, Sat=6
}

// Add N working days to a date, skipping Sat/Sun
function addWorkingDays(startDate, days) {
  const d = new Date(startDate);
  let added = 0;
  const step = days >= 0 ? 1 : -1;
  const target = Math.abs(days);
  while (added < target) {
    d.setDate(d.getDate() + step);
    if (!isWeekend(d)) added++;
  }
  return d;
}

// Count working days between two dates (inclusive of start, exclusive of end)
function countWorkingDays(startDate, endDate) {
  const s = new Date(startDate);
  const e = new Date(endDate);
  let count = 0;
  const cur = new Date(s);
  while (cur < e) {
    if (!isWeekend(cur)) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

// Next working day on or after a date
function nextWorkingDay(date) {
  const d = new Date(date);
  while (isWeekend(d)) d.setDate(d.getDate() + 1);
  return d;
}

function toDateStr(d) { return d instanceof Date ? d.toISOString().split('T')[0] : d; }

// ── Projects CRUD ──────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, status, type } = req.query;
    const conditions = ['1=1'], params = [];
    if (q)      { params.push(`%${q}%`); conditions.push(`(name ILIKE $${params.length} OR code ILIKE $${params.length})`); }
    if (status && status !== 'all') { params.push(status); conditions.push(`status = $${params.length}`); }
    if (type   && type   !== 'all') { params.push(type);   conditions.push(`type = $${params.length}`); }

    // User-scoped visibility: non-admins only see projects they are PM or assigned to
    if (!isAdminUser(req.user)) {
      params.push(req.user.id);
      const p = params.length;
      conditions.push(`(pm_id = $${p} OR assigned_users @> jsonb_build_array($${p}::text))`);
    }

    const { rows } = await pool.query(`SELECT * FROM projects WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC`, params);
    res.json(rows.map(toApi));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [p] } = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (!p) return res.status(404).json({ error: 'Project not found' });
    res.json(toApi(p));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── FR-PRJ-003: Create project from template ─────────────────
// POST /projects/from-template
router.post('/from-template', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { templateId, name, code, title, start, end, budget, desc, phase,
            scheduleFrom, baseCurrency, type } = req.body;

    if (!templateId) return res.status(400).json({ error: 'templateId is required' });
    if (!name)       return res.status(400).json({ error: 'name is required' });
    if (!code)       return res.status(400).json({ error: 'code is required' });

    // Load template + tasks
    const { rows: [tpl] } = await pool.query('SELECT * FROM project_templates WHERE id=$1', [templateId]);
    if (!tpl) return res.status(404).json({ error: 'Template not found' });

    const { rows: tplTasks } = await pool.query(
      'SELECT * FROM template_tasks WHERE template_id=$1 ORDER BY seq_order', [templateId]
    );

    // Create the project
    const projId = await nextProjectId(pool);

    const { rows: [project] } = await pool.query(
      `INSERT INTO projects
         (id,name,code,title,type,pm,pm_id,start_date,end_date,progress,status,
          description,budget,spent,team,phase,milestones,lifecycle_state,schedule_from,base_currency)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,'on-track',$10,$11,0,$12,$13,'[]','Draft',$14,$15)
       RETURNING *`,
      [projId, name, code,
       title || '',
       type || tpl.type || 'New Product Development',
       req.user.name, req.user.id,
       start || null, end || null,
       desc || '',
       parseFloat(budget) || 0,
       JSON.stringify([req.user.id]),
       phase || 'Planning',
       scheduleFrom || tpl.schedule_from || 'start',
       baseCurrency || 'USD']
    );

    // Add creator as project member
    await pool.query(
      `INSERT INTO project_members (project_id,user_id,user_name,access_level,role)
       VALUES ($1,$2,$3,'Leader','Project Manager') ON CONFLICT DO NOTHING`,
      [projId, req.user.id, req.user.name]
    );

    // ── Copy task tree from template ──────────────────────────
    // FR-TPL-003: snapshot — template changes won't affect this project
    // We do a two-pass: first create all tasks, then fix parent_id references
    const idMap = {};   // templateTaskId → projectTaskId

    // Sort so parents always come before children (seq_order ascending, parent_id nulls first)
    const sorted = [...tplTasks].sort((a, b) => {
      if (!a.parent_id && b.parent_id) return -1;
      if (a.parent_id && !b.parent_id) return 1;
      return (a.seq_order || 0) - (b.seq_order || 0);
    });

    for (const tt of sorted) {
      const { rows: [{ cnt: tc }] } = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM project_tasks WHERE project_id=$1', [projId]
      );
      const taskId   = `${projId}-T${String(tc + 1).padStart(3, '0')}-${Date.now()}`;
      const taskType = tt.type || 'Task';
      let   duration = tt.duration || '';
      if (['Gate', 'Milestone'].includes(taskType)) duration = '0';
      if (['Task', 'Phase'].includes(taskType) && (!duration || duration === '0')) duration = '1';

      // FR-TPL-008: tasks have no dates initially; derive start from project start + seq
      // Simple: leave start/end null; PM sets dates after creation
      await pool.query(
        `INSERT INTO project_tasks
           (id,project_id,parent_id,name,type,state,assignee,progress,duration,
            start_date,end_date,description,seq_order,constraint_type,
            needs_approval,is_optional,owner_id,policy)
         VALUES ($1,$2,$3,$4,$5,'Draft','',$6::integer,$7,NULL,NULL,$8,$9,$10,$11,$12,$13,$14)`,
        [taskId, projId,
         tt.parent_id ? (idMap[tt.parent_id] || null) : null,
         tt.name, taskType, 0, duration,
         tt.description || '', tc + 1,
         tt.constraint_type || 'ASAP',
         tt.needs_approval || false,
         tt.is_optional    || false,
         req.user.id,
         ['Gate', 'Milestone'].includes(taskType) ? 'Project Review' : 'Project Task']
      );
      idMap[tt.id] = taskId;
    }

    await addActivity(pool, 'projects',
      `${req.user.name} created project ${projId} from template ${tpl.name}`,
      req.user.name, 'projects');
    await addAuditEntry(pool, req.user.name, 'Projects', 'CreateFromTemplate', projId,
      `Created from template ${templateId} (${tpl.name})`, req.ip);

    sync.onProjectChanged(project, req.user.tenantDbName).catch(() => {});
    req.io.emit('project:created', toApi(project));
    res.status(201).json({ ...toApi(project), templateId, templateName: tpl.name, tasksCreated: sorted.length });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// FR-PRJ-001..008
router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);

    // FR-PRJ-001: All fields mandatory on project creation
    const missing = [];
    if (!req.body.name?.trim())                                    missing.push('name');
    if (!req.body.code?.trim())                                    missing.push('code');
    if (!req.body.type)                                            missing.push('type');
    if (!req.body.phase)                                           missing.push('phase');
    if (!req.body.scheduleFrom)                                    missing.push('scheduleFrom');
    if (!req.body.baseCurrency)                                    missing.push('baseCurrency');
    // budget is optional — no validation needed
    if (!(req.body.start || req.body.startDate))                   missing.push('start (startDate)');
    if (!(req.body.end   || req.body.endDate))                     missing.push('end (endDate)');
    const descVal = (req.body.desc || req.body.description || '').trim();
    if (!descVal)                                                  missing.push('description');
    if (missing.length)
      return res.status(400).json({ error: `Missing required fields: ${missing.join(', ')}` });

    // Date validations
    const todayMs = new Date(); todayMs.setHours(0,0,0,0);
    const startD = new Date(req.body.start || req.body.startDate);
    const endD   = new Date(req.body.end   || req.body.endDate);
    if (startD < todayMs) return res.status(400).json({ error: 'Start Date cannot be in the past' });
    if (endD   < todayMs) return res.status(400).json({ error: 'End Date cannot be in the past' });
    if (endD   < startD)  return res.status(400).json({ error: 'End Date must be on or after Start Date' });

    // FR-PRJ-002: Auto-generate ID (PRJ-YYYY-NNN)
    const id = await nextProjectId(pool);
    const { rows: [project] } = await pool.query(
      `INSERT INTO projects
        (id,name,code,title,type,pm,pm_id,start_date,end_date,progress,status,
         description,budget,spent,team,phase,milestones,lifecycle_state,schedule_from,base_currency)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0,'on-track',$10,$11,0,$12,$13,'[]','Draft',$14,$15)
       RETURNING *`,
      [id, req.body.name.trim(), req.body.code.trim(), (req.body.title||'').trim(), req.body.type,
       req.user.name, req.user.id,
       req.body.start||req.body.startDate, req.body.end||req.body.endDate,
       descVal, parseFloat(req.body.budget)||0,
       JSON.stringify([req.user.id]), req.body.phase,
       req.body.scheduleFrom, req.body.baseCurrency]
    );
    await pool.query(
      `INSERT INTO project_members (project_id,user_id,user_name,access_level,role)
       VALUES ($1,$2,$3,'Leader','Project Manager') ON CONFLICT DO NOTHING`,
      [id, req.user.id, req.user.name]
    );
    await addActivity(pool, 'projects', `${req.user.name} created project ${id}`, req.user.name, 'projects');
    sync.onProjectChanged(project, req.user.tenantDbName).catch(() => {});
    req.io.emit('project:created', toApi(project));
    res.status(201).json(toApi(project));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [existing] } = await pool.query('SELECT * FROM projects WHERE id=$1', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const lifecycleState = existing.lifecycle_state || 'Draft';
    const hasInWorkTask = async () => {
      const { rows } = await pool.query(
        `SELECT 1 FROM project_tasks WHERE project_id=$1 AND state IN ('In Work','In Approval','Completed') LIMIT 1`,
        [req.params.id]
      );
      return rows.length > 0;
    };

    // ── FR-PRJ-015: Lock start/finish date once any task is In Work ────────────
    const startChanging = req.body.start !== undefined || req.body.startDate !== undefined || req.body.start_date !== undefined;
    const endChanging   = req.body.end   !== undefined || req.body.endDate   !== undefined || req.body.end_date   !== undefined;

    if (startChanging && (await hasInWorkTask())) {
      return res.status(400).json({ error: 'FR-PRJ-015: Project start date is locked — at least one task is In Work or beyond.' });
    }

    // ── Spec: Project name is locked once lifecycle is In Work or beyond ───────
    const LOCKED_LC = ['In Work', 'In Approval', 'Completed'];
    if (req.body.name !== undefined && req.body.name !== existing.name && LOCKED_LC.includes(lifecycleState)) {
      return res.status(400).json({ error: `Project name cannot be changed once the project is "${lifecycleState}".` });
    }

    // ── FR-PRJ-018: Block finish date from moving earlier than any task finish ─
    if (endChanging) {
      const newEnd = req.body.end || req.body.endDate || req.body.end_date;
      if (newEnd) {
        const { rows: [latestTask] } = await pool.query(
          `SELECT MAX(end_date) AS latest FROM project_tasks WHERE project_id=$1 AND end_date IS NOT NULL`,
          [req.params.id]
        );
        if (latestTask && latestTask.latest) {
          const latestTaskEnd = new Date(latestTask.latest);
          const proposedEnd   = new Date(newEnd);
          if (proposedEnd < latestTaskEnd) {
            const fmt = latestTaskEnd.toISOString().split('T')[0];
            return res.status(400).json({
              error: `FR-PRJ-018: End date cannot be set earlier than the latest task finish (${fmt}).`
            });
          }
        }
      }
    }

    const fieldMap = {
      name:'name', code:'code', title:'title', type:'type', pm:'pm', pmId:'pm_id', pm_id:'pm_id',
      start:'start_date', startDate:'start_date', start_date:'start_date',
      end:'end_date', endDate:'end_date', end_date:'end_date',
      progress:'progress', status:'status', desc:'description',
      budget:'budget', spent:'spent', phase:'phase',
      lifecycleState:'lifecycle_state', scheduleFrom:'schedule_from',
    };
    const sets = ['updated_at = NOW()'], params = [];
    for (const [key,col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) { params.push(req.body[key]===''?null:req.body[key]); sets.push(`${col} = $${params.length}`); }
    }
    if (req.body.team       !== undefined) { params.push(JSON.stringify(req.body.team));       sets.push(`team = $${params.length}`); }
    if (req.body.milestones !== undefined) { params.push(JSON.stringify(req.body.milestones)); sets.push(`milestones = $${params.length}`); }
    params.push(req.params.id);
    const { rows: [project] } = await pool.query(`UPDATE projects SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
    if (!project) return res.status(404).json({ error: 'Not found' });

    // ── FR-PRJ-016: Cascade start-date change to tasks that shared the old start ─
    // Only runs when start date actually changed and project is not yet locked (no In Work tasks)
    const oldStart = existing.start_date ? new Date(existing.start_date).toISOString().split('T')[0] : null;
    const newStart = project.start_date  ? new Date(project.start_date).toISOString().split('T')[0]  : null;
    if (oldStart && newStart && oldStart !== newStart) {
      // Update tasks whose start_date matched the old project start exactly
      await pool.query(
        `UPDATE project_tasks SET start_date=$1, updated_at=NOW()
         WHERE project_id=$2 AND start_date=$3`,
        [newStart, req.params.id, oldStart]
      );
    }

    await addAuditEntry(pool, req.user.name,'Projects','Update',project.id,'Project updated',req.ip);
    sync.onProjectChanged(project, req.user.tenantDbName).catch(() => {});
    req.io.emit('project:updated', toApi(project));
    res.json(toApi(project));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [p] } = await pool.query('DELETE FROM projects WHERE id = $1 RETURNING *', [req.params.id]);
    if (!p) return res.status(404).json({ error: 'Not found' });
    sync.onEntityDeleted('plm_projects', p.id).catch(() => {});
    req.io.emit('project:deleted', { id: p.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── FR-PRJ-009..012: Project lifecycle transition ─────────────
router.post('/:id/transition', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { to } = req.body;
    const { rows: [proj] } = await pool.query('SELECT * FROM projects WHERE id = $1', [req.params.id]);
    if (!proj) return res.status(404).json({ error: 'Not found' });
    const current = proj.lifecycle_state || 'Draft';
    const { rows: taskRows } = await pool.query('SELECT * FROM project_tasks WHERE project_id = $1', [req.params.id]);
    const flat = flattenTree(buildTree(taskRows.map(taskToApi)));

    if (to === 'In Approval') {
      const notReady = flat.filter(t => !['In Approval','Completed'].includes(t.state));
      if (notReady.length) return res.status(400).json({ error: `${notReady.length} task(s) not yet In Approval.` });
    }
    if (to === 'Completed') {
      const incomplete = flat.filter(t => t.state !== 'Completed');
      if (incomplete.length) return res.status(400).json({ error: `${incomplete.length} task(s) not Completed.` });
    }
    if (to === 'To Do') {
      const inWork = flat.filter(t => ['In Work','In Approval','Completed'].includes(t.state));
      if (inWork.length) return res.status(400).json({ error: `${inWork.length} task(s) are In Work or beyond.` });
    }
    const { rows: [updated] } = await pool.query(
      'UPDATE projects SET lifecycle_state=$1, updated_at=NOW() WHERE id=$2 RETURNING *', [to, req.params.id]
    );
    await addAuditEntry(pool, req.user.name,'Projects','Transition',proj.id,`${current} → ${to}`,req.ip);
    req.io.emit('project:updated', toApi(updated));
    res.json(toApi(updated));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Milestones ─────────────────────────────────────────────────
router.get('/:id/milestones', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [p] } = await pool.query('SELECT milestones FROM projects WHERE id=$1', [req.params.id]);
    if (!p) return res.status(404).json({ error: 'Not found' });
    res.json(p.milestones || []);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/milestones', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const ms = { id: Date.now(), ...req.body };
    const { rows: [p] } = await pool.query(
      `UPDATE projects SET milestones=milestones||$1::jsonb, updated_at=NOW() WHERE id=$2 RETURNING milestones`,
      [JSON.stringify([ms]), req.params.id]
    );
    req.io.emit('milestone:updated', { projectId: req.params.id, milestones: p.milestones });
    res.status(201).json(ms);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── FR-MBR-001..007: Project Members ─────────────────────────
router.get('/:id/members', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT pm.*, u.dept as org FROM project_members pm
       LEFT JOIN users u ON u.id=pm.user_id WHERE pm.project_id=$1 ORDER BY pm.added_at ASC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/members', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { userId, userName, accessLevel='Reader', role='', comments='' } = req.body;
    const { rows: [m] } = await pool.query(
      `INSERT INTO project_members (project_id,user_id,user_name,access_level,role,comments)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (project_id,user_id) DO UPDATE
         SET access_level=$4,role=$5,comments=$6 RETURNING *`,
      [req.params.id, userId, userName, accessLevel, role, comments]
    );
    req.io.emit('project:members:updated', { projectId: req.params.id });
    res.status(201).json(m);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id/members/:uid', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const fieldMap = { accessLevel:'access_level', role:'role', comments:'comments' };
    const sets = [], params = [];
    for (const [k,col] of Object.entries(fieldMap)) {
      if (req.body[k] !== undefined) { params.push(req.body[k]); sets.push(`${col}=$${params.length}`); }
    }
    if (!sets.length) return res.status(400).json({ error: 'Nothing to update' });
    params.push(req.params.id, req.params.uid);
    const { rows: [m] } = await pool.query(
      `UPDATE project_members SET ${sets.join(',')} WHERE project_id=$${params.length-1} AND user_id=$${params.length} RETURNING *`, params
    );
    res.json(m);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id/members/:uid', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2', [req.params.id, req.params.uid]);
    req.io.emit('project:members:updated', { projectId: req.params.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Tasks CRUD (FR-TSK-001..037) ──────────────────────────────
router.get('/:id/tasks', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT pt.*,
         COALESCE(json_agg(json_build_object('userId',ta.user_id,'userName',ta.user_name,'allocation',ta.allocation_percent,'role',ta.role))
           FILTER (WHERE ta.id IS NOT NULL),'[]') AS assignees_json
       FROM project_tasks pt
       LEFT JOIN task_assignees ta ON ta.task_id=pt.id
       WHERE pt.project_id=$1 GROUP BY pt.id ORDER BY pt.seq_order ASC, pt.created_at ASC`,
      [req.params.id]
    );
    // Load all dependencies for this project so we can embed predecessors on each task
    const { rows: depRows } = await pool.query(
      `SELECT td.* FROM task_dependencies td
       JOIN project_tasks pt ON pt.id = td.successor_id
       WHERE pt.project_id = $1`,
      [req.params.id]
    );
    const predMap = {};
    for (const d of depRows) {
      if (!predMap[d.successor_id]) predMap[d.successor_id] = [];
      predMap[d.successor_id].push({ taskId: d.predecessor_id, depType: d.dependency_type, lag: parseFloat(d.lag_days) || 0 });
    }
    const flat = rows.map(r => ({
      ...taskToApi(r),
      assignees: r.assignees_json || [],
      predecessors: predMap[r.id] || [],
    }));
    res.json(buildTree(flat));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/tasks', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const projectId = req.params.id;

    // FR-TSK-032: Cannot add subtask to task in Approval or Completed state
    if (req.body.parentId) {
      const { rows: [parent] } = await pool.query('SELECT state,type FROM project_tasks WHERE id=$1', [req.body.parentId]);
      if (parent && ['In Approval','Completed'].includes(parent.state))
        return res.status(400).json({ error: `Cannot add subtask: parent task is in "${parent.state}" state. Tasks in Approval or Completed cannot receive new subtasks.` });
    }

    const { rows: [{ cnt }] } = await pool.query('SELECT COUNT(*)::int AS cnt FROM project_tasks WHERE project_id=$1', [projectId]);
    const taskId = `${projectId}-T${String(cnt+1).padStart(3,'0')}-${Date.now()}`;
    const taskType = req.body.type || 'Task';

    // FR-TSK-002/003: Enforce zero/non-zero duration
    let duration = req.body.duration || '';
    if (['Gate','Milestone'].includes(taskType)) duration = '0';
    if (['Task','Phase'].includes(taskType) && (!duration || duration === '0')) duration = '1';

    // FR-PRJ-017: Skip weekends — snap provided start/end to next working day
    let taskStart = req.body.startDate || null;
    let taskEnd   = req.body.endDate   || null;
    if (taskStart && isWeekend(new Date(taskStart))) {
      taskStart = toDateStr(nextWorkingDay(new Date(taskStart)));
    }
    if (taskEnd && isWeekend(new Date(taskEnd))) {
      taskEnd = toDateStr(nextWorkingDay(new Date(taskEnd)));
    }
    // If only start + duration given and no end, calculate end via working days
    if (taskStart && !taskEnd && duration && parseInt(duration) > 0) {
      taskEnd = toDateStr(addWorkingDays(new Date(taskStart), parseInt(duration) - 1));
    }
    // FR-TSK-011: Constraint-based start/end derivation
    {
      const cType = req.body.constraintType || 'ASAP';
      const cDate = req.body.constraintDate || null;
      const dur   = parseInt(duration) || 1;
      if (!['Gate','Milestone'].includes(taskType) && cDate) {
        if (['MFO','FNLT','FNET'].includes(cType)) {
          taskEnd   = taskEnd   || toDateStr(nextWorkingDay(new Date(cDate)));
          taskStart = taskStart || toDateStr(addWorkingDays(new Date(taskEnd), -(dur - 1)));
        }
        if (['MSO','SNET','SNLT'].includes(cType)) {
          taskStart = taskStart || toDateStr(nextWorkingDay(new Date(cDate)));
          taskEnd   = taskEnd   || toDateStr(addWorkingDays(new Date(taskStart), dur - 1));
        }
      }
    }

    const { rows: [task] } = await pool.query(
      `INSERT INTO project_tasks
         (id,project_id,parent_id,name,title,type,state,assignee,progress,duration,
          start_date,end_date,description,seq_order,constraint_type,constraint_date,
          needs_approval,is_optional,owner_id,policy)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
      [taskId, projectId, req.body.parentId||null, req.body.name, req.body.title||'', taskType,
       req.body.state||'Draft', req.body.assignee||'',
       parseInt(req.body.progress)||0, duration,
       taskStart, taskEnd,
       req.body.description||'', cnt+1,
       req.body.constraintType||'ASAP', req.body.constraintDate||null,
       req.body.needsApproval||false, req.body.isOptional||false,
       req.body.ownerId||req.user.id,
       ['Gate','Milestone'].includes(taskType)?'Project Review':'Project Task']
    );
    await addAuditEntry(pool, req.user.name,'tasks','create',task.id,JSON.stringify({name:task.name}),req.ip);
    const result = { ...taskToApi(task), assignees: [] };
    req.io.to('projects').emit('tasks:updated', { projectId, task: result });

    // Enovia behaviour: if project was Completed/In Approval and a new incomplete task is added,
    // revert project lifecycle_state back to "In Work" and clear actual_end
    await recalcProjectProgress(pool, projectId);
    await revertProjectIfIncomplete(pool, projectId, req.io);

    res.status(201).json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id/tasks/:taskId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { taskId, id: projectId } = req.params;
    const { rows: [existing] } = await pool.query('SELECT * FROM project_tasks WHERE id=$1', [taskId]);
    if (!existing) return res.status(404).json({ error: 'Task not found' });
    const { rows: childRows } = await pool.query('SELECT * FROM project_tasks WHERE parent_id=$1', [taskId]);
    const children = childRows.map(taskToApi);

    const newState    = req.body.state    !== undefined ? req.body.state    : existing.state;
    const newProgress = req.body.progress !== undefined ? parseInt(req.body.progress) : existing.progress;

    // ── Dependency-based state enforcement ──────────────────────────────────
    // When a task is being advanced (newState > existing.state), check that all
    // predecessor dependencies allow this transition.
    //
    // Rules per dependency type:
    //   FS (Finish-to-Start):  successor cannot start (In Work+) until predecessor is Completed
    //   SS (Start-to-Start):   successor cannot start (In Work+) until predecessor has started (In Work+)
    //   FF (Finish-to-Finish): successor cannot finish (In Approval/Completed) until predecessor is Completed
    //   SF (Start-to-Finish):  successor cannot finish (In Approval/Completed) until predecessor has started (In Work+)
    const stateRank = s => ['Draft','To Do','In Work','In Approval','Completed'].indexOf(s || 'Draft');
    const isAdvancing = stateRank(newState) > stateRank(existing.state);
    if (isAdvancing && newState !== existing.state) {
      // Load all predecessor dependencies where this task is the successor
      const { rows: predDeps } = await pool.query(
        `SELECT td.dependency_type, td.lag_days, pt.name AS pred_name, pt.state AS pred_state, pt.id AS pred_id
         FROM task_dependencies td
         JOIN project_tasks pt ON pt.id = td.predecessor_id
         WHERE td.successor_id = $1`,
        [taskId]
      );
      for (const dep of predDeps) {
        const predState = dep.pred_state || 'Draft';
        const predName  = dep.pred_name;
        const dtype     = dep.dependency_type || 'FS';
        const goingToWork    = ['In Work','In Approval','Completed'].includes(newState);
        const goingToFinish  = ['In Approval','Completed'].includes(newState);
        if (dtype === 'FS' && goingToWork) {
          // Predecessor must be Completed before this task can start
          if (predState !== 'Completed')
            return res.status(400).json({ error: `Dependency violation (Finish-to-Start): Task "${predName}" must be Completed before this task can advance to "${newState}". Currently: "${predState}".` });
        }
        if (dtype === 'SS' && goingToWork) {
          // Predecessor must have started (In Work or beyond) before this task can start
          if (!['In Work','In Approval','Completed'].includes(predState))
            return res.status(400).json({ error: `Dependency violation (Start-to-Start): Task "${predName}" must be In Work or beyond before this task can advance to "${newState}". Currently: "${predState}".` });
        }
        if (dtype === 'FF' && goingToFinish) {
          // Predecessor must be Completed before this task can finish
          if (predState !== 'Completed')
            return res.status(400).json({ error: `Dependency violation (Finish-to-Finish): Task "${predName}" must be Completed before this task can advance to "${newState}". Currently: "${predState}".` });
        }
        if (dtype === 'SF' && goingToFinish) {
          // Predecessor must have started before this task can finish
          if (!['In Work','In Approval','Completed'].includes(predState))
            return res.status(400).json({ error: `Dependency violation (Start-to-Finish): Task "${predName}" must be In Work or beyond before this task can advance to "${newState}". Currently: "${predState}".` });
        }
      }
    }
    // ── End dependency enforcement ───────────────────────────────────────────

    // Lifecycle rule enforcement (spec: includes all children incl optional)
    // Flatten all descendants for deep checks
    const { rows: allDescRows } = await pool.query(
      `WITH RECURSIVE descendants AS (
         SELECT id,parent_id,state,type FROM project_tasks WHERE parent_id=$1
         UNION ALL
         SELECT pt.id,pt.parent_id,pt.state,pt.type FROM project_tasks pt
         JOIN descendants d ON pt.parent_id=d.id
       ) SELECT * FROM descendants`, [taskId]
    );
    const allDescendants = allDescRows;

    if (newState === 'In Approval' && children.length) {
      // Spec: cannot promote to In Approval unless ALL subtasks (incl optional) are at least In Approval
      const notReady = allDescendants.filter(c => !['In Approval','Completed'].includes(c.state));
      if (notReady.length) return res.status(400).json({ error: `Cannot advance to In Approval: ${notReady.length} subtask(s) not yet In Approval (all subtasks including optional must be In Approval first).` });
    }
    if (newState === 'Completed' && children.length) {
      // Spec: cannot promote to Completed unless ALL subtasks (incl optional) are Completed
      const incomplete = allDescendants.filter(c => c.state !== 'Completed');
      if (incomplete.length) return res.status(400).json({ error: `Cannot complete: ${incomplete.length} subtask(s) not yet Completed (all subtasks including optional must be Completed first).` });
    }
    if (newState === 'To Do' && existing.state === 'In Work' && children.length) {
      // Spec: cannot demote to To Do when any child is In Work or beyond
      const inWork = allDescendants.filter(c => ['In Work','In Approval','Completed'].includes(c.state));
      if (inWork.length) return res.status(400).json({ error: `Cannot demote to To Do: ${inWork.length} subtask(s) are In Work or beyond.` });
    }
    // Spec: A Completed Gate cannot be demoted (terminal for gates)
    if (existing.type === 'Gate' && existing.state === 'Completed' && newState !== 'Completed')
      return res.status(400).json({ error: 'FR-TSK-031: A Completed Gate cannot be demoted — this is a terminal state for gate tasks.' });
    if (req.body.type && req.body.type !== existing.type && ['In Work','In Approval','Completed'].includes(existing.state))
      return res.status(400).json({ error: 'Task type cannot change once In Work or beyond.' });
    // Spec: Task name cannot be changed once the task is In Work or beyond
    if (req.body.name && req.body.name !== existing.name && ['In Work','In Approval','Completed'].includes(existing.state))
      return res.status(400).json({ error: 'Task name cannot change once the task is In Work or beyond.' });

    // FR-PRJ-017: Snap startDate/endDate to next working day if they land on a weekend
    if (req.body.startDate && isWeekend(new Date(req.body.startDate))) {
      req.body.startDate = toDateStr(nextWorkingDay(new Date(req.body.startDate)));
    }
    if (req.body.endDate && isWeekend(new Date(req.body.endDate))) {
      req.body.endDate = toDateStr(nextWorkingDay(new Date(req.body.endDate)));
    }
    // Recalculate duration from working days when both start and end are provided
    if (req.body.startDate && req.body.endDate) {
      const wDays = countWorkingDays(new Date(req.body.startDate), new Date(req.body.endDate)) + 1;
      const taskType = req.body.type || existing.type;
      if (!['Gate','Milestone'].includes(taskType)) {
        req.body.duration = String(Math.max(1, wDays));
      }
    }

    // FR-TSK-011: Auto-calculate End date from Start + Duration when only start (or duration) provided
    // Uses constraint type to determine direction of scheduling
    {
      const taskType = req.body.type || existing.type;
      const cType    = req.body.constraintType || existing.constraint_type || 'ASAP';
      const cDate    = req.body.constraintDate  || existing.constraint_date || null;
      const dur      = parseInt(req.body.duration || existing.duration) || 0;
      const effectiveStart = req.body.startDate || (existing.start_date ? toDateStr(new Date(existing.start_date)) : null);
      const effectiveEnd   = req.body.endDate   || (existing.end_date   ? toDateStr(new Date(existing.end_date))   : null);

      if (!['Gate','Milestone'].includes(taskType) && dur > 0) {
        if (effectiveStart && !req.body.endDate && !req.body.startDate && req.body.duration) {
          // Duration changed, recalculate end from existing start
          req.body.endDate = toDateStr(addWorkingDays(new Date(effectiveStart), dur - 1));
        }
        if (req.body.startDate && !req.body.endDate) {
          // New start given — derive end from start + duration
          req.body.endDate = toDateStr(addWorkingDays(new Date(req.body.startDate), dur - 1));
        }
        // Constraint-based derivations (FR-TSK-011)
        if (['MFO','FNLT','FNET'].includes(cType) && cDate && !req.body.startDate) {
          // Must Finish On / Finish-No-Later-Than: derive start from finish
          req.body.startDate = toDateStr(addWorkingDays(new Date(cDate), -(dur - 1)));
          req.body.endDate   = toDateStr(nextWorkingDay(new Date(cDate)));
        }
        if (['MSO','SNET','SNLT'].includes(cType) && cDate && !req.body.startDate) {
          // Must Start On / Start-No-Earlier/Later-Than: derive end from start
          req.body.startDate = toDateStr(nextWorkingDay(new Date(cDate)));
          req.body.endDate   = toDateStr(addWorkingDays(new Date(req.body.startDate), dur - 1));
        }
      }
    }

    // Spec: when actual start date manually entered for Draft/To Do task, promote to In Work
    if (req.body.actualStart && ['Draft','To Do'].includes(existing.state) && req.body.state === undefined) {
      req.body.state = 'In Work';
    }
    // Spec: when actual end date manually entered and task is being set to Completed, auto-set actualEnd
    if (newState === 'Completed' && !req.body.actualEnd && !existing.actual_end) {
      req.body.actualEnd = new Date().toISOString().split('T')[0];
    }

    const fieldMap = {
      name:'name', title:'title', type:'type', state:'state', assignee:'assignee', progress:'progress',
      duration:'duration', startDate:'start_date', endDate:'end_date',
      actualStart:'actual_start', actualEnd:'actual_end', description:'description',
      constraintType:'constraint_type', constraintDate:'constraint_date',
      needsApproval:'needs_approval', isOptional:'is_optional', ownerId:'owner_id',
    };
    const sets = ['updated_at=NOW()'], params = [];
    for (const [key,col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) { params.push(req.body[key]===''?null:req.body[key]); sets.push(`${col}=$${params.length}`); }
    }

    // Auto-derive state from progress (FR-TSK-021..023) if state not explicitly set
    if (req.body.state === undefined) {
      const autoState = deriveTaskState(
        { ...taskToApi(existing), progress: newProgress, needsApproval: req.body.needsApproval??existing.needs_approval },
        children
      );
      if (autoState !== existing.state) { params.push(autoState); sets.push(`state=$${params.length}`); }
    }

    params.push(taskId);
    const { rows: [task] } = await pool.query(`UPDATE project_tasks SET ${sets.join(',')} WHERE id=$${params.length} RETURNING *`, params);
    if (!task) return res.status(404).json({ error: 'Task not found' });

    if (task.parent_id) await bubbleParentState(pool, projectId, task.parent_id, req.user.name, req.ip);
    if (task.parent_id) await bubbleParentProgress(pool, task.parent_id);
    await addAuditEntry(pool, req.user.name,'tasks','state_change',task.id,
      JSON.stringify({previous_value:{state:existing.state},new_value:{state:task.state}}),req.ip);
    await recalcProjectProgress(pool, projectId);
    // Revert project if an edit makes it incomplete (e.g. progress reset on a Completed project)
    await revertProjectIfIncomplete(pool, projectId, req.io);

    // Auto-advance project lifecycle to 'In Work' when any task reaches In Work (spec: triggered automatically)
    if (['In Work','In Approval','Completed'].includes(task.state)) {
      const { rows: [proj] } = await pool.query('SELECT lifecycle_state FROM projects WHERE id=$1', [projectId]);
      if (proj && proj.lifecycle_state === 'Draft' || proj && proj.lifecycle_state === 'To Do') {
        const { rows: [updatedProj] } = await pool.query(
          `UPDATE projects SET lifecycle_state='In Work', updated_at=NOW() WHERE id=$1 AND lifecycle_state IN ('Draft','To Do') RETURNING *`,
          [projectId]
        );
        if (updatedProj) req.io.to('projects').emit('project:updated', { ...toApi(updatedProj) });
      }
    }

    const { rows: aRows } = await pool.query('SELECT * FROM task_assignees WHERE task_id=$1', [taskId]);
    const result = { ...taskToApi(task), assignees: aRows };
    // Emit updated project so frontend refreshes lifecycle state
    const { rows: [latestProj] } = await pool.query('SELECT * FROM projects WHERE id=$1', [projectId]);
    if (latestProj) req.io.to('projects').emit('project:updated', { ...toApi(latestProj) });
    req.io.to('projects').emit('tasks:updated', { projectId, task: result });

    // Emit updated project so frontend sees new actual_start / actual_end
    const { rows: [updatedProj] } = await pool.query('SELECT * FROM projects WHERE id=$1', [projectId]);
    if (updatedProj) req.io.emit('project:updated', toApi(updatedProj));

    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// FR-TSK-007/009: "Insert Task Above" — inserts before target task, resequences all subsequent tasks
router.post('/:id/tasks/:taskId/insert-above', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { id: projectId, taskId: afterTaskId } = req.params;

    // Get the target task to get its seq_order and parent context
    const { rows: [targetTask] } = await pool.query('SELECT * FROM project_tasks WHERE id=$1 AND project_id=$2', [afterTaskId, projectId]);
    if (!targetTask) return res.status(404).json({ error: 'Target task not found' });

    const insertSeq = targetTask.seq_order || 1;

    // Shift all tasks with seq_order >= insertSeq upward by 1 (within same parent scope)
    await pool.query(
      `UPDATE project_tasks SET seq_order = seq_order + 1, updated_at = NOW()
       WHERE project_id=$1 AND seq_order >= $2 AND (parent_id=$3 OR (parent_id IS NULL AND $3::text IS NULL))`,
      [projectId, insertSeq, targetTask.parent_id || null]
    );

    // Create the new task at the freed slot
    const { rows: [{ cnt }] } = await pool.query('SELECT COUNT(*)::int AS cnt FROM project_tasks WHERE project_id=$1', [projectId]);
    const newTaskId = `${projectId}-T${String(cnt+1).padStart(3,'0')}-${Date.now()}`;
    const taskType = req.body.type || 'Task';
    let duration = req.body.duration || '';
    if (['Gate','Milestone'].includes(taskType)) duration = '0';
    if (['Task','Phase'].includes(taskType) && (!duration || duration === '0')) duration = '1';

    let taskStart = req.body.startDate || null;
    let taskEnd   = req.body.endDate   || null;
    if (taskStart && isWeekend(new Date(taskStart))) taskStart = toDateStr(nextWorkingDay(new Date(taskStart)));
    if (taskEnd   && isWeekend(new Date(taskEnd)))   taskEnd   = toDateStr(nextWorkingDay(new Date(taskEnd)));
    if (taskStart && !taskEnd && duration && parseInt(duration) > 0) {
      taskEnd = toDateStr(addWorkingDays(new Date(taskStart), parseInt(duration) - 1));
    }

    const { rows: [task] } = await pool.query(
      `INSERT INTO project_tasks
         (id,project_id,parent_id,name,type,state,assignee,progress,duration,
          start_date,end_date,description,seq_order,constraint_type,constraint_date,
          needs_approval,is_optional,owner_id,policy)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [newTaskId, projectId, targetTask.parent_id || null,
       req.body.name || 'New Task', taskType,
       req.body.state || 'Draft', req.body.assignee || '',
       parseInt(req.body.progress) || 0, duration,
       taskStart, taskEnd,
       req.body.description || '', insertSeq,
       req.body.constraintType || 'ASAP', req.body.constraintDate || null,
       req.body.needsApproval || false, req.body.isOptional || false,
       req.body.ownerId || req.user.id,
       ['Gate','Milestone'].includes(taskType) ? 'Project Review' : 'Project Task']
    );

    await addAuditEntry(pool, req.user.name, 'tasks', 'insert_above', task.id,
      JSON.stringify({ insertedBefore: afterTaskId, seq: insertSeq }), req.ip);

    await recalcProjectProgress(pool, projectId);
    await revertProjectIfIncomplete(pool, projectId, req.io);

    req.io.to('projects').emit('tasks:updated', { projectId, task: taskToApi(task) });
    res.status(201).json({ ...taskToApi(task), assignees: [] });
  } catch (err) { res.status(500).json({ error: err.message }); }
});


// FR-TSK-029: Demote
router.post('/:id/tasks/:taskId/demote', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [t] } = await pool.query('SELECT * FROM project_tasks WHERE id=$1', [req.params.taskId]);
    if (!t) return res.status(404).json({ error: 'Not found' });
    if (t.type === 'Gate' && t.state === 'Completed') return res.status(400).json({ error: 'Completed Gate cannot be demoted.' });
    // Block demotion of Completed tasks only
    if (t.state === 'Completed') return res.status(400).json({ error: 'Cannot demote a Completed task. Completed tasks are locked.' });
    // If demoting from In Approval, ensure no subtasks are In Approval or beyond
    if (t.state === 'In Approval') {
      const { rows: children } = await pool.query(
        `SELECT state FROM project_tasks WHERE parent_id=$1`, [t.id]
      );
      const blockers = children.filter(c => ['In Approval','Completed'].includes(c.state));
      if (blockers.length) return res.status(400).json({ error: `Cannot demote: ${blockers.length} subtask(s) are In Approval or beyond — demote subtasks first.` });
    }
    const target = TASK_STATES[Math.max(0, TASK_STATES.indexOf(t.state)-1)];
    // Reset progress to 0 when demoting from a completed state
    const newProgress = 0;
    const { rows: [upd] } = await pool.query('UPDATE project_tasks SET state=$1,progress=$2,updated_at=NOW() WHERE id=$3 RETURNING *', [target, newProgress, req.params.taskId]);
    await addAuditEntry(pool, req.user.name,'tasks','state_change',t.id,JSON.stringify({previous_value:{state:t.state},new_value:{state:target}}),req.ip);
    // Spec: when a task is demoted and its parent is at a higher state, demote parent too
    if (upd.parent_id) await bubbleParentState(pool, req.params.id, upd.parent_id, req.user.name, req.ip);
    if (upd.parent_id) await bubbleParentProgress(pool, upd.parent_id);

    // ── Dependency cascade demotion ──────────────────────────────────────────
    // When a predecessor is demoted, any successors that are now in an invalid
    // state (based on their dependency type) must be demoted to a valid state.
    //
    // Rules:
    //   FS: successor needed predecessor Completed to start → if predecessor is
    //       no longer Completed, successor must go back to "To Do" (not started)
    //   SS: successor needed predecessor In Work+ to start → if predecessor drops
    //       below In Work, successor must go back to "To Do"
    //   FF: successor needed predecessor Completed to finish → if predecessor is
    //       no longer Completed, successor cannot stay In Approval/Completed,
    //       demote to In Work
    //   SF: successor needed predecessor In Work+ to finish → if predecessor drops
    //       below In Work, successor cannot stay In Approval/Completed,
    //       demote to In Work
    await cascadeDemoteSuccessors(pool, req.params.taskId, target, req.user.name, req.ip, req.params.id);
    // ────────────────────────────────────────────────────────────────────────

    await recalcProjectProgress(pool, req.params.id);
    // Revert project if demotion makes it incomplete (e.g. was Completed, now a task is not)
    await revertProjectIfIncomplete(pool, req.params.id, req.io);
    const { rows: [latestProj] } = await pool.query('SELECT * FROM projects WHERE id=$1', [req.params.id]);
    if (latestProj) req.io.to('projects').emit('project:updated', { ...toApi(latestProj) });
    req.io.to('projects').emit('tasks:updated', { projectId: req.params.id });
    res.json(taskToApi(upd));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Recursively cascade demotion to successors when a predecessor's state drops
async function cascadeDemoteSuccessors(pool, predecessorId, predecessorNewState, userName, ip, projectId) {
  // Find all tasks that have this task as a predecessor
  const { rows: successorDeps } = await pool.query(
    `SELECT td.dependency_type, pt.id AS successor_id, pt.state AS successor_state, pt.name AS successor_name, pt.type AS successor_type, pt.parent_id
     FROM task_dependencies td
     JOIN project_tasks pt ON pt.id = td.successor_id
     WHERE td.predecessor_id = $1`,
    [predecessorId]
  );

  const stateRank = s => ['Draft','To Do','In Work','In Approval','Completed'].indexOf(s || 'Draft');

  for (const dep of successorDeps) {
    const dtype = dep.dependency_type || 'FS';
    const succState = dep.successor_state || 'Draft';
    let demoteTo = null;

    // Completed Gate rule: cannot demote a Completed gate
    if (dep.successor_type === 'Gate' && succState === 'Completed') continue;

    if (dtype === 'FS') {
      // Successor needed predecessor Completed to start (In Work+)
      // If predecessor is no longer Completed, successor cannot be In Work or beyond
      if (predecessorNewState !== 'Completed' && stateRank(succState) >= stateRank('In Work')) {
        demoteTo = 'To Do';
      }
    } else if (dtype === 'SS') {
      // Successor needed predecessor In Work+ to start
      // If predecessor drops below In Work, successor cannot be In Work or beyond
      if (!['In Work','In Approval','Completed'].includes(predecessorNewState) && stateRank(succState) >= stateRank('In Work')) {
        demoteTo = 'To Do';
      }
    } else if (dtype === 'FF') {
      // Successor needed predecessor Completed to finish (In Approval/Completed)
      // If predecessor is no longer Completed, demote successor back to In Work
      if (predecessorNewState !== 'Completed' && ['In Approval','Completed'].includes(succState)) {
        demoteTo = 'In Work';
      }
    } else if (dtype === 'SF') {
      // Successor needed predecessor In Work+ to finish
      // If predecessor drops below In Work, demote successor back to In Work
      if (!['In Work','In Approval','Completed'].includes(predecessorNewState) && ['In Approval','Completed'].includes(succState)) {
        demoteTo = 'In Work';
      }
    }

    if (demoteTo && stateRank(demoteTo) < stateRank(succState)) {
      await pool.query('UPDATE project_tasks SET state=$1,updated_at=NOW() WHERE id=$2', [demoteTo, dep.successor_id]);
      await addAuditEntry(pool, userName, 'tasks', 'state_change', dep.successor_id,
        JSON.stringify({ previous_value: { state: succState }, new_value: { state: demoteTo }, reason: `Predecessor state changed to "${predecessorNewState}" (${dtype} dependency)` }),
        ip
      );
      // Bubble parent state change up the tree
      if (dep.parent_id) await bubbleParentState(pool, projectId, dep.parent_id, userName, ip);
      // Recursively cascade to this successor's own successors
      await cascadeDemoteSuccessors(pool, dep.successor_id, demoteTo, userName, ip, projectId);
    }
  }
}

router.delete('/:id/tasks/:taskId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const projectId = req.params.id;
    await deleteTaskRecursive(pool, req.params.taskId);
    await recalcProjectProgress(pool, projectId);
    // Spec: deleting a task that was keeping the project Completed should revert it to In Work
    await revertProjectIfIncomplete(pool, projectId, req.io);
    const { rows: [latestProj] } = await pool.query('SELECT * FROM projects WHERE id=$1', [projectId]);
    if (latestProj) req.io.to('projects').emit('project:updated', { ...toApi(latestProj) });
    req.io.to('projects').emit('tasks:updated', { projectId });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

async function deleteTaskRecursive(pool, taskId) {
  const { rows: children } = await pool.query('SELECT id FROM project_tasks WHERE parent_id=$1', [taskId]);
  for (const c of children) await deleteTaskRecursive(pool, c.id);
  await pool.query('DELETE FROM task_dependencies WHERE predecessor_id=$1 OR successor_id=$1', [taskId]);
  await pool.query('DELETE FROM task_assignees WHERE task_id=$1', [taskId]);
  await pool.query('DELETE FROM project_tasks WHERE id=$1', [taskId]);
}

// ── FR-MBR-008..012: Task Assignees ──────────────────────────
router.get('/:id/tasks/:taskId/assignees', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query('SELECT * FROM task_assignees WHERE task_id=$1', [req.params.taskId]);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/tasks/:taskId/assignees', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { userId, userName, allocationPercent=100, role='' } = req.body;
    const { rows: [a] } = await pool.query(
      `INSERT INTO task_assignees (task_id,user_id,user_name,allocation_percent,role)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (task_id,user_id) DO UPDATE SET allocation_percent=$4,role=$5 RETURNING *`,
      [req.params.taskId, userId, userName, allocationPercent, role]
    );
    req.io.to('projects').emit('tasks:updated', { projectId: req.params.id });
    res.status(201).json(a);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id/tasks/:taskId/assignees/:userId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query('DELETE FROM task_assignees WHERE task_id=$1 AND user_id=$2', [req.params.taskId, req.params.userId]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── FR-GAT-019..024: Task Dependencies ───────────────────────
router.get('/:id/tasks/:taskId/dependencies', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT td.*,pt.name AS successor_name,pp.name AS predecessor_name
       FROM task_dependencies td
       JOIN project_tasks pt ON pt.id=td.successor_id
       JOIN project_tasks pp ON pp.id=td.predecessor_id
       WHERE td.predecessor_id=$1 OR td.successor_id=$1`,
      [req.params.taskId]
    );
    res.json(rows);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/tasks/:taskId/dependencies', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { successorId, dependencyType='FS', lagDays=0 } = req.body;
    if (await wouldCreateCycle(pool, req.params.taskId, successorId))
      return res.status(400).json({ error: 'Circular dependency detected.' });
    const { rows: [dep] } = await pool.query(
      `INSERT INTO task_dependencies (predecessor_id,successor_id,dependency_type,lag_days)
       VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING *`,
      [req.params.taskId, successorId, dependencyType, lagDays]
    );
    res.status(201).json(dep);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id/tasks/:taskId/dependencies/:depId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query('DELETE FROM task_dependencies WHERE id=$1', [req.params.depId]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Sync predecessors for a task (replaces all existing predecessor deps for this task-as-successor)
// predecessors: [{ taskId, depType, lag }]
router.put('/:id/tasks/:taskId/dependencies/sync', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { taskId } = req.params;
    const predecessors = req.body.predecessors || [];
    // Delete all existing dependencies where this task is the successor
    await pool.query('DELETE FROM task_dependencies WHERE successor_id=$1', [taskId]);
    // Insert new ones
    for (const p of predecessors) {
      if (!p.taskId) continue;
      if (await wouldCreateCycle(pool, p.taskId, taskId)) continue; // skip circular
      await pool.query(
        `INSERT INTO task_dependencies (predecessor_id, successor_id, dependency_type, lag_days)
         VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [p.taskId, taskId, p.depType || 'FS', parseFloat(p.lag) || 0]
      );
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

async function wouldCreateCycle(pool, predecessorId, successorId) {
  if (predecessorId === successorId) return true;
  const visited = new Set(), stack = [successorId];
  while (stack.length) {
    const cur = stack.pop();
    if (cur === predecessorId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const { rows } = await pool.query('SELECT successor_id FROM task_dependencies WHERE predecessor_id=$1', [cur]);
    rows.forEach(r => stack.push(r.successor_id));
  }
  return false;
}

// ── FR-GAT: Gantt data ────────────────────────────────────────
router.get('/:id/gantt', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: tRows } = await pool.query(
      `SELECT pt.*,
         COALESCE(json_agg(json_build_object('userId',ta.user_id,'userName',ta.user_name))
           FILTER (WHERE ta.id IS NOT NULL),'[]') AS assignees_json
       FROM project_tasks pt LEFT JOIN task_assignees ta ON ta.task_id=pt.id
       WHERE pt.project_id=$1 GROUP BY pt.id ORDER BY pt.seq_order ASC`,
      [req.params.id]
    );
    const { rows: dRows } = await pool.query(
      `SELECT td.* FROM task_dependencies td
       JOIN project_tasks pt ON pt.id=td.predecessor_id WHERE pt.project_id=$1`,
      [req.params.id]
    );
    const tasks = buildTree(tRows.map(r => ({ ...taskToApi(r), assignees: r.assignees_json||[] })));
    res.json({ tasks, dependencies: dRows });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── FR-SCH-015..020: Critical Path ───────────────────────────
router.get('/:id/critical-path', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: tRows } = await pool.query('SELECT * FROM project_tasks WHERE project_id=$1 ORDER BY seq_order ASC', [req.params.id]);
    const { rows: dRows } = await pool.query(
      `SELECT td.* FROM task_dependencies td JOIN project_tasks pt ON pt.id=td.predecessor_id WHERE pt.project_id=$1`, [req.params.id]
    );
    const tasks = tRows.map(taskToApi);
    const dur = {}, es = {}, ee = {}, ls = {}, le = {}, float = {};
    tasks.forEach(t => { dur[t.id]=parseInt(t.duration)||1; es[t.id]=0; });

    const inDeg = {}, adj = {};
    tasks.forEach(t => { inDeg[t.id]=0; adj[t.id]=[]; });
    dRows.forEach(d => { inDeg[d.successor_id]=(inDeg[d.successor_id]||0)+1; adj[d.predecessor_id].push(d); });

    const queue = tasks.filter(t => !inDeg[t.id]).map(t => t.id), order = [];
    while (queue.length) {
      const cur = queue.shift(); order.push(cur);
      (adj[cur]||[]).forEach(dep => {
        es[dep.successor_id]=Math.max(es[dep.successor_id]||0,(es[cur]||0)+dur[cur]+(dep.lag_days||0));
        if (--inDeg[dep.successor_id]===0) queue.push(dep.successor_id);
      });
    }
    tasks.forEach(t => { ee[t.id]=(es[t.id]||0)+dur[t.id]; });
    const projEnd = Math.max(...Object.values(ee), 1);
    tasks.forEach(t => { le[t.id]=projEnd; });
    [...order].reverse().forEach(id => {
      ls[id]=(le[id]||projEnd)-dur[id];
      (adj[id]||[]).forEach(dep => {
        le[id]=Math.min(le[id]||projEnd,(ls[dep.successor_id]||0)-(dep.lag_days||0));
        ls[id]=le[id]-dur[id];
      });
      float[id]=(ls[id]||0)-(es[id]||0);
    });
    const criticalPath = tasks.filter(t => (float[t.id]||0)===0).map(t => t.id);
    res.json({ criticalPath, floats:float, earliestStart:es, earliestEnd:ee, projectDuration:projEnd, calculatedAt:new Date().toISOString() });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── FR-DSH-001..010: Project Dashboard ───────────────────────
router.get('/:id/dashboard', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [proj] } = await pool.query('SELECT * FROM projects WHERE id=$1', [req.params.id]);
    if (!proj) return res.status(404).json({ error: 'Not found' });
    const { rows: tRows } = await pool.query('SELECT * FROM project_tasks WHERE project_id=$1', [req.params.id]);
    const allFlat = flattenTree(buildTree(tRows.map(taskToApi)));
    const leafTasks = allFlat.filter(t => !allFlat.some(x => x.parentId === t.id));
    const now = new Date();
    const endDate = proj.end_date ? new Date(proj.end_date) : null;
    const slipDays = endDate && endDate < now ? Math.ceil((now-endDate)/86400000) : 0;
    const stateCounts = {};
    TASK_STATES.forEach(s => { stateCounts[s]=0; });
    leafTasks.forEach(t => { stateCounts[t.state]=(stateCounts[t.state]||0)+1; });
    const lateTasks = leafTasks.filter(t => t.endDate && new Date(t.endDate)<now && t.state!=='Completed');
    const milestones = (proj.milestones||[]);
    const doneMilestones = milestones.filter(m => m.completed);
    const topLevelTasks = buildTree(tRows.map(taskToApi)).map(t => ({
      id:t.id, name:t.name, state:t.state, progress:t.progress, startDate:t.startDate, endDate:t.endDate
    }));
    res.json({
      progress: proj.progress||0,
      lifecycleState: proj.lifecycle_state||'Draft',
      slipDays,
      lateTasksPct: leafTasks.length?Math.round((lateTasks.length/leafTasks.length)*100):0,
      totalTasks: leafTasks.length,
      stateCounts,
      milestonesPct: milestones.length?Math.round((doneMilestones.length/milestones.length)*100):100,
      topLevelTasks,
      allTasksByState: Object.entries(stateCounts).map(([state,count])=>({state,count})),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Helpers ───────────────────────────────────────────────────
async function bubbleParentState(pool, projectId, parentId, userName, ip) {
  try {
    const { rows: [parent] } = await pool.query('SELECT * FROM project_tasks WHERE id=$1', [parentId]);
    if (!parent) return;
    const { rows: children } = await pool.query('SELECT * FROM project_tasks WHERE parent_id=$1', [parentId]);
    const derived = deriveTaskState(taskToApi(parent), children.map(taskToApi));

    // FR-TSK-034/037: Recalculate parent % complete as average of children % complete
    const childrenProgress = children.map(c => c.progress || 0);
    const avgProgress = childrenProgress.length
      ? Math.round(childrenProgress.reduce((s,v)=>s+v,0) / childrenProgress.length)
      : parent.progress || 0;

    const updates = [];
    const params = [];
    if (derived !== parent.state) {
      params.push(derived); updates.push(`state=$${params.length}`);
      await addAuditEntry(pool, userName,'tasks','state_change',parentId,
        JSON.stringify({previous_value:{state:parent.state},new_value:{state:derived}}),ip);
    }
    if (avgProgress !== (parent.progress || 0)) {
      params.push(avgProgress); updates.push(`progress=$${params.length}`);
    }
    if (updates.length) {
      params.push(parentId);
      await pool.query(`UPDATE project_tasks SET ${updates.join(',')},updated_at=NOW() WHERE id=$${params.length}`, params);
    }
    if (parent.parent_id) await bubbleParentState(pool, projectId, parent.parent_id, userName, ip);
  } catch (_) {}
}

// FR-TSK-033: Round project progress DOWN to nearest 10/20/25 bracket (spec: rounds down)
function roundDownToProgressBracket(val) {
  const brackets = [0,10,20,25,30,40,50,60,70,75,80,90,100];
  let result = 0;
  for (const b of brackets) { if (b <= val) result = b; else break; }
  return result;
}

async function recalcProjectProgress(pool, projectId) {
  try {
    const { rows } = await pool.query(
      `SELECT progress,duration FROM project_tasks WHERE project_id=$1 AND parent_id IS NULL`, [projectId]
    );
    if (!rows.length) return;
    let tw=0, tp=0;
    rows.forEach(r => { const d=parseFloat(r.duration)||1; tw+=d; tp+=(r.progress||0)*d; });
    const rawPct = tw ? tp/tw : 0;
    // Spec: rounds DOWN to nearest available bracket (10,20,25,30,etc.)
    const rounded = roundDownToProgressBracket(rawPct);
    await pool.query('UPDATE projects SET progress=$1,updated_at=NOW() WHERE id=$2', [rounded, projectId]);
    // Also recalculate actual dates from task states
    await recalcProjectActualDates(pool, projectId);
  } catch (_) {}
}

// Auto-derive project actual_start and actual_end from task states:
// actual_start = set to today when first task transitions to In Work (if not already set)
// actual_end   = set to today when ALL tasks are Completed; cleared if any task reverts
async function recalcProjectActualDates(pool, projectId) {
  try {
    const { rows: tasks } = await pool.query(
      `SELECT state, actual_start FROM project_tasks WHERE project_id=$1`, [projectId]
    );
    if (!tasks.length) return;

    // Get current project actual dates
    const { rows: [proj] } = await pool.query(
      `SELECT actual_start, actual_end FROM projects WHERE id=$1`, [projectId]
    );
    if (!proj) return;

    const today = new Date().toISOString().split('T')[0];
    const updates = [];
    const params = [];

    // actual_start: set when any task is In Work or beyond and not already set
    const anyStarted = tasks.some(t => ['In Work','In Approval','Completed'].includes(t.state));
    if (anyStarted && !proj.actual_start) {
      params.push(today);
      updates.push(`actual_start=$${params.length}`);
    } else if (!anyStarted && proj.actual_start) {
      // All tasks reverted to Draft/To Do — clear actual_start
      updates.push(`actual_start=NULL`);
    }

    // actual_end: set when all tasks are Completed; clear otherwise
    const allCompleted = tasks.length > 0 && tasks.every(t => t.state === 'Completed');
    if (allCompleted && !proj.actual_end) {
      params.push(today);
      updates.push(`actual_end=$${params.length}`);
    } else if (!allCompleted && proj.actual_end) {
      updates.push(`actual_end=NULL`);
    }

    if (updates.length) {
      params.push(projectId);
      await pool.query(`UPDATE projects SET ${updates.join(',')},updated_at=NOW() WHERE id=$${params.length}`, params);
    }
  } catch (_) {}
}

// Enovia behaviour: when a new incomplete task is added to a Completed/In Approval project,
// revert the project lifecycle back to "In Work" and clear actual_end.
async function revertProjectIfIncomplete(pool, projectId, io) {
  try {
    const { rows: [proj] } = await pool.query(
      `SELECT lifecycle_state FROM projects WHERE id=$1`, [projectId]
    );
    if (!proj) return;
    // Only act if project was considered done
    if (!['Completed','In Approval'].includes(proj.lifecycle_state)) return;

    // Check if any task is NOT completed
    const { rows: tasks } = await pool.query(
      `SELECT state FROM project_tasks WHERE project_id=$1`, [projectId]
    );
    const hasIncomplete = tasks.some(t => t.state !== 'Completed');
    if (!hasIncomplete) return;

    // Revert to In Work and clear actual_end
    const { rows: [updated] } = await pool.query(
      `UPDATE projects SET lifecycle_state='In Work', actual_end=NULL, updated_at=NOW() WHERE id=$1 RETURNING *`,
      [projectId]
    );
    if (updated && io) io.emit('project:updated', {
      id: updated.id, lifecycleState: 'In Work', actualEnd: null,
      actualStart: updated.actual_start || null,
    });
  } catch (_) {}
}

// FR-TSK-034/037: Recalculate parent task % complete using duration-weighted average
// Spec: Sum of (% Complete * Duration) for all subtasks divided by the sum of subtask durations
async function bubbleParentProgress(pool, parentId) {
  try {
    const { rows: children } = await pool.query(
      'SELECT progress, duration FROM project_tasks WHERE parent_id=$1', [parentId]
    );
    if (!children.length) return;
    let totalWeight = 0, totalWeighted = 0;
    children.forEach(c => {
      const d = parseFloat(c.duration) || 1;
      totalWeight += d;
      totalWeighted += (c.progress || 0) * d;
    });
    const weighted = totalWeight ? totalWeighted / totalWeight : 0;
    // Spec: rounds DOWN to nearest available bracket
    const rounded = roundDownToProgressBracket(weighted);
    await pool.query('UPDATE project_tasks SET progress=$1,updated_at=NOW() WHERE id=$2', [rounded, parentId]);
    // Recurse up the tree
    const { rows: [par] } = await pool.query('SELECT parent_id FROM project_tasks WHERE id=$1', [parentId]);
    if (par && par.parent_id) await bubbleParentProgress(pool, par.parent_id);
  } catch (_) {}
}

module.exports = router;
