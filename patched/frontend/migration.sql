-- ============================================================
-- DSS PLM — Schema Migration: File Upload Support
-- Run ONCE against your existing dss_plm database
-- ============================================================

-- Add missing columns to document_versions
ALTER TABLE document_versions
  ADD COLUMN IF NOT EXISTS file_mime_type    VARCHAR(255),
  ADD COLUMN IF NOT EXISTS original_filename VARCHAR(500),
  ADD COLUMN IF NOT EXISTS is_current        BOOLEAN DEFAULT FALSE;

-- Mark latest version as current for each document
UPDATE document_versions dv
SET is_current = TRUE
WHERE dv.version_number = (
  SELECT MAX(version_number)
  FROM document_versions dv2
  WHERE dv2.document_id = dv.document_id
);

-- Add upload_dir to config (informational comment)
-- Store physical files at: backend/uploads/{timestamp}-{safename}
-- file_url column stores just the filename (relative to UPLOAD_DIR)

-- Create index for faster version lookups
CREATE INDEX IF NOT EXISTS idx_doc_versions_document_id
  ON document_versions(document_id);

CREATE INDEX IF NOT EXISTS idx_doc_versions_is_current
  ON document_versions(document_id, is_current)
  WHERE is_current = TRUE;

-- Add column to track last download
ALTER TABLE document_versions
  ADD COLUMN IF NOT EXISTS download_count  INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_downloaded TIMESTAMPTZ;

-- Ensure checksum column is wide enough for SHA-256 (64 hex chars)
ALTER TABLE document_versions
  ALTER COLUMN checksum TYPE VARCHAR(128);

COMMENT ON COLUMN document_versions.file_url IS 'Filename relative to UPLOAD_DIR (e.g. 1712345678-report.pdf)';
COMMENT ON COLUMN document_versions.checksum IS 'SHA-256 hex digest of the uploaded file';
COMMENT ON COLUMN document_versions.original_filename IS 'Original filename as uploaded by user';
COMMENT ON COLUMN document_versions.is_current IS 'TRUE for the most recent version of the document';

SELECT 'Migration complete ✅' AS status;
