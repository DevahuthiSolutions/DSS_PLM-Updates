// ============================================================
// DSS PLM — Database Layer  (v7  Module-Based Schema Init)
// Platform DB: dss_plm          → tenants table only
// Tenant DBs:  dss_plm_<code>   → all PLM tables, NO tenant_id
//
// Changes in v7:
//  - Imports initCoreSchema, initModuleSchemas, ALL_MODULE_KEYS
//    from config/moduleSchemas.js for modular table creation.
//  - createTenantDatabase now accepts optional enabledModules param.
//  - initTenantDB delegates to core + all module schemas (backwards compat).
//  - initModuleSchemas exported for use in tenants route (add-module).
// ============================================================
'use strict';

const { Pool } = require('pg');
const { v4: uuidv4 } = require('uuid');
const {
  DOC_PREFIX_MAP,
  LIFECYCLE_TRANSITIONS,
  PLATFORM_POOL_SIZE,
  TENANT_POOL_SIZE,
} = require('../config/constants');
const {
  initCoreSchema,
  initModuleSchemas,
  ALL_MODULE_KEYS,
} = require('../config/moduleSchemas');

// ── DB connection config (shared base) ───────────────────────
const dbBase = {
  host:     process.env.PGHOST     || 'localhost',
  port:     parseInt(process.env.PGPORT || '5432'),
  user:     process.env.PGUSER     || 'postgres',
  password: process.env.PGPASSWORD || 'postgres',
  max:                    PLATFORM_POOL_SIZE,
  idleTimeoutMillis:      30000,
  connectionTimeoutMillis:5000,
};

// ── Platform Pool ─────────────────────────────────────────────
const platformPool = new Pool({ ...dbBase, database: process.env.PGDATABASE || 'dss_plm' });
platformPool.on('error', err => console.error('❌  Platform pool error:', err.message));

const platformQuery = (text, params) => platformPool.query(text, params);

// ── Tenant Pool Cache ─────────────────────────────────────────
const tenantPools = new Map();

async function getTenantPool(dbName) {
  if (tenantPools.has(dbName)) return tenantPools.get(dbName);
  const pool = new Pool({ ...dbBase, database: dbName, max: TENANT_POOL_SIZE });
  pool.on('error', err => console.error(`❌  Pool error [${dbName}]:`, err.message));
  tenantPools.set(dbName, pool);
  return pool;
}

// ── Camelization Helpers ──────────────────────────────────────
function camelize(str) { return str.replace(/_([a-z])/g, (_, c) => c.toUpperCase()); }
function camelizeRow(row) {
  if (!row) return null;
  const out = {};
  for (const key of Object.keys(row)) out[camelize(key)] = row[key];
  return out;
}
function camelizeRows(rows) { return (rows || []).map(camelizeRow); }

// ── Lifecycle helpers (state machine imported from constants) ──
function canTransition(from, to) { return (LIFECYCLE_TRANSITIONS[from] || []).includes(to); }

async function nextDocNumber(pool, type) {
  // Case-insensitive lookup so 'sop', 'SOP', 'Sop' all resolve correctly
  const typeKey = (type || '').trim();
  const prefix  = DOC_PREFIX_MAP[typeKey] ||
    Object.entries(DOC_PREFIX_MAP).find(([k]) => k.toLowerCase() === typeKey.toLowerCase())?.[1] ||
    'DOC';
  const yearMonth = new Date().toISOString().slice(0, 7).replace('-', '');
  const { rows } = await pool.query(
    `INSERT INTO doc_sequences (prefix, year_month, last_seq)
     VALUES ($1, $2, 1)
     ON CONFLICT (prefix, year_month)
     DO UPDATE SET last_seq = doc_sequences.last_seq + 1
     RETURNING last_seq`,
    [prefix, yearMonth]
  );
  return `${prefix}-${yearMonth}-${String(rows[0].last_seq).padStart(4, '0')}`;
}

// ── Activity Logger (pool-scoped) ─────────────────────────────
async function addActivity(pool, type, text, user, module) {
  try {
    await pool.query(
      `INSERT INTO activities (id, type, text, user_name, module) VALUES ($1,$2,$3,$4,$5)`,
      [uuidv4(), type, text, user, module]
    );
  } catch {}
}

// ── Audit Logger (pool-scoped, immutable) ────────────────────
async function addAuditEntry(pool, user, module, action, obj, detail, ip = '127.0.0.1', prev, next) {
  try {
    await pool.query(
      `INSERT INTO audit_logs (id, user_name, module, action, object_ref, detail, ip_address, previous_value, new_value)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [uuidv4(), user, module, action, obj, detail, ip,
        prev ? JSON.stringify(prev) : null,
        next ? JSON.stringify(next) : null]
    );
  } catch {}
}

// ── Notification Creator (pool-scoped) ───────────────────────
// requiresAction = true → notification stays until explicitly dismissed OR task completed.
// Use for assignment notifications (CR, issue, CAPA approvals, etc.)
async function createNotification(pool, userId, category, title, message, link = '', requiresAction = false) {
  try {
    await pool.query(
      `INSERT INTO notifications (id, user_id, category, title, message, link, requires_action)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [uuidv4(), userId, category, title, message, link, requiresAction]
    );
  } catch {}
}

// ── Platform DB Schema ────────────────────────────────────────
async function initPlatformDB() {
  // Create tenants table if it doesn't exist yet
  await platformPool.query(`
    CREATE TABLE IF NOT EXISTS tenants (
      id               VARCHAR(20)  PRIMARY KEY,
      name             VARCHAR(255) NOT NULL,
      code             VARCHAR(50)  UNIQUE NOT NULL,
      db_name          VARCHAR(100),
      status           VARCHAR(20)  DEFAULT 'active',
      enabled_services JSONB        DEFAULT '[]',
      created_at       TIMESTAMPTZ  DEFAULT NOW()
    )
  `);
  // Migration: add db_name column for existing installations that pre-date the DB-per-tenant model
  await platformPool.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS db_name VARCHAR(100)`);
  await platformPool.query(`ALTER TABLE tenants ADD COLUMN IF NOT EXISTS enabled_services JSONB DEFAULT '[]'`);
  // Auto-populate db_name for any tenant that doesn't have it yet
  await platformPool.query(`
    UPDATE tenants
    SET db_name = 'dss_plm_' || LOWER(REGEXP_REPLACE(code, '[^a-zA-Z0-9]', '_', 'g'))
    WHERE db_name IS NULL OR db_name = ''
  `);
  console.log('✅  Platform DB ready (tenants table)');
}

// ── Tenant DB Schema (NO tenant_id anywhere) ──────────────────
// Backwards-compatible: initializes core + ALL module schemas.
// New tenants should use createTenantDatabase(dbName, enabledModules) instead.
async function initTenantDB(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS doc_sequences (
      prefix      VARCHAR(20) NOT NULL,
      year_month  VARCHAR(10) NOT NULL,
      last_seq    INTEGER     DEFAULT 0,
      PRIMARY KEY (prefix, year_month)
    );

    CREATE TABLE IF NOT EXISTS users (
      id                 VARCHAR(20)  PRIMARY KEY,
      name               VARCHAR(255) NOT NULL,
      email              VARCHAR(255) NOT NULL UNIQUE,
      password           VARCHAR(255),
      role               VARCHAR(100),
      dept               VARCHAR(100),
      team_id            VARCHAR(20),
      status             VARCHAR(20)  DEFAULT 'active',
      permissions        JSONB        DEFAULT '[]',
      avatar             VARCHAR(10),
      last_login         TIMESTAMPTZ,
      notification_prefs JSONB        DEFAULT '{}',
      is_super_admin     BOOLEAN      DEFAULT FALSE,
      created_at         TIMESTAMPTZ  DEFAULT NOW(),
      updated_at         TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS teams (
      id          VARCHAR(20)  PRIMARY KEY,
      name        VARCHAR(255) NOT NULL,
      code        VARCHAR(20),
      description TEXT,
      type        VARCHAR(50)  DEFAULT 'custom',
      is_active   BOOLEAN      DEFAULT TRUE,
      created_at  TIMESTAMPTZ  DEFAULT NOW(),
      updated_at  TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS team_members (
      id        SERIAL      PRIMARY KEY,
      team_id   VARCHAR(20) NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      user_id   VARCHAR(20) NOT NULL,
      user_name VARCHAR(255),
      role      VARCHAR(100),
      UNIQUE (team_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS roles (
      id          VARCHAR(20)  PRIMARY KEY,
      name        VARCHAR(100) NOT NULL,
      code        VARCHAR(50)  UNIQUE,
      description TEXT         DEFAULT '',
      permissions JSONB        DEFAULT '{}',
      is_system   BOOLEAN      DEFAULT FALSE,
      is_active   BOOLEAN      DEFAULT TRUE,
      created_at  TIMESTAMPTZ  DEFAULT NOW(),
      updated_at  TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS documents (
      id                  VARCHAR(20)  PRIMARY KEY,
      document_number     VARCHAR(80),
      title               VARCHAR(500) NOT NULL,
      type                VARCHAR(50)  DEFAULT 'SOP',
      rev                 VARCHAR(20)  DEFAULT 'Rev A',
      status              VARCHAR(50)  DEFAULT 'draft',
      lifecycle_state     VARCHAR(50)  DEFAULT 'draft',
      owner               VARCHAR(255),
      owner_id            VARCHAR(20),
      team_id             VARCHAR(20),
      part_id             VARCHAR(20)  DEFAULT '',
      description         TEXT         DEFAULT '',
      tags                JSONB        DEFAULT '[]',
      size                VARCHAR(50)  DEFAULT '0 KB',
      modified            DATE,
      confidentiality     VARCHAR(50)  DEFAULT 'Internal',
      is_controlled       BOOLEAN      DEFAULT TRUE,
      retention_years     INTEGER      DEFAULT 7,
      checked_out_by      VARCHAR(255),
      checked_out_by_id   VARCHAR(20),
      checked_out_at      TIMESTAMPTZ,
      released_at         TIMESTAMPTZ,
      obsoleted_at        TIMESTAMPTZ,
      current_workflow_id VARCHAR(20),
      metadata            JSONB        DEFAULT '{}',
      created_at          TIMESTAMPTZ  DEFAULT NOW(),
      updated_at          TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS document_versions (
      id                 SERIAL       PRIMARY KEY,
      version_id         UUID         DEFAULT gen_random_uuid(),
      document_id        VARCHAR(20)  NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      version_number     INTEGER      DEFAULT 1,
      major_version      INTEGER      DEFAULT 1,
      minor_version      INTEGER      DEFAULT 0,
      revision_label     VARCHAR(20)  DEFAULT 'Rev A',
      change_description TEXT,
      created_by         VARCHAR(255),
      created_by_id      VARCHAR(20),
      file_url           TEXT,
      file_data          BYTEA,
      file_mime_type     VARCHAR(255),
      original_filename  VARCHAR(500),
      file_size          VARCHAR(50),
      checksum           VARCHAR(128),
      download_count     INTEGER      DEFAULT 0,
      last_downloaded    TIMESTAMPTZ,
      created_at         TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS document_lifecycle_history (
      id            SERIAL      PRIMARY KEY,
      document_id   VARCHAR(20) NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      from_state    VARCHAR(50),
      to_state      VARCHAR(50),
      changed_by    VARCHAR(255),
      changed_by_id VARCHAR(20),
      comment       TEXT,
      workflow_id   VARCHAR(20),
      changed_at    TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS parts (
      id          VARCHAR(20)   PRIMARY KEY,
      name        VARCHAR(500)  NOT NULL,
      class       VARCHAR(50)   DEFAULT 'Mechanical',
      rev         VARCHAR(20)   DEFAULT 'A',
      status      VARCHAR(50)   DEFAULT 'draft',
      material    VARCHAR(255)  DEFAULT '',
      cost        NUMERIC(12,2) DEFAULT 0,
      uom         VARCHAR(20)   DEFAULT 'Each',
      supplier    VARCHAR(255)  DEFAULT '',
      lead_time   INTEGER       DEFAULT 0,
      description TEXT          DEFAULT '',
      weight      VARCHAR(50)   DEFAULT '',
      finish      VARCHAR(100)  DEFAULT '',
      created_at  TIMESTAMPTZ   DEFAULT NOW(),
      updated_at  TIMESTAMPTZ   DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bom_entries (
      id         SERIAL        PRIMARY KEY,
      parent_id  VARCHAR(20)   NOT NULL,
      part_id    VARCHAR(20),
      name       VARCHAR(500),
      qty        NUMERIC(12,3),
      uom        VARCHAR(20),
      find_no    VARCHAR(20),
      children   JSONB         DEFAULT '[]',
      created_at TIMESTAMPTZ   DEFAULT NOW(),
      updated_at TIMESTAMPTZ   DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS engineering_change_requests (
      id             VARCHAR(20)  PRIMARY KEY,
      title          VARCHAR(500) NOT NULL,
      priority       VARCHAR(20)  DEFAULT 'Medium',
      status         VARCHAR(50)  DEFAULT 'draft',
      part_id        VARCHAR(20)  DEFAULT '',
      requested_by   VARCHAR(255),
      requested_date DATE,
      type           VARCHAR(100) DEFAULT 'Design Change',
      description    TEXT         DEFAULT '',
      impact         TEXT         DEFAULT '',
      created_at     TIMESTAMPTZ  DEFAULT NOW(),
      updated_at     TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS issues (
      id           VARCHAR(20)  PRIMARY KEY,
      title        VARCHAR(500) NOT NULL,
      severity     VARCHAR(20)  DEFAULT 'Medium',
      status       VARCHAR(50)  DEFAULT 'open',
      assignee     VARCHAR(255),
      assignee_id  VARCHAR(20),
      module       VARCHAR(50)  DEFAULT 'general',
      created_date DATE,
      description  TEXT         DEFAULT '',
      linked_ecr   VARCHAR(20)  DEFAULT '',
      created_at   TIMESTAMPTZ  DEFAULT NOW(),
      updated_at   TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS non_conformance_reports (
      id          VARCHAR(20)  PRIMARY KEY,
      title       VARCHAR(500) NOT NULL,
      severity    VARCHAR(20)  DEFAULT 'Major',
      status      VARCHAR(50)  DEFAULT 'open',
      assignee    VARCHAR(255),
      assignee_id VARCHAR(20),
      part_id     VARCHAR(20)  DEFAULT '',
      ncr_date    DATE,
      qty         INTEGER      DEFAULT 1,
      disposition VARCHAR(100) DEFAULT 'Hold',
      description TEXT         DEFAULT '',
      linked_capa VARCHAR(20)  DEFAULT '',
      created_at  TIMESTAMPTZ  DEFAULT NOW(),
      updated_at  TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS capas (
      id                  VARCHAR(20)  PRIMARY KEY,
      capa_number         VARCHAR(50),
      title               VARCHAR(500) NOT NULL,
      type                VARCHAR(50)  DEFAULT 'Corrective',
      source              VARCHAR(50)  DEFAULT 'Internal',
      severity            VARCHAR(20)  DEFAULT 'Major',
      ncr_id              VARCHAR(20)  DEFAULT '',
      owner               VARCHAR(255),
      owner_id            VARCHAR(20),
      team_id             VARCHAR(20),
      status              VARCHAR(50)  DEFAULT 'open',
      phase               VARCHAR(100) DEFAULT 'Problem Definition',
      due_date            DATE,
      actual_close_date   DATE,
      description         TEXT         DEFAULT '',
      root_cause          TEXT         DEFAULT '',
      corrective_action   TEXT         DEFAULT '',
      preventive_action   TEXT         DEFAULT '',
      containment_action  TEXT         DEFAULT '',
      effectiveness_check TEXT         DEFAULT '',
      linked_documents    JSONB        DEFAULT '[]',
      affected_parts      JSONB        DEFAULT '[]',
      d3                  TEXT         DEFAULT '',
      d5                  TEXT         DEFAULT '',
      d6                  TEXT         DEFAULT '',
      created_at          TIMESTAMPTZ  DEFAULT NOW(),
      updated_at          TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS capa_action_items (
      id               SERIAL      PRIMARY KEY,
      action_id        UUID        DEFAULT gen_random_uuid(),
      capa_id          VARCHAR(20) NOT NULL REFERENCES capas(id) ON DELETE CASCADE,
      action_type      VARCHAR(50) DEFAULT 'CORRECTIVE',
      description      TEXT,
      assigned_to      VARCHAR(255),
      assigned_to_id   VARCHAR(20),
      due_date         DATE,
      status           VARCHAR(20) DEFAULT 'OPEN',
      completion_notes TEXT,
      completed_at     TIMESTAMPTZ,
      verified_by      VARCHAR(255),
      verified_at      TIMESTAMPTZ,
      created_at       TIMESTAMPTZ DEFAULT NOW(),
      updated_at       TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS capa_rca_records (
      id         SERIAL      PRIMARY KEY,
      rca_id     UUID        DEFAULT gen_random_uuid(),
      capa_id    VARCHAR(20) NOT NULL REFERENCES capas(id) ON DELETE CASCADE,
      method     VARCHAR(20) DEFAULT '5whys',
      data       JSONB       DEFAULT '{}',
      created_by VARCHAR(255),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS projects (
      id          VARCHAR(20)   PRIMARY KEY,
      name        VARCHAR(500)  NOT NULL,
      code        VARCHAR(50),
      type        VARCHAR(100)  DEFAULT 'New Product Development',
      pm          VARCHAR(255),
      pm_id       VARCHAR(20),
      start_date  DATE,
      end_date    DATE,
      progress    INTEGER       DEFAULT 0,
      status      VARCHAR(50)   DEFAULT 'on-track',
      description TEXT          DEFAULT '',
      budget      NUMERIC(14,2) DEFAULT 0,
      spent       NUMERIC(14,2) DEFAULT 0,
      team        JSONB         DEFAULT '[]',
      phase       VARCHAR(100)  DEFAULT 'Planning',
      milestones  JSONB         DEFAULT '[]',
      created_at  TIMESTAMPTZ   DEFAULT NOW(),
      updated_at  TIMESTAMPTZ   DEFAULT NOW()
    );

    -- Extend projects with lifecycle/schedule columns (FR-PRJ-015, idempotent)
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS lifecycle_state VARCHAR(50)  DEFAULT 'Draft';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS schedule_from   VARCHAR(10)  DEFAULT 'start';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS base_currency   VARCHAR(10)  DEFAULT 'USD';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_start    DATE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_end      DATE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS title           VARCHAR(500) DEFAULT '';

    -- Ensure project_tasks has title column (migration for existing databases)
    ALTER TABLE project_tasks ADD COLUMN IF NOT EXISTS title VARCHAR(500) DEFAULT '';

    -- Project tasks (FR-TSK, hierarchical)
    CREATE TABLE IF NOT EXISTS project_tasks (
      id            VARCHAR(50)  PRIMARY KEY,
      project_id    VARCHAR(20)  NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      parent_id     VARCHAR(50)  DEFAULT NULL,
      name          VARCHAR(500) NOT NULL,
      title         VARCHAR(500) DEFAULT '',
      type          VARCHAR(50)  DEFAULT 'Task',
      state         VARCHAR(50)  DEFAULT 'Draft',
      assignee      VARCHAR(255) DEFAULT '',
      progress      INTEGER      DEFAULT 0,
      duration      VARCHAR(20)  DEFAULT '',
      start_date    DATE,
      end_date      DATE,
      description   TEXT         DEFAULT '',
      seq_order     INTEGER      DEFAULT 0,
      constraint_type  VARCHAR(50)  DEFAULT 'ASAP',
      constraint_date  DATE,
      needs_approval   BOOLEAN      DEFAULT FALSE,
      is_optional      BOOLEAN      DEFAULT FALSE,
      actual_start     DATE,
      actual_end       DATE,
      owner_id         VARCHAR(20),
      policy           VARCHAR(50)  DEFAULT 'Project Task',
      created_at    TIMESTAMPTZ  DEFAULT NOW(),
      updated_at    TIMESTAMPTZ  DEFAULT NOW()
    );

    -- Task dependencies (FR-DB-003)
    CREATE TABLE IF NOT EXISTS task_dependencies (
      id               SERIAL       PRIMARY KEY,
      predecessor_id   VARCHAR(50)  NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      successor_id     VARCHAR(50)  NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      dependency_type  VARCHAR(5)   DEFAULT 'FS',
      lag_days         INTEGER      DEFAULT 0,
      UNIQUE(predecessor_id, successor_id)
    );

    -- Task assignees (FR-DB-004)
    CREATE TABLE IF NOT EXISTS task_assignees (
      id                 SERIAL       PRIMARY KEY,
      task_id            VARCHAR(50)  NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      user_id            VARCHAR(20)  NOT NULL,
      user_name          VARCHAR(255),
      allocation_percent INTEGER      DEFAULT 100,
      role               VARCHAR(100) DEFAULT '',
      UNIQUE(task_id, user_id)
    );

    -- Project members (FR-MBR-001)
    CREATE TABLE IF NOT EXISTS project_members (
      id           SERIAL       PRIMARY KEY,
      project_id   VARCHAR(20)  NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      user_id      VARCHAR(20)  NOT NULL,
      user_name    VARCHAR(255),
      access_level VARCHAR(20)  DEFAULT 'Reader',
      role         VARCHAR(100) DEFAULT '',
      comments     TEXT         DEFAULT '',
      added_at     TIMESTAMPTZ  DEFAULT NOW(),
      UNIQUE(project_id, user_id)
    );

    -- Project templates (FR-TPL)
    CREATE TABLE IF NOT EXISTS project_templates (
      id              VARCHAR(20)  PRIMARY KEY,
      name            VARCHAR(500) NOT NULL,
      description     TEXT         DEFAULT '',
      type            VARCHAR(100) DEFAULT 'New Product Development',
      schedule_from   VARCHAR(10)  DEFAULT 'start',
      version         INTEGER      DEFAULT 1,
      is_active       BOOLEAN      DEFAULT TRUE,
      created_by      VARCHAR(20),
      created_by_name VARCHAR(255),
      created_at      TIMESTAMPTZ  DEFAULT NOW(),
      updated_at      TIMESTAMPTZ  DEFAULT NOW()
    );

    -- Template tasks (FR-TPL-008, no dates, duration-based, hierarchical)
    CREATE TABLE IF NOT EXISTS template_tasks (
      id              VARCHAR(50)  PRIMARY KEY,
      template_id     VARCHAR(20)  NOT NULL REFERENCES project_templates(id) ON DELETE CASCADE,
      parent_id       VARCHAR(50)  DEFAULT NULL,
      name            VARCHAR(500) NOT NULL,
      type            VARCHAR(50)  DEFAULT 'Task',
      duration        VARCHAR(20)  DEFAULT '1',
      description     TEXT         DEFAULT '',
      seq_order       INTEGER      DEFAULT 0,
      constraint_type VARCHAR(50)  DEFAULT 'ASAP',
      needs_approval  BOOLEAN      DEFAULT FALSE,
      is_optional     BOOLEAN      DEFAULT FALSE,
      policy          VARCHAR(50)  DEFAULT 'Project Task',
      created_at      TIMESTAMPTZ  DEFAULT NOW(),
      updated_at      TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS workflow_templates (
      id             VARCHAR(20)  PRIMARY KEY,
      name           VARCHAR(255),
      description    TEXT,
      steps          JSONB        DEFAULT '[]',
      step_defs      JSONB        DEFAULT '[]',
      is_active      BOOLEAN      DEFAULT TRUE,
      used_by        VARCHAR(100),
      document_types JSONB        DEFAULT '[]',
      is_default     BOOLEAN      DEFAULT FALSE,
      created_at     TIMESTAMPTZ  DEFAULT NOW(),
      updated_at     TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS workflow_instances (
      id                 VARCHAR(20)  PRIMARY KEY,
      template_id        VARCHAR(20),
      template_name      VARCHAR(255),
      document_id        VARCHAR(20),
      document_title     VARCHAR(500),
      document_number    VARCHAR(80),
      status             VARCHAR(20)  DEFAULT 'ACTIVE',
      current_step_index INTEGER      DEFAULT 0,
      initiated_by       VARCHAR(255),
      initiated_by_id    VARCHAR(20),
      initiated_at       TIMESTAMPTZ  DEFAULT NOW(),
      completed_at       TIMESTAMPTZ,
      steps              JSONB        DEFAULT '[]',
      created_at         TIMESTAMPTZ  DEFAULT NOW(),
      updated_at         TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS activities (
      id         UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
      type       VARCHAR(50),
      text       TEXT,
      user_name  VARCHAR(255),
      module     VARCHAR(50),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id             UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
      user_name      VARCHAR(255),
      user_id        VARCHAR(20),
      module         VARCHAR(100),
      action         VARCHAR(100),
      object_ref     VARCHAR(200),
      detail         TEXT,
      ip_address     VARCHAR(45),
      previous_value JSONB,
      new_value      JSONB,
      created_at     TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id         UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
      user_id    VARCHAR(20),
      category   VARCHAR(50),
      title      VARCHAR(255),
      message    TEXT,
      link       VARCHAR(500),
      is_read    BOOLEAN     DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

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
      linked_issue_id  VARCHAR(20)  DEFAULT '',
      revision         INTEGER      DEFAULT 1,
      fast_track        BOOLEAN      DEFAULT FALSE,
      fast_track_reason TEXT         DEFAULT '',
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

    -- Idempotent migration: add fast_track columns to existing tenant DBs
    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='change_requests' AND column_name='fast_track') THEN
        ALTER TABLE change_requests ADD COLUMN fast_track BOOLEAN DEFAULT FALSE;
        ALTER TABLE change_requests ADD COLUMN fast_track_reason TEXT DEFAULT '';
      END IF;
    END $$;

    -- Quality chain linking columns (idempotent — safe to run on existing DBs)
    ALTER TABLE non_conformance_reports ADD COLUMN IF NOT EXISTS linked_documents JSONB DEFAULT '[]';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS linked_ncrs JSONB DEFAULT '[]';
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS source_capa_id VARCHAR(20) DEFAULT '';

    -- Full-text content search: extracted text from uploaded file (idempotent)
    ALTER TABLE documents ADD COLUMN IF NOT EXISTS extracted_text TEXT;

    -- CR linked issues / CAD columns (idempotent)
    ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS linked_issues JSONB DEFAULT '[]';
    ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS linked_cad    JSONB DEFAULT '[]';
  `);
}

// ── Create a new tenant database ─────────────────────────────
// enabledModules: array of module keys (e.g. ['documents','parts','issues'])
// If empty/undefined, initializes ALL modules for backwards compatibility.
async function createTenantDatabase(dbName, enabledModules) {
  try {
    await platformPool.query(`CREATE DATABASE "${dbName}"`);
    console.log(`✅  Created database: ${dbName}`);
  } catch (err) {
    if (!err.message.includes('already exists')) throw err;
  }
  const pool = await getTenantPool(dbName);

  // Always init core schema (users, teams, roles, notifications, etc.)
  await initCoreSchema(pool);

  // Init module schemas: only enabled modules, or all if none specified
  const modulesToInit = (enabledModules && enabledModules.length > 0)
    ? enabledModules
    : ALL_MODULE_KEYS;
  await initModuleSchemas(pool, modulesToInit);

  return pool;
}

// ── Data Assembly Helpers (pool-scoped, no tenant_id) ────────

async function getDocumentWithHistory(pool, id) {
  const { rows: [doc] } = await pool.query(
    `SELECT * FROM documents WHERE id = $1 OR document_number = $1 LIMIT 1`, [id]
  );
  if (!doc) return null;

  const { rows: versions } = await pool.query(
    `SELECT id, version_id, version_number, major_version, minor_version,
            revision_label, change_description, created_by, created_by_id,
            file_url, file_size, checksum, original_filename, file_mime_type,
            download_count, last_downloaded, created_at,
            CASE WHEN file_data IS NOT NULL THEN true ELSE false END AS has_file
     FROM document_versions WHERE document_id = $1 ORDER BY version_number`,
    [doc.id]
  );
  const { rows: history } = await pool.query(
    `SELECT * FROM document_lifecycle_history WHERE document_id = $1 ORDER BY changed_at`,
    [doc.id]
  );

  const d = camelizeRow(doc);
  d.versions = versions.map(v => ({
    versionId:         v.version_id,
    versionNumber:     v.version_number,
    majorVersion:      v.major_version,
    minorVersion:      v.minor_version,
    versionLabel:      `v${v.major_version}.${v.minor_version}`,
    revisionLabel:     v.revision_label,
    changeDescription: v.change_description || '',
    createdBy:         v.created_by || 'Unknown',
    createdById:       v.created_by_id,
    fileUrl:           v.file_url,
    fileSize:          v.file_size,
    checksum:          v.checksum,
    originalFilename:  v.original_filename,
    fileMimeType:      v.file_mime_type,
    hasFile:           v.has_file,
    downloadCount:     v.download_count,
    lastDownloaded:    v.last_downloaded,
    createdAt:         v.created_at ? new Date(v.created_at).toISOString() : null,
  }));
  d.lifecycleHistory = history.map(h => ({
    from: h.from_state, to: h.to_state, by: h.changed_by,
    byId: h.changed_by_id, comment: h.comment, at: h.changed_at, workflowId: h.workflow_id,
  }));
  return d;
}

async function getCAPAWithChildren(pool, id) {
  const { rows: [capa] } = await pool.query(
    `SELECT * FROM capas WHERE id = $1 OR capa_number = $1 LIMIT 1`, [id]
  );
  if (!capa) return null;
  const { rows: actionItems } = await pool.query(
    `SELECT * FROM capa_action_items WHERE capa_id = $1 ORDER BY created_at`, [capa.id]
  );
  const { rows: rcaRecords } = await pool.query(
    `SELECT * FROM capa_rca_records WHERE capa_id = $1 ORDER BY created_at`, [capa.id]
  );
  const c = camelizeRow(capa);
  c.actionItems = actionItems.map(a => ({
    actionId: a.action_id, actionType: a.action_type, description: a.description,
    assignedTo: a.assigned_to, assignedToId: a.assigned_to_id, dueDate: a.due_date,
    status: a.status, completionNotes: a.completion_notes, completedAt: a.completed_at,
    verifiedBy: a.verified_by, verifiedAt: a.verified_at,
  }));
  c.rcaRecords = rcaRecords.map(r => ({
    rcaId: r.rca_id, method: r.method, data: r.data,
    createdBy: r.created_by, createdAt: r.created_at,
  }));
  return c;
}

async function listCAPAsWithChildren(pool, whereClause, params) {
  const { rows: capas } = await pool.query(
    `SELECT * FROM capas WHERE ${whereClause} ORDER BY updated_at DESC`, params
  );
  if (!capas.length) return [];
  const ids = capas.map(c => c.id);
  const { rows: actionItems } = await pool.query(
    `SELECT * FROM capa_action_items WHERE capa_id = ANY($1) ORDER BY created_at`, [ids]
  );
  const { rows: rcaRecords } = await pool.query(
    `SELECT * FROM capa_rca_records WHERE capa_id = ANY($1) ORDER BY created_at`, [ids]
  );
  return capas.map(capa => {
    const c = camelizeRow(capa);
    c.actionItems = actionItems.filter(a => a.capa_id === capa.id).map(a => ({
      actionId: a.action_id, actionType: a.action_type, description: a.description,
      assignedTo: a.assigned_to, assignedToId: a.assigned_to_id, dueDate: a.due_date,
      status: a.status, completionNotes: a.completion_notes, completedAt: a.completed_at,
      verifiedBy: a.verified_by, verifiedAt: a.verified_at,
    }));
    c.rcaRecords = rcaRecords.filter(r => r.capa_id === capa.id).map(r => ({
      rcaId: r.rca_id, method: r.method, data: r.data,
      createdBy: r.created_by, createdAt: r.created_at,
    }));
    return c;
  });
}

async function getTeamsWithMembers(pool) {
  const { rows: teams }   = await pool.query(`SELECT * FROM teams ORDER BY name`);
  const { rows: members } = await pool.query(`SELECT * FROM team_members`);
  return teams.map(t => {
    const tm = camelizeRow(t);
    tm.members = members
      .filter(m => m.team_id === t.id)
      .map(m => ({ userId: m.user_id, userName: m.user_name, role: m.role }));
    return tm;
  });
}

// ── Seed the ACME tenant DB with demo data ────────────────────
async function seedAcmeTenantDB(pool) {
  const { rows: [{ cnt }] } = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
  if (cnt > 0) { console.log('📦  ACME DB already seeded'); return; }
  console.log('🌱  Seeding ACME tenant database...');

  const now = new Date().toISOString();
  const ym  = new Date().toISOString().slice(0, 7).replace('-', '');

  await pool.query(`
    INSERT INTO users (id,name,email,password,role,dept,status,permissions,avatar,last_login,is_super_admin) VALUES
    ('USR-001','Admin User','admin@acme.com','admin123','System Administrator','IT','active','["all"]','A',$1,TRUE),
    ('USR-002','John Smith','john.smith@acme.com','pass123','Engineering Lead','Engineering','active','["documents","parts","change","quality","projects"]','J','2026-04-04T09:23:00Z',FALSE),
    ('USR-003','Sarah Lee','sarah.lee@acme.com','pass123','Quality Engineer','Quality','active','["documents","quality","change"]','S','2026-04-04T08:45:00Z',FALSE),
    ('USR-004','Mike Chen','mike.chen@acme.com','pass123','Design Engineer','Engineering','active','["documents","parts","change"]','M','2026-04-03T16:30:00Z',FALSE),
    ('USR-005','Lisa Park','lisa.park@acme.com','pass123','Procurement','Supply Chain','active','["parts","projects"]','L','2026-04-02T14:20:00Z',FALSE),
    ('USR-006','David Raj','david.raj@acme.com','pass123','Quality Inspector','Quality','inactive','["quality"]','D','2026-03-28T11:00:00Z',FALSE)
    ON CONFLICT (id) DO NOTHING
  `, [now]);

  await pool.query(`
    INSERT INTO teams (id,name,code,description,type,is_active) VALUES
    ('TEAM-ENG','Engineering','ENG','Design and systems engineering','predefined',true),
    ('TEAM-QA','Quality','QA','Quality assurance and compliance','predefined',true),
    ('TEAM-MFG','Manufacturing','MFG','Production and process engineering','predefined',true),
    ('TEAM-SCM','Supply Chain','SCM','Procurement and supplier management','predefined',true),
    ('TEAM-MGT','Management','MGT','Executive and management approvals','predefined',true)
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO team_members (team_id,user_id,user_name,role) VALUES
    ('TEAM-ENG','USR-002','John Smith','Editor'),
    ('TEAM-ENG','USR-004','Mike Chen','Editor'),
    ('TEAM-QA','USR-003','Sarah Lee','Approver'),
    ('TEAM-QA','USR-006','David Raj','Contributor'),
    ('TEAM-MFG','USR-004','Mike Chen','Editor'),
    ('TEAM-SCM','USR-005','Lisa Park','Contributor'),
    ('TEAM-MGT','USR-001','Admin User','Approver')
    ON CONFLICT (team_id,user_id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO doc_sequences (prefix,year_month,last_seq) VALUES
    ('SOP',$1,4),('SPEC',$1,1),('RPT',$1,3),('WI',$1,1),('DWG',$1,1)
    ON CONFLICT (prefix,year_month) DO NOTHING
  `, [ym]);

  await pool.query(`
    INSERT INTO documents (id,document_number,title,type,rev,status,lifecycle_state,owner,owner_id,description,tags,size,modified,confidentiality,is_controlled,released_at) VALUES
    ('DOC-0001','SOP-${ym}-0001','Main Assembly Drawing - Gear Housing','Drawing','Rev C','released','released','John Smith','USR-002','Complete assembly drawing for main gear housing unit','["assembly","mechanical"]','2.4 MB','2026-04-01','Internal',true,'2026-04-01'),
    ('DOC-0002','SPEC-${ym}-0001','Material Specification - Aluminum 6061','Specification','Rev B','in_review','in_review','Sarah Lee','USR-003','Material specification for aluminum alloy 6061-T6','["material","spec"]','512 KB','2026-04-03','Internal',true,null),
    ('DOC-0003','SOP-${ym}-0002','Quality Control Procedure - Final Inspection','Procedure','Rev A','approved','approved','Mike Chen','USR-004','Standard QC procedure for final product inspection','["quality","procedure"]','1.1 MB','2026-03-28','Internal',true,null),
    ('DOC-0004','RPT-${ym}-0001','Test Plan - Environmental Stress Screening','Test Plan','Rev A','draft','draft','Admin User','USR-001','ESS test plan for product validation','["test","validation"]','890 KB','2026-04-04','Internal',true,null),
    ('DOC-0005','RPT-${ym}-0002','Supplier Qualification Report - ABC Metals','Report','Rev D','released','released','John Smith','USR-002','Full supplier qualification report for ABC Metals','["supplier"]','3.2 MB','2026-03-15','Confidential',true,'2026-03-15'),
    ('DOC-0006','WI-${ym}-0001','Assembly Procedure - Motor Mount','Work Instruction','Rev B','in_review','in_review','Sarah Lee','USR-003','Step-by-step motor mount assembly procedure','["assembly"]','1.8 MB','2026-04-02','Internal',true,null),
    ('DOC-0007','DWG-${ym}-0001','Engineering Drawing - Shaft Assembly','Drawing','Rev A','draft','draft','Mike Chen','USR-004','Detailed drawing for output shaft assembly','["drawing","shaft"]','4.1 MB','2026-04-04','Internal',true,null),
    ('DOC-0008','SOP-${ym}-0003','Product Manual - Customer Rev 3','Manual','Rev C','released','released','Admin User','USR-001','Customer-facing product manual revision 3','["manual"]','5.6 MB','2026-02-20','Public',false,'2026-02-20'),
    ('DOC-0009','RPT-${ym}-0003','Failure Mode and Effects Analysis','Report','Rev B','approved','approved','Sarah Lee','USR-003','FMEA for gear housing assembly','["fmea","risk"]','2.0 MB','2026-03-30','Internal',true,null),
    ('DOC-0010','SOP-${ym}-0004','Production Control Plan v2','Procedure','Rev A','in_review','in_review','John Smith','USR-002','Updated production control plan version 2','["production"]','1.3 MB','2026-04-03','Internal',true,null)
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO document_versions (document_id,version_number,major_version,minor_version,revision_label,change_description,created_by,created_by_id) VALUES
    ('DOC-0001',1,1,0,'Rev A','Initial release','John Smith','USR-002'),
    ('DOC-0001',2,2,0,'Rev B','Updated dimensions','John Smith','USR-002'),
    ('DOC-0001',3,3,0,'Rev C','Final revision per ECR-2026-001','John Smith','USR-002'),
    ('DOC-0002',1,1,0,'Rev A','Initial draft','Sarah Lee','USR-003'),
    ('DOC-0002',2,1,1,'Rev B','Updated material grades','Sarah Lee','USR-003'),
    ('DOC-0003',1,1,0,'Rev A','Initial version','Mike Chen','USR-004'),
    ('DOC-0004',1,1,0,'Rev A','Initial draft','Admin User','USR-001'),
    ('DOC-0005',4,4,0,'Rev D','Annual update','John Smith','USR-002'),
    ('DOC-0006',2,1,1,'Rev B','Updated torque specs','Sarah Lee','USR-003'),
    ('DOC-0007',1,1,0,'Rev A','Initial draft','Mike Chen','USR-004'),
    ('DOC-0008',3,3,0,'Rev C','Customer Rev 3','Admin User','USR-001'),
    ('DOC-0009',2,2,0,'Rev B','Updated risk ratings','Sarah Lee','USR-003'),
    ('DOC-0010',1,1,0,'Rev A','Initial','John Smith','USR-002')
  `);

  await pool.query(`
    INSERT INTO parts (id,name,class,rev,status,material,cost,uom,supplier,lead_time,description,weight,finish) VALUES
    ('PN-00123','Gear Housing Assembly','Mechanical','C','released','Aluminum 6061-T6',245.00,'Each','ABC Metals',14,'Main gear housing assembly','2.4 kg','Anodize Type II'),
    ('PN-00124','Drive Gear - 48T','Mechanical','B','released','Steel 4140',38.50,'Each','XYZ Parts',7,'48-tooth drive gear','0.6 kg','Heat Treat HRC 58-62'),
    ('PN-00125','Bearing Housing','Mechanical','A','released','Cast Iron',52.00,'Each','ABC Metals',10,'Precision bearing housing','1.1 kg','Paint'),
    ('PN-00321','Power Supply PCB','Electronic','A','review','FR4 PCB',125.00,'Each','ElecParts Co.',21,'Main power supply board 24VDC','0.1 kg','Conformal Coat'),
    ('PN-00456','Motor Mount Bracket','Mechanical','B','released','Stainless 304',18.75,'Each','BoltFast Inc.',5,'Motor mounting bracket','0.3 kg','Passivate'),
    ('PN-00789','Output Shaft','Mechanical','A','draft','Steel 4340',67.20,'Each','XYZ Parts',14,'Main output shaft with keyway','0.8 kg','Ground Polish'),
    ('PN-00555','M8 x 25 Hex Bolt','Fastener','—','released','Grade 8.8 Steel',0.45,'Each','BoltFast Inc.',2,'Standard hex bolt DIN 933','0.02 kg','Zinc Plate'),
    ('PN-00666','O-Ring Seal Kit','Mechanical','A','released','Nitrile Rubber',12.30,'Set','SealTech Ltd.',3,'Complete O-ring kit for housing','0.05 kg','N/A')
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO bom_entries (parent_id,part_id,name,qty,uom,find_no,children) VALUES
    ('PN-00123','PN-00124','Drive Gear - 48T',2,'Each','10','[{"partId":"PN-00555","name":"M8 x 25 Hex Bolt","qty":8,"uom":"Each","findNo":"10.1","children":[]}]'),
    ('PN-00123','PN-00125','Bearing Housing',1,'Each','20','[{"partId":"PN-00666","name":"O-Ring Seal Kit","qty":1,"uom":"Set","findNo":"20.1","children":[]}]'),
    ('PN-00123','PN-00456','Motor Mount Bracket',1,'Each','30','[]'),
    ('PN-00123','PN-00555','M8 x 25 Hex Bolt',12,'Each','40','[]')
  `);

  // Change Requests (new-style CR — the active change management module)
  await pool.query(`
    INSERT INTO change_requests (id,title,description,priority,status,initiator,initiator_id,approver,approver_id,linked_parts,linked_documents,revision) VALUES
    ('CR-2026-001','Gear material change: 4140 → 4340 steel for fatigue improvement','Model X gear failures at elevated temperature traced to 4140 steel. 4340 provides superior fatigue and impact strength for the operating profile.','High','approved','John Smith','USR-002','Admin User','USR-001','["PN-00124"]','["DOC-0001"]',1),
    ('CR-2026-002','Qualify TechCircuit as alternate PCB supplier for PN-00321','Single-source risk for power supply PCB. TechCircuit passed initial audit and sample testing. Production qualification batches required.','Medium','in_work','Sarah Lee','USR-003','John Smith','USR-002','["PN-00321"]','["DOC-0012"]',1),
    ('CR-2026-003','Add secondary O-ring groove to PN-00125 bearing housing','Field returns show bearing lubricant leakage under thermal cycling. Root cause: single O-ring groove insufficient. Second groove required per revised seal design.','Critical','in_approval','Mike Chen','USR-004','Admin User','USR-001','["PN-00125"]','["DOC-0007","DOC-0011"]',1),
    ('CR-2026-004','Firmware v3.2 field diagnostics mode and structured data logging','Customer request for real-time diagnostics via serial port and flash memory event logging for field support escalations.','Low','draft','Admin User','USR-001','John Smith','USR-002','[]','[]',1),
    ('CR-2026-005','Update motor mount assembly torque specs per new motor supplier data','New motor from MotorTech GmbH requires different mounting bolt torque specification. Update WI-001 and SOP-001 work instruction.','Medium','completed','Sarah Lee','USR-003','Admin User','USR-001','["PN-00456"]','["DOC-0006","DOC-0001"]',1)
    ON CONFLICT (id) DO NOTHING
  `);

  // Change Actions (tasks within CRs)
  await pool.query(`
    INSERT INTO change_actions (id,cr_id,title,description,assignee,assignee_id,verifier,verifier_id,due_date,status) VALUES
    ('CA-CR-2026-001-01','CR-2026-001','Order 4340 steel qualification samples from XYZ Parts','Obtain 50 sample gears in 4340 steel for hardness, fatigue, and dimensional testing.','John Smith','USR-002','Mike Chen','USR-004','2026-05-15','completed'),
    ('CA-CR-2026-001-02','CR-2026-001','Update drawing DOC-0007 with new material specification','Revise material callout on gear drawing from 4140 to 4340 HRC 58-62.','Mike Chen','USR-004','Sarah Lee','USR-003','2026-05-20','in_work'),
    ('CA-CR-2026-003-01','CR-2026-003','Design secondary O-ring groove — update drawing DOC-0011','Add groove geometry to bearing housing drawing. Confirm fit with seal supplier.','Mike Chen','USR-004','John Smith','USR-002','2026-04-30','in_approval'),
    ('CA-CR-2026-003-02','CR-2026-003','Procure new tooling for second O-ring groove machining','Source and order carbide groove insert tooling. Lead time approximately 3 weeks.','Lisa Park','USR-005','Admin User','USR-001','2026-05-10','in_work'),
    ('CA-CR-2026-005-01','CR-2026-005','Update WI-001 torque specification table','Revise torque table in work instruction WI-202604-0001 with new motor specs.','Sarah Lee','USR-003','Admin User','USR-001','2026-04-01','completed')
    ON CONFLICT (id) DO NOTHING
  `);

  // Change Management Issues (different from standalone issues — tracked within CM module)
  await pool.query(`
    INSERT INTO change_management_issues (id,title,description,severity,status,assignee,assignee_id,module,linked_cr_id,sla_response_due,sla_resolve_due) VALUES
    ('CMI-2026-001','Gear housing torque test failures at elevated temperature','15 units from batch 2026-Q1 fail 45 Nm torque spec at 120°C. Linked to material change CR-2026-001.','Critical','in_work','John Smith','USR-002','quality','CR-2026-001','2026-04-20T17:00:00Z','2026-05-05T17:00:00Z'),
    ('CMI-2026-002','PCB capacitor footprint mismatch in BOM Rev A','PN-00321 BOM Rev A specifies 0805 footprint; PCB layout has 0603. Procurement placed wrong order.','High','todo','Mike Chen','USR-004','parts','CR-2026-002','2026-04-22T17:00:00Z','2026-05-10T17:00:00Z'),
    ('CMI-2026-003','CR-2026-003 approval blocked — primary approver on leave','Secondary approver assignment required. CR is critical path for housing delivery.','Medium','draft','Admin User','USR-001','change','CR-2026-003','2026-04-25T17:00:00Z','2026-05-15T17:00:00Z')
    ON CONFLICT (id) DO NOTHING
  `);

  // Standalone Issues (issue tracker module — separate from CM issues)
  await pool.query(`
    INSERT INTO issues (id,title,severity,status,assignee,assignee_id,module,created_date,linked_ecr,description) VALUES
    ('ISS-001','Gear housing fails torque test at 120°C — 15 units affected','Critical','open','John Smith','USR-002','quality','2026-03-29','','Gear housing assembly fails 45 Nm torque specification at elevated temperature. 15 units from incoming batch 2026-Q1 quarantined.'),
    ('ISS-002','PCB capacitor footprint mismatch — BOM Rev A','High','open','Mike Chen','USR-004','parts','2026-03-30','','BOM revision A for PN-00321 specifies 0805 capacitor footprint but PCB layout uses 0603. Procurement placed order for wrong size.'),
    ('ISS-003','Output shaft drawing — incorrect thread callout on detail B','Low','resolved','Sarah Lee','USR-003','documents','2026-03-25','','DWG-202604-0001 shows M10x1.5 thread on detail B but should be M10x1.0 per design standard. Risk of wrong tooling.'),
    ('ISS-004','O-ring hardness out of specification — SealTech Lot 66','High','open','Mike Chen','USR-004','quality','2026-04-04','','Shore A hardness measures 62±2 vs spec 70±5. Full lot of 50 kits rejected. Linked to NCR-003.'),
    ('ISS-005','Motor encoder signal noise — 3 field returns','Medium','open','John Smith','USR-002','quality','2026-04-15','','3 field returns showing erratic motor position feedback. ~200mV noise on encoder signals observed. Suspected EMI issue.')
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO non_conformance_reports (id,title,severity,status,assignee,assignee_id,part_id,ncr_date,qty,disposition,linked_capa,description) VALUES
    ('NCR-001','Gear housing dimensional non-conformance','Major','open','John Smith','USR-002','PN-00123','2026-04-01',15,'Hold','CAPA-001','OD exceeds tolerance by 0.05mm on 15 units'),
    ('NCR-002','PCB surface finish defect — Batch 2024-Q1','Minor','open','Sarah Lee','USR-003','PN-00321','2026-04-02',3,'Return to Supplier','CAPA-002','ENIG finish has bare spots in 3 of 50 units'),
    ('NCR-003','O-ring hardness out of spec','Critical','open','Mike Chen','USR-004','PN-00666','2026-03-28',50,'Reject/Scrap','CAPA-003','Shore A hardness 62 vs 70±5 specification'),
    ('NCR-004','Shaft surface roughness exceeds Ra 1.6','Major','investigating','John Smith','USR-002','PN-00789','2026-03-30',8,'Under Review','CAPA-004','Surface finish Ra measured 2.1 against Ra 1.6 max'),
    ('NCR-005','Bolt torque test fail — incoming inspection','Minor','closed','Admin User','USR-001','PN-00555','2026-03-20',200,'Returned to Supplier','','Grade 8.8 torque failure on 5% of sample lot'),
    ('NCR-006','Wrong material certificate from supplier','Major','open','Sarah Lee','USR-003','PN-00124','2026-04-03',25,'Hold','','Mill cert shows 4130 not specified 4140 material'),
    ('NCR-007','Housing coating adhesion failure','Critical','open','Mike Chen','USR-004','PN-00123','2026-04-04',10,'Reject/Scrap','CAPA-006','Anodize coating fails cross-cut adhesion test')
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO capas (id,capa_number,title,type,source,severity,ncr_id,owner,owner_id,status,phase,due_date,description,root_cause,corrective_action,preventive_action,containment_action,d3,d5,d6) VALUES
    ('CAPA-001','CAPA-202604-0001','Implement SPC for gear housing dimensions','Corrective','NCR','Major','NCR-001','John Smith','USR-002','open','Root Cause Analysis','2026-05-01','Implement SPC to prevent dimensional non-conformances','Worn tooling in CNC machining center','Replace tooling, implement SPC charts','Implement tool life tracking','100% inspection of all units','100% inspection of all current inventory','Tool wear not tracked','Implement SPC and tool life tracking'),
    ('CAPA-002','CAPA-202604-0002','Qualify alternative PCB surface finish process','Preventive','NCR','Minor','NCR-002','Sarah Lee','USR-003','open','Action Planning','2026-04-30','Prevent recurrence of PCB surface finish defects','Chemical bath concentration drift','Install inline bath analyzer','','Sort and quarantine affected batch','Sort and quarantine all affected batch units','No automated bath monitoring','Install inline bath analyzer, update procedure'),
    ('CAPA-003','CAPA-202604-0003','Change O-ring supplier to SealTech Premium','Corrective','NCR','Critical','NCR-003','Mike Chen','USR-004','open','Problem Definition','2026-04-20','Prevent O-ring material substitution without notification','Supplier material substitution without notification','Change supplier, add contract clause','','Reject full lot, source from backup supplier','Reject full lot, source from backup supplier','Supplier process change not communicated','Add supplier change notification clause to contracts'),
    ('CAPA-004','CAPA-202604-0004','Update grinding parameters — shaft production','Corrective','NCR','Major','NCR-004','John Smith','USR-002','open','Containment Action','2026-04-25','Fix shaft surface roughness non-conformance','Grinding wheel speed too high','Update setup sheets','','Hold and re-inspect all shafts last 30 days','Hold and re-inspect all shafts last 30 days','Setup sheet had outdated wheel speed parameter','Update all setup sheets, add verification step'),
    ('CAPA-005','CAPA-202604-0005','Add material certificate verification to IQC','Preventive','NCR','Major','NCR-006','Admin User','USR-001','closed','Closure','2026-04-10','Ensure material certificates are verified at receiving','No mill cert verification in receiving inspection','Update IQC procedure, add cert verification checksheet','','Add manual check for all incoming steel','Add manual check for all incoming steel','Receiving procedure did not require cert review','Update IQC procedure'),
    ('CAPA-006','CAPA-202604-0006','Coating process temperature control improvement','Corrective','NCR','Critical','NCR-007','Mike Chen','USR-004','open','Problem Definition','2026-05-10','Fix coating adhesion failure due to temperature control malfunction','Anodize bath temperature controller malfunction','Replace controller, add redundant monitoring','','Quarantine units, suspend anodize process','Quarantine units, suspend anodize process','Temp controller PID loop drift after 3 years','Replace controller, add redundant temperature monitoring')
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO capa_action_items (capa_id,action_type,description,assigned_to,assigned_to_id,due_date,status,completion_notes,completed_at) VALUES
    ('CAPA-001','CONTAINMENT','100% inspection of all current inventory','John Smith','USR-002','2026-04-10','COMPLETED','All units inspected, 15 quarantined','2026-04-09T10:00:00Z'),
    ('CAPA-001','CORRECTIVE','Replace worn tooling in CNC center #2','Mike Chen','USR-004','2026-04-20','IN_PROGRESS',null,null),
    ('CAPA-001','PREVENTIVE','Implement tool life tracking and SPC control chart','John Smith','USR-002','2026-05-01','OPEN',null,null),
    ('CAPA-002','CONTAINMENT','Sort and quarantine all affected batch units','Sarah Lee','USR-003','2026-04-05','COMPLETED',null,'2026-04-04T14:00:00Z'),
    ('CAPA-002','CORRECTIVE','Install inline bath concentration analyzer','Admin User','USR-001','2026-04-25','OPEN',null,null)
  `);

  await pool.query(`
    INSERT INTO projects (id,name,code,type,pm,pm_id,start_date,end_date,progress,status,description,budget,spent,team,phase,milestones) VALUES
    ('PRJ-2026-001','Model X Next Gen','MX-NG','New Product Development','John Smith','USR-002','2026-01-01','2026-12-31',32,'on-track','Next generation Model X product development',850000,272000,'["USR-002","USR-003","USR-004"]','Detailed Design','[{"id":1,"name":"Kickoff","type":"milestone","startPct":0,"endPct":0},{"id":2,"name":"Concept Design","type":"bar","startPct":5,"endPct":18},{"id":3,"name":"PDR Review","type":"milestone","startPct":20,"endPct":20},{"id":4,"name":"Detailed Design","type":"bar","startPct":22,"endPct":40}]'),
    ('PRJ-2026-002','Cost Reduction Initiative Q2','CR-Q2','Cost Reduction','Sarah Lee','USR-003','2026-04-01','2026-06-30',5,'on-track','Material and process cost reduction',120000,6000,'["USR-003","USR-005"]','Planning','[{"id":1,"name":"Analysis","type":"bar","startPct":0,"endPct":20}]'),
    ('PRJ-2026-003','ISO 9001 Recertification','ISO-2026','Compliance','Admin User','USR-001','2026-03-01','2026-08-31',45,'on-track','ISO 9001:2015 recertification project',55000,24750,'["USR-001","USR-003"]','Internal Audit','[{"id":1,"name":"Gap Analysis","type":"bar","startPct":0,"endPct":15}]'),
    ('PRJ-2026-004','Motor Mount Redesign','MM-RD','Product Improvement','Mike Chen','USR-004','2026-02-01','2026-05-31',78,'at-risk','Weight reduction motor mount redesign',75000,58500,'["USR-004","USR-002"]','Prototype Testing','[{"id":1,"name":"Design","type":"bar","startPct":30,"endPct":55}]')
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO workflow_templates (id,name,description,steps,step_defs,is_active,used_by,document_types,is_default) VALUES
    ('WF-001','Standard Document Approval','Default review and approval workflow for controlled documents',
     '["Engineering Review","Quality Review","Management Approval"]',
     '[{"stepId":"step_01","stepName":"Engineering Review","stepType":"SEQUENTIAL","assigneeType":"TEAM","assigneeIds":["TEAM-ENG"],"assigneeNames":["Engineering"],"requiredApprovals":1,"dueDateOffsetHours":48,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":false},{"stepId":"step_02","stepName":"Quality Review","stepType":"SEQUENTIAL","assigneeType":"TEAM","assigneeIds":["TEAM-QA"],"assigneeNames":["Quality"],"requiredApprovals":1,"dueDateOffsetHours":48,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":true},{"stepId":"step_03","stepName":"Management Approval","stepType":"SEQUENTIAL","assigneeType":"USER","assigneeIds":["USR-001"],"assigneeNames":["Admin User"],"requiredApprovals":1,"dueDateOffsetHours":72,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":true}]',
     true,'Document Management','["SOP","WI","Specification","Drawing","Report"]',true),
    ('WF-002','ECR Processing','Engineering change request lifecycle',
     '["Draft","Submit","Impact Assessment","CCB Review","Approval","Implementation","Verification","Close"]',
     '[]',true,'Change Management','[]',false),
    ('WF-003','CAPA Process (8D)','8D corrective action workflow',
     '["D1 Team","D2 Problem","D3 Containment","D4 Root Cause","D5 Verify Cause","D6 Solutions","D7 Prevent","D8 Close"]',
     '[]',true,'Quality / CAPA','[]',false)
    ON CONFLICT (id) DO NOTHING
  `);

  const due1  = new Date(Date.now() + 24 * 3600000).toISOString();
  const due2  = new Date(Date.now() + 36 * 3600000).toISOString();
  const init1 = new Date(Date.now() - 24 * 3600000).toISOString();
  const init2 = new Date(Date.now() - 12 * 3600000).toISOString();

  await pool.query(`
    INSERT INTO workflow_instances (id,template_id,template_name,document_id,document_title,document_number,status,current_step_index,initiated_by,initiated_by_id,initiated_at,steps) VALUES
    ('WFI-001','WF-001','Standard Document Approval','DOC-0002','Material Specification - Aluminum 6061','SPEC-${ym}-0001','ACTIVE',0,'Sarah Lee','USR-003',$1,
     '[{"stepId":"step_01","stepName":"Engineering Review","stepType":"SEQUENTIAL","assigneeIds":["USR-002"],"assigneeNames":["John Smith"],"status":"ACTIVE","decisions":[],"requiredApprovals":1,"startedAt":"${init1}","dueAt":"${due1}","rejectionBehavior":"RETURN_TO_DRAFT"},{"stepId":"step_02","stepName":"Quality Review","stepType":"SEQUENTIAL","assigneeIds":["USR-003"],"assigneeNames":["Sarah Lee"],"status":"PENDING","decisions":[],"requiredApprovals":1,"rejectionBehavior":"RETURN_TO_DRAFT"},{"stepId":"step_03","stepName":"Management Approval","stepType":"SEQUENTIAL","assigneeIds":["USR-001"],"assigneeNames":["Admin User"],"status":"PENDING","decisions":[],"requiredApprovals":1,"rejectionBehavior":"RETURN_TO_DRAFT"}]'),
    ('WFI-002','WF-001','Standard Document Approval','DOC-0006','Assembly Procedure - Motor Mount','WI-${ym}-0001','ACTIVE',0,'Sarah Lee','USR-003',$2,
     '[{"stepId":"step_01","stepName":"Engineering Review","stepType":"SEQUENTIAL","assigneeIds":["USR-002"],"assigneeNames":["John Smith"],"status":"ACTIVE","decisions":[],"requiredApprovals":1,"startedAt":"${init2}","dueAt":"${due2}","rejectionBehavior":"RETURN_TO_DRAFT"},{"stepId":"step_02","stepName":"Quality Review","stepType":"SEQUENTIAL","assigneeIds":["USR-003"],"assigneeNames":["Sarah Lee"],"status":"PENDING","decisions":[],"requiredApprovals":1,"rejectionBehavior":"RETURN_TO_DRAFT"},{"stepId":"step_03","stepName":"Management Approval","stepType":"SEQUENTIAL","assigneeIds":["USR-001"],"assigneeNames":["Admin User"],"status":"PENDING","decisions":[],"requiredApprovals":1,"rejectionBehavior":"RETURN_TO_DRAFT"}]')
    ON CONFLICT (id) DO NOTHING
  `, [init1, init2]);

  await pool.query(`
    INSERT INTO activities (type,text,user_name,module,created_at) VALUES
    ('doc','Sarah Lee submitted SPEC-${ym}-0001 for review','Sarah Lee','documents',$1),
    ('quality','Mike Chen created NCR-007 — Critical severity','Mike Chen','quality',$2),
    ('capa','CAPA-202604-0001 action item completed by John','John Smith','capa',$3),
    ('change','ECR-2026-003 approved by Admin User','Admin User','change',$4)
  `, [
    new Date(Date.now() - 2 * 3600000).toISOString(),
    new Date(Date.now() - 6 * 3600000).toISOString(),
    new Date(Date.now() - 8 * 3600000).toISOString(),
    new Date(Date.now() - 10 * 3600000).toISOString(),
  ]);

  console.log('✅  ACME seed complete');
  console.log('🔑  Login: ACME / admin@acme.com / admin123');
}

// ── Seed a new tenant with minimal starter data ───────────────
async function seedNewTenantDB(pool, { adminId, adminName, adminEmail, adminPassword }) {
  const bcrypt = require('bcryptjs');
  const { BCRYPT_ROUNDS } = require('../config/constants');
  const hashedPwd = adminPassword.startsWith('$2b$') ? adminPassword : await bcrypt.hash(adminPassword, BCRYPT_ROUNDS);

  await pool.query(`
    INSERT INTO users (id,name,email,password,role,dept,status,permissions,avatar,is_super_admin)
    VALUES ($1,$2,$3,$4,'System Administrator','IT','active','["all"]',$5,FALSE)
    ON CONFLICT (id) DO NOTHING
  `, [adminId, adminName || 'Admin', adminEmail, hashedPwd, (adminName?.[0] || 'A').toUpperCase()]);

  await pool.query(`
    INSERT INTO roles (id,name,code,description,permissions,is_system,is_active) VALUES
    ('ROLE-001','System Administrator','SYSTEM_ADMIN','Full system access','{"all":true}',TRUE,TRUE),
    ('ROLE-002','Team Administrator','TEAM_ADMIN','Team management access','{"documents":true,"users":true,"approve":true}',TRUE,TRUE),
    ('ROLE-003','Approver','APPROVER','Review and approve records','{"readDocs":true,"editDocs":true,"approve":true}',TRUE,TRUE),
    ('ROLE-004','Editor','EDITOR','Create and edit records','{"readDocs":true,"editDocs":true,"submitDocs":true}',TRUE,TRUE),
    ('ROLE-005','Contributor','CONTRIBUTOR','Edit assigned items','{"readDocs":true,"editDocs":"assigned"}',TRUE,TRUE),
    ('ROLE-006','Viewer','VIEWER','Read-only access','{"readDocs":true}',TRUE,TRUE),
    ('ROLE-007','Quality Manager','QUALITY_MANAGER','Quality and CAPA access','{"readDocs":true,"capa":true,"ncr":true,"viewAudit":true}',TRUE,TRUE),
    ('ROLE-008','CAPA Manager','CAPA_MANAGER','CAPA management','{"readDocs":true,"capa":true}',TRUE,TRUE),
    ('ROLE-009','Auditor','AUDITOR','Audit read access','{"readDocs":true,"viewAudit":true}',TRUE,TRUE)
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO teams (id,name,code,description,type,is_active) VALUES
    ('TEAM-ENG','Engineering','ENG','Engineering team','predefined',true),
    ('TEAM-QA','Quality','QA','Quality assurance','predefined',true),
    ('TEAM-MFG','Manufacturing','MFG','Production','predefined',true),
    ('TEAM-SCM','Supply Chain','SCM','Procurement','predefined',true),
    ('TEAM-MGT','Management','MGT','Management approvals','predefined',true)
    ON CONFLICT (id) DO NOTHING
  `);

  await pool.query(`
    INSERT INTO team_members (team_id,user_id,user_name,role)
    VALUES ('TEAM-MGT',$1,$2,'Approver')
    ON CONFLICT (team_id,user_id) DO NOTHING
  `, [adminId, adminName || 'Admin']);

  await pool.query(`
    INSERT INTO workflow_templates (id,name,description,steps,step_defs,is_active,used_by,document_types,is_default) VALUES
    ('WF-001','Standard Document Approval','Default approval workflow',
      '["Review","Approval"]',
      '[{"stepId":"step_01","stepName":"Review","stepType":"SEQUENTIAL","assigneeType":"TEAM","assigneeIds":["TEAM-ENG"],"assigneeNames":["Engineering"],"requiredApprovals":1,"dueDateOffsetHours":48,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":false},{"stepId":"step_02","stepName":"Approval","stepType":"SEQUENTIAL","assigneeType":"USER","assigneeIds":["${adminId}"],"assigneeNames":["${adminName || 'Admin'}"],"requiredApprovals":1,"dueDateOffsetHours":72,"rejectionBehavior":"RETURN_TO_DRAFT","requireComments":true}]',
      true,'Document Management','["SOP","WI","Specification","Drawing","Report"]',true),
    ('WF-002','ECR Processing','Engineering change request lifecycle',
      '["Draft","Submit","Impact Assessment","CCB Review","Approval","Implementation","Verification","Close"]',
      '[]',true,'Change Management','[]',false),
    ('WF-003','CAPA Process (8D)','8D corrective action workflow',
      '["D1 Team","D2 Problem","D3 Containment","D4 Root Cause","D5 Verify Cause","D6 Solutions","D7 Prevent","D8 Close"]',
      '[]',true,'Quality / CAPA','[]',false)
    ON CONFLICT (id) DO NOTHING
  `);
}

// ── Idempotent: insert default system roles for any tenant ────
// Safe to run on every startup — ON CONFLICT DO NOTHING skips existing rows.
async function ensureDefaultRoles(pool) {
  await pool.query(`
    INSERT INTO roles (id,name,code,description,permissions,is_system,is_active) VALUES
    ('ROLE-001','System Administrator','SYSTEM_ADMIN','Full access to all modules and system configuration','{"all":true}',TRUE,TRUE),
    ('ROLE-002','Team Administrator','TEAM_ADMIN','Manage team users, workflows, and most modules','{"documents":true,"users":true,"workflows":true,"quality":true,"capa":true,"approve":true}',TRUE,TRUE),
    ('ROLE-003','Approver','APPROVER','Review and approve documents, changes, and quality records','{"readDocs":true,"editDocs":true,"submitDocs":true,"approve":true,"release":false}',TRUE,TRUE),
    ('ROLE-004','Editor','EDITOR','Create and edit documents and change records','{"readDocs":true,"editDocs":true,"submitDocs":true,"approve":false}',TRUE,TRUE),
    ('ROLE-005','Contributor','CONTRIBUTOR','Edit assigned items only','{"readDocs":true,"editDocs":"assigned","submitDocs":false}',TRUE,TRUE),
    ('ROLE-006','Viewer','VIEWER','Read-only access to released content','{"readDocs":true}',TRUE,TRUE),
    ('ROLE-007','Quality Manager','QUALITY_MANAGER','Full access to quality, NCR, CAPA, and audit','{"readDocs":true,"capa":true,"ncr":true,"viewAudit":true}',TRUE,TRUE),
    ('ROLE-008','CAPA Manager','CAPA_MANAGER','Manage CAPA lifecycle and action items','{"readDocs":true,"capa":true}',TRUE,TRUE),
    ('ROLE-009','Auditor','AUDITOR','Read-only access to audit logs and compliance data','{"readDocs":true,"viewAudit":true}',TRUE,TRUE)
    ON CONFLICT (id) DO NOTHING
  `);
}

// ── connectDB: platform + all tenant DBs ─────────────────────
async function connectDB() {
  try {
    await platformPool.query('SELECT 1');
    console.log('✅  Platform DB connected →', process.env.PGDATABASE || 'dss_plm');
    await initPlatformDB();

    // Ensure ACME tenant exists in platform with correct db_name
    const { rows: [acmeTenant] } = await platformPool.query(
      `SELECT * FROM tenants WHERE code = 'ACME' LIMIT 1`
    );
    if (!acmeTenant) {
      await platformPool.query(`
        INSERT INTO tenants (id, name, code, db_name, status, enabled_services)
        VALUES ('TNT-001','Acme Manufacturing Co.','ACME','dss_plm_acme','active','[]')
        ON CONFLICT (id) DO NOTHING
      `);
    } else if (!acmeTenant.db_name) {
      await platformPool.query(`UPDATE tenants SET db_name = 'dss_plm_acme' WHERE code = 'ACME'`);
    }

    // Create + init ACME tenant DB (idempotent: skips if DB already exists)
    const acmePool = await createTenantDatabase('dss_plm_acme');
    await seedAcmeTenantDB(acmePool);

    // Ensure ALL existing tenant DBs are fully up-to-date
    // initTenantDB uses CREATE TABLE IF NOT EXISTS — safe to re-run
    // ensureDefaultRoles uses ON CONFLICT DO NOTHING — safe to re-run
    const { rows: allTenants } = await platformPool.query(
      `SELECT db_name FROM tenants WHERE db_name IS NOT NULL AND status = 'active'`
    );
    for (const t of allTenants) {
      try {
        const tPool = await getTenantPool(t.db_name);
        await initTenantDB(tPool);
        await ensureDefaultRoles(tPool);

        // Idempotent column migrations — safe to run on every startup.
        // These ensure columns added in newer versions exist in older tenant DBs.
        await tPool.query(`
          ALTER TABLE documents ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]';
          ALTER TABLE documents ADD COLUMN IF NOT EXISTS extracted_text TEXT;
          ALTER TABLE documents ADD COLUMN IF NOT EXISTS linked_ncrs JSONB DEFAULT '[]';
          ALTER TABLE documents ADD COLUMN IF NOT EXISTS source_capa_id VARCHAR(20) DEFAULT '';
          ALTER TABLE parts     ADD COLUMN IF NOT EXISTS lifecycle_state VARCHAR(50) DEFAULT 'draft';
          ALTER TABLE parts     ADD COLUMN IF NOT EXISTS linked_ecrs   JSONB DEFAULT '[]';
          ALTER TABLE parts     ADD COLUMN IF NOT EXISTS linked_ncrs   JSONB DEFAULT '[]';
          ALTER TABLE parts     ADD COLUMN IF NOT EXISTS linked_capas  JSONB DEFAULT '[]';
          ALTER TABLE parts     ADD COLUMN IF NOT EXISTS linked_issues JSONB DEFAULT '[]';
          ALTER TABLE issues        ADD COLUMN IF NOT EXISTS assigned_users    JSONB DEFAULT '[]';
          ALTER TABLE capas         ADD COLUMN IF NOT EXISTS assigned_users    JSONB DEFAULT '[]';
          ALTER TABLE notifications ADD COLUMN IF NOT EXISTS requires_action   BOOLEAN DEFAULT FALSE;
        `).catch(e => console.warn('⚠️  Column migration warning (safe to ignore):', e.message));

        await tPool.query(`
          INSERT INTO workflow_templates (id,name,description,steps,step_defs,is_active,used_by,document_types,is_default) VALUES
          ('WF-002','ECR Processing','Engineering change request lifecycle',
            '["Draft","Submit","Impact Assessment","CCB Review","Approval","Implementation","Verification","Close"]',
            '[]',true,'Change Management','[]',false),
          ('WF-003','CAPA Process (8D)','8D corrective action workflow',
            '["D1 Team","D2 Problem","D3 Containment","D4 Root Cause","D5 Verify Cause","D6 Solutions","D7 Prevent","D8 Close"]',
            '[]',true,'Quality / CAPA','[]',false)
          ON CONFLICT (id) DO NOTHING
        `);
        console.log('✅  Tenant DB synced:', t.db_name);
      } catch (e) { console.warn('⚠️  Could not sync tenant DB ' + t.db_name + ':', e.message); }
    }
  } catch (err) {
    console.error('❌  DB initialization failed:', err.message);
    process.exit(1);
  }
}

module.exports = {
  platformPool, platformQuery, getTenantPool, tenantPools, createTenantDatabase,
  camelizeRow, camelizeRows,
  nextDocNumber, addActivity, addAuditEntry, createNotification,
  canTransition, LIFECYCLE_TRANSITIONS,
  getDocumentWithHistory, getCAPAWithChildren, listCAPAsWithChildren, getTeamsWithMembers,
  initTenantDB, ensureDefaultRoles, seedNewTenantDB, connectDB,
  // Module schema helpers (used by tenants route for add-module support)
  initModuleSchemas,
};
