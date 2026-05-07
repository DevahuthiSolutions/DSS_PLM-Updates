// ============================================================
// DSS PLM — Parts Route  (full rewrite per prompt spec)
// ============================================================
'use strict';

const express  = require('express');
const { getTenantPool, camelizeRow, addActivity, addAuditEntry } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const sync     = require('../services/indexSyncService');
const {
  revIncrement, clonePart,
  LIFECYCLE_TRANSITIONS, canUserTransition, ensurePartTables,
} = require('../utils/partHelpers');

const router = express.Router();
router.use(authMiddleware);

function toApiPart(row) {
  const r = camelizeRow(row);
  if (!r) return null;
  r.cost       = parseFloat(r.cost) || 0;
  r.leadTime   = r.leadTime ? String(r.leadTime) : '';
  r.weight     = r.weight ? String(r.weight) : '';
  r.weightUnit = r.weightUnit || 'g';
  r.targetCost = r.targetCost != null ? parseFloat(r.targetCost) : null;
  r.sparePart  = r.sparePart === true || r.sparePart === 't';
  // partType: use part_type if set, otherwise derive from class
  r.partType   = r.partType || r.class || 'Mechanical Part';
  // Normalize old status values
  if (r.status === 'in_work') r.status = 'draft';
  if (r.status === 'frozen')  r.status = 'in_approval';
  if (r.status === 'released') r.status = 'completed';
  if (r.status === 'obsolete') r.status = 'completed';
  return r;
}
function toApiParts(rows) { return (rows || []).map(toApiPart); }

// ── GET all parts ─────────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { q, status, class: cls, material, supplier, sort = 'updated' } = req.query;
    const conds = [], params = [];
    if (q) {
      params.push(`%${q}%`);
      const p = params.length;
      conds.push(`(p.name ILIKE $${p} OR p.id ILIKE $${p} OR p.material ILIKE $${p} OR p.supplier ILIKE $${p} OR p.description ILIKE $${p} OR COALESCE(p.drawing_number,'') ILIKE $${p})`);
    }
    if (status   && status   !== 'all') { params.push(status);          conds.push(`p.status = $${params.length}`); }
    if (cls      && cls      !== 'all') { params.push(cls);             conds.push(`p.class  = $${params.length}`); }
    if (material && material !== 'all') { params.push(`%${material}%`); conds.push(`p.material ILIKE $${params.length}`); }
    if (supplier && supplier !== 'all') { params.push(`%${supplier}%`); conds.push(`p.supplier ILIKE $${params.length}`); }
    const where    = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const orderMap = { updated:'p.updated_at DESC', name:'p.name ASC', cost:'p.cost ASC', rev:'p.rev ASC' };
    const { rows } = await pool.query(`SELECT p.* FROM parts p ${where} ORDER BY ${orderMap[sort]||'p.updated_at DESC'}`, params);
    res.json(toApiParts(rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET single part ───────────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: [part] } = await pool.query(`SELECT * FROM parts WHERE id = $1`, [req.params.id]);
    if (!part) return res.status(404).json({ error: 'Part not found' });

    const { rows: bomRows } = await pool.query(
      `SELECT be.*, og.group_name as option_group_name FROM bom_entries be
       LEFT JOIN bom_option_groups og ON og.id = be.option_group_id
       WHERE be.parent_id = $1 ORDER BY be.find_no, be.id`, [req.params.id]
    );
    const bom = bomRows.map(e => ({
      id: e.id, partId: e.part_id, childId: e.part_id, name: e.name, childName: e.name, qty: e.qty, uom: e.uom, findNo: e.find_no,
      children: e.children, refDesignator: e.ref_designator||'', notes: e.notes||'',
      effectivityFrom: e.effectivity_from, effectivityTo: e.effectivity_to,
      optionGroupId: e.option_group_id, optionGroupName: e.option_group_name,
    }));

    const { rows: usedRows } = await pool.query(
      `WITH RECURSIVE wu AS (
         SELECT be.parent_id, be.qty, 0 AS depth FROM bom_entries be WHERE be.part_id = $1
         UNION ALL
         SELECT be.parent_id, be.qty, wu.depth+1 FROM bom_entries be JOIN wu ON be.part_id = wu.parent_id WHERE wu.depth < 10
       )
       SELECT DISTINCT wu.parent_id, wu.qty, p.name, p.rev, p.status FROM wu JOIN parts p ON p.id = wu.parent_id`, [req.params.id]
    );

    const { rows: relRows } = await pool.query(
      `SELECT pr.*, p.name, p.rev, p.status, p.class FROM part_relationships pr
       JOIN parts p ON p.id = pr.related_part_id WHERE pr.part_id = $1`, [req.params.id]
    );

    const { rows: revRows } = await pool.query(
      `SELECT id, rev, changed_by, change_reason, changed_at FROM part_revisions WHERE part_id = $1 ORDER BY changed_at DESC`, [req.params.id]
    );

    const { rows: mbomRows } = await pool.query(`SELECT * FROM mbom_routes WHERE part_id = $1 ORDER BY step_number`, [req.params.id]);

    let linkedEcrs = [];
    try {
      const { rows: ecrRows } = await pool.query(
        `SELECT id, title, status, priority, type FROM engineering_change_requests WHERE part_id = $1 ORDER BY updated_at DESC LIMIT 10`, [req.params.id]
      );
      linkedEcrs = ecrRows.map(camelizeRow);
    } catch {}

    res.json({
      ...toApiPart(part),
      bom,
      whereUsed: usedRows.map(r => ({ parentId: r.parent_id, parentName: r.name, rev: r.rev, status: r.status, qty: r.qty })),
      related:   relRows.map(r => ({ id: r.id, type: r.type, relatedPartId: r.related_part_id, name: r.name, rev: r.rev, status: r.status, class: r.class, effectivityDate: r.effectivity_date, approvalStatus: r.approval_status })),
      revisionHistory: revRows.map(camelizeRow),
      mbomRoutes: mbomRows.map(camelizeRow),
      linkedEcrs,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST create ───────────────────────────────────────────────
router.post('/', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Viewers cannot create parts' });
  const { uom } = req.body;
  const autoName = req.body.auto_name === true || req.body.auto_name === 'true';
  if (!autoName && !req.body.name?.trim()) return res.status(400).json({ error: 'Part name is required' });
  if (!uom?.trim())  return res.status(400).json({ error: 'Unit of Measure is required' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: [{ maxNum }] } = await pool.query(`SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM parts WHERE id LIKE 'PN-%'`);
    const id = `PN-${String(maxNum + 1).padStart(5, '0')}`;
    // Auto-name: generate name like "Part-0000001" if autoName is true
    const partName = autoName
      ? `Part-${String(maxNum + 1).padStart(7, '0')}`
      : req.body.name.trim();
    const { rows: [part] } = await pool.query(
      `INSERT INTO parts (id, name, class, part_type, rev, status, material, cost, uom, supplier, lead_time, description, weight, weight_unit, finish, drawing_number, custom_fields, target_release_date, target_cost, spare_part)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING *`,
      [id, partName,
       req.body.part_type||req.body.class||'Mechanical Part',
       req.body.part_type||req.body.class||'Mechanical Part',
       req.body.rev||'A', req.body.status||'draft',
       req.body.material||'', req.body.cost||0, req.body.uom||'Each', req.body.supplier||'',
       req.body.leadtime||req.body.lead_time||'', req.body.desc||req.body.description||'',
       req.body.weight||'', req.body.weight_unit||'g', req.body.finish||'', req.body.drawing_number||'',
       JSON.stringify(req.body.custom_fields||{}),
       req.body.target_release_date||null,
       req.body.target_cost!=null ? parseFloat(req.body.target_cost)||null : null,
       req.body.spare_part === true || req.body.spare_part === 'true']
        );
    await addActivity(pool, 'parts', `${req.user.name} created part ${part.id} — ${part.name}`, req.user.name, 'parts');
    await addAuditEntry(pool, req.user.name, 'Parts', 'Create', part.id, `New part: ${part.name}`, req.ip, null, toApiPart(part));
    sync.onPartChanged(part).catch(() => {});
    req.io.emit('part:created', toApiPart(part));
    res.status(201).json(toApiPart(part));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT update ────────────────────────────────────────────────
router.put('/:id', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Viewers cannot edit parts' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: [before] } = await pool.query(`SELECT * FROM parts WHERE id = $1`, [req.params.id]);
    if (!before) return res.status(404).json({ error: 'Part not found' });

    const newRev = revIncrement(before.rev);
    await pool.query(
      `INSERT INTO part_revisions (part_id, rev, snapshot, changed_by, change_reason) VALUES ($1,$2,$3,$4,$5)`,
      [req.params.id, before.rev, JSON.stringify(before), req.user.name, req.body.change_reason||'']
    );

    const fieldMap = {
      name:'name', class:'class', status:'status', material:'material', cost:'cost', uom:'uom',
      supplier:'supplier', leadtime:'lead_time', lead_time:'lead_time', desc:'description',
      description:'description', weight:'weight', weight_unit:'weight_unit', finish:'finish',
      drawing_number:'drawing_number', custom_fields:'custom_fields',
      target_release_date:'target_release_date', target_cost:'target_cost', spare_part:'spare_part',
    };
    const sets = [`updated_at = NOW()`, `rev = '${newRev}'`];
    const params = [];
    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(key === 'custom_fields' ? JSON.stringify(req.body[key]) : req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    params.push(req.params.id);
    const { rows: [part] } = await pool.query(`UPDATE parts SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
    await addAuditEntry(pool, req.user.name, 'Parts', 'Update', part.id, `Rev ${before.rev}→${newRev}`, req.ip, toApiPart(before), toApiPart(part));
    sync.onPartChanged(part).catch(() => {});
    req.io.emit('part:updated', toApiPart(part));
    res.json(toApiPart(part));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PATCH status ──────────────────────────────────────────────
router.patch('/:id/status', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { to, comment, esig_password } = req.body;
    const { rows: [part] } = await pool.query(`SELECT * FROM parts WHERE id = $1`, [req.params.id]);
    if (!part) return res.status(404).json({ error: 'Part not found' });
    const allowed = LIFECYCLE_TRANSITIONS[part.status] || [];
    if (!allowed.includes(to)) return res.status(400).json({ error: `Cannot transition from '${part.status}' to '${to}'` });
    if (!canUserTransition(req.user.role, to)) return res.status(403).json({ error: 'Insufficient permissions', required: 'Approver or Release Manager' });
    if (['completed', 'approved'].includes(to) && !esig_password) return res.status(400).json({ error: 'E-signature password required' });
    if (['completed', 'approved'].includes(to) && esig_password) {
      const bcrypt = require('bcryptjs');
      const { rows: [user] } = await pool.query(`SELECT password FROM users WHERE id = $1`, [req.user.id]).catch(() => ({ rows: [] }));
      if (user?.password) {
        const valid = await bcrypt.compare(esig_password, user.password);
        if (!valid) return res.status(403).json({ error: 'E-signature invalid' });
      }
    }
    const { rows: [updated] } = await pool.query(`UPDATE parts SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *`, [to, req.params.id]);
    await addAuditEntry(pool, req.user.name, 'Parts', 'Status Change', part.id, `${part.status} → ${to}: ${comment}`, req.ip, { status: part.status }, { status: to });
    await addActivity(pool, 'parts', `${req.user.name} changed ${part.id} status: ${part.status} → ${to}`, req.user.name, 'parts');
    req.io.emit('part:updated', toApiPart(updated));
    res.json(toApiPart(updated));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE ────────────────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  if (!['Admin', 'System Administrator', 'Release Manager'].includes(req.user.role)) return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [part] } = await pool.query(`DELETE FROM parts WHERE id = $1 RETURNING *`, [req.params.id]);
    if (!part) return res.status(404).json({ error: 'Not found' });
    sync.onEntityDeleted('plm_parts', part.id).catch(() => {});
    req.io.emit('part:deleted', { id: part.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST clone ────────────────────────────────────────────────
router.post('/:id/clone', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: [{ maxNum }] } = await pool.query(`SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM parts WHERE id LIKE 'PN-%'`);
    const newId = `PN-${String(maxNum + 1).padStart(5, '0')}`;
    const cloned = await clonePart(pool, req.params.id, newId, req.user.name);
    await addActivity(pool, 'parts', `${req.user.name} cloned ${req.params.id} → ${newId}`, req.user.name, 'parts');
    req.io.emit('part:created', toApiPart(cloned));
    res.status(201).json(toApiPart(cloned));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Revision snapshot ─────────────────────────────────────────
router.get('/:id/revisions/:revId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [rev] } = await pool.query(`SELECT * FROM part_revisions WHERE id = $1 AND part_id = $2`, [req.params.revId, req.params.id]);
    if (!rev) return res.status(404).json({ error: 'Revision not found' });
    res.json(camelizeRow(rev));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Related parts ─────────────────────────────────────────────
// New: POST /parts/:id/related (type in body)
router.post('/:id/related', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { related_part_id, type = 'alternate', effectivity_date, approval_status } = req.body;
    if (!['alternate','substitute','spare'].includes(type)) return res.status(400).json({ error: 'Invalid type' });
    const { rows: [rel] } = await pool.query(
      `INSERT INTO part_relationships (part_id, related_part_id, type, effectivity_date, approval_status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (part_id, related_part_id, type) DO UPDATE SET effectivity_date=$4, approval_status=$5 RETURNING *`,
      [req.params.id, related_part_id, type, effectivity_date||null, approval_status||'pending', req.user.name]
    );
    res.status(201).json(camelizeRow(rel));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Legacy: POST /parts/:id/related/:type
router.post('/:id/related/:type', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const type = req.params.type;
    if (!['alternate','substitute','spare'].includes(type)) return res.status(400).json({ error: 'Invalid type' });
    const { related_part_id, effectivity_date, approval_status } = req.body;
    const { rows: [rel] } = await pool.query(
      `INSERT INTO part_relationships (part_id, related_part_id, type, effectivity_date, approval_status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (part_id, related_part_id, type) DO UPDATE SET effectivity_date=$4, approval_status=$5 RETURNING *`,
      [req.params.id, related_part_id, type, effectivity_date||null, approval_status||'pending', req.user.name]
    );
    res.status(201).json(camelizeRow(rel));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// New: DELETE /parts/:id/related/:relId (by relationship id)
router.delete('/:id/related/:relId', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    // Try delete by relationship id first, then fallback to related_part_id
    const rid = parseInt(req.params.relId);
    if (!isNaN(rid)) {
      await pool.query(`DELETE FROM part_relationships WHERE id=$1 AND part_id=$2`, [rid, req.params.id]);
    } else {
      await pool.query(`DELETE FROM part_relationships WHERE part_id=$1 AND related_part_id=$2`, [req.params.id, req.params.relId]);
    }
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── BOM CRUD ──────────────────────────────────────────────────
router.get('/:id/bom', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `SELECT be.*, og.group_name as option_group_name FROM bom_entries be
       LEFT JOIN bom_option_groups og ON og.id = be.option_group_id
       WHERE be.parent_id = $1 ORDER BY be.find_no, be.id`, [req.params.id]
    );
    res.json(rows.map(e => ({
      id: e.id, partId: e.part_id, name: e.name, qty: e.qty, uom: e.uom, findNo: e.find_no,
      children: e.children, refDesignator: e.ref_designator||'', notes: e.notes||'',
      effectivityFrom: e.effectivity_from, effectivityTo: e.effectivity_to,
      optionGroupId: e.option_group_id, optionGroupName: e.option_group_name,
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/bom/tree', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `WITH RECURSIVE bom_tree AS (
         SELECT be.*, 0 AS depth, ARRAY[be.part_id::text] as path FROM bom_entries be WHERE be.parent_id = $1
         UNION ALL
         SELECT e.*, t.depth+1, t.path || e.part_id::text FROM bom_entries e
         JOIN bom_tree t ON e.parent_id = t.part_id WHERE NOT e.part_id = ANY(t.path)
       )
       SELECT bt.*, p.status as part_status, p.cost as part_cost, p.class as part_class, p.rev as part_rev, p.material as part_material
       FROM bom_tree bt LEFT JOIN parts p ON p.id = bt.part_id ORDER BY depth, find_no`, [req.params.id]
    );
    res.json(rows.map(e => ({
      id: e.id, partId: e.part_id, name: e.name, qty: e.qty, uom: e.uom, findNo: e.find_no,
      depth: e.depth, refDesignator: e.ref_designator||'', notes: e.notes||'',
      effectivityFrom: e.effectivity_from, effectivityTo: e.effectivity_to,
      partStatus: e.part_status, partCost: parseFloat(e.part_cost)||0,
      partClass: e.part_class, partRev: e.part_rev, partMaterial: e.part_material,
      optionGroupId: e.option_group_id,
    })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/bom', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { partId, qty, uom, findNo, refDesignator, notes, effectivityFrom, effectivityTo, optionGroupId } = req.body;
    const { rows: [childPart] } = await pool.query(`SELECT * FROM parts WHERE id = $1`, [partId]);
    if (!childPart) return res.status(404).json({ error: 'Part not found' });
    const { rows: [entry] } = await pool.query(
      `INSERT INTO bom_entries (parent_id, part_id, name, qty, uom, find_no, children, ref_designator, notes, effectivity_from, effectivity_to, option_group_id)
       VALUES ($1,$2,$3,$4,$5,$6,'[]',$7,$8,$9,$10,$11) RETURNING *`,
      [req.params.id, partId, childPart.name, qty, uom, findNo, refDesignator||'', notes||'', effectivityFrom||null, effectivityTo||null, optionGroupId||null]
    );
    await addActivity(pool, 'parts', `${req.user.name} added ${partId} to BOM of ${req.params.id}`, req.user.name, 'parts');
    req.io.emit('bom:entry:added', { parentId: req.params.id, entry: camelizeRow(entry) });
    res.status(201).json(camelizeRow(entry));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.patch('/:id/bom/:entryId', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { qty, uom, findNo, refDesignator, notes, effectivityFrom, effectivityTo } = req.body;
    const { rows: [entry] } = await pool.query(
      `UPDATE bom_entries SET qty=$1, uom=$2, find_no=$3, ref_designator=$4, notes=$5, effectivity_from=$6, effectivity_to=$7, updated_at=NOW()
       WHERE id=$8 AND parent_id=$9 RETURNING *`,
      [qty, uom, findNo, refDesignator||'', notes||'', effectivityFrom||null, effectivityTo||null, req.params.entryId, req.params.id]
    );
    if (!entry) return res.status(404).json({ error: 'BOM entry not found' });
    req.io.emit('bom:updated', { parentId: req.params.id });
    res.json(camelizeRow(entry));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id/bom/:entryId', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`DELETE FROM bom_entries WHERE id=$1 AND parent_id=$2`, [req.params.entryId, req.params.id]);
    req.io.emit('bom:entry:removed', { parentId: req.params.id, entryId: req.params.entryId });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── BOM rollup ────────────────────────────────────────────────
router.get('/:id/bom/rollup', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `WITH RECURSIVE bom_tree AS (
         SELECT be.qty::numeric, p.cost::numeric, p.lead_time, p.weight FROM bom_entries be
         JOIN parts p ON p.id = be.part_id WHERE be.parent_id = $1
         UNION ALL
         SELECT e.qty * bt.qty, p.cost, p.lead_time, p.weight FROM bom_entries e
         JOIN bom_tree bt ON e.parent_id::text = bt.part_id::text
         JOIN parts p ON p.id = e.part_id
       )
       SELECT SUM(qty * cost) AS total_cost, MAX(lead_time) AS max_lead_time,
              COUNT(*) FILTER (WHERE cost = 0) AS missing_cost_count, COUNT(*) AS total_lines
       FROM bom_tree`, [req.params.id]
    );
    const r = rows[0] || {};
    res.json({ totalCost: parseFloat(r.total_cost)||0, maxLeadTime: parseInt(r.max_lead_time)||0, missingCostCount: parseInt(r.missing_cost_count)||0, totalLines: parseInt(r.total_lines)||0 });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── BOM where-used ────────────────────────────────────────────
router.get('/:id/where-used', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `WITH RECURSIVE wu AS (
         SELECT be.parent_id, be.qty, 0 AS depth FROM bom_entries be WHERE be.part_id = $1
         UNION ALL
         SELECT be.parent_id, be.qty, wu.depth+1 FROM bom_entries be JOIN wu ON be.part_id = wu.parent_id WHERE wu.depth < 10
       )
       SELECT DISTINCT wu.parent_id, wu.qty, p.name, p.rev, p.status FROM wu JOIN parts p ON p.id = wu.parent_id`, [req.params.id]
    );
    res.json(rows.map(r => ({ parentId: r.parent_id, parentName: r.name, rev: r.rev, status: r.status, qty: r.qty })));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── BOM snapshots + compare ───────────────────────────────────
router.post('/:id/bom/snapshot', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: bomRows } = await pool.query(`SELECT * FROM bom_entries WHERE parent_id = $1`, [req.params.id]);
    const { rows: [snap] } = await pool.query(
      `INSERT INTO bom_snapshots (part_id, snapshot, label, created_by) VALUES ($1,$2,$3,$4) RETURNING *`,
      [req.params.id, JSON.stringify(bomRows), req.body.label||'', req.user.name]
    );
    res.status(201).json(camelizeRow(snap));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/bom/snapshots', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(`SELECT id, label, created_by, created_at FROM bom_snapshots WHERE part_id = $1 ORDER BY created_at DESC`, [req.params.id]);
    res.json(rows.map(camelizeRow));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.get('/:id/bom/compare', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { a, b } = req.query;
    const { rows: [snapA] } = await pool.query(`SELECT snapshot FROM bom_snapshots WHERE id=$1 AND part_id=$2`, [a, req.params.id]);
    const { rows: [snapB] } = await pool.query(`SELECT snapshot FROM bom_snapshots WHERE id=$1 AND part_id=$2`, [b, req.params.id]);
    if (!snapA || !snapB) return res.status(404).json({ error: 'Snapshot not found' });
    const toMap = arr => Object.fromEntries((arr||[]).map(e=>[e.part_id, e]));
    const mapA = toMap(snapA.snapshot); const mapB = toMap(snapB.snapshot);
    const allIds = new Set([...Object.keys(mapA), ...Object.keys(mapB)]);
    const added=[], removed=[], modified=[], unchanged=[];
    for (const id of allIds) {
      if (!mapA[id]) { added.push(mapB[id]); continue; }
      if (!mapB[id]) { removed.push(mapA[id]); continue; }
      (mapA[id].qty===mapB[id].qty && mapA[id].uom===mapB[id].uom ? unchanged : modified).push({ before: mapA[id], after: mapB[id] });
    }
    res.json({ added, removed, modified, unchanged });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── BOM export CSV ────────────────────────────────────────────
router.get('/:id/bom/export', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(
      `WITH RECURSIVE bom_tree AS (
         SELECT be.*, 0 AS depth FROM bom_entries be WHERE be.parent_id = $1
         UNION ALL
         SELECT e.*, t.depth+1 FROM bom_entries e JOIN bom_tree t ON e.parent_id = t.part_id WHERE t.depth < 20
       )
       SELECT bt.*, p.class, p.status, p.cost, p.material FROM bom_tree bt LEFT JOIN parts p ON p.id = bt.part_id ORDER BY depth, find_no`, [req.params.id]
    );
    const header = 'Depth,Find No,Part ID,Name,Qty,UOM,Ref Designator,Material,Status,Cost\n';
    const lines  = rows.map(r => `${r.depth},"${r.find_no||''}","${r.part_id}","${r.name}",${r.qty},"${r.uom}","${r.ref_designator||''}","${r.material||''}","${r.status||''}",${parseFloat(r.cost)||0}`).join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="BOM-${req.params.id}.csv"`);
    res.send(header + lines);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── mBOM routes ───────────────────────────────────────────────
router.get('/:id/mbom', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows } = await pool.query(`SELECT * FROM mbom_routes WHERE part_id = $1 ORDER BY step_number`, [req.params.id]);
    res.json(rows.map(camelizeRow));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/:id/mbom', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { step_number, operation, work_centre, setup_time, cycle_time, notes } = req.body;
    const { rows: [r] } = await pool.query(
      `INSERT INTO mbom_routes (part_id, step_number, operation, work_centre, setup_time, cycle_time, notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.params.id, step_number, operation, work_centre, setup_time||0, cycle_time||0, notes||'']
    );
    res.status(201).json(camelizeRow(r));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.put('/:id/mbom/:routeId', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { step_number, operation, work_centre, setup_time, cycle_time, notes } = req.body;
    const { rows: [r] } = await pool.query(
      `UPDATE mbom_routes SET step_number=$1, operation=$2, work_centre=$3, setup_time=$4, cycle_time=$5, notes=$6, updated_at=NOW() WHERE id=$7 AND part_id=$8 RETURNING *`,
      [step_number, operation, work_centre, setup_time, cycle_time, notes, req.params.routeId, req.params.id]
    );
    if (!r) return res.status(404).json({ error: 'Route not found' });
    res.json(camelizeRow(r));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/:id/mbom/:routeId', async (req, res) => {
  if (req.user.role === 'Viewer') return res.status(403).json({ error: 'Insufficient permissions' });
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`DELETE FROM mbom_routes WHERE id=$1 AND part_id=$2`, [req.params.routeId, req.params.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Option groups ─────────────────────────────────────────────
router.post('/:id/bom/option-groups', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: [g] } = await pool.query(
      `INSERT INTO bom_option_groups (part_id, group_name, is_required) VALUES ($1,$2,$3) RETURNING *`,
      [req.params.id, req.body.group_name, !!req.body.is_required]
    );
    res.status(201).json(camelizeRow(g));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── Saved searches ────────────────────────────────────────────
router.get('/saved-searches', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows } = await pool.query(`SELECT * FROM saved_searches WHERE module='parts' AND (user_id=$1 OR is_shared=true) ORDER BY created_at DESC`, [req.user.id]);
    res.json(rows.map(camelizeRow));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.post('/saved-searches', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await ensurePartTables(pool);
    const { rows: [s] } = await pool.query(
      `INSERT INTO saved_searches (user_id, module, name, filters, is_shared) VALUES ($1,'parts',$2,$3,$4) RETURNING *`,
      [req.user.id, req.body.name, JSON.stringify(req.body.filters||{}), !!req.body.is_shared]
    );
    res.status(201).json(camelizeRow(s));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

router.delete('/saved-searches/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    await pool.query(`DELETE FROM saved_searches WHERE id=$1 AND user_id=$2`, [req.params.id, req.user.id]);
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
