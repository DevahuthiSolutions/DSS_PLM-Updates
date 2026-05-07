// ============================================================
// FILE    : search.config.js
// PATH    : src/config/search.config.js
//
// PURPOSE
//   Single source of truth for ALL advanced-search field definitions
//   across every module.  GlobalSearch.jsx imports SEARCH_FIELDS_CONFIG
//   instead of using hardcoded arrays, so:
//
//     • Adding a new field to a module = add ONE entry in this file.
//     • The field auto-appears in the Advanced Search modal.
//     • No other file needs changing.
//
// FIELD TYPES
//   (omit 'type' for plain text)
//   type: 'select'  → renders a dropdown;  provide opts: [...]
//   type: 'date'    → renders a date picker; uses before/after operators
//   type: 'number'  → renders a number input; uses equals/gt/lt operators
//
// FLAGS
//   noEmpty: true   → hides the "is empty" / "is not empty" operators
//                     (use for fields that always have a value, e.g. IDs)
//
// HOW TO ADD A NEW SEARCHABLE FIELD
//   1. Add the field to the relevant module array below.
//   2. Make sure the Typesense schema in backend/src/config/typesense.js
//      includes the field with the same name.
//   3. Rebuild the search index:  POST /api/search/reindex-full
//   That's it — no frontend component code needs to change.
// ============================================================

export const SEARCH_FIELDS_CONFIG = {
  documents: [
    { key: 'title',           label: 'Name / Title' },
    { key: 'document_number', label: 'Document Number',          noEmpty: true },
    { key: 'type',            label: 'Type',                     type: 'select', opts: ['SOP','WI','Drawing','Specification','Report','Manual','Procedure','Design','Template','Form','Policy','Standard','ECO','CAPA','Other'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['draft','in_review','pending_approval','approved','released','under_change','obsolete','cancelled'] },
    { key: 'rev',             label: 'Revision Label (Rev A…)',  noEmpty: true },
    { key: 'current_version', label: 'Version Number',           type: 'number' },
    { key: 'owner',           label: 'Owner / Author' },
    { key: 'confidentiality', label: 'Confidentiality',          type: 'select', opts: ['Public','Internal','Confidential','Restricted'] },
    { key: 'description',     label: 'Description' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  parts: [
    { key: 'name',            label: 'Part Name' },
    { key: 'display_id',      label: 'Part Number / ID',         noEmpty: true },
    { key: 'class',           label: 'Class',                    type: 'select', opts: ['Mechanical','Electronic','Software','Assembly','Raw Material','Fastener','Seal','Other'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['draft','review','released','obsolete'] },
    { key: 'lifecycle_state', label: 'Lifecycle State',          type: 'select', opts: ['draft','review','released','obsolete'] },
    { key: 'rev',             label: 'Revision' },
    { key: 'supplier',        label: 'Supplier' },
    { key: 'material',        label: 'Material' },
    { key: 'description',     label: 'Description' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  change: [
    { key: 'title',           label: 'Title' },
    { key: 'display_id',      label: 'ECR / CR ID',              noEmpty: true },
    { key: 'type',            label: 'Change Type',              type: 'select', opts: ['Design Change','Process Change','Material Change','Software Change','Supplier Change','Documentation Change','Other'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['draft','in_work','in_approval','approved','completed','review','implementing','closed'] },
    { key: 'priority',        label: 'Priority',                 type: 'select', opts: ['Critical','High','Medium','Low'] },
    { key: 'requested_by',    label: 'Requested By / Initiator' },
    { key: 'description',     label: 'Description' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  change_action: [
    { key: 'title',           label: 'Title' },
    { key: 'display_id',      label: 'CA ID',                    noEmpty: true },
    { key: 'cr_id',           label: 'Parent CR ID',             noEmpty: true },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['draft','in_work','in_approval','approved','completed'] },
    { key: 'assignee',        label: 'Assignee' },
    { key: 'description',     label: 'Description' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  quality: [
    { key: 'title',           label: 'Title' },
    { key: 'display_id',      label: 'NCR ID',                   noEmpty: true },
    { key: 'severity',        label: 'Severity',                 type: 'select', opts: ['Critical','Major','Minor'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['open','investigating','closed'] },
    { key: 'assignee',        label: 'Assignee' },
    { key: 'disposition',     label: 'Disposition',              type: 'select', opts: ['Hold','Scrap','Rework','Use-as-is','Return to Vendor','Under Review'] },
    { key: 'description',     label: 'Description' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  capa: [
    { key: 'title',           label: 'Title' },
    { key: 'capa_number',     label: 'CAPA Number',              noEmpty: true },
    { key: 'type',            label: 'Type',                     type: 'select', opts: ['Corrective','Preventive','Both'] },
    { key: 'severity',        label: 'Severity',                 type: 'select', opts: ['Critical','Major','Minor'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['open','in_progress','closed'] },
    { key: 'phase',           label: 'Phase',                    type: 'select', opts: ['Problem Definition','Containment Action','Root Cause Analysis','Action Planning','Implementation','Effectiveness Verification','Closure'] },
    { key: 'owner',           label: 'Owner' },
    { key: 'source',          label: 'Source',                   type: 'select', opts: ['Internal','Customer','Supplier','Audit','Regulatory','NCR'] },
    { key: 'ncr_id',          label: 'Linked NCR ID' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  issues: [
    { key: 'title',           label: 'Title' },
    { key: 'display_id',      label: 'Issue ID',                 noEmpty: true },
    { key: 'severity',        label: 'Severity',                 type: 'select', opts: ['Critical','High','Medium','Low'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['Draft','To Do','In Work','In Approval','Completed','open','in_progress','resolved','closed'] },
    { key: 'assignee',        label: 'Assignee' },
    { key: 'description',     label: 'Description' },
    { key: 'linked_module',   label: 'Linked Module',            type: 'select', opts: ['documents','parts','change','quality','capa','projects','general'] },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  projects: [
    { key: 'name',            label: 'Project Name' },
    { key: 'display_id',      label: 'Project ID (PRJ-…)',       noEmpty: true },
    { key: 'code',            label: 'Project Code (short)',     noEmpty: true },
    { key: 'type',            label: 'Type',                     type: 'select', opts: ['Development','Research','Maintenance','Infrastructure','Compliance','New Product Development','Cost Reduction','Other'] },
    { key: 'status',          label: 'Lifecycle State',          type: 'select', opts: ['Draft','Planning','In Progress','On Track','At Risk','Delayed','Completed','Cancelled'] },
    { key: 'phase',           label: 'Phase',                    type: 'select', opts: ['Planning','Design','Development','Testing','Deployment','Closure'] },
    { key: 'pm',              label: 'Project Manager' },
    { key: 'description',     label: 'Description' },
    { key: 'created_at',      label: 'Created Date',             type: 'date' },
    { key: 'updated_at',      label: 'Modified Date',            type: 'date' },
  ],

  // programs removed from advanced search — use Projects (same collection)

  users: [
    { key: 'name',            label: 'Full Name' },
    { key: 'email',           label: 'Email Address' },
    { key: 'role',            label: 'Role',                     type: 'select', opts: ['System Administrator','Engineering Lead','Quality Engineer','Design Engineer','Procurement','Manager','Viewer'] },
    { key: 'dept',            label: 'Department',               type: 'select', opts: ['Engineering','Quality','Manufacturing','Supply Chain','R&D','Administration','Finance'] },
    { key: 'status',          label: 'Status',                   type: 'select', opts: ['active','inactive'] },
  ],
};

// Operators for date fields — used when type === 'date'
export const DATE_OPS = [
  { v: 'before', l: 'before' },
  { v: 'after',  l: 'after'  },
];

// Operators for numeric fields — used when type === 'number'
export const NUMBER_OPS = [
  { v: 'equals',      l: 'equals' },
  { v: 'greaterThan', l: 'greater than' },
  { v: 'lessThan',    l: 'less than' },
  { v: 'not_equals',  l: 'does not equal' },
];

// Standard operators for text/select fields
export const TEXT_OPS = [
  { v: 'contains',    l: 'contains' },
  { v: 'equals',      l: 'equals' },
  { v: 'starts_with', l: 'starts with' },
  { v: 'not_equals',  l: 'does not equal' },
  { v: 'is_empty',    l: 'is empty' },
  { v: 'not_empty',   l: 'is not empty' },
];

// Operators for fields with noEmpty:true (no is_empty/not_empty)
export const TEXT_OPS_NO_EMPTY = TEXT_OPS.filter(o => o.v !== 'is_empty' && o.v !== 'not_empty');

export default SEARCH_FIELDS_CONFIG;
