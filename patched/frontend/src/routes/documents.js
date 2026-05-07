// ============================================================
// DSS PLM — Documents Route  (PostgreSQL + File Upload)
// Adds: multer file upload, SHA-256, versioning on re-upload,
//       file download, inline preview, version comparison
// ============================================================
'use strict';

const express  = require('express');
const multer   = require('multer');
const path     = require('path');
const fs       = require('fs');
const crypto   = require('crypto');
const {
  query, camelizeRows, camelizeRow, nextDocNumber,
  addActivity, addAuditEntry, canTransition, getDocumentWithHistory,
} = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');

const router = express.Router();
router.use(authMiddleware);

// ── Upload directory ──────────────────────────────────────────
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

// ── Multer config — disk storage with safe filenames ─────────
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ts   = Date.now();
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${ts}-${safe}`);
  },
});

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml',
  'text/plain', 'text/csv',
  'application/zip', 'application/x-zip-compressed',
  'application/octet-stream', // DWG / STEP / IGES
]);

const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 }, // 500 MB
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES.has(file.mimetype)) return cb(null, true);
    // Allow common CAD extensions regardless of MIME
    const ext = path.extname(file.originalname).toLowerCase();
    if (['.dwg','.dxf','.step','.stp','.iges','.igs','.prt','.asm'].includes(ext)) return cb(null, true);
    cb(new Error(`File type not allowed: ${file.mimetype}`));
  },
});

// ── SHA-256 checksum ──────────────────────────────────────────
function computeChecksum(filePath) {
  return new Promise((resolve, reject) => {
    const hash   = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end',  ()    => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function humanSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B','KB','MB','GB'];
  let i = 0;
  let n = bytes;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(1)} ${units[i]}`;
}

// ── GET all documents ─────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const { q, status, type, sort } = req.query;
    const conditions = ['1=1'];
    const params     = [];

    if (q) {
      params.push(`%${q}%`);
      const p = params.length;
      conditions.push(`(d.title ILIKE $${p} OR d.document_number ILIKE $${p} OR d.id ILIKE $${p} OR d.owner ILIKE $${p})`);
    }
    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`d.lifecycle_state = $${params.length}`);
    }
    if (type && type !== 'all') {
      params.push(type);
      conditions.push(`d.type = $${params.length}`);
    }

    const orderBy = sort === 'title' ? 'd.title ASC' : 'd.updated_at DESC';
    const { rows } = await query(
      `SELECT d.*,
              (SELECT COUNT(*)::int FROM document_versions dv WHERE dv.document_id = d.id) AS version_count,
              (SELECT dv2.file_url FROM document_versions dv2 WHERE dv2.document_id = d.id ORDER BY dv2.version_number DESC LIMIT 1) AS latest_file_url
       FROM documents d
       WHERE ${conditions.join(' AND ')}
       ORDER BY ${orderBy}`,
      params
    );
    res.json(camelizeRows(rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET single document (with versions + lifecycle history) ───
router.get('/:id', async (req, res) => {
  try {
    const doc = await getDocumentWithHistory(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json(doc);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET compare two versions ──────────────────────────────────
router.get('/:id/versions/compare', async (req, res) => {
  try {
    const { v1, v2 } = req.query;
    if (!v1 || !v2) return res.status(400).json({ error: 'v1 and v2 query params required' });

    const { rows } = await query(
      `SELECT * FROM document_versions WHERE document_id = $1 AND version_number IN ($2, $3)
       ORDER BY version_number ASC`,
      [req.params.id, parseInt(v1), parseInt(v2)]
    );
    if (rows.length < 2) return res.status(404).json({ error: 'One or both versions not found' });

    const doc = await query('SELECT title, document_number FROM documents WHERE id = $1', [req.params.id]);
    res.json({
      documentId:    req.params.id,
      documentTitle: doc.rows[0]?.title,
      version1:      camelizeRow(rows[0]),
      version2:      camelizeRow(rows[1]),
      differences: {
        revisionLabel:      rows[0].revision_label      !== rows[1].revision_label,
        changeDescription:  rows[0].change_description  !== rows[1].change_description,
        fileSize:           rows[0].file_size            !== rows[1].file_size,
        checksum:           rows[0].checksum             !== rows[1].checksum,
        hasFileChange:      rows[0].file_url             !== rows[1].file_url,
      },
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET download a specific version's file ────────────────────
router.get('/:id/versions/:versionNum/download', async (req, res) => {
  try {
    const { rows: [ver] } = await query(
      `SELECT dv.*, d.title FROM document_versions dv
       JOIN documents d ON d.id = dv.document_id
       WHERE dv.document_id = $1 AND dv.version_number = $2`,
      [req.params.id, parseInt(req.params.versionNum)]
    );
    if (!ver) return res.status(404).json({ error: 'Version not found' });
    if (!ver.file_url) return res.status(404).json({ error: 'No file attached to this version' });

    const filePath = path.join(UPLOAD_DIR, ver.file_url);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found on disk' });

    await addAuditEntry(
      req.user.name, 'Documents', 'Download',
      ver.document_id,
      `Downloaded version ${ver.version_number}`,
      req.ip
    );

    const ext      = path.extname(ver.file_url);
    const safeName = `${req.params.id}_v${ver.version_number}${ext}`;
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('Content-Type', ver.file_mime_type || 'application/octet-stream');
    res.sendFile(filePath);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET inline file preview (PDF/images) ─────────────────────
router.get('/:id/versions/:versionNum/preview', async (req, res) => {
  try {
    const { rows: [ver] } = await query(
      `SELECT * FROM document_versions WHERE document_id = $1 AND version_number = $2`,
      [req.params.id, parseInt(req.params.versionNum)]
    );
    if (!ver || !ver.file_url) return res.status(404).json({ error: 'No file' });

    const filePath = path.join(UPLOAD_DIR, ver.file_url);
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not on disk' });

    const mime = ver.file_mime_type || 'application/octet-stream';
    const previewable = mime === 'application/pdf' || mime.startsWith('image/') || mime === 'text/plain';
    if (!previewable) return res.status(415).json({ error: 'File type not previewable inline', mimeType: mime });

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', 'inline');
    res.sendFile(filePath);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST create document (metadata only) ─────────────────────
router.post('/', async (req, res) => {
  try {
    const { rows: [{ cnt }] } = await query('SELECT COUNT(*)::int AS cnt FROM documents');
    const id     = `DOC-${String(cnt + 1).padStart(4, '0')}`;
    const docNum = await nextDocNumber(req.body.type || 'SOP');
    const today  = new Date().toISOString().slice(0, 10);

    const { rows: [doc] } = await query(
      `INSERT INTO documents
        (id, document_number, title, type, rev, status, lifecycle_state,
         owner, owner_id, team_id, part_id, description, tags, size,
         modified, confidentiality, is_controlled, retention_years, metadata)
       VALUES ($1,$2,$3,$4,$5,'draft','draft',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
       RETURNING *`,
      [
        id, docNum,
        req.body.title, req.body.type || 'SOP', req.body.rev || 'Rev A',
        req.user.name, req.user.id,
        req.body.teamId || null,
        req.body.partId || '',
        req.body.description || '',
        JSON.stringify(req.body.tags || []),
        req.body.size || '0 KB',
        today,
        req.body.confidentiality || 'Internal',
        req.body.isControlled !== undefined ? req.body.isControlled : true,
        req.body.retentionYears || 7,
        JSON.stringify(req.body.metadata || {}),
      ]
    );

    // Initial version (no file yet)
    await query(
      `INSERT INTO document_versions
        (document_id, version_number, major_version, minor_version,
         revision_label, change_description, created_by, created_by_id)
       VALUES ($1, 1, 1, 0, $2, 'Initial version', $3, $4)`,
      [id, req.body.rev || 'Rev A', req.user.name, req.user.id]
    );

    await query(
      `INSERT INTO document_lifecycle_history
        (document_id, from_state, to_state, changed_by, changed_by_id, comment)
       VALUES ($1, '', 'draft', $2, $3, 'Document created')`,
      [id, req.user.name, req.user.id]
    );

    await addActivity('doc', `${req.user.name} created ${docNum} — ${doc.title}`, req.user.name, 'documents');
    await addAuditEntry(req.user.name, 'Documents', 'Create', docNum, `New document: ${doc.title}`, req.ip);

    const full = await getDocumentWithHistory(id);
    req.io.emit('doc:created', full);
    res.status(201).json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST upload file — attaches to latest version ─────────────
// This is a SEPARATE endpoint so file upload doesn't collide with JSON
router.post('/:id/upload', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file provided' });

  try {
    const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!doc) {
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ error: 'Document not found' });
    }

    // Compute checksum
    const checksum = await computeChecksum(req.file.path);
    const fileUrl  = req.file.filename; // relative to UPLOAD_DIR
    const fileSize = humanSize(req.file.size);

    // Get current version count
    const { rows: [{ cnt }] } = await query(
      'SELECT COUNT(*)::int AS cnt FROM document_versions WHERE document_id = $1', [doc.id]
    );

    // Create new version with file
    const newVerNum = cnt + 1;
    const revLabel  = req.body.revisionLabel || doc.rev || 'Rev A';

    await query(
      `INSERT INTO document_versions
        (document_id, version_number, major_version, minor_version,
         revision_label, change_description, created_by, created_by_id,
         file_url, file_size, file_mime_type, checksum, original_filename)
       VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        doc.id, newVerNum, newVerNum - 1,
        revLabel,
        req.body.changeDescription || `File uploaded — ${req.file.originalname}`,
        req.user.name, req.user.id,
        fileUrl, fileSize, req.file.mimetype, checksum,
        req.file.originalname,
      ]
    );

    // Update document size
    await query(
      `UPDATE documents SET size = $1, modified = $2, updated_at = NOW() WHERE id = $3`,
      [fileSize, new Date().toISOString().slice(0, 10), doc.id]
    );

    await addActivity('doc', `${req.user.name} uploaded file to ${doc.document_number || doc.id} (v${newVerNum})`, req.user.name, 'documents');
    await addAuditEntry(
      req.user.name, 'Documents', 'File Upload',
      doc.document_number || doc.id,
      `Uploaded ${req.file.originalname} → v${newVerNum}, SHA-256: ${checksum.slice(0, 16)}...`,
      req.ip
    );

    const full = await getDocumentWithHistory(doc.id);
    req.io.emit('doc:updated', full);
    res.status(201).json({ ...full, uploadedVersion: newVerNum, checksum, fileSize });
  } catch (err) {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: err.message });
  }
});

// ── PUT update document metadata ──────────────────────────────
router.put('/:id', async (req, res) => {
  try {
    const { rows: [existing] } = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!existing) return res.status(404).json({ error: 'Document not found' });

    if (existing.checked_out_by_id && existing.checked_out_by_id !== req.user.id) {
      return res.status(409).json({ error: `Document is checked out by ${existing.checked_out_by}` });
    }

    const allowed = ['title','type','rev','description','tags','size','confidentiality','is_controlled','retention_years','part_id','team_id','metadata'];
    const sets    = [`modified = $1`, `updated_at = NOW()`];
    const params  = [new Date().toISOString().slice(0, 10)];

    for (const [key, val] of Object.entries(req.body)) {
      const col = key.replace(/([A-Z])/g, '_$1').toLowerCase();
      if (!allowed.includes(col)) continue;
      params.push((['tags','metadata'].includes(col)) ? JSON.stringify(val) : val);
      sets.push(`${col} = $${params.length}`);
    }

    params.push(req.params.id);
    const { rows: [doc] } = await query(
      `UPDATE documents SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );

    await addAuditEntry(req.user.name, 'Documents', 'Update', doc.document_number || doc.id, 'Metadata updated', req.ip);
    const full = await getDocumentWithHistory(doc.id);
    req.io.emit('doc:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST lifecycle state transition ───────────────────────────
router.post('/:id/transition', async (req, res) => {
  try {
    const { to, comment } = req.body;
    const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const from = doc.lifecycle_state || 'draft';
    if (!canTransition(from, to)) {
      return res.status(400).json({ error: `Transition ${from} → ${to} not permitted` });
    }

    const extraSets = [];
    const params    = [to, to, new Date().toISOString().slice(0, 10)];
    if (to === 'released') { extraSets.push(`released_at = NOW()`); }
    if (to === 'obsolete') { extraSets.push(`obsoleted_at = NOW()`); }
    if (to === 'in_review') { extraSets.push(`checked_out_by = NULL, checked_out_by_id = NULL, checked_out_at = NULL`); }

    params.push(req.params.id);
    const { rows: [updated] } = await query(
      `UPDATE documents
       SET lifecycle_state = $1, status = $2, modified = $3, updated_at = NOW()
          ${extraSets.length ? ', ' + extraSets.join(', ') : ''}
       WHERE id = $${params.length}
       RETURNING *`,
      params
    );

    await query(
      `INSERT INTO document_lifecycle_history
        (document_id, from_state, to_state, changed_by, changed_by_id, comment)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [doc.id, from, to, req.user.name, req.user.id, comment || '']
    );

    const label = to.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    await addActivity('doc', `${req.user.name} transitioned ${updated.document_number || updated.id} to ${label}`, req.user.name, 'documents');
    await addAuditEntry(req.user.name, 'Documents', 'Lifecycle Transition', updated.document_number || updated.id, `${from} → ${to}`, req.ip, { lifecycleState: from }, { lifecycleState: to });

    const full = await getDocumentWithHistory(doc.id);
    req.io.emit('doc:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST check-out document ───────────────────────────────────
router.post('/:id/checkout', async (req, res) => {
  try {
    const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    if (doc.checked_out_by) return res.status(409).json({ error: `Checked out by ${doc.checked_out_by}` });

    const { rows: [updated] } = await query(
      `UPDATE documents
       SET checked_out_by = $1, checked_out_by_id = $2, checked_out_at = NOW(), updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [req.user.name, req.user.id, req.params.id]
    );

    await addAuditEntry(req.user.name, 'Documents', 'Checkout', updated.document_number || updated.id, 'Document checked out', req.ip);
    const full = await getDocumentWithHistory(doc.id);
    req.io.emit('doc:updated', full);
    res.json(full);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST check-in (creates version; optionally uploads file) ──
router.post('/:id/checkin', upload.single('file'), async (req, res) => {
  try {
    const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Not found' });

    if (doc.checked_out_by_id && doc.checked_out_by_id !== req.user.id) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(403).json({ error: 'Only the user who checked out can check in' });
    }

    const { rows: [{ cnt }] } = await query(
      'SELECT COUNT(*)::int AS cnt FROM document_versions WHERE document_id = $1', [doc.id]
    );
    const newVerNum = cnt + 1;

    // Prepare file info if a file was uploaded
    let fileUrl      = null;
    let fileMime     = null;
    let fileSizeStr  = null;
    let checksum     = null;
    let origFilename = null;

    if (req.file) {
      checksum     = await computeChecksum(req.file.path);
      fileUrl      = req.file.filename;
      fileMime     = req.file.mimetype;
      fileSizeStr  = humanSize(req.file.size);
      origFilename = req.file.originalname;
    }

    const changeDesc = req.body.changeDescription || (req.file ? `Updated — ${req.file.originalname}` : 'Checked in');
    const revLabel   = req.body.revisionLabel || `Rev ${String.fromCharCode(64 + newVerNum)}`;

    await query(
      `UPDATE documents
       SET checked_out_by = NULL, checked_out_by_id = NULL, checked_out_at = NULL,
           modified = $1, updated_at = NOW()
           ${fileSizeStr ? `, size = '${fileSizeStr}'` : ''}
       WHERE id = $2`,
      [new Date().toISOString().slice(0, 10), doc.id]
    );

    await query(
      `INSERT INTO document_versions
        (document_id, version_number, major_version, minor_version, revision_label,
         change_description, created_by, created_by_id,
         file_url, file_size, file_mime_type, checksum, original_filename)
       VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        doc.id, newVerNum, newVerNum - 1,
        revLabel, changeDesc,
        req.user.name, req.user.id,
        fileUrl, fileSizeStr, fileMime, checksum, origFilename,
      ]
    );

    const details = fileUrl
      ? `Checked in v${newVerNum} with file ${origFilename}, SHA-256: ${checksum.slice(0,16)}...`
      : `Checked in v${newVerNum} without file change`;

    await addAuditEntry(req.user.name, 'Documents', 'Checkin', doc.document_number || doc.id, details, req.ip);
    await addActivity('doc', `${req.user.name} checked in ${doc.document_number || doc.id} — v${newVerNum}`, req.user.name, 'documents');

    const full = await getDocumentWithHistory(doc.id);
    req.io.emit('doc:updated', full);
    res.json(full);
  } catch (err) {
    if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    res.status(500).json({ error: err.message });
  }
});

// ── POST initiate approval workflow ───────────────────────────
router.post('/:id/workflow/start', async (req, res) => {
  try {
    const { rows: [doc] } = await query('SELECT * FROM documents WHERE id = $1', [req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const templateId = req.body.templateId || 'WF-001';
    const { rows: [template] } = await query('SELECT * FROM workflow_templates WHERE id = $1', [templateId]);
    if (!template) return res.status(404).json({ error: 'Workflow template not found' });

    const { rows: [{ cnt }] } = await query('SELECT COUNT(*)::int AS cnt FROM workflow_instances');
    const wfId = `WFI-${String(cnt + 1).padStart(3, '0')}`;
    const now  = new Date();

    const stepDefs = template.step_defs || [];
    const steps = stepDefs.map((sd, idx) => ({
      stepId:            sd.stepId,
      stepName:          sd.stepName,
      stepType:          sd.stepType,
      assigneeIds:       sd.assigneeIds,
      assigneeNames:     sd.assigneeNames,
      status:            idx === 0 ? 'ACTIVE' : 'PENDING',
      decisions:         [],
      requiredApprovals: sd.requiredApprovals,
      startedAt:         idx === 0 ? now.toISOString() : null,
      dueAt:             new Date(now.getTime() + (sd.dueDateOffsetHours || 48) * 3600000).toISOString(),
      rejectionBehavior: sd.rejectionBehavior,
    }));

    const { rows: [instance] } = await query(
      `INSERT INTO workflow_instances
        (id, template_id, template_name, document_id, document_title, document_number,
         status, current_step_index, initiated_by, initiated_by_id, initiated_at, steps)
       VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',0,$7,$8,$9,$10) RETURNING *`,
      [wfId, template.id, template.name, doc.id, doc.title, doc.document_number || doc.id,
       req.user.name, req.user.id, now.toISOString(), JSON.stringify(steps)]
    );

    await query(
      `UPDATE documents SET lifecycle_state = 'in_review', status = 'in_review',
       current_workflow_id = $1, updated_at = NOW() WHERE id = $2`,
      [wfId, doc.id]
    );

    await addActivity('doc', `${req.user.name} submitted ${doc.document_number || doc.id} for approval`, req.user.name, 'documents');
    req.io.emit('workflow:started', instance);
    res.status(201).json(instance);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE document ───────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    // Delete physical files first
    const { rows: versions } = await query(
      'SELECT file_url FROM document_versions WHERE document_id = $1 AND file_url IS NOT NULL',
      [req.params.id]
    );
    for (const v of versions) {
      const fp = path.join(UPLOAD_DIR, v.file_url);
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }

    const { rows: [doc] } = await query('DELETE FROM documents WHERE id = $1 RETURNING *', [req.params.id]);
    if (!doc) return res.status(404).json({ error: 'Not found' });
    await addAuditEntry(req.user.name, 'Documents', 'Delete', doc.document_number || doc.id, 'Document deleted', req.ip);
    req.io.emit('doc:deleted', { id: doc.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
