// ============================================================
// PATCH for backend/src/utils/db.js
//
// FIND the existing getDocumentWithHistory function and
// REPLACE IT ENTIRELY with this version.
//
// Changes:
//   • Adds fileMimeType, originalFilename, downloadCount to
//     each version object returned
//   • Adds versionCount to the document object
// ============================================================

async function getDocumentWithHistory(id) {
  const { rows: [doc] } = await query(
    'SELECT * FROM documents WHERE id = $1 OR document_number = $1 LIMIT 1', [id]
  );
  if (!doc) return null;

  const { rows: versions } = await query(
    'SELECT * FROM document_versions WHERE document_id = $1 ORDER BY version_number', [doc.id]
  );
  const { rows: history } = await query(
    'SELECT * FROM document_lifecycle_history WHERE document_id = $1 ORDER BY changed_at', [doc.id]
  );

  const d = camelizeRow(doc);

  d.versions = versions.map(v => ({
    versionId:         v.version_id,
    versionNumber:     v.version_number,
    majorVersion:      v.major_version,
    minorVersion:      v.minor_version,
    revisionLabel:     v.revision_label,
    changeDescription: v.change_description,
    createdBy:         v.created_by,
    createdById:       v.created_by_id,
    fileUrl:           v.file_url,
    fileSize:          v.file_size,
    // NEW FIELDS ↓
    fileMimeType:      v.file_mime_type    || null,
    originalFilename:  v.original_filename || null,
    downloadCount:     v.download_count    || 0,
    isCurrent:         v.is_current        || false,
    checksum:          v.checksum          || null,
    createdAt:         v.created_at,
  }));

  // Convenience: total version count
  d.versionCount = versions.length;

  d.lifecycleHistory = history.map(h => ({
    from:       h.from_state,
    to:         h.to_state,
    by:         h.changed_by,
    byId:       h.changed_by_id,
    comment:    h.comment,
    at:         h.changed_at,
    workflowId: h.workflow_id,
  }));

  return d;
}

// ============================================================
// ALSO ADD these two lines to the initDB() DDL string
// inside the document_versions CREATE TABLE block:
//
//   file_mime_type      VARCHAR(255),
//   original_filename   VARCHAR(500),
//   is_current          BOOLEAN DEFAULT FALSE,
//   download_count      INTEGER DEFAULT 0,
//   last_downloaded     TIMESTAMPTZ,
//
// The migration.sql file handles existing databases.
// ============================================================
