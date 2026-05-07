/**
 * ============================================================
 * FILE    : parts.config.js
 * PATH    : src/config/modules/parts.config.js
 * USED BY : frontend/src/components/modules/parts/Parts.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Parts Catalog & BOM module UI.  A future developer who needs
 *   to change the part lifecycle flow, status options, part class
 *   categories, unit-of-measure options, list columns, filters,
 *   or form fields should ONLY edit this file
 *   — Parts.jsx must NOT be touched for these values.
 *
 * NOTE ON DUPLICATION
 *   PART_CLASSES and PART_UOM_OPTIONS also appear in
 *   src/config/fields.config.js for backward compatibility with
 *   other shared components.  If you change either list here,
 *   keep fields.config.js in sync with the same values.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  LIFECYCLE_FLOW       → Ordered array of part lifecycle states shown
 *                         in the lifecycle progress bar on the part
 *                         detail panel (draft → review → released → obsolete).
 *                         Add a new intermediate state by inserting it at
 *                         the correct position in this array.
 *                         IMPORTANT: also update PART_STATUSES below so
 *                         the new state appears in the status dropdown too.
 *
 *  PART_STATUSES        → All valid status values for a part.  Used in
 *                         the status filter dropdown and the edit form.
 *                         Should match LIFECYCLE_FLOW entries.
 *
 *  PART_CLASSES         → Part category/class options shown in the "Class"
 *                         dropdown (Mechanical, Electronic, Fastener, etc.).
 *                         Add a new class by appending to this array.
 *                         Keep in sync with fields.config.js → PART_CLASSES.
 *
 *  PART_UOM_OPTIONS     → Unit-of-measure options shown in the "UOM" dropdown
 *                         (Each, Kg, Meter, etc.).
 *                         Add a new unit here.
 *                         Keep in sync with fields.config.js → PART_UOM_OPTIONS.
 *
 *  columns              → Columns shown in the parts list table.
 *                         Each item: { key, label, width/flex, mono? }.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the parts list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit part form.
 *                         Add a field, change a label, or change field type here.
 *                         Each item: { key, label, type, options?, required?,
 *                                      fullWidth?, multiple? }.
 *
 * HOW TO USE
 *   Parts.jsx imports this config and destructures:
 *     const { LIFECYCLE_FLOW, PART_STATUSES } = PARTS_CONFIG;
 * ============================================================
 */

const partsConfig = {
  moduleKey:     'parts',
  singularLabel: 'Part',
  pluralLabel:   'Parts',
  idPrefix:      'PN',

  // ── Part lifecycle flow (left→right order) ─────────────────────
  // Changing this array updates both the lifecycle bar and the allowed transitions.
  LIFECYCLE_FLOW: ['draft', 'review', 'released', 'obsolete'],

  // ── Allowed lifecycle transitions (state machine) ──────────────
  // Key = current state, Value = array of states the user can transition to.
  // Edit this to add/remove transition paths without touching Parts.jsx.
  LIFECYCLE_TRANSITIONS: {
    draft:    ['review'],
    review:   ['released', 'draft'],
    released: ['obsolete', 'review'],
    obsolete: [],
  },

  // ── Part status options ─────────────────────────────────────────
  PART_STATUSES: ['draft', 'review', 'released', 'obsolete'],

  // ── Part relationship types ─────────────────────────────────────
  // Add a new relationship by appending to this array.
  RELATIONSHIP_TYPES: [
    { value: 'uses',              label: 'Uses (Child Part)' },
    { value: 'alternative',       label: 'Alternative / Substitute' },
    { value: 'supersedes',        label: 'Supersedes (Replaces Older)' },
    { value: 'is_superseded_by',  label: 'Is Superseded By' },
    { value: 'related',           label: 'Related / Reference' },
  ],

  // ── Linkable modules ───────────────────────────────────────────
  // Modules that can be linked to a part. Add new module by appending here.
  LINKABLE_MODULES: [
    { value: 'ecr',   label: 'Change Request (ECR/CR)' },
    { value: 'ncr',   label: 'Non-Conformance (NCR)' },
    { value: 'capa',  label: 'CAPA' },
    { value: 'issue', label: 'Issue' },
  ],

  // ── Detail view tabs ───────────────────────────────────────────
  // Controls which tabs appear on the part detail panel and their order.
  DETAIL_TABS: [
    { id: 'details',       label: 'Details' },
    { id: 'bom',           label: 'BOM' },
    { id: 'relationships', label: 'Relationships' },
    { id: 'links',         label: 'ECR / NCR / CAPA / Issues' },
    { id: 'attachments',   label: 'Attachments' },
    { id: 'history',       label: 'Revision History' },
  ],

  // ── Part class (category) options ────────────────────────────
  PART_CLASSES: [
    'Mechanical', 'Electronic', 'Software',
    'Raw Material', 'Assembly', 'Fastener', 'Other',
  ],

  // ── Unit of measure options ───────────────────────────────────
  PART_UOM_OPTIONS: [
    'Each', 'Set', 'Kg', 'g', 'Meter', 'mm',
    'Liter', 'mL', 'Box', 'Roll', 'Sheet', 'Lot',
  ],

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',       label: 'Part No.',  width: 120, mono: true },
    { key: 'name',     label: 'Name',      flex: 1 },
    { key: 'class',    label: 'Class',     width: 120 },
    { key: 'rev',      label: 'Rev',       width: 60, mono: true },
    { key: 'status',   label: 'Status',    width: 100 },
    { key: 'material', label: 'Material',  width: 150 },
    { key: 'cost',     label: 'Cost',      width: 90, mono: true },
    { key: 'supplier', label: 'Supplier',  width: 150 },
    { key: 'leadTime', label: 'Lead Time', width: 90 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status', label: 'Status', options: ['all', 'draft', 'review', 'released', 'obsolete'] },
    { key: 'class',  label: 'Class',  options: ['all', 'Mechanical', 'Electronic', 'Software', 'Raw Material', 'Assembly', 'Fastener', 'Other'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'name',        label: 'Part Name',      type: 'text',        required: true, fullWidth: true },
    { key: 'class',       label: 'Class',          type: 'select',      options: ['Mechanical', 'Electronic', 'Software', 'Raw Material', 'Assembly', 'Fastener', 'Other'] },
    { key: 'rev',         label: 'Revision',       type: 'text' },
    { key: 'status',      label: 'Status',         type: 'select',      options: ['draft', 'review', 'released', 'obsolete'] },
    { key: 'material',    label: 'Material',       type: 'text' },
    { key: 'cost',        label: 'Cost',           type: 'number' },
    { key: 'uom',         label: 'UOM',            type: 'select',      options: ['Each', 'Set', 'Kg', 'g', 'Meter', 'mm', 'Liter', 'mL', 'Box', 'Roll', 'Sheet', 'Lot'] },
    { key: 'supplier',    label: 'Supplier',       type: 'text' },
    { key: 'leadTime',    label: 'Lead Time (days)', type: 'number' },
    { key: 'description', label: 'Description',    type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Assigned Users', type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default partsConfig;
