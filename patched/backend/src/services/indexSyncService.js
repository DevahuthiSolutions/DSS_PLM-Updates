// ============================================================
// FILE    : indexSyncService.js
// PATH    : backend/src/services/indexSyncService.js
//
// PURPOSE
//   Keeps Typesense search indexes in sync with PostgreSQL.
//   Called after every create/update/delete in route handlers.
//
// KEY DESIGN DECISIONS
//   - safeClientQuery: all SQL runs through this helper so a
//     missing table (tenant has only some modules enabled) never
//     throws — it returns [] and logs nothing.
//   - Single client per reindex: each tenant reindex checks out
//     ONE pg client for the entire operation, runs queries
//     sequentially, then releases it. This limits DB connections
//     to 1 per reindex rather than 10+ with Promise.all.
//   - Sequential tenant reindex: tenants are reindexed one at a
//     time with a 300ms gap — never all simultaneously.
//   - Reindex queue: a running flag prevents concurrent full
//     reindexes from stacking up (e.g. rapid tenant creation).
//   - All sync functions are fire-and-forget safe: they never
//     throw so they can never break PostgreSQL saves.
// ============================================================
'use strict';

const { client, toTimestamp, isAvailable } = require('../config/typesense');
const { getTenantPool } = require('../utils/db');

const TENANT_DB = process.env.TENANT_DB_NAME || 'dss_plm_acme';
const now = () => Math.floor(Date.now() / 1000);

// ── Reindex queue — prevents concurrent full reindexes ────────
let _reindexRunning = false;
const _reindexQueue = [];

function _enqueueReindex(dbName) {
  return new Promise((resolve) => {
    _reindexQueue.push({ dbName, resolve });
    _drainQueue();
  });
}

async function _drainQueue() {
  if (_reindexRunning || !_reindexQueue.length) return;
  _reindexRunning = true;
  const { dbName, resolve } = _reindexQueue.shift();
  try {
    await _reindexOneTenant(dbName);
  } finally {
    _reindexRunning = false;
    resolve();
    // Small gap between tenants to avoid connection bursts
    if (_reindexQueue.length) setTimeout(_drainQueue, 300);
  }
}

// ── Safe query — returns [] if table doesn't exist ───────────
// Runs against a dedicated pg client (not a pool.query) so the
// caller controls exactly how many connections are open.
async function safeClientQuery(pgClient, sql, params = []) {
  try {
    const { rows } = await pgClient.query(sql, params);
    return rows;
  } catch {
    return [];
  }
}

// ── Upsert one or many docs into a Typesense collection ──────
async function upsert(col, docs) {
  if (!docs || !docs.length) return;
  if (!(await isAvailable())) return;
  try {
    await client.collections(col).documents().import(
      Array.isArray(docs) ? docs : [docs],
      { action: 'upsert' }
    );
  } catch (err) {
    console.error('[IndexSync] upsert error [' + col + ']:', err.message);
  }
}

async function del(col, id) {
  if (!(await isAvailable())) return;
  try { await client.collections(col).documents(String(id)).delete(); } catch {}
}

// ── Mappers — PostgreSQL column names → Typesense shapes ─────
// Every mapper accepts an optional tenantId (= tenantDbName) and
// includes it as tenant_id so searches can be filtered per tenant.

function mapDocument(r, tenantId = '') {
  let tags = r.tags;
  if (typeof tags === 'string') { try { tags = JSON.parse(tags); } catch { tags = [tags]; } }
  if (!Array.isArray(tags)) tags = [];
  // Use document_number as the Typesense id so search results display the typed prefix
  // (e.g. SOP-202605-0001 instead of DOC-0001). The REST API accepts both id and document_number.
  const tsId = r.document_number || String(r.id);
  return {
    id:              tsId,
    display_id:      tsId,
    document_number: r.document_number || '',
    // current_version comes from reindex JOIN with document_versions (see _reindexOneTenant)
    current_version: parseInt(r.current_version || r.version_number || 0) || 0,
    version_label:   String(r.revision_label || r.version_label || r.rev || ''),
    title:          r.title || '',
    description:    r.description || '',
    type:           r.type || '',
    status:         r.lifecycle_state || r.status || 'draft',
    rev:            r.rev || '',
    owner:          r.owner || '',
    owner_id:       String(r.owner_id || ''),
    tags,
    confidentiality:r.confidentiality || 'Internal',
    is_controlled:  r.is_controlled === true || r.is_controlled === 'true',
    module:         'documents',
    created_at:     toTimestamp(r.created_at) || now(),
    updated_at:     toTimestamp(r.updated_at || r.modified) || now(),
    released_at:    toTimestamp(r.released_at) || 0,
    // Accept both snake_case (raw SELECT *) and camelCase (getDocumentWithHistory output)
    content:        r.extracted_text || r.extractedText || '',
    tenant_id:      tenantId,
  };
}

function mapPart(r, tenantId = '') {
  // Parse assigned_users to extract IDs for assignment-based search filtering
  let assignedIds = [];
  try {
    const raw = r.assigned_users;
    const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? JSON.parse(raw) : []);
    assignedIds = arr.filter(Boolean).map(String);
  } catch {}

  return {
    id:                  String(r.id),
    display_id:          String(r.id),
    name:                r.name || '',
    description:         r.description || '',
    class:               r.class || '',
    status:              r.status || '',
    lifecycle_state:     r.lifecycle_state || r.status || 'draft',
    rev:                 r.rev || '',
    material:            r.material || '',
    supplier:            r.supplier || '',
    owner_id:            String(r.owner_id || ''),
    assigned_users_ids:  assignedIds,
    cost:                parseFloat(r.cost) || 0,
    lead_time:           parseInt(r.lead_time) || 0,
    module:              'parts',
    created_at:          toTimestamp(r.created_at) || now(),
    updated_at:          toTimestamp(r.updated_at) || now(),
    tenant_id:           tenantId,
  };
}

function mapChangeAction(r, tenantId = '') {
  return {
    id:           String(r.id),
    display_id:   String(r.id),
    title:        r.title || '',
    description:  r.description || '',
    cr_id:        String(r.cr_id || ''),
    status:       r.status || '',
    assignee:     r.assignee || '',
    assignee_id:  String(r.assignee_id || ''),
    verifier:     r.verifier || '',
    due_date:     toTimestamp(r.due_date) || 0,
    is_overdue:   r.is_overdue === true || r.is_overdue === 'true',
    module:       'change_action',
    created_at:   toTimestamp(r.created_at) || now(),
    updated_at:   toTimestamp(r.updated_at) || now(),
    tenant_id:    tenantId,
  };
}

function mapCAPA(r, tenantId = '') {
  return {
    id:                String(r.id),
    display_id:        r.capa_number || String(r.id),
    capa_number:       r.capa_number || '',
    title:             r.title || '',
    description:       r.description || '',
    root_cause:        r.root_cause || '',
    corrective_action: r.corrective_action || '',
    type:              r.type || '',
    severity:          r.severity || '',
    phase:             r.phase || '',
    status:            r.status || '',
    owner:             r.owner || '',
    owner_id:          String(r.owner_id || ''),
    source:            r.source || '',
    // Link fields — used by "Where Used" to find CAPAs linked to NCRs, parts, documents
    ncr_id:            String(r.ncr_id || ''),
    due_date:          toTimestamp(r.due_date) || now(),
    module:            'capa',
    created_at:        toTimestamp(r.created_at) || now(),
    updated_at:        toTimestamp(r.updated_at) || now(),
    tenant_id:         tenantId,
  };
}

function mapNCR(r, tenantId = '') {
  return {
    id:          String(r.id),
    display_id:  String(r.id),
    title:       r.title || '',
    description: r.description || '',
    severity:    r.severity || '',
    status:      r.status || '',
    assignee:    r.assignee || '',
    assignee_id: String(r.assignee_id || ''),
    part_id:     String(r.part_id || ''),
    linked_capa: String(r.linked_capa || ''),  // for Where Used (NCR → CAPA reverse lookup hint)
    disposition: r.disposition || '',
    module:      'quality',
    created_at:  toTimestamp(r.created_at || r.ncr_date) || now(),
    updated_at:  toTimestamp(r.updated_at) || now(),
    tenant_id:   tenantId,
  };
}

function mapECR(r, tenantId = '') {
  return {
    id:           String(r.id),
    display_id:   String(r.id),
    title:        r.title || '',
    description:  r.description || '',
    priority:     r.priority || '',
    type:         r.type || '',
    status:       r.status || '',
    requested_by: r.requested_by || '',
    part_id:      String(r.part_id || ''),
    module:       'change',
    created_at:   toTimestamp(r.created_at || r.requested_date) || now(),
    updated_at:   toTimestamp(r.updated_at) || now(),
    tenant_id:    tenantId,
  };
}

function mapCR(r, tenantId = '') {
  return {
    id:           String(r.id),
    display_id:   String(r.id),
    title:        r.title || '',
    description:  r.description || '',
    priority:     r.priority || '',
    status:       r.status || '',
    requested_by: r.initiator || '',
    // owner_id is set to initiator_id so non-admin users can find CRs they created
    owner_id:     String(r.initiator_id || r.approver_id || ''),
    owner:        r.approver || '',
    part_id:      '',
    type:         'Change Request',
    module:       'cr',
    created_at:   toTimestamp(r.created_at) || now(),
    updated_at:   toTimestamp(r.updated_at) || now(),
    tenant_id:    tenantId,
  };
}

function mapCMIssue(r, tenantId = '') {
  return {
    id:            String(r.id),
    display_id:    String(r.id),
    title:         r.title || '',
    description:   r.description || '',
    severity:      r.severity || '',
    status:        r.status || '',
    assignee:      r.assignee || '',
    assignee_id:   String(r.assignee_id || ''),
    linked_module: r.module || '',
    module:        'issues',
    created_at:    toTimestamp(r.created_at || r.created) || now(),
    updated_at:    toTimestamp(r.updated_at || r.created_at || r.created) || now(),
    tenant_id:     tenantId,
  };
}

function mapIssue(r, tenantId = '') {
  let assignedIds = [];
  try {
    const raw = r.assigned_users;
    const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? JSON.parse(raw) : []);
    assignedIds = arr.filter(Boolean).map(String);
  } catch {}
  return {
    id:                  String(r.id),
    display_id:          String(r.id),
    title:               r.title || '',
    description:         r.description || '',
    severity:            r.severity || '',
    status:              r.lifecycle_state || r.status || '',
    assignee:            r.assignee || '',
    assignee_id:         String(r.assignee_id || ''),
    assigned_users_ids:  assignedIds,
    linked_module:       r.module || r.linked_module || '',
    module:              'issues',
    created_at:          toTimestamp(r.created_at || r.created_date || r.created) || now(),
    updated_at:          toTimestamp(r.updated_at) || now(),
    tenant_id:           tenantId,
  };
}

function mapProject(r, tenantId = '') {
  let assignedIds = [];
  try {
    const raw = r.team || r.assigned_users;
    const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? JSON.parse(raw) : []);
    assignedIds = arr.filter(Boolean).map(String);
  } catch {}
  return {
    id:              String(r.id),
    display_id:      String(r.id),
    name:            r.name || '',
    code:            r.code || '',
    description:     r.description || '',
    status:          r.lifecycle_state || r.status || '',
    type:            r.type || '',
    pm:                  r.pm || '',
    pm_id:               String(r.pm_id || ''),
    phase:               r.phase || '',
    lifecycle_state:     r.lifecycle_state || r.status || 'Draft',
    assigned_users_ids:  assignedIds,
    budget:              parseFloat(r.budget) || 0,
    progress:            parseInt(r.progress) || 0,
    start_date:          toTimestamp(r.start_date) || 0,
    end_date:            toTimestamp(r.end_date) || now(),
    module:              'projects',
    created_at:          toTimestamp(r.created_at) || now(),
    updated_at:          toTimestamp(r.updated_at) || now(),
    tenant_id:           tenantId,
  };
}

function mapRevision(r, tenantId = '') {
  return {
    id:                 'rev-' + r.document_id + '-' + r.version_number,
    document_id:        String(r.document_id),
    document_number:    r.document_number || '',
    version_number:     parseInt(r.version_number) || 1,
    revision_label:     r.revision_label || r.rev || '',
    change_description: r.change_description || r.change_summary || '',
    created_by:         r.created_by || r.uploaded_by || '',
    module:             'revisions',
    created_at:         toTimestamp(r.created_at || r.upload_date) || now(),
    tenant_id:          tenantId,
  };
}

function mapUser(r, tenantId = '') {
  return {
    id:         String(r.id),
    display_id: String(r.id),
    name:       r.name  || '',
    email:      r.email || '',
    role:       r.role  || '',
    dept:       r.dept  || '',
    status:     r.status || 'active',
    module:     'users',
    created_at: toTimestamp(r.created_at) || now(),
    updated_at: toTimestamp(r.updated_at) || now(),
    tenant_id:  tenantId,
  };
}

// ── Per-entity sync hooks (called after every PG save) ────────
// All hooks accept tenantId (= req.user.tenantDbName) as second arg
// so the indexed document is tagged with the correct tenant.
// Fire-and-forget — they never throw so they can't break PG saves.
async function onDocumentChanged(doc, tid = '')    { await upsert('plm_documents',      [mapDocument(doc, tid)]); }
async function onPartChanged(part, tid = '')       { await upsert('plm_parts',          [mapPart(part, tid)]); }
async function onCAPAChanged(capa, tid = '')       { await upsert('plm_capa',           [mapCAPA(capa, tid)]); }
async function onNCRChanged(ncr, tid = '')         { await upsert('plm_ncr',            [mapNCR(ncr, tid)]); }
async function onECRChanged(ecr, tid = '')         { await upsert('plm_ecr',            [mapECR(ecr, tid)]); }
async function onIssueChanged(issue, tid = '')     { await upsert('plm_issues',         [mapIssue(issue, tid)]); }
async function onProjectChanged(proj, tid = '')    { await upsert('plm_projects',       [mapProject(proj, tid)]); }
async function onCRChanged(cr, tid = '')           { await upsert('plm_ecr',            [mapCR(cr, tid)]); }
async function onCMIssueChanged(iss, tid = '')     { await upsert('plm_issues',         [mapCMIssue(iss, tid)]); }
async function onUserChanged(user, tid = '')       { await upsert('plm_users',          [mapUser(user, tid)]); }
async function onChangeActionChanged(ca, tid = '') { await upsert('plm_change_actions', [mapChangeAction(ca, tid)]); }
async function onEntityDeleted(col, id) { await del(col, id); }

async function onEntityChanged(type, data, tid = '') {
  const map = {
    document: onDocumentChanged, part: onPartChanged, capa: onCAPAChanged,
    ncr: onNCRChanged, ecr: onECRChanged, issue: onIssueChanged,
    project: onProjectChanged, cr: onCRChanged, cm_issue: onCMIssueChanged,
    user: onUserChanged,
  };
  const fn = map[type];
  if (fn) await fn(data, tid);
}

// ── Single-tenant reindex (uses ONE pg client, sequential) ────
// Checks out exactly one connection from the tenant pool, runs all
// queries sequentially through it, then releases it.
// safeClientQuery returns [] for any missing table so this never
// crashes for tenants with only some modules enabled.
async function _reindexOneTenant(db) {
  if (!(await isAvailable())) return;

  const pool = await getTenantPool(db);
  const pgClient = await pool.connect();   // one connection for the whole reindex

  try {
    console.log(`[IndexSync] Reindexing ${db}…`);

    // Run all queries sequentially through the single client
    // Join documents with their latest version to include current_version and revision_label
    const docs     = await safeClientQuery(pgClient, `
      SELECT d.*,
        COALESCE(v.version_number, 0)  AS current_version,
        COALESCE(v.revision_label, d.rev) AS version_label
      FROM documents d
      LEFT JOIN LATERAL (
        SELECT version_number, revision_label
        FROM document_versions
        WHERE document_id = d.id
        ORDER BY version_number DESC LIMIT 1
      ) v ON TRUE
    `);
    const parts    = await safeClientQuery(pgClient, 'SELECT * FROM parts');
    const capas    = await safeClientQuery(pgClient, 'SELECT * FROM capas');
    const ncrs     = await safeClientQuery(pgClient, 'SELECT * FROM non_conformance_reports');
    const ecrs     = await safeClientQuery(pgClient, 'SELECT * FROM engineering_change_requests');
    const issues   = await safeClientQuery(pgClient, 'SELECT * FROM issues');
    const projects = await safeClientQuery(pgClient, 'SELECT * FROM projects');
    const crs           = await safeClientQuery(pgClient, 'SELECT * FROM change_requests WHERE deleted_at IS NULL');
    const cmIssues      = await safeClientQuery(pgClient, 'SELECT * FROM change_management_issues WHERE deleted_at IS NULL');
    const changeActions = await safeClientQuery(pgClient, 'SELECT * FROM change_actions WHERE deleted_at IS NULL');
    const users         = await safeClientQuery(pgClient, 'SELECT * FROM users');
    const revisions     = await safeClientQuery(pgClient,
      `SELECT dv.*, d.document_number
       FROM document_versions dv
       JOIN documents d ON d.id = dv.document_id`
    );

    // Push to Typesense — sequential, each document tagged with tenant_id = db
    await upsert('plm_documents',      docs.map(r => mapDocument(r, db)));
    await upsert('plm_parts',          parts.map(r => mapPart(r, db)));
    await upsert('plm_capa',           capas.map(r => mapCAPA(r, db)));
    await upsert('plm_ncr',            ncrs.map(r => mapNCR(r, db)));
    await upsert('plm_ecr',            [
      ...ecrs.map(r => mapECR(r, db)),
      ...crs.map(r => mapCR(r, db)),
    ]);
    await upsert('plm_issues',         [
      ...issues.map(r => mapIssue(r, db)),
      ...cmIssues.map(r => mapCMIssue(r, db)),
    ]);
    await upsert('plm_change_actions', changeActions.map(r => mapChangeAction(r, db)));
    await upsert('plm_projects',       projects.map(r => mapProject(r, db)));
    await upsert('plm_revisions',      revisions.map(r => mapRevision(r, db)));
    await upsert('plm_users',          users.map(r => mapUser(r, db)));

    console.log(`[IndexSync] ✅ Reindex complete for ${db}`);
  } catch (err) {
    console.error(`[IndexSync] ❌ Reindex error for ${db}:`, err.message);
  } finally {
    pgClient.release();  // always release the connection back to the pool
  }
}

// ── Public reindexAll — queues tenants one at a time ─────────
// Pass a dbName to reindex a specific tenant (e.g. after creation).
// Call without arguments to reindex every active tenant.
// Concurrent calls are queued — only one runs at a time.
async function reindexAll(dbName) {
  if (!(await isAvailable())) {
    console.warn('[IndexSync] Typesense unavailable — skipping reindex');
    return;
  }

  let tenantDbs = [];
  if (dbName) {
    tenantDbs = [dbName];
  } else {
    try {
      const { platformPool } = require('../utils/db');
      const { rows } = await platformPool.query(
        `SELECT db_name FROM tenants WHERE db_name IS NOT NULL AND status = 'active'`
      );
      tenantDbs = rows.map(r => r.db_name).filter(Boolean);
    } catch {
      tenantDbs = [TENANT_DB];
    }
    if (!tenantDbs.length) tenantDbs = [TENANT_DB];
  }

  // Enqueue each tenant — they run one at a time via the queue
  for (const db of tenantDbs) {
    await _enqueueReindex(db);
  }
}

module.exports = {
  onDocumentChanged, onPartChanged, onCAPAChanged, onNCRChanged,
  onECRChanged, onIssueChanged, onProjectChanged,
  onCRChanged, onCMIssueChanged, onEntityChanged, onEntityDeleted,
  onUserChanged, onChangeActionChanged, reindexAll,
  mapDocument, mapPart, mapCAPA, mapNCR, mapECR, mapIssue,
  mapProject, mapRevision, mapCR, mapCMIssue, mapUser, mapChangeAction,
};
