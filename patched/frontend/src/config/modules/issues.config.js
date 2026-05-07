/**
 * ============================================================
 * FILE    : issues.config.js
 * PATH    : src/config/modules/issues.config.js
 * USED BY : frontend/src/components/modules/issues/IssueTracker.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Issue Tracker module UI.  A future developer who needs to
 *   change issue statuses, severity labels, SLA indicator colours,
 *   linked module list, or form fields should ONLY edit this file
 *   — IssueTracker.jsx must NOT be touched for these values.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  STATUSES             → Array of issue status objects { id, label, color }.
 *                         Add a new status by appending a new object.
 *                         Change a label by editing the 'label' field.
 *                         Change a badge colour by editing the 'color' field (hex).
 *                         IMPORTANT: also add the new status to TRANSITIONS below.
 *
 *  TRANSITIONS          → State machine — maps each status id to the list of
 *                         status ids that are allowed to follow it.
 *                         Change the allowed workflow order here.
 *                         Example: to allow 'completed' → 'in_work' (reopen),
 *                         add 'in_work' to transitions.completed.
 *
 *  SEVERITIES           → Ordered list of severity levels shown in dropdowns
 *                         and filters (Critical, High, Medium, Low).
 *                         Add or rename a severity level here.
 *                         IMPORTANT: also update SEV_COLORS below.
 *
 *  SEV_COLORS           → Maps each severity to a hex badge colour.
 *                         Change the colour for any severity here.
 *
 *  MODULES              → List of module names an issue can be linked to.
 *                         Add a new module to the linked-module dropdown here.
 *
 *  SLA_COLORS           → Hex colours for SLA indicator states
 *                         (on_track, at_risk, breached).
 *                         Change traffic-light colours here.
 *
 *  columns              → Columns shown in the issues list table.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the issues list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit issue form.
 *                         Add a field, change a label, or change field type here.
 *
 * HOW TO USE
 *   IssueTracker.jsx imports this config and destructures:
 *     const { STATUSES, TRANSITIONS, SEVERITIES, SEV_COLORS,
 *             MODULES, SLA_COLORS } = ISSUES_CONFIG;
 * ============================================================
 */

const issuesConfig = {
  moduleKey:     'issues',
  singularLabel: 'Issue',
  pluralLabel:   'Issues',
  idPrefix:      'ISS',

  // ── Issue statuses with display colors ───────────────────────
  STATUSES: [
    { id: 'draft',       label: 'Draft',       color: '#888888' },
    { id: 'todo',        label: 'To Do',       color: '#6c63ff' },
    { id: 'in_work',     label: 'In Work',     color: '#2E75B6' },
    { id: 'in_approval', label: 'In Approval', color: '#E07000' },
    { id: 'completed',   label: 'Completed',   color: '#107c41' },
  ],

  // ── State transitions (which statuses can follow the current one) ─
  TRANSITIONS: {
    draft:       ['todo'],
    todo:        ['in_work', 'draft'],
    in_work:     ['in_approval', 'todo'],
    in_approval: ['completed', 'in_work'],
    completed:   ['todo'],
  },

  // ── Severity options (highest to lowest) ─────────────────────
  SEVERITIES: ['Critical', 'High', 'Medium', 'Low'],

  // ── Severity badge colors ─────────────────────────────────────
  SEV_COLORS: {
    Critical: '#C00000',
    High:     '#E07000',
    Medium:   '#2E75B6',
    Low:      '#888888',
  },

  // ── Modules this issue can be linked to ──────────────────────
  MODULES: ['General', 'Quality', 'Change', 'Documents', 'Parts'],

  // ── SLA status colors ─────────────────────────────────────────
  SLA_COLORS: {
    on_track: '#107c41',
    at_risk:  '#E07000',
    breached: '#C00000',
  },

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',        label: 'ID',       width: 110 },
    { key: 'title',     label: 'Title',    flex: 1 },
    { key: 'severity',  label: 'Severity', width: 100 },
    { key: 'status',    label: 'Status',   width: 110 },
    { key: 'assignee',  label: 'Assignee', width: 140 },
    { key: 'module',    label: 'Module',   width: 100 },
    { key: 'created',   label: 'Created',  width: 100 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status',     label: 'Status',   options: ['all', 'draft', 'todo', 'in_work', 'in_approval', 'completed'] },
    { key: 'severity',   label: 'Severity', options: ['all', 'Critical', 'High', 'Medium', 'Low'] },
    { key: 'sla_status', label: 'SLA',      options: ['all', 'on_track', 'at_risk', 'breached'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'title',       label: 'Title',       type: 'text',        required: true, fullWidth: true },
    { key: 'severity',    label: 'Severity',    type: 'select',      options: ['Critical', 'High', 'Medium', 'Low'] },
    { key: 'module',      label: 'Module',      type: 'select',      options: ['General', 'Quality', 'Change', 'Documents', 'Parts'] },
    { key: 'assigneeId',  label: 'Assignee',    type: 'user-select', required: true },
    { key: 'description', label: 'Description', type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Assigned Users', type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default issuesConfig;
