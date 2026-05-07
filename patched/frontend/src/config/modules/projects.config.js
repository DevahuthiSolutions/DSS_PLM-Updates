/**
 * ============================================================
 * FILE    : projects.config.js
 * PATH    : src/config/modules/projects.config.js
 * USED BY : frontend/src/components/modules/projects/Projects.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Projects module UI.  This module covers project lifecycle,
 *   task management, Gantt scheduling, and project members.
 *   A future developer who needs to change status colours,
 *   lifecycle states, task states, project phases, project types,
 *   or scheduling constraint definitions should ONLY edit this
 *   file — Projects.jsx must NOT be touched for these values.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  STATUS_COLOR         → Hex colours for project health status indicators
 *                         (on-track, at-risk, delayed, complete).
 *                         Change a traffic-light colour here.
 *
 *  STATUS_BG            → Background hex colours for project health status
 *                         cards and badges.  Must match STATUS_COLOR keys.
 *
 *  PROJ_LC_STATES       → Ordered list of project lifecycle states
 *                         (Draft → To Do → In Work → In Approval → Completed → Cancelled).
 *                         Add or rename a lifecycle state here.
 *                         IMPORTANT: also update PROJ_LC_COLOR below.
 *
 *  PROJ_LC_COLOR        → Maps each project lifecycle state to a hex colour.
 *                         Change badge colours for project states here.
 *
 *  TASK_STATES          → Lifecycle states available for individual tasks
 *                         (Draft, To Do, In Work, In Approval, Completed).
 *                         Add or rename a task state here.
 *                         IMPORTANT: also update TASK_STATE_COLOR below.
 *
 *  TASK_STATE_COLOR     → Maps each task state to a hex colour used in
 *                         the Gantt chart and task cards.
 *
 *  PHASES               → Project progress phases shown in the phase dropdown
 *                         (Planning, Design, Development, Testing, Deployment, Closed).
 *                         Add or rename a phase here.
 *
 *  PROJECT_TYPES        → Project type options in the create/edit form
 *                         (New Product Development, Cost Reduction, etc.).
 *                         Add a new project type here.
 *
 *  CONSTRAINT_TYPES     → Scheduling constraint codes available in the task
 *                         constraint dropdown (ASAP, ALAP, SNET, FNET …).
 *                         Add a new constraint type here (rare).
 *                         IMPORTANT: also update CONSTRAINT_NEEDS_DATE
 *                         and CONSTRAINT_LABELS below.
 *
 *  CONSTRAINT_NEEDS_DATE → List of constraint codes that require a date field
 *                          to be set alongside the constraint type.
 *                          Add new date-requiring constraints here.
 *
 *  CONSTRAINT_LABELS    → Human-readable labels for each constraint code
 *                         shown in the dropdown.
 *                         Change the label text for any constraint here.
 *
 *  columns              → Columns shown in the project list table.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the project list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit project form.
 *                         Add a field, change a label, or change field type here.
 *
 * HOW TO USE
 *   Projects.jsx imports this config and destructures:
 *     const { STATUS_COLOR, STATUS_BG, PHASES, PROJ_LC_STATES,
 *             TASK_STATES, TASK_STATE_COLOR, PROJ_LC_COLOR,
 *             CONSTRAINT_TYPES, CONSTRAINT_NEEDS_DATE,
 *             CONSTRAINT_LABELS } = PROJ_CONFIG;
 * ============================================================
 */

const projectsConfig = {
  moduleKey:     'projects',
  singularLabel: 'Project',
  pluralLabel:   'Projects',
  idPrefix:      'PRJ',

  // ── Project health status colors ──────────────────────────────
  STATUS_COLOR: {
    'on-track': '#10b981',
    'at-risk':  '#f59e0b',
    'delayed':  '#ef4444',
    'complete': '#2563eb',
  },

  // ── Project health status background colors ───────────────────
  STATUS_BG: {
    'on-track': '#d1fae5',
    'at-risk':  '#fef3c7',
    'delayed':  '#fee2e2',
    'complete': '#dbeafe',
  },

  // ── Project lifecycle states (FR-PRJ-009..012) ────────────────
  PROJ_LC_STATES: ['Draft', 'To Do', 'In Work', 'In Approval', 'Completed', 'Cancelled'],

  // ── Project lifecycle state badge colors ──────────────────────
  PROJ_LC_COLOR: {
    'Draft':       '#94a3b8',
    'To Do':       '#60a5fa',
    'In Work':     '#f59e0b',
    'In Approval': '#8b5cf6',
    'Completed':   '#10b981',
    'Cancelled':   '#ef4444',
  },

  // ── Task lifecycle states (FR-TSK) ────────────────────────────
  TASK_STATES: ['Draft', 'To Do', 'In Work', 'In Approval', 'Completed'],

  // ── Task state badge colors ───────────────────────────────────
  TASK_STATE_COLOR: {
    'Draft':       '#94a3b8',
    'To Do':       '#60a5fa',
    'In Work':     '#f59e0b',
    'In Approval': '#8b5cf6',
    'Completed':   '#10b981',
  },

  // ── Project phases ────────────────────────────────────────────
  PHASES: ['Planning', 'Design', 'Development', 'Testing', 'Deployment', 'Closed'],

  // ── Project types ─────────────────────────────────────────────
  PROJECT_TYPES: [
    'New Product Development',
    'Cost Reduction',
    'Process Improvement',
    'Compliance',
    'Research',
    'Other',
  ],

  // ── Scheduling constraint types (FR-SCH-008) ─────────────────
  CONSTRAINT_TYPES: ['ASAP', 'ALAP', 'SNET', 'FNET', 'SNLT', 'FNLT', 'MFO', 'MSO'],

  // ── Constraint types that require a date ─────────────────────
  CONSTRAINT_NEEDS_DATE: ['SNET', 'FNET', 'SNLT', 'FNLT', 'MFO', 'MSO'],

  // ── Constraint type full labels ───────────────────────────────
  CONSTRAINT_LABELS: {
    ASAP: 'ASAP — As Soon As Possible',
    ALAP: 'ALAP — As Late As Possible',
    SNET: 'SNET — Start No Earlier Than',
    FNET: 'FNET — Finish No Earlier Than',
    SNLT: 'SNLT — Start No Later Than',
    FNLT: 'FNLT — Finish No Later Than',
    MFO:  'MFO — Must Finish On',
    MSO:  'MSO — Must Start On',
  },

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',       label: 'ID',       width: 130 },
    { key: 'name',     label: 'Name',     flex: 1 },
    { key: 'type',     label: 'Type',     width: 180 },
    { key: 'pm',       label: 'PM',       width: 140 },
    { key: 'status',   label: 'Status',   width: 100 },
    { key: 'start',    label: 'Start',    width: 100 },
    { key: 'end',      label: 'End',      width: 100 },
    { key: 'progress', label: 'Progress', width: 90 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status', label: 'Status', options: ['all', 'on-track', 'at-risk', 'delayed', 'complete'] },
    { key: 'type',   label: 'Type',   options: ['all', 'New Product Development', 'Cost Reduction', 'Process Improvement', 'Compliance', 'Research', 'Other'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'name',        label: 'Project Name',    type: 'text',        required: true, fullWidth: true },
    { key: 'code',        label: 'Code',            type: 'text' },
    { key: 'type',        label: 'Type',            type: 'select',      options: ['New Product Development', 'Cost Reduction', 'Process Improvement', 'Compliance', 'Research', 'Other'] },
    { key: 'pmId',        label: 'Project Manager', type: 'user-select', required: true },
    { key: 'startDate',   label: 'Start Date',      type: 'date' },
    { key: 'endDate',     label: 'End Date',        type: 'date' },
    { key: 'budget',      label: 'Budget',          type: 'number' },
    { key: 'description', label: 'Description',     type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Team Members',  type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default projectsConfig;
