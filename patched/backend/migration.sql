-- ============================================================
-- DSS PLM — Schema Migration: Multi-Tenant + DB File Storage
-- Run ONCE against your existing dss_plm database if upgrading
-- from the single-tenant version.
-- NOTE: The server now runs migrations automatically on startup.
-- ============================================================

-- Create tenants table
CREATE TABLE IF NOT EXISTS tenants (
  id          VARCHAR(20)  PRIMARY KEY,
  name        VARCHAR(255) NOT NULL,
  code        VARCHAR(50)  UNIQUE NOT NULL,
  status      VARCHAR(20)  DEFAULT 'active',
  settings    JSONB        DEFAULT '{}',
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);

-- Add default tenant for existing data
INSERT INTO tenants (id, name, code, status)
VALUES ('TNT-001', 'Acme Manufacturing Co.', 'ACME', 'active')
ON CONFLICT (code) DO NOTHING;

-- Add tenant_id to all tables (safe to run multiple times)
ALTER TABLE users                      ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE teams                      ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE team_members               ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE documents                  ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE document_versions          ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE document_lifecycle_history ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE parts                      ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE bom_entries                ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE engineering_change_requests ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE issues                     ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE non_conformance_reports    ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE capas                      ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE capa_action_items          ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE capa_rca_records           ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE projects                   ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE workflow_templates         ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE workflow_instances         ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE activities                 ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE audit_logs                 ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';
ALTER TABLE notifications              ADD COLUMN IF NOT EXISTS tenant_id VARCHAR(20) NOT NULL DEFAULT 'TNT-001';

-- File storage in database (BYTEA)
ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS file_data         BYTEA;
ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS file_mime_type    VARCHAR(255);
ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS original_filename VARCHAR(500);
ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS download_count    INTEGER DEFAULT 0;
ALTER TABLE document_versions ADD COLUMN IF NOT EXISTS last_downloaded   TIMESTAMPTZ;
ALTER TABLE document_versions ALTER COLUMN checksum TYPE VARCHAR(128);

-- Recreate doc_sequences with tenant_id in primary key
DROP TABLE IF EXISTS doc_sequences;
CREATE TABLE doc_sequences (
  prefix      VARCHAR(20)  NOT NULL,
  year_month  VARCHAR(10)  NOT NULL,
  tenant_id   VARCHAR(20)  NOT NULL DEFAULT '',
  last_seq    INTEGER DEFAULT 0,
  PRIMARY KEY (prefix, year_month, tenant_id)
);

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_documents_tenant       ON documents(tenant_id);
CREATE INDEX IF NOT EXISTS idx_parts_tenant           ON parts(tenant_id);
CREATE INDEX IF NOT EXISTS idx_issues_tenant          ON issues(tenant_id);
CREATE INDEX IF NOT EXISTS idx_ncrs_tenant            ON non_conformance_reports(tenant_id);
CREATE INDEX IF NOT EXISTS idx_capas_tenant           ON capas(tenant_id);
CREATE INDEX IF NOT EXISTS idx_ecrs_tenant            ON engineering_change_requests(tenant_id);
CREATE INDEX IF NOT EXISTS idx_projects_tenant        ON projects(tenant_id);
CREATE INDEX IF NOT EXISTS idx_wf_instances_tenant    ON workflow_instances(tenant_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant      ON audit_logs(tenant_id);
CREATE INDEX IF NOT EXISTS idx_notifications_tenant   ON notifications(tenant_id, user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_doc_versions_doc       ON document_versions(document_id);
CREATE INDEX IF NOT EXISTS idx_activities_tenant      ON activities(tenant_id, created_at DESC);

SELECT 'Multi-tenant migration complete ✅' AS status;

-- ============================================================
-- CM & Issue Tracker tables (added in v3.1)
-- These are also auto-created by the server on startup.
-- ============================================================

CREATE TABLE IF NOT EXISTS change_requests (
  id               VARCHAR(20)  PRIMARY KEY,
  title            VARCHAR(500) NOT NULL,
  description      TEXT         DEFAULT '',
  priority         VARCHAR(20)  DEFAULT 'Medium',
  status           VARCHAR(30)  DEFAULT 'draft',
  initiator        VARCHAR(255) DEFAULT '',
  initiator_id     VARCHAR(20)  DEFAULT '',
  approver         VARCHAR(255) DEFAULT '',
  approver_id      VARCHAR(20)  DEFAULT '',
  linked_parts     JSONB        DEFAULT '[]',
  linked_documents JSONB        DEFAULT '[]',
  linked_issues    JSONB        DEFAULT '[]',
  linked_cad       JSONB        DEFAULT '[]',
  linked_issue_id  VARCHAR(20)  DEFAULT '',
  revision         INTEGER      DEFAULT 1,
  deleted_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS change_actions (
  id               VARCHAR(40)  PRIMARY KEY,
  cr_id            VARCHAR(20)  NOT NULL REFERENCES change_requests(id),
  title            VARCHAR(500) NOT NULL,
  description      TEXT         DEFAULT '',
  assignee         VARCHAR(255) DEFAULT '',
  assignee_id      VARCHAR(20)  DEFAULT '',
  verifier         VARCHAR(255) DEFAULT '',
  verifier_id      VARCHAR(20)  DEFAULT '',
  status           VARCHAR(30)  DEFAULT 'draft',
  due_date         DATE,
  is_overdue       BOOLEAN      DEFAULT FALSE,
  completion_notes TEXT         DEFAULT '',
  deleted_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS change_management_issues (
  id                 VARCHAR(20)  PRIMARY KEY,
  title              VARCHAR(500) NOT NULL,
  description        TEXT         DEFAULT '',
  severity           VARCHAR(20)  DEFAULT 'Medium',
  status             VARCHAR(30)  DEFAULT 'draft',
  assignee           VARCHAR(255) DEFAULT '',
  assignee_id        VARCHAR(20)  DEFAULT '',
  reviewer           VARCHAR(255) DEFAULT '',
  reviewer_id        VARCHAR(20)  DEFAULT '',
  module             VARCHAR(50)  DEFAULT 'general',
  linked_cr_id       VARCHAR(20)  DEFAULT '',
  linked_part_id     VARCHAR(20)  DEFAULT '',
  linked_doc_id      VARCHAR(20)  DEFAULT '',
  duplicate_of       VARCHAR(20)  DEFAULT '',
  resolution_summary TEXT         DEFAULT '',
  sla_response_due   TIMESTAMPTZ,
  sla_resolve_due    TIMESTAMPTZ,
  sla_status         VARCHAR(20)  DEFAULT 'on_track',
  completed_at       TIMESTAMPTZ,
  reopen_reason      TEXT         DEFAULT '',
  deleted_at         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ  DEFAULT NOW(),
  updated_at         TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS change_management_comments (
  id          SERIAL       PRIMARY KEY,
  record_type VARCHAR(10)  NOT NULL,
  record_id   VARCHAR(40)  NOT NULL,
  author      VARCHAR(255) DEFAULT '',
  author_id   VARCHAR(20)  DEFAULT '',
  body        TEXT         NOT NULL,
  created_at  TIMESTAMPTZ  DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS change_management_attachments (
  id             SERIAL       PRIMARY KEY,
  entity_type    VARCHAR(20)  NOT NULL,
  entity_id      VARCHAR(40)  NOT NULL,
  file_name      VARCHAR(500) NOT NULL,
  file_size      VARCHAR(50)  DEFAULT '',
  file_type      VARCHAR(100) DEFAULT '',
  file_data      TEXT         NOT NULL,
  uploaded_by    VARCHAR(255) DEFAULT '',
  uploaded_by_id VARCHAR(20)  DEFAULT '',
  created_at     TIMESTAMPTZ  DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS change_management_attachments_entity_idx ON change_management_attachments(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS change_management_comments_record_idx    ON change_management_comments(record_type, record_id);
CREATE INDEX IF NOT EXISTS change_management_issues_status_idx      ON change_management_issues(status, deleted_at);
CREATE INDEX IF NOT EXISTS change_requests_status_idx ON change_requests(status, deleted_at);
CREATE INDEX IF NOT EXISTS change_actions_cr_idx     ON change_actions(cr_id, deleted_at);

-- Safe column additions for existing databases (idempotent)
ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS linked_issues JSONB DEFAULT '[]';
ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS linked_cad    JSONB DEFAULT '[]';

SELECT 'CM & Issue Tracker migration complete ✅' AS status;

-- ============================================================
-- Project & Task Management Enhancements (v7)
-- Auto-derived actual dates + project title field
-- Run ONCE if upgrading from a version without these columns
-- ============================================================
ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_start DATE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_end   DATE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS title        VARCHAR(500) DEFAULT '';

SELECT 'Project v7 migration complete ✅' AS status;
