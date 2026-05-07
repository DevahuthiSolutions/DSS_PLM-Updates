// ============================================================
// DSS PLM — Documents Route  (DB-per-Tenant + DB File Storage)
// Files stored as BYTEA in document_versions.file_data
//
// Changes:
//  - isAdminUser() helper for user-scoped visibility.
//  - GET /: non-admins only see documents where they are owner or assigned.
//  - POST /: stores assignedUsers in assigned_users JSONB; notifies each user.
//  - PUT /:id: updates assigned_users; notifies newly added users.
// ============================================================
'use strict';

const express = require('express');
const multer  = require('multer');
const crypto  = require('crypto');
const {
  getTenantPool, camelizeRows, camelizeRow, nextDocNumber,
  addActivity, addAuditEntry, canTransition, getDocumentWithHistory,
  createNotification,
} = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const { convertToPdf }  = require('../utils/convertToPdf');
const { extractText }   = require('../utils/textExtractor');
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

// ── Multer — memory storage (files go to DB, not disk) ────────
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
  'application/octet-stream',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }, // 100 MB for DB storage
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIMES.has(file.mimetype)) return cb(null, true);
    const ext = require('path').extname(file.originalname).toLowerCase();
    if (['.dwg','.dxf','.step','.stp','.iges','.igs','.prt','.asm'].includes(ext)) return cb(null, true);
    cb(new Error(`File type not allowed: ${file.mimetype}`));
  },
});

function computeChecksumFromBuffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function humanSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B','KB','MB','GB'];
  let i = 0; let n = bytes;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(1)} ${units[i]}`;
}

// ── GET all documents ─────────────────────────────────────────
router.get('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { q, status, type, sort } = req.query;
    const conditions = [];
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

    // User-scoped visibility: non-admins only see their own / assigned documents
    if (!isAdminUser(req.user)) {
      params.push(req.user.id);
      const p = params.length;
      conditions.push(`(d.owner_id = $${p} OR d.assigned_users @> jsonb_build_array($${p}::text))`);
    }

    const where   = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderBy = sort === 'title' ? 'd.title ASC' : 'd.updated_at DESC';
    const { rows } = await pool.query(
      `SELECT d.*,
              (SELECT COUNT(*)::int FROM document_versions dv WHERE dv.document_id = d.id) AS version_count,
              (SELECT CASE WHEN dv2.file_data IS NOT NULL THEN true ELSE false END
               FROM document_versions dv2 WHERE dv2.document_id = d.id
               ORDER BY dv2.version_number DESC LIMIT 1) AS has_file
       FROM documents d
       ${where}
       ORDER BY ${orderBy}`,
      params
    );
    res.json(camelizeRows(rows));
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET single document ───────────────────────────────────────
router.get('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const doc = await getDocumentWithHistory(pool, req.params.id);
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    res.json(doc);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET compare two versions ──────────────────────────────────
router.get('/:id/versions/compare', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { v1, v2 } = req.query;
    if (!v1 || !v2) return res.status(400).json({ error: 'v1 and v2 query params required' });

    const { rows } = await pool.query(
      `SELECT id, version_id, version_number, major_version, minor_version,
              revision_label, change_description, created_by, file_size, checksum,
              original_filename, file_mime_type,
              CASE WHEN file_data IS NOT NULL THEN true ELSE false END AS has_file,
              created_at
       FROM document_versions
       WHERE document_id = $1 AND version_number IN ($2, $3)
       ORDER BY version_number ASC`,
      [req.params.id, parseInt(v1), parseInt(v2)]
    );
    if (rows.length < 2) return res.status(404).json({ error: 'One or both versions not found' });

    const { rows: [docRow] } = await pool.query(
      `SELECT title, document_number FROM documents WHERE id = $1`,
      [req.params.id]
    );
    res.json({
      documentId:    req.params.id,
      documentTitle: docRow?.title,
      version1:      camelizeRow(rows[0]),
      version2:      camelizeRow(rows[1]),
      differences: {
        revisionLabel:     rows[0].revision_label    !== rows[1].revision_label,
        changeDescription: rows[0].change_description !== rows[1].change_description,
        fileSize:          rows[0].file_size          !== rows[1].file_size,
        checksum:          rows[0].checksum           !== rows[1].checksum,
        hasFileChange:     rows[0].has_file           !== rows[1].has_file,
      },
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET download a specific version ──────────────────────────
router.get('/:id/versions/:versionNum/download', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ver] } = await pool.query(
      `SELECT dv.* FROM document_versions dv
       JOIN documents d ON d.id = dv.document_id
       WHERE dv.document_id = $1 AND dv.version_number = $2`,
      [req.params.id, parseInt(req.params.versionNum)]
    );
    if (!ver) return res.status(404).json({ error: 'Version not found' });
    if (!ver.file_data) return res.status(404).json({ error: 'No file attached to this version' });

    const mime     = ver.file_mime_type || 'application/octet-stream';
    const filename = ver.original_filename || `document-v${ver.version_number}`;

    // Update download stats
    await pool.query(
      `UPDATE document_versions SET download_count = download_count + 1, last_downloaded = NOW() WHERE id = $1`,
      [ver.id]
    );

    // Convert to PDF on the fly
    const asPdf = req.query.pdf === '1' || req.query.pdf === 'true';
    if (asPdf) {
      const pdfBuf  = await convertToPdf(ver.file_data, mime, filename);
      const pdfName = filename.replace(/\.[^.]+$/, '') + '.pdf';
      const safe    = pdfName.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
      res.setHeader('Content-Length', pdfBuf.length);
      return res.end(pdfBuf);
    }

    const safe = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
    res.setHeader('Content-Length', ver.file_data.length);
    res.end(ver.file_data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET inline preview (PDF/images only) ─────────────────────
router.get('/:id/versions/:versionNum/preview', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [ver] } = await pool.query(
      `SELECT dv.* FROM document_versions dv
       JOIN documents d ON d.id = dv.document_id
       WHERE dv.document_id = $1 AND dv.version_number = $2`,
      [req.params.id, parseInt(req.params.versionNum)]
    );
    if (!ver || !ver.file_data) return res.status(404).json({ error: 'No file found' });

    const mime = ver.file_mime_type || 'application/octet-stream';
    const previewable = mime === 'application/pdf' || mime.startsWith('image/');
    if (!previewable) return res.status(415).json({ error: 'Preview not supported for this file type' });

    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Content-Length', ver.file_data.length);
    res.end(ver.file_data);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST create document ──────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [{ maxNum }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxNum" FROM documents WHERE id LIKE 'DOC-%'`
    );
    const id     = `DOC-${String(maxNum + 1).padStart(4, '0')}`;
    const docNum = await nextDocNumber(pool, req.body.type || 'SOP');

    const assignedUsers = Array.isArray(req.body.assignedUsers) ? req.body.assignedUsers : [];

    const { rows: [doc] } = await pool.query(
      `INSERT INTO documents
        (id, document_number, title, type, rev, status, lifecycle_state,
         owner, owner_id, team_id, part_id, description, tags,
         confidentiality, is_controlled, retention_years, metadata, modified,
         assigned_users)
       VALUES ($1,$2,$3,$4,$5,'draft','draft',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,CURRENT_DATE,$16)
       RETURNING *`,
      [
        id, docNum,
        req.body.title,
        req.body.type    || 'SOP',
        req.body.rev     || 'Rev A',
        req.user.name,   req.user.id,
        req.body.teamId  || req.body.team_id  || null,
        req.body.partId  || req.body.part_id  || '',
        req.body.description || '',
        JSON.stringify(req.body.tags || []),
        req.body.confidentiality  || 'Internal',
        req.body.isControlled     !== undefined ? req.body.isControlled : true,
        req.body.retentionYears   || 7,
        JSON.stringify(req.body.metadata || {}),
        JSON.stringify(assignedUsers),
      ]
    );

    // Initial lifecycle history entry
    await pool.query(
      `INSERT INTO document_lifecycle_history (document_id, from_state, to_state, changed_by, changed_by_id, comment)
       VALUES ($1,'','draft',$2,$3,'Document created')`,
      [doc.id, req.user.name, req.user.id]
    );

    await addActivity(pool, 'doc', `${req.user.name} created ${doc.document_number} — ${doc.title}`, req.user.name, 'documents');
    await addAuditEntry(pool, req.user.name, 'Documents', 'Create', doc.document_number, `New: ${doc.title}`, req.ip, null, null);

    // Notify each assigned user
    for (const uid of assignedUsers) {
      await createNotification(
        pool, uid, 'assignment',
        `Document assigned: ${doc.title}`,
        `You have been assigned to document ${doc.document_number || doc.id}: ${doc.title}`,
        `documents/${doc.id}`
      );
    }

    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:created', result);
    res.status(201).json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST upload file (creates new version) ────────────────────
router.post('/:id/upload', upload.single('file'), async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    if (!req.file) return res.status(400).json({ error: 'No file provided' });

    const { rows: [doc] } = await pool.query(
      `SELECT * FROM documents WHERE id = $1`, [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const { rows: [{ maxVer }] } = await pool.query(
      `SELECT COALESCE(MAX(version_number), 0)::int AS "maxVer" FROM document_versions WHERE document_id = $1`,
      [doc.id]
    );
    const newVer    = maxVer + 1;
    const checksum  = computeChecksumFromBuffer(req.file.buffer);
    const sizeLabel = humanSize(req.file.size);
    const revLabel  = req.body.revisionLabel || doc.rev || `Rev ${String.fromCharCode(64 + newVer)}`;

    await pool.query(
      `INSERT INTO document_versions
        (document_id, version_number, major_version, minor_version,
         revision_label, change_description, created_by, created_by_id,
         file_data, file_mime_type, original_filename, file_size, checksum)
       VALUES ($1,$2,$3,0,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        doc.id, newVer, newVer,
        revLabel,
        req.body.changeDescription || req.body.change_description || `Version ${newVer} upload`,
        req.user.name, req.user.id,
        req.file.buffer,
        req.file.mimetype,
        req.file.originalname,
        sizeLabel,
        checksum,
      ]
    );

    // Extract text content from the uploaded file for full-text search
    const extracted = await extractText(req.file.buffer, req.file.mimetype, req.file.originalname);
    await pool.query(
      `UPDATE documents SET size = $1, modified = CURRENT_DATE, updated_at = NOW()
         ${extracted !== null ? ', extracted_text = $3' : ''}
       WHERE id = $2`,
      extracted !== null ? [sizeLabel, doc.id, extracted] : [sizeLabel, doc.id]
    );

    await addActivity(pool, 'doc', `${req.user.name} uploaded v${newVer} of ${doc.document_number}`, req.user.name, 'documents');
    await addAuditEntry(pool, req.user.name, 'Documents', 'Upload', doc.document_number, `v${newVer}: ${req.file.originalname} (${sizeLabel})`, req.ip, null, null);

    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:updated', result);
    res.status(201).json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST check out document ───────────────────────────────────
router.post('/:id/checkout', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [doc] } = await pool.query(
      `SELECT * FROM documents WHERE id = $1`, [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    if (doc.checked_out_by) {
      return res.status(409).json({ error: `Checked out by ${doc.checked_out_by}` });
    }

    await pool.query(
      `UPDATE documents SET checked_out_by = $1, checked_out_by_id = $2, checked_out_at = NOW(), updated_at = NOW()
       WHERE id = $3`,
      [req.user.name, req.user.id, doc.id]
    );

    await addAuditEntry(pool, req.user.name, 'Documents', 'Check Out', doc.document_number, `Checked out by ${req.user.name}`, req.ip, null, null);

    const { rows: [latestVer] } = await pool.query(
      `SELECT version_number, file_mime_type, original_filename,
              CASE WHEN file_data IS NOT NULL THEN true ELSE false END AS has_file
       FROM document_versions WHERE document_id = $1 ORDER BY version_number DESC LIMIT 1`,
      [doc.id]
    );

    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:updated', result);
    res.json({
      ...result,
      checkoutInfo: latestVer ? {
        latestVersion: latestVer.version_number,
        hasFile: latestVer.has_file,
        fileMimeType: latestVer.file_mime_type,
        originalFilename: latestVer.original_filename,
        downloadUrl: `/api/documents/${doc.id}/versions/${latestVer.version_number}/download`,
      } : null,
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST check in document ────────────────────────────────────
router.post('/:id/checkin', upload.single('file'), async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [doc] } = await pool.query(
      `SELECT * FROM documents WHERE id = $1`, [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    if (doc.checked_out_by_id !== req.user.id) {
      return res.status(403).json({ error: 'You did not check out this document' });
    }

    // ── Filename enforcement (real PLM rule) ──────────────────
    // The checked-in file must have the same name as the file that was checked out.
    if (req.file) {
      const { rows: [lastFileVer] } = await pool.query(
        `SELECT original_filename FROM document_versions
           WHERE document_id = $1 AND file_data IS NOT NULL
         ORDER BY version_number DESC LIMIT 1`,
        [doc.id]
      );

      if (lastFileVer?.original_filename) {
        const baseName = f => f.toLowerCase().replace(/\.[^.]+$/, '');
        const expectedBase = baseName(lastFileVer.original_filename);
        const uploadedBase = baseName(req.file.originalname);
        if (expectedBase !== uploadedBase) {
          return res.status(400).json({
            error: `Filename mismatch — you must check in a file with the same name as the one you checked out.`,
            detail: `Expected base name: "${expectedBase}"  ·  Got: "${uploadedBase}"`,
            expectedFilename: lastFileVer.original_filename,
            uploadedFilename: req.file.originalname,
          });
        }
      }
    }

    // If a new file was uploaded during checkin, create a new version
    if (req.file) {
      const { rows: [{ maxVer }] } = await pool.query(
        `SELECT COALESCE(MAX(version_number), 0)::int AS "maxVer" FROM document_versions WHERE document_id = $1`,
        [doc.id]
      );
      const newVer    = maxVer + 1;
      const checksum  = computeChecksumFromBuffer(req.file.buffer);
      const sizeLabel = humanSize(req.file.size);

      await pool.query(
        `INSERT INTO document_versions
          (document_id, version_number, major_version, minor_version,
           revision_label, change_description, created_by, created_by_id,
           file_data, file_mime_type, original_filename, file_size, checksum)
         VALUES ($1,$2,$3,0,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          doc.id, newVer, newVer,
          req.body.revisionLabel || doc.rev,
          req.body.changeDescription || `Check-in v${newVer}`,
          req.user.name, req.user.id,
          req.file.buffer, req.file.mimetype, req.file.originalname,
          sizeLabel, checksum,
        ]
      );
      const newRevLabel = req.body.revisionLabel || doc.rev;
      // Extract text content for full-text search on check-in
      const checkinText = await extractText(req.file.buffer, req.file.mimetype, req.file.originalname);
      await pool.query(
        `UPDATE documents SET size = $1, modified = CURRENT_DATE, rev = $3, updated_at = NOW()
           ${checkinText !== null ? ', extracted_text = $4' : ''}
         WHERE id = $2`,
        checkinText !== null ? [sizeLabel, doc.id, newRevLabel, checkinText] : [sizeLabel, doc.id, newRevLabel]
      );
    }

    // Clear checkout
    await pool.query(
      `UPDATE documents SET checked_out_by = NULL, checked_out_by_id = NULL, checked_out_at = NULL, updated_at = NOW() WHERE id = $1`,
      [doc.id]
    );

    await addAuditEntry(pool, req.user.name, 'Documents', 'Check In', doc.document_number, `Checked in by ${req.user.name}`, req.ip, null, null);

    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:updated', result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST lifecycle transition ─────────────────────────────────
router.post('/:id/transition', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { to, comment } = req.body;
    const { rows: [doc] } = await pool.query(
      `SELECT * FROM documents WHERE id = $1`, [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    if (!canTransition(doc.lifecycle_state, to)) {
      return res.status(400).json({ error: `Cannot transition from '${doc.lifecycle_state}' to '${to}'` });
    }

    const updates = [`lifecycle_state = $1`, `status = $1`, `updated_at = NOW()`];
    const params  = [to];

    if (to === 'released') {
      updates.push(`released_at = NOW()`);
    } else if (to === 'obsolete') {
      updates.push(`obsoleted_at = NOW()`);
    }

    params.push(doc.id);
    await pool.query(`UPDATE documents SET ${updates.join(', ')} WHERE id = $${params.length}`, params);

    await pool.query(
      `INSERT INTO document_lifecycle_history (document_id, from_state, to_state, changed_by, changed_by_id, comment)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [doc.id, doc.lifecycle_state, to, req.user.name, req.user.id, comment || '']
    );

    await addActivity(pool, 'doc', `${doc.document_number} → ${to} by ${req.user.name}`, req.user.name, 'documents');
    await addAuditEntry(pool, req.user.name, 'Documents', 'Lifecycle Change', doc.document_number, `${doc.lifecycle_state} → ${to}${comment ? ': ' + comment : ''}`, req.ip, { state: doc.lifecycle_state }, { state: to });

    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:updated', result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── POST start workflow ───────────────────────────────────────
router.post('/:id/workflow/start', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [doc] } = await pool.query(
      `SELECT * FROM documents WHERE id = $1`, [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });
    if (doc.current_workflow_id) {
      return res.status(409).json({ error: 'Document already has an active workflow' });
    }

    const { templateId, stepDefs } = req.body;
    const { rows: [tmpl] } = await pool.query(
      `SELECT * FROM workflow_templates WHERE id = $1`, [templateId]
    );
    if (!tmpl) return res.status(404).json({ error: 'Workflow template not found' });

    // Resolve step definitions
    let resolvedStepDefs = stepDefs || tmpl.step_defs || [];
    if (!resolvedStepDefs.length && (tmpl.steps || []).length > 0) {
      resolvedStepDefs = (tmpl.steps).map((name, i) => ({
        stepId:             `step_${String(i + 1).padStart(2, '0')}`,
        stepName:           typeof name === 'string' ? name : name.stepName || `Step ${i + 1}`,
        stepType:           'SEQUENTIAL',
        assigneeType:       'USER',
        assigneeNames:      [],
        requiredApprovals:  1,
        dueDateOffsetHours: 48,
        rejectionBehavior:  'RETURN_TO_DRAFT',
        requireComments:    false,
      }));
    }
    if (!resolvedStepDefs.length) {
      return res.status(400).json({ error: 'Workflow template has no steps configured. Add steps to the template first.' });
    }

    const steps = resolvedStepDefs.map((s, i) => ({
      ...s,
      status:    i === 0 ? 'ACTIVE' : 'PENDING',
      decisions: [],
      startedAt: i === 0 ? new Date().toISOString() : null,
      dueAt:     i === 0 ? new Date(Date.now() + (s.dueDateOffsetHours || 48) * 3600000).toISOString() : null,
    }));

    const { rows: [{ maxWfi }] } = await pool.query(
      `SELECT COALESCE(MAX(CAST(NULLIF(SPLIT_PART(id, '-', 2), '') AS INTEGER)), 0) AS "maxWfi" FROM workflow_instances WHERE id LIKE 'WFI-%'`
    );
    const wfId = `WFI-${String(maxWfi + 1).padStart(3, '0')}`;

    await pool.query(
      `INSERT INTO workflow_instances
        (id, template_id, template_name, document_id, document_title, document_number,
         status, current_step_index, initiated_by, initiated_by_id, steps)
       VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',0,$7,$8,$9)`,
      [
        wfId, tmpl.id, tmpl.name,
        doc.id, doc.title, doc.document_number,
        req.user.name, req.user.id,
        JSON.stringify(steps),
      ]
    );

    // Transition document to in_review
    await pool.query(
      `UPDATE documents SET lifecycle_state = 'in_review', status = 'in_review',
              current_workflow_id = $1, updated_at = NOW() WHERE id = $2`,
      [wfId, doc.id]
    );
    await pool.query(
      `INSERT INTO document_lifecycle_history (document_id, from_state, to_state, changed_by, changed_by_id, comment, workflow_id)
       VALUES ($1,$2,'in_review',$3,$4,'Workflow started',$5)`,
      [doc.id, doc.lifecycle_state, req.user.name, req.user.id, wfId]
    );

    await addActivity(pool, 'doc', `${req.user.name} started workflow for ${doc.document_number}`, req.user.name, 'documents');
    await addAuditEntry(pool, req.user.name, 'Documents', 'Workflow Start', doc.document_number, `Workflow: ${tmpl.name}`, req.ip, null, null);

    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:updated', result);
    res.status(201).json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── PUT update document metadata ──────────────────────────────
router.put('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const fieldMap = {
      title: 'title', type: 'type', rev: 'rev',
      owner: 'owner', ownerId: 'owner_id', owner_id: 'owner_id',
      teamId: 'team_id', team_id: 'team_id',
      partId: 'part_id', part_id: 'part_id',
      description: 'description',
      confidentiality: 'confidentiality',
      isControlled: 'is_controlled', is_controlled: 'is_controlled',
      retentionYears: 'retention_years', retention_years: 'retention_years',
    };
    const sets   = ['updated_at = NOW()'];
    const params = [];

    for (const [key, col] of Object.entries(fieldMap)) {
      if (req.body[key] !== undefined) {
        params.push(req.body[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (req.body.tags !== undefined) {
      params.push(JSON.stringify(req.body.tags));
      sets.push(`tags = $${params.length}`);
    }
    if (req.body.metadata !== undefined) {
      params.push(JSON.stringify(req.body.metadata));
      sets.push(`metadata = $${params.length}`);
    }
    // Handle assignedUsers update
    let newAssignedUsers = null;
    if (req.body.assignedUsers !== undefined) {
      newAssignedUsers = Array.isArray(req.body.assignedUsers) ? req.body.assignedUsers : [];
      params.push(JSON.stringify(newAssignedUsers));
      sets.push(`assigned_users = $${params.length}`);
    }

    // Fetch existing doc to detect newly assigned users
    const { rows: [existingDoc] } = await pool.query(
      `SELECT assigned_users, title, document_number FROM documents WHERE id = $1`, [req.params.id]
    );

    params.push(req.params.id);
    const { rows: [doc] } = await pool.query(
      `UPDATE documents SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
      params
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    // Notify newly assigned users
    if (newAssignedUsers !== null && existingDoc) {
      const oldAssigned = Array.isArray(existingDoc.assigned_users)
        ? existingDoc.assigned_users
        : (existingDoc.assigned_users ? JSON.parse(existingDoc.assigned_users) : []);
      const newlyAssigned = newAssignedUsers.filter(uid => !oldAssigned.includes(uid));
      for (const uid of newlyAssigned) {
        await createNotification(
          pool, uid, 'assignment',
          `Document assigned: ${doc.title}`,
          `You have been assigned to document ${doc.document_number || doc.id}: ${doc.title}`,
          `documents/${doc.id}`
        );
      }
    }

    await addAuditEntry(pool, req.user.name, 'Documents', 'Update', doc.document_number, 'Metadata updated', req.ip, null, null);
    const result = await getDocumentWithHistory(pool, doc.id);
    sync.onDocumentChanged(result, req.user.tenantDbName).catch(() => {});
    req.io.emit('document:updated', result);
    res.json(result);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── GET quality chain (NCRs + CAPAs linked to this document) ──
router.get('/:id/quality-chain', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [doc] } = await pool.query(
      `SELECT id, document_number, title, lifecycle_state, source_capa_id, linked_ncrs
         FROM documents WHERE id = $1`,
      [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    // NCRs that explicitly list this doc in their linked_documents JSONB array
    const { rows: ncrs } = await pool.query(
      `SELECT id, title, severity, status, disposition, linked_capa, ncr_date, qty,
              assignee, description, linked_documents
         FROM non_conformance_reports
        WHERE linked_documents @> $1::jsonb
        ORDER BY updated_at DESC`,
      [JSON.stringify([req.params.id])]
    );

    // CAPAs linked two ways:
    //   a) CAPA.linked_documents directly contains this docId
    //   b) CAPA.ncr_id matches an NCR whose linked_documents contains this docId
    //      (user created CAPA from NCR but didn't explicitly add the doc to CAPA)
    const { rows: capasA } = await pool.query(
      `SELECT id, capa_number, title, status, phase, severity, ncr_id,
              corrective_action, preventive_action, actual_close_date, linked_documents
         FROM capas
        WHERE linked_documents @> $1::jsonb
        ORDER BY updated_at DESC`,
      [JSON.stringify([req.params.id])]
    );

    // Collect NCR ids found above so we can chase their CAPAs
    const ncrIds = ncrs.map(n => n.id);
    let capasB = [];
    if (ncrIds.length > 0) {
      const { rows } = await pool.query(
        `SELECT id, capa_number, title, status, phase, severity, ncr_id,
                corrective_action, preventive_action, actual_close_date, linked_documents
           FROM capas
          WHERE ncr_id = ANY($1::text[])
            AND id != ALL($2::text[])
          ORDER BY updated_at DESC`,
        [ncrIds, capasA.map(c => c.id).length > 0 ? capasA.map(c => c.id) : ['__none__']]
      );
      capasB = rows;
    }

    // Merge and deduplicate CAPAs
    const capaMap = new Map();
    [...capasA, ...capasB].forEach(c => capaMap.set(c.id, c));
    const capas = Array.from(capaMap.values());

    // Resolve source CAPA (the one that triggered the current revision, if any)
    let sourceCapa = null;
    if (doc.source_capa_id) {
      const { rows: [sc] } = await pool.query(
        `SELECT id, capa_number, title, status, phase, severity,
                corrective_action, preventive_action, actual_close_date
           FROM capas WHERE id = $1`,
        [doc.source_capa_id]
      );
      if (sc) {
        sourceCapa = {
          id: sc.id, capaNumber: sc.capa_number, title: sc.title,
          status: sc.status, phase: sc.phase, severity: sc.severity,
          correctiveAction: sc.corrective_action,
          preventiveAction: sc.preventive_action,
          actualCloseDate: sc.actual_close_date,
        };
      }
    }

    res.json({
      documentId:     doc.id,
      documentNumber: doc.document_number,
      documentTitle:  doc.title,
      lifecycleState: doc.lifecycle_state,
      sourceCapaId:   doc.source_capa_id,
      sourceCapa,
      ncrs: ncrs.map(n => ({
        id:          n.id,
        title:       n.title,
        severity:    n.severity,
        status:      n.status,
        disposition: n.disposition,
        linkedCapa:  n.linked_capa,
        date:        n.ncr_date,
        qty:         n.qty,
        assignee:    n.assignee,
        description: n.description,
      })),
      capas: Array.from(capaMap.values()).map(c => ({
        id:               c.id,
        capaNumber:       c.capa_number,
        title:            c.title,
        status:           c.status,
        phase:            c.phase,
        severity:         c.severity,
        ncrId:            c.ncr_id,
        correctiveAction: c.corrective_action,
        preventiveAction: c.preventive_action,
        actualCloseDate:  c.actual_close_date,
      })),
    });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// ── DELETE document ───────────────────────────────────────────
router.delete('/:id', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [doc] } = await pool.query(
      `DELETE FROM documents WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    await addAuditEntry(pool, req.user.name, 'Documents', 'Delete', doc.document_number, `Deleted: ${doc.title}`, req.ip, null, null);
    sync.onEntityDeleted('plm_documents', doc.id).catch(() => {});
    req.io.emit('document:deleted', { id: doc.id });
    res.json({ success: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = router;
