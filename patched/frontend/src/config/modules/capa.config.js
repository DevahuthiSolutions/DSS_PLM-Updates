/**
 * ============================================================
 * FILE    : capa.config.js
 * PATH    : src/config/modules/capa.config.js
 * USED BY : frontend/src/components/modules/capa/CAPA.jsx
 * ============================================================
 *
 * PURPOSE
 *   Single source of truth for all configurable values in the
 *   CAPA (Corrective and Preventive Action) module UI.  A future
 *   developer who needs to change lifecycle phases, status options,
 *   CAPA types, root cause sources, fishbone categories, phase bar
 *   colours, or badge CSS classes should ONLY edit this file
 *   — CAPA.jsx must NOT be touched for these values.
 *
 * WHAT YOU CAN CHANGE HERE
 * ─────────────────────────────────────────────────────────────
 *  PHASES               → Ordered list of CAPA lifecycle phases shown
 *                         in the phase progress bar and phase dropdown.
 *                         Add a new phase by inserting it at the correct
 *                         position in this array.
 *                         IMPORTANT: also update PHASE_COLORS below —
 *                         it must have the same number of entries as PHASES.
 *
 *  PHASE_COLORS         → Hex colour for each phase in the progress bar.
 *                         Index 0 = first phase, index N = last phase.
 *                         Add/remove colours to match the PHASES array length.
 *
 *  STATUSES             → Status values a CAPA can be in
 *                         (open, in_progress, pending_verification, closed, cancelled).
 *                         Add or rename a status here.
 *                         IMPORTANT: also update STATUS_BADGE below.
 *
 *  TYPES                → CAPA classification types shown in the dropdown
 *                         (Corrective, Preventive, Combined).
 *                         Add a new type here.
 *
 *  SOURCES              → Root cause input sources shown in the "Source"
 *                         dropdown (Customer Complaint, Audit Finding, NCR …).
 *                         Add a new source here.
 *
 *  SEVERITIES           → Severity levels for a CAPA (Critical, Major, Minor).
 *                         Add or rename a severity here.
 *                         IMPORTANT: also update SEV_BADGE below.
 *
 *  FISHBONE_CATEGORIES  → Category headings on the Ishikawa (fishbone) diagram
 *                         (Man, Machine, Method, Material, Measurement, Environment).
 *                         Add a new category to extend the RCA fishbone view.
 *
 *  STATUS_BADGE         → Maps each status to a CSS badge class.
 *                         Change the visual style of status badges here.
 *
 *  SEV_BADGE            → Maps each severity to a CSS badge class.
 *                         Change the visual style of severity badges here.
 *
 *  columns              → Columns shown in the CAPA list table.
 *                         Add, remove, or relabel a column here.
 *
 *  filters              → Filter dropdowns above the CAPA list.
 *                         Add a new filter or change filter options here.
 *
 *  formFields           → Fields rendered in the Create / Edit CAPA form.
 *                         Add a field, change a label, or change field type here.
 *
 * HOW TO USE
 *   CAPA.jsx imports this config and destructures:
 *     const { PHASES, STATUSES, SOURCES, SEVERITIES, TYPES,
 *             FISHBONE_CATEGORIES, STATUS_BADGE, SEV_BADGE,
 *             PHASE_COLORS } = CAPA_CONFIG;
 * ============================================================
 */

const capaConfig = {
  moduleKey:     'capa',
  singularLabel: 'CAPA',
  pluralLabel:   'CAPAs',
  idPrefix:      'CAPA',

  // ── CAPA lifecycle phases (in order) ─────────────────────────
  PHASES: [
    'Problem Definition',
    'Containment Action',
    'Root Cause Analysis',
    'Action Planning',
    'Implementation',
    'Effectiveness Verification',
    'Closure',
  ],

  // ── Phase progress bar colors (index-matched to PHASES) ──────
  PHASE_COLORS: [
    '#718096', '#3182ce', '#d69e2e',
    '#805ad5', '#e53e3e', '#38a169', '#276749',
  ],

  // ── CAPA status options ───────────────────────────────────────
  STATUSES: ['open', 'in_progress', 'pending_verification', 'closed', 'cancelled'],

  // ── CAPA type options ─────────────────────────────────────────
  TYPES: ['Corrective', 'Preventive', 'Combined'],

  // ── Root cause / input sources ────────────────────────────────
  SOURCES: [
    'Customer Complaint',
    'Audit Finding',
    'NCR',
    'Internal Deviation',
    'Supplier Issue',
    'Product Recall',
    'Other',
  ],

  // ── Severity options ──────────────────────────────────────────
  SEVERITIES: ['Critical', 'Major', 'Minor'],

  // ── Fishbone (Ishikawa) diagram category labels ───────────────
  FISHBONE_CATEGORIES: [
    'Man (People)',
    'Machine (Equipment)',
    'Method (Process)',
    'Material',
    'Measurement',
    'Environment',
  ],

  // ── Status → CSS badge class map ─────────────────────────────
  STATUS_BADGE: {
    open:                 'badge-open',
    in_progress:          'badge-in-review',
    pending_verification: 'badge-pending',
    closed:               'badge-closed',
    cancelled:            'badge-cancelled',
  },

  // ── Severity → CSS badge class map ───────────────────────────
  SEV_BADGE: {
    Critical: 'badge-critical',
    Major:    'badge-high',
    Minor:    'badge-medium',
  },

  // ── Table column definitions ──────────────────────────────────
  columns: [
    { key: 'id',         label: 'ID',       width: 100 },
    { key: 'capaNumber', label: 'CAPA #',   width: 160 },
    { key: 'title',      label: 'Title',    flex: 1 },
    { key: 'type',       label: 'Type',     width: 100 },
    { key: 'severity',   label: 'Severity', width: 100 },
    { key: 'status',     label: 'Status',   width: 110 },
    { key: 'owner',      label: 'Owner',    width: 140 },
    { key: 'phase',      label: 'Phase',    width: 180 },
    { key: 'dueDate',    label: 'Due Date', width: 100 },
  ],

  // ── Filter bar options ────────────────────────────────────────
  filters: [
    { key: 'status',   label: 'Status',   options: ['all', 'open', 'in_progress', 'pending_verification', 'closed', 'cancelled'] },
    { key: 'type',     label: 'Type',     options: ['all', 'Corrective', 'Preventive', 'Combined'] },
    { key: 'severity', label: 'Severity', options: ['all', 'Critical', 'Major', 'Minor'] },
  ],

  // ── Create/Edit form field definitions ───────────────────────
  formFields: [
    { key: 'title',       label: 'Title',       type: 'text',        required: true, fullWidth: true },
    { key: 'type',        label: 'Type',        type: 'select',      options: ['Corrective', 'Preventive', 'Combined'] },
    { key: 'severity',    label: 'Severity',    type: 'select',      options: ['Critical', 'Major', 'Minor'] },
    { key: 'source',      label: 'Source',      type: 'select',      options: ['Customer Complaint', 'Audit Finding', 'NCR', 'Internal Deviation', 'Supplier Issue', 'Product Recall', 'Other'] },
    { key: 'ownerId',     label: 'Owner',       type: 'user-select', required: true },
    { key: 'ncrId',       label: 'Linked NCR',  type: 'text' },
    { key: 'dueDate',     label: 'Due Date',    type: 'date' },
    { key: 'description', label: 'Description', type: 'textarea',    fullWidth: true },
    { key: 'assignedUsers', label: 'Assigned Users', type: 'user-select', multiple: true, fullWidth: true },
  ],
};

export default capaConfig;
