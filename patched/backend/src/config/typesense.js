'use strict';
const Typesense = require('typesense');

const client = new Typesense.Client({
  nodes: [{ host: process.env.TYPESENSE_HOST || 'localhost', port: parseInt(process.env.TYPESENSE_PORT || '8108'), protocol: process.env.TYPESENSE_PROTOCOL || 'http' }],
  apiKey: process.env.TYPESENSE_API_KEY || 'plm-search-key-2026',
  connectionTimeoutSeconds: 5, retryIntervalSeconds: 0.1, numRetries: 3,
});

function toTimestamp(val) {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  const d = new Date(val);
  return isNaN(d.getTime()) ? 0 : Math.floor(d.getTime() / 1000);
}

// FIXED: Added 'infix: true' on id/display_id/document_number/code fields
// so searches like "001", "00123", "2026" match partial IDs
// tenant_id is added to every main data collection so searches are
// automatically scoped to the current tenant's data only.
// Value = tenantDbName (e.g. 'dss_plm_xyz') from the JWT.
const TENANT_ID_FIELD = { name: 'tenant_id', type: 'string', facet: true };

const SCHEMAS = [
  {
    name: 'plm_documents',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'document_number', type: 'string', optional: true, infix: true },
      { name: 'title', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'type', type: 'string', facet: true, optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'rev', type: 'string', facet: true, optional: true },
      { name: 'current_version', type: 'int32', optional: true },   // latest version number (1,2,3…)
      { name: 'version_label', type: 'string', optional: true },    // latest revision label (Rev A, Rev B…)
      { name: 'owner', type: 'string', facet: true, optional: true },
      { name: 'owner_id', type: 'string', optional: true },
      { name: 'tags', type: 'string[]', facet: true, optional: true },
      { name: 'confidentiality', type: 'string', facet: true, optional: true },
      { name: 'is_controlled', type: 'bool', optional: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      { name: 'released_at', type: 'int64', optional: true },
      { name: 'content', type: 'string', optional: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  {
    name: 'plm_parts',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'name', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'class', type: 'string', facet: true, optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'lifecycle_state', type: 'string', facet: true, optional: true },
      { name: 'rev', type: 'string', facet: true, optional: true },
      { name: 'material', type: 'string', optional: true },
      { name: 'supplier', type: 'string', facet: true, optional: true },
      { name: 'owner_id', type: 'string', optional: true },
      { name: 'assigned_users_ids', type: 'string[]', optional: true },  // for user assignment search
      { name: 'cost', type: 'float', optional: true },
      { name: 'lead_time', type: 'int32', optional: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  {
    name: 'plm_capa',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'capa_number', type: 'string', optional: true, infix: true },
      { name: 'title', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'root_cause', type: 'string', optional: true },
      { name: 'corrective_action', type: 'string', optional: true },
      { name: 'type', type: 'string', facet: true, optional: true },
      { name: 'severity', type: 'string', facet: true, optional: true },
      { name: 'phase', type: 'string', facet: true, optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'owner', type: 'string', facet: true, optional: true },
      { name: 'owner_id', type: 'string', optional: true },
      { name: 'source', type: 'string', facet: true, optional: true },
      { name: 'ncr_id', type: 'string', facet: true, optional: true },   // for NCR→CAPA where-used
      { name: 'due_date', type: 'int64', sort: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  {
    name: 'plm_ncr',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'title', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'severity', type: 'string', facet: true, optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'assignee', type: 'string', facet: true, optional: true },
      { name: 'assignee_id', type: 'string', optional: true },
      { name: 'part_id', type: 'string', optional: true },
      { name: 'linked_capa', type: 'string', optional: true },   // for NCR→CAPA where-used hint
      { name: 'disposition', type: 'string', facet: true, optional: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  {
    name: 'plm_ecr',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'title', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'priority', type: 'string', facet: true, optional: true },
      { name: 'type', type: 'string', facet: true, optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'requested_by', type: 'string', facet: true, optional: true },
      { name: 'owner_id', type: 'string', optional: true },   // initiator_id for non-admin visibility
      { name: 'part_id', type: 'string', optional: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  {
    name: 'plm_issues',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'title', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'severity', type: 'string', facet: true, optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'assignee', type: 'string', facet: true, optional: true },
      { name: 'assignee_id', type: 'string', optional: true },
      { name: 'assigned_users_ids', type: 'string[]', optional: true },
      { name: 'linked_module', type: 'string', facet: true, optional: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  {
    name: 'plm_projects',
    fields: [
      { name: 'id', type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'name', type: 'string' },
      { name: 'code', type: 'string', optional: true, infix: true },
      { name: 'description', type: 'string', optional: true },
      { name: 'status', type: 'string', facet: true, optional: true },
      { name: 'type', type: 'string', facet: true, optional: true },
      { name: 'pm', type: 'string', facet: true, optional: true },
      { name: 'pm_id', type: 'string', optional: true },
      { name: 'phase', type: 'string', facet: true, optional: true },
      { name: 'lifecycle_state', type: 'string', facet: true, optional: true },
      { name: 'assigned_users_ids', type: 'string[]', optional: true },
      { name: 'budget', type: 'float', optional: true },
      { name: 'progress', type: 'int32', optional: true },
      { name: 'start_date', type: 'int64', optional: true },
      { name: 'end_date', type: 'int64', sort: true },
      { name: 'module', type: 'string', facet: true },
      { name: 'created_at', type: 'int64', optional: true },
      { name: 'updated_at', type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  { name: 'plm_recent_items', fields: [{ name: 'id', type: 'string' }, { name: 'user_id', type: 'string', facet: true }, { name: 'tenant_id', type: 'string', facet: true, optional: true }, { name: 'entity_type', type: 'string', optional: true }, { name: 'entity_id', type: 'string', optional: true }, { name: 'entity_title', type: 'string', optional: true }, { name: 'entity_number', type: 'string', optional: true }, { name: 'action', type: 'string', facet: true, optional: true }, { name: 'module', type: 'string', facet: true, optional: true }, { name: 'accessed_at', type: 'int64', sort: true }], default_sorting_field: 'accessed_at' },
  { name: 'plm_pins', fields: [{ name: 'id', type: 'string' }, { name: 'user_id', type: 'string', facet: true }, { name: 'tenant_id', type: 'string', facet: true, optional: true }, { name: 'entity_type', type: 'string', optional: true }, { name: 'entity_id', type: 'string', optional: true }, { name: 'entity_title', type: 'string', optional: true }, { name: 'entity_number', type: 'string', optional: true }, { name: 'module', type: 'string', facet: true, optional: true }, { name: 'pinned_at', type: 'int64', sort: true }], default_sorting_field: 'pinned_at' },
  { name: 'plm_saved_searches', fields: [{ name: 'id', type: 'string' }, { name: 'user_id', type: 'string', facet: true }, { name: 'tenant_id', type: 'string', facet: true, optional: true }, { name: 'name', type: 'string' }, { name: 'query', type: 'string', optional: true }, { name: 'filters', type: 'string', optional: true }, { name: 'collection', type: 'string', facet: true, optional: true }, { name: 'subscribed', type: 'bool', optional: true }, { name: 'last_checked', type: 'int64', optional: true }, { name: 'created_at', type: 'int64', sort: true }], default_sorting_field: 'created_at' },
  { name: 'plm_history', fields: [{ name: 'id', type: 'string' }, { name: 'user_id', type: 'string', facet: true }, { name: 'tenant_id', type: 'string', facet: true, optional: true }, { name: 'query', type: 'string' }, { name: 'module', type: 'string', facet: true, optional: true }, { name: 'results_count', type: 'int32', optional: true }, { name: 'searched_at', type: 'int64', sort: true }], default_sorting_field: 'searched_at' },
  { name: 'plm_analytics', fields: [{ name: 'id', type: 'string' }, { name: 'query', type: 'string' }, { name: 'user_id', type: 'string', facet: true, optional: true }, { name: 'module', type: 'string', facet: true, optional: true }, { name: 'results_count', type: 'int32', optional: true }, { name: 'took_ms', type: 'int32', optional: true }, { name: 'filters_used', type: 'string', optional: true }, { name: 'searched_at', type: 'int64', sort: true }], default_sorting_field: 'searched_at' },
  // Change Actions — searchable sub-items of Change Requests (CA-YYYY-NNN-NNN pattern)
  {
    name: 'plm_change_actions',
    fields: [
      { name: 'id',             type: 'string' },
      { name: 'display_id',     type: 'string', optional: true, infix: true },
      { name: 'title',          type: 'string' },
      { name: 'description',    type: 'string', optional: true },
      { name: 'cr_id',          type: 'string', facet: true, optional: true },
      { name: 'status',         type: 'string', facet: true, optional: true },
      { name: 'assignee',       type: 'string', facet: true, optional: true },
      { name: 'assignee_id',    type: 'string', optional: true },
      { name: 'verifier',       type: 'string', optional: true },
      { name: 'due_date',       type: 'int64', optional: true },
      { name: 'is_overdue',     type: 'bool', optional: true },
      { name: 'module',         type: 'string', facet: true },
      { name: 'created_at',     type: 'int64', optional: true },
      { name: 'updated_at',     type: 'int64', sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  { name: 'plm_revisions', fields: [{ name: 'id', type: 'string' }, { name: 'document_id', type: 'string', facet: true }, { name: 'document_number', type: 'string', optional: true, infix: true }, { name: 'version_number', type: 'int32', sort: true }, { name: 'revision_label', type: 'string', facet: true, optional: true }, { name: 'change_description', type: 'string', optional: true }, { name: 'created_by', type: 'string', facet: true, optional: true }, { name: 'module', type: 'string', facet: true, optional: true }, { name: 'created_at', type: 'int64', sort: true }, TENANT_ID_FIELD], default_sorting_field: 'created_at' },
  {
    name: 'plm_users',
    fields: [
      { name: 'id',         type: 'string' },
      { name: 'display_id', type: 'string', optional: true, infix: true },
      { name: 'name',       type: 'string' },
      { name: 'email',      type: 'string', optional: true },
      { name: 'role',       type: 'string', facet: true, optional: true },
      { name: 'dept',       type: 'string', facet: true, optional: true },
      { name: 'status',     type: 'string', facet: true, optional: true },
      { name: 'module',     type: 'string', facet: true },
      { name: 'created_at', type: 'int64',  optional: true },
      { name: 'updated_at', type: 'int64',  sort: true },
      TENANT_ID_FIELD,
    ],
    default_sorting_field: 'updated_at',
  },
  { name: 'plm_subscriptions', fields: [{ name: 'id', type: 'string' }, { name: 'user_id', type: 'string', facet: true }, { name: 'saved_search_id', type: 'string', optional: true }, { name: 'saved_search_name', type: 'string', optional: true }, { name: 'query', type: 'string', optional: true }, { name: 'filters', type: 'string', optional: true }, { name: 'collection', type: 'string', facet: true, optional: true }, { name: 'last_notified', type: 'int64', optional: true }, { name: 'is_active', type: 'bool', facet: true }, { name: 'created_at', type: 'int64', sort: true }], default_sorting_field: 'created_at' },
];

// Collections that hold tenant data — need tenant_id for search isolation
const TENANT_DATA_COLLECTIONS = new Set([
  'plm_documents','plm_parts','plm_capa','plm_ncr','plm_ecr',
  'plm_issues','plm_projects','plm_users','plm_revisions','plm_change_actions',
]);

async function createCollections() {
  for (const schema of SCHEMAS) {
    try {
      const existing = await client.collections(schema.name).retrieve();
      const fields   = existing.fields || [];

      // Rebuild if a required field is missing (tenant_id or content)
      const needsTenantId = TENANT_DATA_COLLECTIONS.has(schema.name) &&
                            !fields.some(f => f.name === 'tenant_id');
      const needsContent  = schema.name === 'plm_documents' &&
                            !fields.some(f => f.name === 'content');

      if (needsTenantId || needsContent) {
        try {
          await client.collections(schema.name).delete();
          await client.collections().create(schema);
          const reason = [needsTenantId && 'tenant_id', needsContent && 'content'].filter(Boolean).join(', ');
          console.log(`✅ Typesense ${schema.name} rebuilt (added: ${reason})`);
        } catch (e) {
          console.warn(`⚠️  Could not rebuild ${schema.name}:`, e.message);
        }
      }
    } catch {
      try {
        await client.collections().create(schema);
        console.log(`✅ Typesense collection created: ${schema.name}`);
      } catch (err) {
        console.error(`❌ Failed to create collection ${schema.name}:`, err.message);
      }
    }
  }
}

async function dropAndRecreateMainCollections() {
  // Drop main data collections + meta collections so schemas are always in sync with the code.
  const toDrop = [
    'plm_documents','plm_parts','plm_capa','plm_ncr','plm_ecr','plm_issues',
    'plm_projects','plm_users','plm_change_actions',
    'plm_recent_items','plm_pins','plm_saved_searches','plm_history','plm_subscriptions',
  ];
  for (const name of toDrop) {
    try { await client.collections(name).delete(); } catch {}
  }
  await createCollections();
}

async function setupAnalyticsRules() {
  try {
    await client.analytics.rules().upsert('plm-popular-queries', {
      type: 'popular_queries',
      params: { source: { collections: SCHEMAS.slice(0, 7).map(s => s.name) }, destination: { collection: 'plm_analytics' }, limit: 1000 },
    });
    console.log('✅ Typesense analytics rules configured');
  } catch (err) {
    console.warn('⚠️  Analytics rules skipped:', err.message);
  }
}

async function isAvailable() {
  try { await client.health.retrieve(); return true; } catch { return false; }
}

module.exports = { client, SCHEMAS, toTimestamp, createCollections, dropAndRecreateMainCollections, setupAnalyticsRules, isAvailable };
