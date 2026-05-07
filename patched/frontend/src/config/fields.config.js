/**
 * FILE: fields.config.js
 * Single source of truth for all dropdown options, status values, and data-entry choices.
 */

// ── Part Type Hierarchy (from MQL classification) ─────────────
// Mirrors: Part → Hardware Part (Mechanical, Electrical) → Raw Material, Software Part
// Lifecycle: Manufacturing Part → Material, Phantom, Support, Tool, Synthetic, Kit parts
export const PART_TYPE_TREE = [
  {
    value: 'Part',
    label: 'Part',
    abstract: true,
    children: [
      {
        value: 'Hardware Part',
        label: 'Hardware Part',
        children: [
          { value: 'Mechanical Part', label: 'Mechanical Part', children: [] },
          { value: 'Electrical Part', label: 'Electrical Part', children: [] },
        ],
      },
      {
        value: 'Manufacturing Part',
        label: 'Manufacturing Part',
        children: [
          { value: 'Material Part',   label: 'Material Part',   children: [] },
          { value: 'Phantom Part',    label: 'Phantom Part',    children: [] },
          { value: 'Support Part',    label: 'Support Part',    children: [] },
          { value: 'Tool Part',       label: 'Tool Part',       children: [] },
          { value: 'Synthetic Part',  label: 'Synthetic Part',  children: [] },
          { value: 'Kit Part',        label: 'Kit Part',        children: [] },
        ],
      },
      { value: 'Raw Material', label: 'Raw Material', children: [] },
      { value: 'Software Part', label: 'Software Part', children: [] },
    ],
  },
];

// Flat list of all selectable (non-abstract) part types
export const PART_TYPES_FLAT = [
  'Mechanical Part',
  'Electrical Part',
  'Material Part',
  'Phantom Part',
  'Support Part',
  'Tool Part',
  'Synthetic Part',
  'Kit Part',
  'Raw Material',
  'Software Part',
];

// Type-specific extra fields shown in details/edit (per type)
export const PART_TYPE_FIELDS = {
  'Mechanical Part':  ['material', 'finish', 'drawing_number', 'supplier', 'weight'],
  'Electrical Part':  ['drawing_number', 'supplier', 'weight'],
  'Material Part':    ['material', 'supplier'],
  'Phantom Part':     [],
  'Support Part':     ['supplier'],
  'Tool Part':        ['supplier', 'drawing_number'],
  'Synthetic Part':   ['material'],
  'Kit Part':         ['supplier'],
  'Raw Material':     ['material', 'supplier', 'weight'],
  'Software Part':    [],
};

export const PART_UOM_OPTIONS = [
  'Area', 'Each', 'Length', 'Liquid Volume', 'Proportion', 'Volume', 'Weight',
];

export const WEIGHT_UNITS = ['cg', 'g', 'kg', 'lb', 'mg', 'oz', 'T'];

// ── Document types ─────────────────────────────────────────────
export const DOCUMENT_TYPES = [
  'SOP', 'WI', 'Specification', 'Drawing', 'Procedure',
  'Test Plan', 'Report', 'Manual', 'Template', 'Other',
];

export const DOCUMENT_CONFIDENTIALITY = ['Public', 'Internal', 'Confidential', 'Restricted'];
export const RETENTION_YEARS_OPTIONS = [1, 3, 5, 7, 10, 15, 20];

// ── Parts Lifecycle (same for ALL part types) ──────────────────
// Draft → In Work → In Approval → Approved → Completed
export const LIFECYCLE_STATES = [
  { value: 'draft',        label: 'Draft',        badgeClass: 'badge-draft'     },
  { value: 'in_work',      label: 'In Work',      badgeClass: 'badge-pending'   },
  { value: 'in_approval',  label: 'In Approval',  badgeClass: 'badge-in-review' },
  { value: 'approved',     label: 'Approved',     badgeClass: 'badge-approved'  },
  { value: 'completed',    label: 'Completed',    badgeClass: 'badge-released'  },
];

export const PART_LIFECYCLE_FLOW = ['draft', 'in_work', 'in_approval', 'approved', 'completed'];

export const PART_LIFECYCLE_TRANSITIONS = {
  draft:       ['in_work'],
  in_work:     ['in_approval'],
  in_approval: ['approved', 'in_work'],
  approved:    ['completed', 'in_work'],
  completed:   [],
};

// ── Generic status badge mapping ───────────────────────────────
export const STATUS_BADGE_MAP = {
  draft:            'badge-draft',
  in_work:          'badge-pending',
  in_approval:      'badge-in-review',
  approved:         'badge-approved',
  completed:        'badge-released',
  // legacy aliases
  frozen:           'badge-pending',
  released:         'badge-released',
  obsolete:         'badge-obsolete',
  in_review:        'badge-in-review',
  review:           'badge-in-review',
  pending_approval: 'badge-pending',
  pending:          'badge-pending',
  under_change:     'badge-under-change',
  cancelled:        'badge-cancelled',
  open:             'badge-open',
  closed:           'badge-closed',
  resolved:         'badge-closed',
  critical:         'badge-critical',
  high:             'badge-high',
  medium:           'badge-medium',
  low:              'badge-low',
};

export const PRIORITY_OPTIONS = ['Low', 'Medium', 'High', 'Critical'];
export const SEVERITY_OPTIONS = ['Minor', 'Major', 'Critical'];

export const ISSUE_STATUSES = ['open', 'in_progress', 'resolved', 'closed'];
export const NCR_STATUSES   = ['open', 'investigating', 'closed'];
export const CAPA_STATUSES  = ['open', 'in_progress', 'pending_verification', 'closed'];

export const CAPA_PHASES = [
  'Problem Definition', 'Root Cause Analysis', 'Containment Action',
  'Action Planning', 'Implementation', 'Effectiveness Check', 'Closure',
];

export const CAPA_TYPES   = ['Corrective', 'Preventive', 'Improvement'];
export const CAPA_SOURCES = ['Internal', 'NCR', 'Customer Complaint', 'Audit', 'Management Review'];

export const CHANGE_REQUEST_TYPES = [
  'Design Change', 'Supplier Change', 'Process Change',
  'Documentation Change', 'Software Change', 'Other',
];

export const CHANGE_REQUEST_STATUSES = [
  'draft', 'submitted', 'impact_assessment', 'ccb_review',
  'approved', 'implementing', 'verification', 'closed', 'rejected',
];

export const DEPARTMENTS = [
  'Engineering', 'Quality', 'Manufacturing', 'Supply Chain',
  'Management', 'IT', 'Regulatory Affairs', 'Sales', 'Finance', 'HR',
];

export const SYSTEM_ROLE_NAMES = [
  'System Administrator', 'Team Administrator', 'Approver',
  'Editor', 'Contributor', 'Viewer',
  'Quality Manager', 'CAPA Manager', 'Auditor',
];

export const TEAM_MEMBER_ROLES = [
  'Team Admin', 'Approver', 'Editor', 'Contributor', 'Viewer',
];

export const PROJECT_TYPES = [
  'New Product Development', 'Product Improvement', 'Cost Reduction',
  'Compliance', 'Research', 'Infrastructure', 'Other',
];

export const PROJECT_STATUSES = ['on-track', 'at-risk', 'delayed', 'completed', 'cancelled', 'on-hold'];
export const PROJECT_PHASES = ['Planning', 'Design', 'Development', 'Testing', 'Launch', 'Closure'];

export const NCR_DISPOSITIONS = [
  'Hold', 'Return to Supplier', 'Reject/Scrap', 'Rework', 'Use As Is', 'Under Review',
];

export const WORKFLOW_STEP_TYPES = ['SEQUENTIAL', 'PARALLEL', 'ANY_ONE'];
export const PROJECT_ACCESS_LEVELS = ['Owner', 'Manager', 'Member', 'Reader'];

export const PART_NUMBER_PREFIX = 'PN';

export const ROLES_CAN_RELEASE = ['Release Manager', 'Admin', 'System Administrator'];
export const RELATED_PART_TYPES = ['alternate', 'substitute', 'spare', 'equivalent'];

export const BOM_UOM_OPTIONS = [
  'Each', 'Set', 'Pair', 'Box', 'Lot', 'Kg', 'Gram', 'Meter', 'cm', 'mm', 'Liter', 'ml',
];

// Legacy alias for old code
export const PART_CLASSES = PART_TYPES_FLAT;
