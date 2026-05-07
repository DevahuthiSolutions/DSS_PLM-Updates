'use strict';
// ============================================================
// DSS PLM — Search Service (Typesense — ZERO SQL)
// FIXED:
//  1. Infix search for partial IDs (001, 00123, 2026-001, etc.)
//  2. NCR/ECR display_id now stores the real ID (NCR-001) so Detail page opens
//  3. Export searchCollection properly exported and used
//  4. Advanced search clears properly
//  5. Document management number search works
//  6. Fast search with infix enabled on display_id fields
// ============================================================
const { client, isAvailable } = require('../config/typesense');

const ROLE_COLLECTIONS = {
  'System Administrator': ['plm_documents','plm_parts','plm_capa','plm_ncr','plm_ecr','plm_change_actions','plm_issues','plm_projects','plm_users'],
  'Engineering Lead':     ['plm_documents','plm_parts','plm_capa','plm_ncr','plm_ecr','plm_change_actions','plm_issues','plm_projects'],
  'Quality Engineer':     ['plm_documents','plm_capa','plm_ncr','plm_ecr','plm_issues','plm_projects'],
  'Design Engineer':      ['plm_documents','plm_parts','plm_ecr','plm_change_actions','plm_issues','plm_projects'],
  'Procurement':          ['plm_parts','plm_projects'],
};
const DEFAULT_COLLECTIONS = ['plm_documents','plm_parts','plm_capa','plm_ncr','plm_ecr','plm_change_actions','plm_issues','plm_projects','plm_users'];

// Maps tenant enabledServices keys → Typesense collection names
const SERVICE_TO_COLLECTION = {
  documents: 'plm_documents', parts: 'plm_parts',
  change: 'plm_ecr', quality: 'plm_ncr', capa: 'plm_capa',
  issues: 'plm_issues', projects: 'plm_projects', programs: 'plm_projects',
  users: 'plm_users',
};
// Change service also enables change_actions search
const SERVICE_EXTRA_COLLECTIONS = {
  change: ['plm_change_actions'],
};

// Maps user permissions keys → Typesense collection names
const PERM_TO_COLLECTION = {
  documents: 'plm_documents', parts: 'plm_parts',
  change: 'plm_ecr', quality: 'plm_ncr', capa: 'plm_capa',
  issues: 'plm_issues', projects: 'plm_projects', programs: 'plm_projects',
};

function applyRBAC(user) {
  // 1. Start with role-based collections
  const isAdmin = !!(user && (
    user.role === 'System Administrator' ||
    user.isSuperAdmin ||
    (Array.isArray(user.permissions) && user.permissions.includes('all')) ||
    (typeof user.permissions === 'string' && user.permissions.includes('all'))
  ));

  let roleCols = isAdmin
    ? DEFAULT_COLLECTIONS
    : (ROLE_COLLECTIONS[user && user.role] || DEFAULT_COLLECTIONS);

  // 2. Filter by tenant's enabled services (tenant-level restriction)
  const services = user && Array.isArray(user.enabledServices) && user.enabledServices.length > 0
    ? user.enabledServices
    : null;
  if (services) {
    const tenantCols = new Set(services.map(s => SERVICE_TO_COLLECTION[s]).filter(Boolean));
    // Add extra collections for services that enable additional search collections
    services.forEach(s => (SERVICE_EXTRA_COLLECTIONS[s] || []).forEach(c => tenantCols.add(c)));
    // Users collection is accessible when enabled or for admins
    if (isAdmin || tenantCols.has('plm_users')) tenantCols.add('plm_users');
    roleCols = roleCols.filter(col => tenantCols.has(col));
  }

  // 3. For non-admins, further restrict by user's own permissions
  if (!isAdmin && user) {
    const userPerms = Array.isArray(user.permissions) ? user.permissions : [];
    if (userPerms.length > 0) {
      const permCols = new Set(userPerms.map(p => PERM_TO_COLLECTION[p]).filter(Boolean));
      permCols.add('plm_users'); // always allow user search
      roleCols = roleCols.filter(col => permCols.has(col));
    }
  }

  return roleCols.length > 0 ? roleCols : ['plm_users'];
}

// ALL searchable fields per collection — display_id is indexed with infix
// so partial searches like "001", "00123" work on IDs
const QUERY_FIELDS = {
  plm_documents:      'title,display_id,document_number,description,owner,type,rev,tags,content',
  plm_parts:          'name,display_id,description,material,supplier,class',
  plm_capa:           'title,display_id,capa_number,description,root_cause,corrective_action,owner,source',
  plm_ncr:            'title,display_id,description,assignee,disposition',
  plm_ecr:            'title,display_id,description,requested_by,type',
  plm_change_actions: 'title,display_id,description,assignee,cr_id',
  plm_issues:         'title,display_id,description,assignee,linked_module',
  plm_projects:       'name,display_id,code,description,pm,type,phase',
  plm_revisions:      'document_number,revision_label,change_description,created_by',
  plm_users:          'name,email,role,dept',
};

// Fields that support infix search (have infix:true in schema)
const INFIX_FIELDS = {
  plm_documents:      'display_id,document_number',
  plm_parts:          'display_id',
  plm_capa:           'display_id,capa_number',
  plm_ncr:            'display_id',
  plm_ecr:            'display_id',
  plm_change_actions: 'display_id',
  plm_issues:         'display_id',
  plm_projects:       'display_id,code',
  plm_revisions:      'document_number',
  plm_users:          '',
};

// infix search config: 'always' for id fields so partial searches like "001" work
const INFIX_CONFIG = {
  plm_documents:      'off,always,always,off,off,off,off,off,off',
  plm_parts:          'off,always,off,off,off,off',
  plm_capa:           'off,always,always,off,off,off,off,off',
  plm_ncr:            'off,always,off,off,off',
  plm_ecr:            'off,always,off,off,off',
  plm_change_actions: 'off,always,off,off,off',
  plm_issues:         'off,always,off,off,off',
  plm_projects:       'off,always,always,off,off,off,off',
  plm_revisions:      'always,off,off,off',
  plm_users:          'off,off,off,off',
};

const FACET_FIELDS = {
  plm_documents:      'status,type,owner,rev',
  plm_parts:          'status,class,supplier,rev',
  plm_capa:           'status,severity,type,phase,owner,source',
  plm_ncr:            'status,severity,assignee,disposition',
  plm_ecr:            'status,priority,type,requested_by',
  plm_change_actions: 'status,cr_id,assignee',
  plm_issues:         'status,severity,assignee,linked_module',
  plm_projects:       'status,type,pm,phase',
  plm_users:          'status,role,dept',
};

// Module aliases
const ALIAS_MAP = {
  'documents':'plm_documents','document':'plm_documents','doc':'plm_documents','docs':'plm_documents',
  'sop':'plm_documents','wi':'plm_documents','drawing':'plm_documents','specification':'plm_documents',
  'spec':'plm_documents','report':'plm_documents','manual':'plm_documents','procedure':'plm_documents',
  'design':'plm_documents','testplan':'plm_documents','test plan':'plm_documents','form':'plm_documents',
  'template':'plm_documents','eco':'plm_documents',
  'parts':'plm_parts','part':'plm_parts','catalog':'plm_parts','component':'plm_parts',
  'item':'plm_parts','pn':'plm_parts',
  'change':'plm_ecr','ecr':'plm_ecr','ecrs':'plm_ecr','engineering change':'plm_ecr',
  'change request':'plm_ecr','ecn':'plm_ecr',
  'ca':'plm_change_actions','change action':'plm_change_actions','change actions':'plm_change_actions',
  'quality':'plm_ncr','ncr':'plm_ncr','ncrs':'plm_ncr','non conformance':'plm_ncr',
  'nonconformance':'plm_ncr','non-conformance':'plm_ncr',
  'capa':'plm_capa','capas':'plm_capa','corrective action':'plm_capa','corrective':'plm_capa',
  'preventive':'plm_capa',
  'issues':'plm_issues','issue':'plm_issues','iss':'plm_issues','bug':'plm_issues','defect':'plm_issues',
  'ticket':'plm_issues','problem':'plm_issues',
  'projects':'plm_projects','project':'plm_projects','prj':'plm_projects','program':'plm_projects',
  'programs':'plm_projects','initiative':'plm_projects','prg':'plm_projects',
  'users':'plm_users','user':'plm_users','usr':'plm_users','team':'plm_users','teams':'plm_users',
};

const MODULE_TO_COL = {
  documents: 'plm_documents', parts: 'plm_parts', change: 'plm_ecr',
  change_action: 'plm_change_actions', ca: 'plm_change_actions',
  quality: 'plm_ncr', capa: 'plm_capa', issues: 'plm_issues',
  projects: 'plm_projects', programs: 'plm_projects',
  users: 'plm_users',
};
const COL_TO_MOD = {
  plm_documents: 'documents', plm_parts: 'parts', plm_ecr: 'change',
  plm_change_actions: 'change', plm_ncr: 'quality', plm_capa: 'capa',
  plm_issues: 'issues', plm_projects: 'projects', plm_users: 'users',
};

function resolveAlias(q) {
  if (!q) return null;
  return ALIAS_MAP[q.trim().toLowerCase()] || null;
}

function toTs(dateStr) { return Math.floor(new Date(dateStr).getTime() / 1000); }

// Build Typesense filter_by expression from advanced condition array
// Escape a value for Typesense filter_by expressions
// Maps frontend field keys → Typesense field names when they differ
const FIELD_ALIASES = {
  lifecycle_state: 'status',  // documents advanced search uses lifecycle_state, Typesense stores as status
  id: 'display_id',           // generic 'id' field searches should use display_id in Typesense
};

function escapeFilterValue(v) {
  if (v == null) return '';
  // Wrap in backticks and escape any backtick inside — safest for Typesense string filters
  return '`' + String(v).replace(/`/g, '\\`') + '`';
}

function buildFilterExpression(conditions) {
  const parts = [];
  for (const c of (conditions || [])) {
    const op  = c.op || c.operator;
    // Normalize field name using alias map
    const rawFld = c.field;
    const fld = FIELD_ALIASES[rawFld] || rawFld;
    const v   = c.value;
    if (!fld || !op) continue;
    const ev = escapeFilterValue(v);
    switch (op) {
      case 'equals':
        parts.push(`${fld}:=${ev}`);
        break;
      case 'is_empty':
      case 'isEmpty':
      case 'isempty':
        // Use backtick-quoted empty string — Typesense filter syntax for empty string
        parts.push(`${fld}:=\`\``);
        break;
      case 'notEquals':
      case 'not_equals':
        parts.push(`${fld}:!=${ev}`);
        break;
      case 'contains':
      case 'starts_with': {
        // For facet enum fields: use := filter.
        // For all other text fields: handled via extractTextQuery (q param).
        const facetFields = ['status','type','severity','priority','phase','source',
                             'disposition','confidentiality','class','linked_module','rev'];
        if (facetFields.includes(fld) && v && v.length <= 40 && !v.includes(' ')) {
          parts.push(`${fld}:=${ev}`);
        }
        // display_id / code / document_number / capa_number handled via extractTextQuery (infix q)
        break;
      }
      case 'not_empty':
      case 'isNotEmpty':
      case 'isnotempty':
        // Use backtick-quoted empty string with != operator
        parts.push(`${fld}:!=\`\``);
        break;
      case 'greaterThan':   if (v !== '' && v !== null && v !== undefined) parts.push(`${fld}:>${v}`); break;
      case 'lessThan':      if (v !== '' && v !== null && v !== undefined) parts.push(`${fld}:<${v}`); break;
      case 'between':       parts.push(`${fld}:[${v}..${c.valueTo || v}]`); break;
      case 'isOverdue':     parts.push(`due_date:<${Math.floor(Date.now()/1000)}`); break;
      case 'before':        parts.push(`${fld}:<${toTs(v)}`); break;
      case 'after':         parts.push(`${fld}:>${toTs(v)}`); break;
      default: break;
    }
  }
  return parts.filter(Boolean).join(' && ');
}

// Extract text query from "contains"/"starts_with" conditions for Typesense full-text
// Combines all text conditions into a single query string
function extractTextQuery(conditions) {
  const textOps = ['contains', 'starts_with'];
  // Date/numeric fields are handled by filter_by, not text query
  const dateFields = ['created_at','updated_at','released_at','due_date','start_date','end_date'];
  const textFields = [
    // ID / number fields — searched via infix in q param
    'display_id','document_number','capa_number','code','id',
    // free-text fields
    'title','name','description','owner','assignee','requested_by','pm',
    'root_cause','corrective_action','change_description','material','supplier','linked_module',
  ];
  const parts = [];
  for (const c of (conditions || [])) {
    const op = c.op || c.operator;
    if (textOps.includes(op) && textFields.includes(c.field) && c.value && !dateFields.includes(c.field)) {
      parts.push(c.value);
    }
  }
  // Return joined terms so multi-condition text searches work
  return parts.length ? parts.join(' ') : '*';
}

// FIXED: formatHit — NCR/ECR display_id is stored as "NCR-001"/"ECR-2026-001" (the real DB id)
// rawId = same as id (since they match PG primary key)
// This ensures DetailPage correctly fetches the item from the REST API
function formatHit(hit, col) {
  const doc = hit.document || hit;
  const hl  = hit.highlights || [];
  const hlMap = {};
  hl.forEach(h => {
    hlMap[h.field] = h.snippets && h.snippets[0] ? h.snippets[0] : (h.value || '');
  });
  const s   = (v) => (v && typeof v === 'string') ? v : '';
  const mod = COL_TO_MOD[col] || s(doc.module) || col.replace('plm_', '');

  // FIXED: display_id is the primary lookup ID. For NCR/ECR/ISS it equals the PG id.
  // rawId must be the actual PG primary key so the detail API fetch works.
  const displayId = s(doc.display_id) || s(doc.document_number) || s(doc.capa_number) || s(doc.code) || doc.id;
  const rawId = doc.id; // Always the Typesense/PG primary key

  const base = {
    _id:    doc.id,
    id:     displayId,
    rawId,
    module: mod,
    title:      s(doc.title) || s(doc.name) || 'Untitled',
    number:     displayId,
    status:     s(doc.status),
    owner:      s(doc.owner) || s(doc.pm) || s(doc.assignee),
    description:s(doc.description),
    severity:   s(doc.severity),
    priority:   s(doc.priority),
    rev:        s(doc.rev),
    type:       s(doc.type),
    updatedAt:  doc.updated_at ? new Date(doc.updated_at * 1000).toISOString() : null,
    createdAt:  doc.created_at ? new Date(doc.created_at * 1000).toISOString() : null,
    _highlight: {
      title:      hlMap.title || hlMap.name || null,
      description:hlMap.description || null,
      number:     hlMap.display_id || hlMap.document_number || null,
    },
    _raw: doc,
  };

  if (mod === 'documents') {
    base.documentNumber  = s(doc.document_number);
    base.lifecycleState  = s(doc.status);
    base.confidentiality = s(doc.confidentiality);
    base.isControlled    = doc.is_controlled;
    base.tags            = Array.isArray(doc.tags) ? doc.tags : [];
  }
  if (mod === 'capa') {
    base.capaNumber       = s(doc.capa_number || doc.display_id);
    base.phase            = s(doc.phase);
    base.source           = s(doc.source);
    base.rootCause        = s(doc.root_cause);
    base.correctiveAction = s(doc.corrective_action);
    base.dueDate          = doc.due_date ? new Date(doc.due_date*1000).toISOString() : null;
  }
  if (mod === 'quality') {
    base.assignee    = s(doc.assignee);
    base.disposition = s(doc.disposition);
    base.partId      = s(doc.part_id);
  }
  if (mod === 'change') {
    base.requestedBy = s(doc.requested_by);
    base.partId      = s(doc.part_id);
  }
  if (mod === 'parts') {
    base.name     = s(doc.name);
    base.material = s(doc.material);
    base.supplier = s(doc.supplier);
    base.class    = s(doc.class);
    base.cost     = doc.cost;
    base.leadTime = doc.lead_time;
  }
  if (mod === 'issues') {
    base.assignee     = s(doc.assignee);
    base.linkedModule = s(doc.linked_module);
  }
  if (mod === 'projects') {
    base.name     = s(doc.name);
    base.code     = s(doc.code);
    base.pm       = s(doc.pm);
    base.phase    = s(doc.phase);
    base.progress = doc.progress;
    base.budget   = doc.budget;
  }
  if (mod === 'users') {
    base.name   = s(doc.name);
    base.email  = s(doc.email);
    base.role   = s(doc.role);
    base.dept   = s(doc.dept);
    // Override title/number so search bar shows name + email correctly
    base.title  = s(doc.name) || s(doc.email);
    base.number = s(doc.display_id) || s(doc.id);
  }
  return base;
}

function groupByModule(hits) {
  return hits.reduce((acc, hit) => {
    const m = hit.module || 'other';
    (acc[m] = acc[m] || []).push(hit);
    return acc;
  }, {});
}

function emptyResult(q) {
  return { hits:[], grouped:{}, totalHits:0, processingTimeMs:0, query:q, source:'unavailable' };
}

// ── Tenant isolation filter ────────────────────────────────────
// Returns a Typesense filter expression that restricts results to
// the current tenant's data only.  All indexed documents include
// tenant_id = tenantDbName so this filter is always effective.
function tenantFilter(user) {
  const tid = user && (user.tenantDbName || user.tenantId || user.tenantCode);
  return tid ? `tenant_id:=\`${tid}\`` : null;
}

// Merge a tenant filter with any existing filter_by string
function mergeFilter(existing, extra) {
  if (!extra) return existing || undefined;
  if (!existing) return extra;
  return `${existing} && ${extra}`;
}

// Build user-assignment filter for non-admin users.
// This restricts search results to items ASSIGNED TO or OWNED BY the current user.
// Admins bypass this filter entirely — they see all tenant data.
// Returns null → no filter (admin or unknown collection).
function userAssignmentFilter(user, col) {
  if (!user) return null;
  const isAdmin = user.role === 'System Administrator' || user.isSuperAdmin ||
    (Array.isArray(user.permissions) && user.permissions.includes('all')) ||
    (typeof user.permissions === 'string' && user.permissions.includes('all'));
  if (isAdmin) return null;

  const uid = user.id;
  if (!uid) return null;

  // For each collection, build a filter that matches items the user can see.
  // We include both direct assignment AND ownership so users can always find their own items.
  // assigned_users_ids is a string[] field — Typesense filters with :=value checks containment.
  const filters = {
    plm_parts:          `(owner_id:=\`${uid}\` || assigned_users_ids:=\`${uid}\`)`,
    // Issues: user is assignee OR in assigned_users_ids
    plm_issues:         `(assignee_id:=\`${uid}\` || assigned_users_ids:=\`${uid}\`)`,
    // NCR: user is assignee
    plm_ncr:            `assignee_id:=\`${uid}\``,
    // ECR/CR: owner_id (for CRs) — note: requested_by in ECR is a name string, use owner_id
    plm_ecr:            `owner_id:=\`${uid}\``,
    // Change Actions: assignee
    plm_change_actions: `assignee_id:=\`${uid}\``,
    // CAPA: owner_id OR assigned_users_ids
    plm_capa:           `(owner_id:=\`${uid}\` || assigned_users_ids:=\`${uid}\`)`,
    // Projects: PM or team member
    plm_projects:       `(pm_id:=\`${uid}\` || assigned_users_ids:=\`${uid}\`)`,
    // Documents: owner visible to all permitted users (no extra restriction)
    plm_documents:      null,
    plm_users:          null,
  };

  return col in filters ? filters[col] : null;
}

// Build search params with infix enabled for partial ID matching
// Injects the tenant filter + optional user assignment filter when user is provided.
function buildSearchParams(col, q, extra, user) {
  const tf  = tenantFilter(user);
  const uf  = userAssignmentFilter(user, col);
  // Merge: existing filter && tenant_id filter && user assignment filter
  const combined = mergeFilter(mergeFilter(extra && extra.filter_by, tf), uf);
  const params = {
    q: q || '*',
    query_by: QUERY_FIELDS[col] || 'title',
    ...extra,
    filter_by: combined,
  };
  // Enable infix search on id fields so "001" matches "NCR-001", "PN-00123", etc.
  if (INFIX_CONFIG[col] && q && q !== '*') {
    params.infix = INFIX_CONFIG[col];
  }
  return params;
}

// ── searchAll — multiSearch across all allowed collections ────
async function searchAll(q, params, user) {
  params = params || {};
  if (!(await isAvailable())) return emptyResult(q);
  const allowed = applyRBAC(user);
  const page    = parseInt(params.page  || 1);
  const limit   = parseInt(params.limit || 20);

  if (params.module) {
    const col = MODULE_TO_COL[params.module] || (`plm_${params.module}`);
    if (allowed.includes(col)) {
      return searchCollection(col, q, params, user);
    }
  }

  // If query is a module alias word, restrict to that collection
  const aliasCol = resolveAlias(q);
  if (aliasCol && allowed.includes(aliasCol)) {
    return searchCollection(aliasCol, '*', params, user);
  }

  const filterParts = [];
  if (params.status) filterParts.push(`status:=${params.status}`);

  const searches = allowed.map(col => buildSearchParams(col, q || '*', {
    filter_by:            filterParts.join(' && ') || undefined,
    per_page:             limit,
    page,
    highlight_full_fields:QUERY_FIELDS[col],
    facet_by:             'status,module',
    num_typos:            2,
    prefix:               true,
    sort_by:              'updated_at:desc',
    collection:           col,
  }, user));

  const start    = Date.now();
  const response = await client.multiSearch.perform({ searches });
  const took     = Date.now() - start;
  const allHits  = [];
  let totalHits  = 0;
  (response.results || []).forEach((result, i) => {
    if (result.error) return;
    totalHits += result.found || 0;
    (result.hits || []).forEach(hit => allHits.push(formatHit(hit, allowed[i])));
  });
  return { hits:allHits, grouped:groupByModule(allHits), totalHits, processingTimeMs:took, query:q, page, limit, source:'typesense' };
}

// ── searchCollection — single collection search ───────────────
async function searchCollection(col, q, params, user) {
  params = params || {};
  if (!(await isAvailable())) return emptyResult(q);
  const page   = parseInt(params.page  || 1);
  const limit  = parseInt(params.limit || 20);
  const fParts = [];
  if (params.status)   fParts.push(`status:=\`${params.status}\``);
  if (params.type)     fParts.push(`type:=\`${params.type}\``);
  if (params.severity) fParts.push(`severity:=\`${params.severity}\``);
  if (params.dateFrom) fParts.push(`updated_at:>${toTs(params.dateFrom)}`);
  if (params.dateTo)   fParts.push(`updated_at:<${toTs(params.dateTo)}`);
  const sortBy = params.sortBy ? `${params.sortBy}:${(params.sortOrder||'desc').toLowerCase()}` : 'updated_at:desc';

  const searchParams = buildSearchParams(col, q || '*', {
    filter_by:            fParts.join(' && ') || undefined,
    sort_by:              sortBy,
    page,
    per_page:             limit,
    highlight_full_fields:QUERY_FIELDS[col],
    facet_by:             FACET_FIELDS[col],
    num_typos:            2,
    prefix:               true,
  }, user);

  const result = await client.collections(col).documents().search(searchParams);
  const hits = (result.hits || []).map(h => formatHit(h, col));
  return { hits, grouped:groupByModule(hits), totalHits:result.found||0, processingTimeMs:result.search_time_ms||0, facets:result.facet_counts||[], query:q, page, limit, source:'typesense' };
}

// ── getSuggestions — fast typeahead, 3 per module, grouped ────
async function getSuggestions(q, user) {
  if (!q || q.length < 1 || !(await isAvailable())) return [];
  const allowed = applyRBAC(user);

  const aliasCol = resolveAlias(q);
  const tf = tenantFilter(user);
  if (aliasCol && allowed.includes(aliasCol)) {
    const result = await client.collections(aliasCol).documents().search({
      q: '*', query_by: QUERY_FIELDS[aliasCol], per_page: 5,
      sort_by: 'updated_at:desc', num_typos: 0,
      filter_by: tf || undefined,
    });
    return (result.hits || []).map(h => formatHit(h, aliasCol));
  }

  const searches = allowed.map(col => buildSearchParams(col, q, {
    per_page:   3,
    num_typos:  2,
    prefix:     true,
    collection: col,
  }, user));

  const response = await client.multiSearch.perform({ searches });
  const hits = [];
  (response.results || []).forEach((result, i) => {
    (result.hits || []).forEach(hit => hits.push(formatHit(hit, allowed[i])));
  });
  return hits;
}

// ── advancedSearch — multi-condition search ───────────────────
async function advancedSearch(col, conditions, sortField, sortOrder, page, limit, user) {
  if (!(await isAvailable())) return emptyResult('');
  const filterExpr = buildFilterExpression(conditions);
  const textQ      = extractTextQuery(conditions);

  // Detect if search is ID/number based (e.g. "NCR-001", "ECR-2026", "001")
  // If so, enable infix so partial ID matches work properly
  const isIdSearch = textQ !== '*' && /^[A-Z0-9\-]+$/i.test(textQ.trim());
  const infixCols  = INFIX_FIELDS[col];
  const infixConf  = isIdSearch && infixCols ? INFIX_CONFIG[col] : undefined;

  const searchParams = buildSearchParams(col, textQ, {
    filter_by:   filterExpr || undefined,
    sort_by:     sortField ? `${sortField}:${(sortOrder||'desc').toLowerCase()}` : 'updated_at:desc',
    page:        page  || 1,
    per_page:    limit || 20,
    facet_by:    FACET_FIELDS[col],
    num_typos:   isIdSearch ? 0 : 2,
    prefix:      !isIdSearch,
    infix:       infixConf,
  }, user);

  try {
    const result = await client.collections(col).documents().search(searchParams);
    const hits = (result.hits || []).map(h => formatHit(h, col));
    return { hits, grouped:groupByModule(hits), totalHits:result.found||0, processingTimeMs:result.search_time_ms||0, facets:result.facet_counts||[], source:'typesense' };
  } catch (err) {
    // Return empty result for invalid filter expressions (e.g. unknown field) instead of throwing
    console.warn('[advancedSearch] Typesense error for collection', col, ':', err.message);
    return { hits:[], grouped:{}, totalHits:0, processingTimeMs:0, facets:[], source:'typesense', error: err.message };
  }
}

// ── whereUsed — cross-reference an entity across modules ──────
// Finds all records that reference the given entity by its ID.
// Uses proper Typesense filter_by on indexed link fields for accuracy.
async function whereUsed(entityType, entityId, user) {
  if (!(await isAvailable())) return {};
  const results = {};
  const tf = tenantFilter(user);
  const addTf = (base) => tf ? (base ? `${base} && ${tf}` : tf) : (base || undefined);

  try {
    // All entity types: search by text query as fallback
    const textSearches = [
      { collection:'plm_ncr',    q:entityId, query_by:'title,description,display_id',  per_page:20, filter_by: addTf() },
      { collection:'plm_ecr',    q:entityId, query_by:'title,description,display_id',  per_page:20, filter_by: addTf() },
      { collection:'plm_capa',   q:entityId, query_by:'title,description,capa_number', per_page:10, filter_by: addTf() },
      { collection:'plm_issues', q:entityId, query_by:'title,description,display_id',  per_page:10, filter_by: addTf() },
    ];

    // Entity-specific indexed field lookups (more accurate than text search)
    if (entityType === 'quality' || (entityType === 'ncr') || (typeof entityId === 'string' && entityId.toUpperCase().startsWith('NCR'))) {
      // NCR referenced by CAPA (ncr_id field)
      textSearches[2].q         = '*';
      textSearches[2].filter_by = addTf(`ncr_id:=\`${entityId}\``);
    }
    if (entityType === 'part' || (typeof entityId === 'string' && entityId.toUpperCase().startsWith('PN'))) {
      // Part referenced by NCR and ECR (part_id field)
      textSearches[0].q         = '*';
      textSearches[0].filter_by = addTf(`part_id:=\`${entityId}\``);
      textSearches[1].q         = '*';
      textSearches[1].filter_by = addTf(`part_id:=\`${entityId}\``);
    }

    const res = await client.multiSearch.perform({ searches: textSearches });
    results.ncrs   = (res.results[0].hits||[]).map(h => formatHit(h,'plm_ncr'));
    results.ecrs   = (res.results[1].hits||[]).map(h => formatHit(h,'plm_ecr'));
    results.capas  = (res.results[2].hits||[]).map(h => formatHit(h,'plm_capa'));
    results.issues = (res.results[3].hits||[]).map(h => formatHit(h,'plm_issues'));
  } catch(e) { console.error('[searchService] whereUsed error:', e.message); }
  return results;
}

async function getSimilarItems(col, docId) {
  if (!(await isAvailable())) return [];
  try {
    const source = await client.collections(col).documents(docId).retrieve();
    const q      = [source.title, source.description, source.name].filter(Boolean).join(' ').slice(0,120);
    const result = await client.collections(col).documents().search({
      q: q || '*', query_by: QUERY_FIELDS[col],
      filter_by: `id:!=${docId}`, per_page: 5,
    });
    return (result.hits||[]).map(h => formatHit(h, col));
  } catch { return []; }
}

async function getRevisions(documentId) {
  if (!(await isAvailable())) return [];
  try {
    const result = await client.collections('plm_revisions').documents().search({
      q: '*', query_by: 'document_number,revision_label,change_description',
      filter_by: `document_id:=${documentId}`,
      sort_by: 'version_number:desc', per_page: 50,
    });
    return (result.hits||[]).map(h => h.document);
  } catch { return []; }
}

module.exports = {
  searchAll, searchCollection, getSuggestions, advancedSearch,
  whereUsed, getSimilarItems, getRevisions,
  buildFilterExpression, applyRBAC, groupByModule, formatHit,
};
