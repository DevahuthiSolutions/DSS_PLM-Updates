// ============================================================
// DSS PLM — Module Schema Definitions  (v1 — per-module SQL)
// Extracted from db.js initTenantDB for modular initialization.
//
// Purpose:
//   - Each module has its own schema init function.
//   - initCoreSchema() creates tables always needed (users, teams, etc.)
//   - initModuleSchemas(pool, keys) creates only the enabled modules' tables.
//   - MODULE_SCHEMA_MAP maps module keys to their init functions.
//   - All CREATE TABLE and ALTER TABLE statements are idempotent
//     (IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
//   - Tables that need user-assignment visibility include assigned_users JSONB.
//
// Usage:
//   const { initModuleSchemas, initCoreSchema, MODULE_SCHEMA_MAP } = require('./moduleSchemas');
// ============================================================
'use strict';

// ── Core schema: always created regardless of enabled modules ──
async function initCoreSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS doc_sequences (
      prefix      VARCHAR(20) NOT NULL,
      year_month  VARCHAR(10) NOT NULL,
      last_seq    INTEGER     DEFAULT 0,
      PRIMARY KEY (prefix, year_month)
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
      id              UUID        DEFAULT gen_random_uuid() PRIMARY KEY,
      user_id         VARCHAR(20),
      category        VARCHAR(50),
      title           VARCHAR(255),
      message         TEXT,
      link            VARCHAR(500),
      is_read         BOOLEAN     DEFAULT FALSE,
      requires_action BOOLEAN     DEFAULT FALSE,
      created_at      TIMESTAMPTZ DEFAULT NOW()
    );
    ALTER TABLE notifications ADD COLUMN IF NOT EXISTS requires_action BOOLEAN DEFAULT FALSE;
  `);
}

// ── Documents module ──────────────────────────────────────────
async function initDocumentsSchema(pool) {
  await pool.query(`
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
      assigned_users      JSONB        DEFAULT '[]',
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

  `);

  // Idempotent migrations for existing documents tables
  await pool.query(`ALTER TABLE documents ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE documents ADD COLUMN IF NOT EXISTS linked_ncrs JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE documents ADD COLUMN IF NOT EXISTS source_capa_id VARCHAR(20) DEFAULT ''`);
  // Full-text content search: stores extracted text from uploaded files
  await pool.query(`ALTER TABLE documents ADD COLUMN IF NOT EXISTS extracted_text TEXT`);
}

// ── Parts module ──────────────────────────────────────────────
async function initPartsSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS parts (
      id              VARCHAR(20)   PRIMARY KEY,
      name            VARCHAR(500)  NOT NULL,
      class           VARCHAR(50)   DEFAULT 'Mechanical',
      rev             VARCHAR(20)   DEFAULT 'A',
      status          VARCHAR(50)   DEFAULT 'draft',
      lifecycle_state VARCHAR(50)   DEFAULT 'draft',
      material        VARCHAR(255)  DEFAULT '',
      cost            NUMERIC(12,2) DEFAULT 0,
      uom             VARCHAR(20)   DEFAULT 'Each',
      supplier        VARCHAR(255)  DEFAULT '',
      lead_time       INTEGER       DEFAULT 0,
      description     TEXT          DEFAULT '',
      weight          VARCHAR(50)   DEFAULT '',
      finish          VARCHAR(100)  DEFAULT '',
      owner_id        VARCHAR(20)   DEFAULT '',
      assigned_users  JSONB         DEFAULT '[]',
      linked_ecrs     JSONB         DEFAULT '[]',
      linked_ncrs     JSONB         DEFAULT '[]',
      linked_capas    JSONB         DEFAULT '[]',
      linked_issues   JSONB         DEFAULT '[]',
      created_at      TIMESTAMPTZ   DEFAULT NOW(),
      updated_at      TIMESTAMPTZ   DEFAULT NOW()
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

    -- Part revision history — tracks every rev change with reason
    CREATE TABLE IF NOT EXISTS part_revisions (
      id             SERIAL        PRIMARY KEY,
      rev_id         UUID          DEFAULT gen_random_uuid(),
      part_id        VARCHAR(20)   NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
      rev_label      VARCHAR(20)   NOT NULL,
      change_reason  TEXT          DEFAULT '',
      changed_by     VARCHAR(255)  DEFAULT '',
      changed_by_id  VARCHAR(20)   DEFAULT '',
      created_at     TIMESTAMPTZ   DEFAULT NOW()
    );

    -- Part relationships: parent-child hierarchy, alternatives, supersessions
    -- relationship values: uses | alternative | supersedes | is_superseded_by | related
    CREATE TABLE IF NOT EXISTS part_relationships (
      id              SERIAL        PRIMARY KEY,
      part_id         VARCHAR(20)   NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
      related_part_id VARCHAR(20)   NOT NULL,
      relationship    VARCHAR(50)   DEFAULT 'uses',
      qty             NUMERIC(12,3) DEFAULT 1,
      uom             VARCHAR(20)   DEFAULT 'Each',
      note            TEXT          DEFAULT '',
      created_by_id   VARCHAR(20)   DEFAULT '',
      created_at      TIMESTAMPTZ   DEFAULT NOW(),
      UNIQUE(part_id, related_part_id, relationship)
    );

    -- Part file attachments (drawings, specs, certs, photos)
    CREATE TABLE IF NOT EXISTS part_attachments (
      id              SERIAL        PRIMARY KEY,
      att_id          UUID          DEFAULT gen_random_uuid(),
      part_id         VARCHAR(20)   NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
      file_name       VARCHAR(500)  NOT NULL,
      file_size       VARCHAR(50)   DEFAULT '',
      file_type       VARCHAR(100)  DEFAULT '',
      file_data       TEXT          NOT NULL,
      description     TEXT          DEFAULT '',
      uploaded_by     VARCHAR(255)  DEFAULT '',
      uploaded_by_id  VARCHAR(20)   DEFAULT '',
      created_at      TIMESTAMPTZ   DEFAULT NOW()
    );
  `);

  // Idempotent migrations for existing parts tables
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS assigned_users  JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS owner_id        VARCHAR(20) DEFAULT ''`);
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS lifecycle_state VARCHAR(50) DEFAULT 'draft'`);
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS linked_ecrs     JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS linked_ncrs     JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS linked_capas    JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE parts ADD COLUMN IF NOT EXISTS linked_issues   JSONB DEFAULT '[]'`);
}

// ── Issues module ─────────────────────────────────────────────
async function initIssuesSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS issues (
      id             VARCHAR(20)  PRIMARY KEY,
      title          VARCHAR(500) NOT NULL,
      severity       VARCHAR(20)  DEFAULT 'Medium',
      status         VARCHAR(50)  DEFAULT 'open',
      assignee       VARCHAR(255),
      assignee_id    VARCHAR(20),
      module         VARCHAR(50)  DEFAULT 'general',
      created_date   DATE,
      description    TEXT         DEFAULT '',
      linked_ecr     VARCHAR(20)  DEFAULT '',
      assigned_users JSONB        DEFAULT '[]',
      created_at     TIMESTAMPTZ  DEFAULT NOW(),
      updated_at     TIMESTAMPTZ  DEFAULT NOW()
    );
  `);

  // Idempotent migration
  await pool.query(`ALTER TABLE issues ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
}

// ── Quality (NCR) module ──────────────────────────────────────
async function initQualitySchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS non_conformance_reports (
      id             VARCHAR(20)  PRIMARY KEY,
      title          VARCHAR(500) NOT NULL,
      severity       VARCHAR(20)  DEFAULT 'Major',
      status         VARCHAR(50)  DEFAULT 'open',
      assignee       VARCHAR(255),
      assignee_id    VARCHAR(20),
      part_id        VARCHAR(20)  DEFAULT '',
      ncr_date       DATE,
      qty            INTEGER      DEFAULT 1,
      disposition    VARCHAR(100) DEFAULT 'Hold',
      description    TEXT         DEFAULT '',
      linked_capa    VARCHAR(20)  DEFAULT '',
      linked_documents JSONB      DEFAULT '[]',
      assigned_users JSONB        DEFAULT '[]',
      created_at     TIMESTAMPTZ  DEFAULT NOW(),
      updated_at     TIMESTAMPTZ  DEFAULT NOW()
    );
  `);

  // Idempotent migrations
  await pool.query(`ALTER TABLE non_conformance_reports ADD COLUMN IF NOT EXISTS linked_documents JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE non_conformance_reports ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
}

// ── CAPA module ───────────────────────────────────────────────
async function initCapaSchema(pool) {
  await pool.query(`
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
      assigned_users      JSONB        DEFAULT '[]',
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
  `);

  // Idempotent migration
  await pool.query(`ALTER TABLE capas ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
}

// ── Change Management module ──────────────────────────────────
async function initChangeSchema(pool) {
  await pool.query(`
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
      fast_track       BOOLEAN      DEFAULT FALSE,
      fast_track_reason TEXT        DEFAULT '',
      assigned_users   JSONB        DEFAULT '[]',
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
      assigned_users   JSONB        DEFAULT '[]',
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
      assigned_users     JSONB        DEFAULT '[]',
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
  `);

  // Idempotent migrations for existing tables
  await pool.query(`ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS fast_track BOOLEAN DEFAULT FALSE`);
  await pool.query(`ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS fast_track_reason TEXT DEFAULT ''`);
  await pool.query(`ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS linked_issues JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS linked_cad JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE change_requests ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE change_actions ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
  await pool.query(`ALTER TABLE change_management_issues ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
}

// ── Projects module ───────────────────────────────────────────
async function initProjectsSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS projects (
      id             VARCHAR(20)   PRIMARY KEY,
      name           VARCHAR(500)  NOT NULL,
      code           VARCHAR(50),
      type           VARCHAR(100)  DEFAULT 'New Product Development',
      pm             VARCHAR(255),
      pm_id          VARCHAR(20),
      start_date     DATE,
      end_date       DATE,
      progress       INTEGER       DEFAULT 0,
      status         VARCHAR(50)   DEFAULT 'on-track',
      description    TEXT          DEFAULT '',
      budget         NUMERIC(14,2) DEFAULT 0,
      spent          NUMERIC(14,2) DEFAULT 0,
      team           JSONB         DEFAULT '[]',
      phase          VARCHAR(100)  DEFAULT 'Planning',
      milestones     JSONB         DEFAULT '[]',
      assigned_users JSONB         DEFAULT '[]',
      created_at     TIMESTAMPTZ   DEFAULT NOW(),
      updated_at     TIMESTAMPTZ   DEFAULT NOW()
    );

    ALTER TABLE projects ADD COLUMN IF NOT EXISTS lifecycle_state VARCHAR(50)  DEFAULT 'Draft';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS schedule_from   VARCHAR(10)  DEFAULT 'start';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS base_currency   VARCHAR(10)  DEFAULT 'USD';
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_start    DATE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS actual_end      DATE;
    ALTER TABLE projects ADD COLUMN IF NOT EXISTS title           VARCHAR(500) DEFAULT '';

    CREATE TABLE IF NOT EXISTS project_tasks (
      id               VARCHAR(50)  PRIMARY KEY,
      project_id       VARCHAR(20)  NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      parent_id        VARCHAR(50)  DEFAULT NULL,
      name             VARCHAR(500) NOT NULL,
      type             VARCHAR(50)  DEFAULT 'Task',
      state            VARCHAR(50)  DEFAULT 'Draft',
      assignee         VARCHAR(255) DEFAULT '',
      progress         INTEGER      DEFAULT 0,
      duration         VARCHAR(20)  DEFAULT '',
      start_date       DATE,
      end_date         DATE,
      description      TEXT         DEFAULT '',
      seq_order        INTEGER      DEFAULT 0,
      constraint_type  VARCHAR(50)  DEFAULT 'ASAP',
      constraint_date  DATE,
      needs_approval   BOOLEAN      DEFAULT FALSE,
      is_optional      BOOLEAN      DEFAULT FALSE,
      actual_start     DATE,
      actual_end       DATE,
      owner_id         VARCHAR(20),
      policy           VARCHAR(50)  DEFAULT 'Project Task',
      created_at       TIMESTAMPTZ  DEFAULT NOW(),
      updated_at       TIMESTAMPTZ  DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS task_dependencies (
      id              SERIAL       PRIMARY KEY,
      predecessor_id  VARCHAR(50)  NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      successor_id    VARCHAR(50)  NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      dependency_type VARCHAR(5)   DEFAULT 'FS',
      lag_days        INTEGER      DEFAULT 0,
      UNIQUE(predecessor_id, successor_id)
    );

    CREATE TABLE IF NOT EXISTS task_assignees (
      id                 SERIAL       PRIMARY KEY,
      task_id            VARCHAR(50)  NOT NULL REFERENCES project_tasks(id) ON DELETE CASCADE,
      user_id            VARCHAR(20)  NOT NULL,
      user_name          VARCHAR(255),
      allocation_percent INTEGER      DEFAULT 100,
      role               VARCHAR(100) DEFAULT '',
      UNIQUE(task_id, user_id)
    );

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
  `);

  // Idempotent migration
  await pool.query(`ALTER TABLE projects ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
}

// ── Programs module ───────────────────────────────────────────
async function initProgramsSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS programs (
      id             VARCHAR(20)   PRIMARY KEY,
      name           VARCHAR(500)  NOT NULL,
      code           VARCHAR(50),
      type           VARCHAR(100)  DEFAULT 'Product Program',
      status         VARCHAR(50)   DEFAULT 'active',
      description    TEXT          DEFAULT '',
      pm             VARCHAR(255),
      pm_id          VARCHAR(20),
      start_date     DATE,
      end_date       DATE,
      budget         NUMERIC(14,2) DEFAULT 0,
      assigned_users JSONB         DEFAULT '[]',
      created_at     TIMESTAMPTZ   DEFAULT NOW(),
      updated_at     TIMESTAMPTZ   DEFAULT NOW()
    );
  `);

  // Idempotent migration
  await pool.query(`ALTER TABLE programs ADD COLUMN IF NOT EXISTS assigned_users JSONB DEFAULT '[]'`);
}

// ── Module key → init function map ────────────────────────────
const MODULE_SCHEMA_MAP = {
  documents: initDocumentsSchema,
  parts:     initPartsSchema,
  issues:    initIssuesSchema,
  quality:   initQualitySchema,
  capa:      initCapaSchema,
  change:    initChangeSchema,
  projects:  initProjectsSchema,
  programs:  initProgramsSchema,
  audit:     null, // audit_logs is in core schema
};

// All module keys (for backwards-compatible "init everything" mode)
const ALL_MODULE_KEYS = Object.keys(MODULE_SCHEMA_MAP);

// ── Initialize schemas for the given module keys ──────────────
async function initModuleSchemas(pool, moduleKeys = []) {
  for (const key of moduleKeys) {
    const fn = MODULE_SCHEMA_MAP[key];
    if (fn) {
      try {
        await fn(pool);
      } catch (err) {
        console.warn(`⚠️  initModuleSchemas: error initializing '${key}' schema:`, err.message);
      }
    }
  }
}

module.exports = {
  initCoreSchema,
  initModuleSchemas,
  MODULE_SCHEMA_MAP,
  ALL_MODULE_KEYS,
  // Individual exports for direct use if needed
  initDocumentsSchema,
  initPartsSchema,
  initIssuesSchema,
  initQualitySchema,
  initCapaSchema,
  initChangeSchema,
  initProjectsSchema,
  initProgramsSchema,
};
