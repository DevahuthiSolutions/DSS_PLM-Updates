/**
 * ============================================================
 * FILE    : quality.config.js
 * PATH    : src/config/modules/quality.config.js
 * USED BY : frontend/src/components/modules/quality/Quality.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   Quality / NCR (Non-Conformance Report) module UI.  A future
 *   developer who needs to change severity levels, disposition
 *   options, status values, or badge CSS classes should ONLY
 *   edit this file — Quality.jsx must NOT be touched for these.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  SEVERITIES           → Severity levels available for an NCR
 *                         (Critical, Major, Minor).
 *                         Add or rename a severity here.
 *                         IMPORTANT: also update SEV_MAP below.
 *
 *  DISPOSITIONS         → Dropdown options for what happens to
 *                         non-conforming material (Hold, Scrap,
 *                         Return to Supplier, etc.).
 *                         Add a new disposition option here.
 *
 *  STATUSES             → Status values an NCR can be in
 *                         (open, investigating, pending_disposition, closed).
 *                         Add or rename a status here.
 *                         IMPORTANT: also update STAT_MAP below.
 *
 *  SEV_MAP              → Maps each severity to a CSS badge class
 *                         (e.g. 'badge-critical', 'badge-high').
 *                         Change the visual style of severity badges here.
 *
 *  STAT_MAP             → Maps each status to a CSS badge class.
 *                         Change the visual style of status badges here.
 *
 *  LC_COLOR             → Hex colours for linked document lifecycle states
 *                         shown inside the NCR detail panel.
 *                         Change a document state colour here without
 *                         touching the documents module.
 *
 *  columns              → Columns shown in the NCR list table.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the NCR list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit NCR form.
 *                         Add a field, change a label, or change field type here.
 *
 * HOW TO USE
 *   Quality.jsx imports this config and destructures:
 *     const { SEVERITIES, DISPOSITIONS, STATUSES,
 *             SEV_MAP, STAT_MAP, LC_COLOR } = QUALITY_CONFIG;
 * ============================================================
 */

const qualityConfig = {
  moduleKey:     'quality',
  singularLabel: 'NCR',
  pluralLabel:   'NCRs',
  idPrefix:      'NCR',

  // ── NCR severity options ──────────────────────────────────────
  SEVERITIES: ['Critical', 'Major', 'Minor'],

  // ── Disposition options ───────────────────────────────────────
  DISPOSITIONS: [
    'Hold',
    'Use As-Is',
    'Rework',
    'Scrap',
    'Return to Supplier',
    'Under Review',
  ],

  // ── NCR status options ────────────────────────────────────────
  STATUSES: ['open', 'investigating', 'pending_disposition', 'closed'],

  // ── Severity → CSS badge class map ───────────────────────────
  SEV_MAP: {
    Critical: 'badge-critical',
    Major:    'badge-high',
    Minor:    'badge-low',
  },

  // ── Status → CSS badge class map ─────────────────────────────
  STAT_MAP: {
    open:                'badge-open',
    investigating:       'badge-in-review',
    pending_disposition: 'badge-pending',
    closed:              'badge-closed',
  },

  // ── Linked document lifecycle state colors ───────────────────
  LC_COLOR: {
    released:     '#276749',
    under_change: '#e53e3e',
    draft:        '#718096',
    in_review:    '#3182ce',
    approved:     '#38a169',
    obsolete:     '#a0aec0',
  },

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',          label: 'NCR #',      width: 110 },
    { key: 'title',       label: 'Title',      flex: 1 },
    { key: 'severity',    label: 'Severity',   width: 100 },
    { key: 'status',      label: 'Status',     width: 130 },
    { key: 'assignee',    label: 'Assignee',   width: 140 },
    { key: 'partId',      label: 'Part',       width: 110 },
    { key: 'date',        label: 'Date',       width: 100 },
    { key: 'disposition', label: 'Disposition',width: 140 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status',   label: 'Status',   options: ['all', 'open', 'investigating', 'pending_disposition', 'closed'] },
    { key: 'severity', label: 'Severity', options: ['all', 'Critical', 'Major', 'Minor'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'title',       label: 'Title',       type: 'text',        required: true, fullWidth: true },
    { key: 'severity',    label: 'Severity',    type: 'select',      options: ['Critical', 'Major', 'Minor'] },
    { key: 'disposition', label: 'Disposition', type: 'select',      options: ['Hold', 'Use As-Is', 'Rework', 'Scrap', 'Return to Supplier', 'Under Review'] },
    { key: 'assigneeId',  label: 'Assignee',    type: 'user-select', required: true },
    { key: 'qty',         label: 'Qty',         type: 'number' },
    { key: 'ncrDate',     label: 'NCR Date',    type: 'date' },
    { key: 'description', label: 'Description', type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Assigned Users', type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default qualityConfig;
