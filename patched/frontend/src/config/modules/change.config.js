/**
 * ============================================================
 * FILE    : change.config.js
 * PATH    : src/config/modules/change.config.js
 * USED BY : frontend/src/components/modules/change/ChangeManagement.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Change Management module UI.  This module manages both
 *   Change Requests (CRs) and Change Actions (CAs).  A future
 *   developer who needs to change status options, badge colours,
 *   priority levels, or allowed state transitions for either CRs
 *   or CAs should ONLY edit this file
 *   — ChangeManagement.jsx must NOT be touched for these values.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  CR_STATUSES          → Status objects { id, label, color } for Change Requests.
 *                         Add a new CR status or change a badge colour here.
 *                         IMPORTANT: also update CR_TRANSITIONS below when
 *                         adding a new status.
 *
 *  CA_STATUSES          → Status objects { id, label, color } for Change Actions.
 *                         Add a new CA status or change a badge colour here.
 *                         IMPORTANT: also update CA_TRANSITIONS below.
 *
 *  CR_TRANSITIONS       → State machine for Change Requests.  Maps each
 *                         status id to the list of status ids that can follow.
 *                         NOTE: 'approved' is intentionally empty because CRs
 *                         auto-complete when all their CAs are completed.
 *                         Change the allowed workflow sequence here.
 *
 *  CA_TRANSITIONS       → State machine for Change Actions.  Same format
 *                         as CR_TRANSITIONS.  Modify CA workflow order here.
 *
 *  PRIORITIES           → Priority levels shown in the CR priority dropdown
 *                         (Critical, High, Medium, Low).
 *                         Add or rename a priority here.
 *                         IMPORTANT: also update PRI_COLORS below.
 *
 *  PRI_COLORS           → Maps each priority level to a hex badge colour.
 *                         Change the colour for any priority here.
 *
 *  columns              → Columns shown in the Change Requests list table.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the CR list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit CR form.
 *                         Add a field, change a label, or change field type here.
 *
 * HOW TO USE
 *   ChangeManagement.jsx imports this config and destructures:
 *     const { CR_STATUSES, CA_STATUSES, CR_TRANSITIONS,
 *             CA_TRANSITIONS, PRIORITIES, PRI_COLORS } = CHANGE_CONFIG;
 * ============================================================
 */

const changeConfig = {
  moduleKey:     'change',
  singularLabel: 'Change Request',
  pluralLabel:   'Change Requests',
  idPrefix:      'CR',

  // ── Change Request statuses with display colors ───────────────
  CR_STATUSES: [
    { id: 'draft',       label: 'Draft',       color: '#888888' },
    { id: 'in_work',     label: 'In Work',     color: '#2E75B6' },
    { id: 'in_approval', label: 'In Approval', color: '#E07000' },
    { id: 'approved',    label: 'Approved',    color: '#107c41' },
    { id: 'completed',   label: 'Completed',   color: '#1F3864' },
  ],

  // ── Change Action statuses with display colors ────────────────
  CA_STATUSES: [
    { id: 'draft',       label: 'Draft',       color: '#888888' },
    { id: 'in_work',     label: 'In Work',     color: '#2E75B6' },
    { id: 'in_approval', label: 'In Approval', color: '#E07000' },
    { id: 'approved',    label: 'Approved',    color: '#107c41' },
    { id: 'completed',   label: 'Completed',   color: '#1F3864' },
  ],

  // ── CR state transitions (which statuses can follow the current one) ─
  // Note: CR auto-completes when all CAs complete — no manual button on 'approved'
  CR_TRANSITIONS: {
    draft:       ['in_work'],
    in_work:     ['in_approval', 'draft'],
    in_approval: ['approved', 'draft'],
    approved:    [],
    completed:   [],
  },

  // ── CA state transitions ──────────────────────────────────────
  CA_TRANSITIONS: {
    draft:       ['in_work'],
    in_work:     ['in_approval', 'draft'],
    in_approval: ['approved', 'draft'],
    approved:    ['completed'],
    completed:   [],
  },

  // ── Priority options ──────────────────────────────────────────
  PRIORITIES: ['Critical', 'High', 'Medium', 'Low'],

  // ── Priority badge colors ─────────────────────────────────────
  PRI_COLORS: {
    Critical: '#C00000',
    High:     '#E07000',
    Medium:   '#2E75B6',
    Low:      '#888888',
  },

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',        label: 'CR #',      width: 120 },
    { key: 'title',     label: 'Title',     flex: 1 },
    { key: 'priority',  label: 'Priority',  width: 100 },
    { key: 'status',    label: 'Status',    width: 110 },
    { key: 'initiator', label: 'Initiator', width: 140 },
    { key: 'approver',  label: 'Approver',  width: 140 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status',   label: 'Status',   options: ['all', 'draft', 'in_work', 'in_approval', 'approved', 'completed'] },
    { key: 'priority', label: 'Priority', options: ['all', 'Critical', 'High', 'Medium', 'Low'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'title',       label: 'Title',       type: 'text',        required: true, fullWidth: true },
    { key: 'description', label: 'Description', type: 'textarea',    required: true, fullWidth: true },
    { key: 'priority',    label: 'Priority',    type: 'select',      options: ['Critical', 'High', 'Medium', 'Low'] },
    { key: 'approverId',  label: 'Approver',    type: 'user-select', required: true },
    { key: 'assignedUsers', label: 'Assigned Users', type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default changeConfig;
