/**
 * ============================================================
 * FILE    : programs.config.js
 * PATH    : src/config/modules/programs.config.js
 * USED BY : frontend/src/components/modules/programs/Programs.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Programs (Portfolio) module UI.  The Programs module is a
 *   portfolio-level view that aggregates projects.  A future
 *   developer who needs to change health status colours, chart
 *   series colours, phase labels, month abbreviations, or program
 *   type options should ONLY edit this file
 *   — Programs.jsx must NOT be touched for these values.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  STATUS_COLOR         → Hex colours for project/program health status
 *                         (on-track, at-risk, delayed, complete).
 *                         Change a traffic-light colour here.
 *
 *  STATUS_BG            → Background hex colours paired with STATUS_COLOR.
 *                         Change card background colours here.
 *
 *  TYPE_COLORS          → Array of hex colours used for pie/bar chart series
 *                         when breaking data down by project type.
 *                         Add more colours if you add more project types.
 *
 *  PHASES               → Phase labels shown on the phase-distribution chart
 *                         (Planning, Design, Development, Testing, etc.).
 *                         Add or rename a phase here.
 *
 *  MONTHS               → 3-letter month abbreviations used on chart X-axes.
 *                         Change to a different locale abbreviation here
 *                         (e.g. French: 'Jan','Fév','Mar' …).
 *
 *  PROGRAM_TYPES        → Type options in the program create/edit form.
 *                         Add a new program type here.
 *
 *  columns              → Columns shown in the programs list table.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the programs list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit program form.
 *                         Add a field, change a label, or change field type here.
 *
 * HOW TO USE
 *   Programs.jsx imports this config and destructures:
 *     const { STATUS_COLOR, STATUS_BG, TYPE_COLORS,
 *             PHASES, MONTHS } = PROG_CONFIG;
 * ============================================================
 */

const programsConfig = {
  moduleKey:     'programs',
  singularLabel: 'Program',
  pluralLabel:   'Programs',
  idPrefix:      'PGM',

  // ── Program health status colors ──────────────────────────────
  STATUS_COLOR: {
    'on-track': '#10b981',
    'at-risk':  '#f59e0b',
    'delayed':  '#ef4444',
    'complete': '#2563eb',
  },

  // ── Program health status background colors ───────────────────
  STATUS_BG: {
    'on-track': '#d1fae5',
    'at-risk':  '#fef3c7',
    'delayed':  '#fee2e2',
    'complete': '#dbeafe',
  },

  // ── Chart series colors (used for pie/bar by project type) ────
  TYPE_COLORS: ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#06b6d4', '#ef4444'],

  // ── Project phases (shared with Projects module) ──────────────
  PHASES: ['Planning', 'Design', 'Development', 'Testing', 'Deployment', 'Closed'],

  // ── Short month labels for timeline/chart x-axis ──────────────
  MONTHS: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],

  // ── Program types ─────────────────────────────────────────────
  PROGRAM_TYPES: [
    'New Product Development',
    'Cost Reduction',
    'Process Improvement',
    'Compliance',
    'Research',
    'Other',
  ],

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',       label: 'ID',     width: 130 },
    { key: 'name',     label: 'Name',   flex: 1 },
    { key: 'type',     label: 'Type',   width: 200 },
    { key: 'status',   label: 'Status', width: 100 },
    { key: 'pm',       label: 'PM',     width: 140 },
    { key: 'progress', label: 'Progress', width: 90 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status', label: 'Status', options: ['all', 'on-track', 'at-risk', 'delayed', 'complete'] },
    { key: 'phase',  label: 'Phase',  options: ['all', 'Planning', 'Design', 'Development', 'Testing', 'Deployment', 'Closed'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'name',        label: 'Program Name',    type: 'text',        required: true, fullWidth: true },
    { key: 'code',        label: 'Code',            type: 'text' },
    { key: 'type',        label: 'Type',            type: 'select',      options: ['New Product Development', 'Cost Reduction', 'Process Improvement', 'Compliance', 'Research', 'Other'] },
    { key: 'pmId',        label: 'Program Manager', type: 'user-select' },
    { key: 'startDate',   label: 'Start Date',      type: 'date' },
    { key: 'endDate',     label: 'End Date',        type: 'date' },
    { key: 'budget',      label: 'Budget',          type: 'number' },
    { key: 'description', label: 'Description',     type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Team Members',  type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default programsConfig;
