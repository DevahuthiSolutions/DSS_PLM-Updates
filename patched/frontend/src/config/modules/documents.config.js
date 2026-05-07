/**
 * ============================================================
 * FILE    : documents.config.js
 * PATH    : src/config/modules/documents.config.js
 * USED BY : frontend/src/components/modules/documents/Documents.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Document Management module UI.  A future developer who needs
 *   to change anything about how documents look or behave in the
 *   list, filter bar, detail panel, or create/edit form should
 *   ONLY edit this file — Documents.jsx must NOT be touched.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  perPage              → Number of documents shown per page in the list.
 *                         Change from 15 to any number to adjust pagination.
 *
 *  LIFECYCLE_STATES     → Ordered list of lifecycle states a document passes
 *                         through (shown as a progress bar in the detail view).
 *                         Add, remove, or rename states here.
 *                         IMPORTANT: also update STATE_TRANSITIONS and
 *                         STATE_COLOR below when adding/removing states.
 *
 *  DOC_TYPES            → Options shown in the "Type" dropdown when creating
 *                         or editing a document (SOP, Drawing, Report, etc.).
 *                         Add a new type by appending to this array.
 *
 *  CONFIDENTIALITY      → Options shown in the "Confidentiality" dropdown
 *                         (Public, Internal, Confidential, Restricted).
 *                         Add new confidentiality levels here.
 *
 *  STATE_TRANSITIONS    → Defines which action buttons appear in the detail
 *                         panel for each lifecycle state.  Each entry maps a
 *                         current state to an array of { to, label, cls }
 *                         objects where:
 *                           to    = target state after the action
 *                           label = button text shown to the user
 *                           cls   = CSS class for the button colour
 *                         Change button labels or add/remove transitions here.
 *
 *  STATE_COLOR          → Hex colour for each lifecycle state badge.
 *                         Change a colour here to update every badge across
 *                         the module without touching component code.
 *
 *  columns              → Columns shown in the documents list table.
 *                         Add, remove, or rename a column by editing this
 *                         array.  Each item: { key, label, width/flex }.
 *
 *  filters              → Filter dropdowns shown above the list.
 *                         Add a new filter or change available options here.
 *                         Each item: { key, label, options[] }.
 *
 *  formFields           → Fields rendered in the Create / Edit document form.
 *                         Add a new field, change a label, or switch a field
 *                         type (text → select → textarea) here.
 *                         Each item: { key, label, type, options?, required?,
 *                                      fullWidth?, multiple? }.
 *
 * HOW TO USE
 *   Documents.jsx imports this config and destructures:
 *     const { LIFECYCLE_STATES, DOC_TYPES, CONFIDENTIALITY,
 *             STATE_TRANSITIONS, STATE_COLOR, perPage: PER_PAGE } = DOCS_CONFIG;
 * ============================================================
 */

const documentsConfig = {
  moduleKey:     'documents',
  singularLabel: 'Document',
  pluralLabel:   'Documents',
  idPrefix:      'DOC',
  perPage:       15,

  // ── Lifecycle states (order matters — used for lifecycle bar) ─
  LIFECYCLE_STATES: [
    'draft', 'in_review', 'pending_approval', 'approved',
    'released', 'under_change', 'obsolete', 'cancelled',
  ],

  // ── Document type options ─────────────────────────────────────
  DOC_TYPES: [
    'SOP', 'WI', 'Specification', 'Drawing', 'Report',
    'CAPA', 'ECO', 'Manual', 'Form', 'Template', 'Other',
  ],

  // ── Confidentiality options ───────────────────────────────────
  CONFIDENTIALITY: ['Public', 'Internal', 'Confidential', 'Restricted'],

  // ── State transition buttons (what actions are available per state) ─
  STATE_TRANSITIONS: {
    draft:            [{ to: 'in_review',        label: 'Submit for Review',  cls: 'btn-primary'   }, { to: 'cancelled', label: 'Cancel', cls: 'btn-danger' }],
    in_review:        [{ to: 'pending_approval', label: 'Send to Approval',   cls: 'btn-primary'   }, { to: 'draft',     label: 'Return to Draft',    cls: 'btn-secondary' }],
    pending_approval: [{ to: 'approved',         label: 'Approve',            cls: 'btn-success'   }, { to: 'draft',     label: 'Reject',             cls: 'btn-danger'    }],
    approved:         [{ to: 'released',         label: 'Release',            cls: 'btn-success'   }, { to: 'draft',     label: 'Reject',             cls: 'btn-danger'    }],
    released:         [{ to: 'under_change',     label: 'Under Change',       cls: 'btn-warning'   }, { to: 'obsolete',  label: 'Make Obsolete',      cls: 'btn-danger'    }],
    under_change:     [{ to: 'draft',            label: 'New Draft',          cls: 'btn-primary'   }, { to: 'released',  label: 'Restore',            cls: 'btn-success'   }],
    obsolete:         [],
    cancelled:        [],
  },

  // ── State badge colors ────────────────────────────────────────
  STATE_COLOR: {
    draft:            '#718096',
    in_review:        '#3182ce',
    pending_approval: '#d69e2e',
    approved:         '#38a169',
    released:         '#276749',
    under_change:     '#e53e3e',
    obsolete:         '#a0aec0',
    cancelled:        '#a0aec0',
  },

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'documentNumber', label: 'Doc #',    width: 120 },
    { key: 'title',          label: 'Title',    flex: 1 },
    { key: 'type',           label: 'Type',     width: 120 },
    { key: 'rev',            label: 'Rev',      width: 60 },
    { key: 'lifecycleState', label: 'Status',   width: 130 },
    { key: 'owner',          label: 'Owner',    width: 140 },
    { key: 'modified',       label: 'Modified', width: 100 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status', label: 'Status', options: ['all', 'draft', 'in_review', 'pending_approval', 'approved', 'released', 'under_change', 'obsolete', 'cancelled'] },
    { key: 'type',   label: 'Type',   options: ['all', 'SOP', 'WI', 'Specification', 'Drawing', 'Report', 'CAPA', 'ECO', 'Manual', 'Form', 'Template', 'Other'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'title',         label: 'Title',          type: 'text',        required: true, fullWidth: true },
    { key: 'type',          label: 'Type',           type: 'select',      options: ['SOP', 'WI', 'Specification', 'Drawing', 'Report', 'CAPA', 'ECO', 'Manual', 'Form', 'Template', 'Other'] },
    { key: 'rev',           label: 'Revision',       type: 'text' },
    { key: 'owner',         label: 'Owner',          type: 'text' },
    { key: 'confidentiality', label: 'Confidentiality', type: 'select', options: ['Public', 'Internal', 'Confidential', 'Restricted'] },
    { key: 'description',  label: 'Description',    type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Assigned Users', type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default documentsConfig;
