// ============================================================
// DSS PLM — Module & Navigation Configuration
// permKey: the permission string that grants access to this module.
//   null  → always visible to all logged-in users (Dashboard)
//   'all' → System Admin only (admin modules)
//   'xxx' → visible when user.permissions includes 'xxx'
// ============================================================

export const NAV_ITEMS = [
  // ── Core ───────────────────────────────────────────────────
  { section: 'Core' },
  {
    id:      'dashboard',
    label:   'Dashboard',
    icon:    '⊞',
    permKey: null,                // always visible
  },
  {
    id:      'documents',
    label:   'Document Management',
    icon:    '▣',
    permKey: 'documents',
  },
  {
    id:      'parts',
    label:   'Parts Catalog',
    icon:    '⚙',
    permKey: 'parts',
  },
  // ── Change & Quality ───────────────────────────────────────
  { section: 'Change & Quality' },
  {
    id:      'change',
    label:   'Change Management',
    icon:    '⟲',
    permKey: 'change',
  },
  {
    id:      'issues',
    label:   'Issue Tracker',
    icon:    '⚐',
    permKey: 'issues',
  },
  {
    id:      'quality',
    label:   'Quality / NCR',
    icon:    '✓',
    permKey: 'quality',
  },
  {
    id:      'capa',
    label:   'CAPA Management',
    icon:    '⚒',
    permKey: 'capa',
  },

  // ── Portfolio ──────────────────────────────────────────────
  { section: 'Portfolio' },
  {
    id:      'projects',
    label:   'Projects',
    icon:    '◈',
    permKey: 'projects',
  },
  {
    id:      'programs',
    label:   'Programs',
    icon:    '▦',
    permKey: 'programs',
  },

  // ── Administration — visible only to System Administrators ─
  { section: 'Administration' },
  {
    id:        'users',
    label:     'Users & Teams',
    icon:      '◉',
    permKey:   'admin',           // requires admin role
    adminOnly: true,
  },
  {
    id:        'workflow',
    label:     'Workflow Engine',
    icon:      '⋈',
    permKey:   'admin',
    adminOnly: true,
  },
  {
    id:        'audit',
    label:     'Audit & Compliance',
    icon:      '⊛',
    permKey:   'audit',           // audit role OR admin
  },
  {
    id:             'tenants',
    label:          'Tenant Management',
    icon:           '⊛',
    superAdminOnly: true,         // platform super-admin only
  },
];

// ── Module labels used for permission display ───────────────
export const MODULE_PERMISSION_LABELS = {
  documents: 'Document Management',
  parts:     'Parts Catalog & BOM',
  change:    'Change Management',
  issues:    'Issue Tracker',
  quality:   'Quality / NCR',
  capa:      'CAPA Management',
  projects:  'Projects',
  programs:  'Programs',
  audit:     'Audit & Compliance',
};

// ── Ordered list for the user permissions checkbox UI ───────
// These are the module IDs that can be assigned to individual users.
// 'dashboard' is always visible; 'users'/'workflow' are admin-only — not in this list.
export const ASSIGNABLE_PERMISSIONS = [
  'documents', 'parts', 'change', 'issues', 'quality', 'capa', 'projects', 'programs', 'audit',
];

// ── Role-based permission presets ───────────────────────────
// When an admin selects a role while creating/editing a user,
// these presets are applied as default module access suggestions.
//
// 'all'       → System Administrator — grants full access (grantAdmin = true)
// 'tenant'    → all modules enabled for this tenant
// string[]    → specific module IDs (intersected with tenant's enabled modules)
// []          → no preset — admin must manually select modules
export const ROLE_PERMISSION_PRESETS = {
  'System Administrator': 'all',
  'Team Administrator':   'tenant',
  'Approver':             'tenant',
  'Editor':               [],
  'Contributor':          [],
  'Viewer':               [],
  'Quality Manager':      ['quality', 'capa', 'audit'],
  'CAPA Manager':         ['capa'],
  'Auditor':              ['audit'],
};

// ── Module metadata (title, subtitle) ───────────────────────
export const MODULE_META = {
  dashboard:  { title: 'Dashboard',             subtitle: 'System overview and pending approvals' },
  documents:  { title: 'Document Management',   subtitle: 'Controlled documents with version history and approval workflows' },
  parts:      { title: 'Parts Catalog',         subtitle: 'Engineering parts and components registry' },
  bom:        { title: 'Bill of Materials',     subtitle: 'Product structure and component hierarchy' },
  change:     { title: 'Change Management',     subtitle: 'Engineering change requests, actions, and issue tracking' },
  issues:     { title: 'Issue Tracker',         subtitle: 'Engineering and quality issues log' },
  quality:    { title: 'Quality / NCR',         subtitle: 'Non-conformance reports and quality events' },
  capa:       { title: 'CAPA Management',       subtitle: 'Corrective and preventive action tracking with RCA tools' },
  projects:   { title: 'Projects',              subtitle: 'Project portfolio management with task tracking and Gantt charts' },
  programs:   { title: 'Programs',              subtitle: 'Multi-project program portfolio and roadmap view' },
  users:      { title: 'Users, Teams & Roles',  subtitle: 'User accounts, team membership, and role-based access control' },
  workflow:   { title: 'Workflow Engine',       subtitle: 'Approval workflow templates and active instances' },
  audit:      { title: 'Audit & Compliance',    subtitle: 'Immutable audit trail and system activity log' },
  tenants:    { title: 'Tenant Management',     subtitle: 'Multi-tenant administration (Platform Admin only)' },
};
