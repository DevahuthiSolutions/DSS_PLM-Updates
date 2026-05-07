// ============================================================
// DSS PLM — Attachments Route  (DB-per-Tenant)
// ============================================================
'use strict';

const express = require('express');
const { getTenantPool, camelizeRow, camelizeRows } = require('../utils/db');
const { authMiddleware } = require('../middleware/auth');
const router = express.Router();
router.use(authMiddleware);

router.get('/:entityType/:entityId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { entityType, entityId } = req.params;
    const { rows } = await pool.query(
      `SELECT id, entity_type, entity_id, file_name, file_size, file_type, uploaded_by, created_at FROM change_management_attachments WHERE entity_type=$1 AND entity_id=$2 ORDER BY created_at DESC`,
      [entityType, entityId]
    );
    res.json(camelizeRows(rows));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.post('/:entityType/:entityId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { entityType, entityId } = req.params;
    const { fileName, fileSize, fileType, fileData } = req.body;
    if (!fileName || !fileData) return res.status(400).json({ error: 'fileName and fileData are required' });
    const ALLOWED_TYPES = ['cr','ca','issue'];
    if (!ALLOWED_TYPES.includes(entityType)) return res.status(400).json({ error: 'Invalid entity type' });
    if (fileData.length > 7 * 1024 * 1024) return res.status(400).json({ error: 'File exceeds 5MB limit' });
    const { rows: [att] } = await pool.query(
      `INSERT INTO change_management_attachments(entity_type,entity_id,file_name,file_size,file_type,file_data,uploaded_by,uploaded_by_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,entity_type,entity_id,file_name,file_size,file_type,uploaded_by,created_at`,
      [entityType, entityId, fileName, fileSize||'', fileType||'', fileData, req.user.name, req.user.id]
    );
    res.status(201).json(camelizeRow(att));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.get('/:entityType/:entityId/:attId/download', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [att] } = await pool.query(
      `SELECT * FROM change_management_attachments WHERE id=$1 AND entity_type=$2 AND entity_id=$3`,
      [req.params.attId, req.params.entityType, req.params.entityId]
    );
    if (!att) return res.status(404).json({ error: 'Attachment not found' });
    res.json({ fileName: att.file_name, fileType: att.file_type, fileData: att.file_data });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

router.delete('/:entityType/:entityId/:attId', async (req, res) => {
  try {
    const pool = await getTenantPool(req.user.tenantDbName);
    const { rows: [att] } = await pool.query(
      `SELECT * FROM change_management_attachments WHERE id=$1 AND entity_type=$2 AND entity_id=$3`,
      [req.params.attId, req.params.entityType, req.params.entityId]
    );
    if (!att) return res.status(404).json({ error: 'Attachment not found' });
    if (att.uploaded_by_id !== req.user.id && req.user.role !== 'System Administrator') return res.status(403).json({ error: 'Only the uploader or admin can delete this attachment' });
    await pool.query(`DELETE FROM change_management_attachments WHERE id=$1`, [req.params.attId]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
