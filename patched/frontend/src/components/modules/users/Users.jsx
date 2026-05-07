/**
 * FILE: Users.jsx
 * MODULE: Users, Teams & Roles
 * PATH: src/components/modules/users/Users.jsx
 *
 * PURPOSE:
 *   Manages all user administration within a tenant:
 *     - Users tab   : Create, edit, activate/deactivate users; assign module access
 *     - Teams tab   : Create teams, manage member assignments and per-team roles
 *     - Roles tab   : Create custom roles; view system roles (protected)
 *     - Permissions : Role-based capability matrix (read from DB roles)
 *
 * KEY BEHAVIORS:
 *   - UserFormModal filters available modules by the TENANT'S enabled services.
 *     Only modules the tenant purchased/activated are offered for user assignment.
 *   - Role selection auto-fills a sensible module preset
 *     (e.g. "Quality Manager" → quality + capa + audit pre-checked).
 *   - System Administrator role → grants full access (skips module checkboxes).
 *   - Passwords are hashed server-side (bcrypt). Never returned in GET /users.
 *   - Permission changes send a real-time notification to the affected user.
 *
 * DEPENDENCIES:
 *   - usersAPI, teamsAPI, rolesAPI  (services/api.js)
 *   - useAuth (AuthContext)          — current user + tenant services
 *   - useModuleData, useApiCall      (hooks/useModuleData.js)
 *   - ModuleHeader, StatsGrid, StatusBadge, FormModal, EmptyState (shared/)
 *   - ASSIGNABLE_PERMISSIONS, MODULE_PERMISSION_LABELS, ROLE_PERMISSION_PRESETS (config/modules.config.js)
 *   - DEPARTMENTS, TEAM_MEMBER_ROLES (config/fields.config.js)
 */

import React, { useState } from 'react';
import { usersAPI, teamsAPI, rolesAPI } from '../../../services/api';
import { useAuth }     from '../../../context/AuthContext';
import { useToast }    from '../../../context/ToastContext';
import { useModuleData, useApiCall } from '../../../hooks/useModuleData';
import { DEPARTMENTS, TEAM_MEMBER_ROLES } from '../../../config/fields.config';
import {
  ASSIGNABLE_PERMISSIONS,
  MODULE_PERMISSION_LABELS,
  ROLE_PERMISSION_PRESETS,
} from '../../../config/modules.config';
import ModuleHeader       from '../../shared/ModuleHeader';
import StatsGrid          from '../../shared/StatsGrid';
import StatusBadge        from '../../shared/StatusBadge';
import FormModal          from '../../shared/FormModal';
import EmptyState         from '../../shared/EmptyState';
import DeleteConfirmModal from '../../shared/DeleteConfirmModal';

// ── Permission capability rows (matrix) ───────────────────────
const PERM_COLS = [
  { label: 'Read Released Docs',  keys: ['readDocs', 'documents', 'all'] },
  { label: 'Edit Draft Docs',     keys: ['editDocs', 'documents', 'all'] },
  { label: 'Submit for Review',   keys: ['submitDocs', 'documents', 'all'] },
  { label: 'Approve / Reject',    keys: ['approve', 'all'] },
  { label: 'Release Document',    keys: ['release', 'all'] },
  { label: 'Manage CAPA',         keys: ['manageCapa', 'capa', 'all'] },
  { label: 'Manage Quality/NCR',  keys: ['quality', 'ncr', 'all'] },
  { label: 'Configure Workflows', keys: ['configWorkflow', 'workflows', 'all'] },
  { label: 'Manage Users',        keys: ['manageUsers', 'users', 'all'] },
  { label: 'View Audit Logs',     keys: ['viewAudit', 'audit', 'all'] },
  { label: 'System Config',       keys: ['systemConfig', 'all'] },
];

function resolvePermission(permissions, keys) {
  if (!permissions) return false;
  if (permissions.all === true) return true;
  for (const k of keys) {
    const v = permissions[k];
    if (v === true)  return true;
    if (v === false) return false;
    if (v && v !== undefined) return v;
  }
  return false;
}

export default function Users() {
  const { addToast }  = useToast();
  const { call }      = useApiCall();
  const { user: me }  = useAuth();   // currently logged-in user

  const [activeTab, setActiveTab] = useState('users');
  const [filters,   setFilters]   = useState({ q: '', dept: 'all', status: 'all' });

  const { data: users, setData: setUsers, loading: uLoading, refresh: refreshUsers } = useModuleData(() => usersAPI.list());
  const [showUserForm,  setShowUserForm]  = useState(false);
  const [editUser,      setEditUser]      = useState(null);
  const [changePwdUser, setChangePwdUser] = useState(null);

  const { data: teams, setData: setTeams, loading: tLoading, refresh: refreshTeams } = useModuleData(() => teamsAPI.list());
  const [showTeamForm, setShowTeamForm] = useState(false);
  const [editTeam,     setEditTeam]     = useState(null);

  const { data: roles, loading: rLoading, refresh: refreshRoles } = useModuleData(() => rolesAPI.list());
  const [showRoleForm,   setShowRoleForm]   = useState(false);
  const [editRole,       setEditRole]       = useState(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState(null); // user to delete
  const [deleteRoleTarget, setDeleteRoleTarget] = useState(null); // role to deactivate

  const handleToggleStatus = async (user) => {
    const newStatus = user.status === 'active' ? 'inactive' : 'active';
    await call(() => usersAPI.update(user.id, { status: newStatus }), {
      successMsg: `User ${newStatus === 'active' ? 'activated' : 'deactivated'}`,
      onSuccess:  () => refreshUsers(),
    });
  };

  const handleDeleteUserConfirm = async () => {
    if (!deleteUserTarget) return;
    await call(() => usersAPI.delete(deleteUserTarget.id), {
      successMsg: `User ${deleteUserTarget.name} deleted`,
      onSuccess:  () => {
        setUsers(prev => prev.filter(u => u.id !== deleteUserTarget.id));
        setDeleteUserTarget(null);
      },
    });
  };

  const handleDeleteRoleConfirm = async () => {
    if (!deleteRoleTarget) return;
    await call(() => rolesAPI.delete(deleteRoleTarget.id), {
      successMsg: 'Role deactivated',
      onSuccess:  () => { refreshRoles(); setDeleteRoleTarget(null); },
    });
  };

  const filteredUsers = users.filter(u => {
    if (filters.q && !u.name?.toLowerCase().includes(filters.q.toLowerCase())
                  && !u.email?.toLowerCase().includes(filters.q.toLowerCase())) return false;
    if (filters.dept   !== 'all' && u.dept   !== filters.dept)   return false;
    if (filters.status !== 'all' && u.status !== filters.status) return false;
    return true;
  });

  const stats = [
    { label: 'Total Users',    value: users.length,                                      sub: `${users.filter(u => u.status === 'active').length} active`,         color: 'blue' },
    { label: 'Teams',          value: teams.length,                                      sub: `${teams.filter(t => t.type === 'predefined').length} predefined`,   color: 'green' },
    { label: 'Roles Defined',  value: roles.length,                                      sub: 'RBAC model',                                                        color: 'orange' },
    { label: 'Inactive Users', value: users.filter(u => u.status === 'inactive').length, sub: 'Disabled accounts',                                                 color: 'red' },
  ];

  return (
    <div>
      <ModuleHeader
        title="Users, Teams & Roles"
        subtitle={`User accounts, team membership, and role-based access control — ${users.length} users, ${teams.length} teams`}
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            {activeTab === 'teams' && (
              <button className="btn btn-secondary btn-sm" onClick={() => { setEditTeam(null); setShowTeamForm(true); }}>+ New Team</button>
            )}
            {activeTab === 'roles' && (
              <button className="btn btn-secondary btn-sm" onClick={() => { setEditRole(null); setShowRoleForm(true); }}>+ New Role</button>
            )}
            {activeTab === 'users' && (
              <button className="btn btn-primary btn-sm" onClick={() => { setEditUser(null); setShowUserForm(true); }}>+ New User</button>
            )}
          </div>
        }
      />

      <StatsGrid stats={stats} columns={4} />

      <div className="tabs">
        {[['users','Users'], ['teams','Teams'], ['roles','Roles'], ['permissions','Permission Matrix']].map(([t, l]) => (
          <button key={t} className={`tab${activeTab === t ? ' active' : ''}`} onClick={() => setActiveTab(t)}>{l}</button>
        ))}
      </div>

      {/* ── Users tab ──────────────────────────────────────── */}
      {activeTab === 'users' && (
        <>
          <div className="filters-bar">
            <div className="filter-input-wrap">
              <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>&#128269;</span>
              <input placeholder="Search by name or email…" value={filters.q} onChange={e => setFilters(f => ({ ...f, q: e.target.value }))} />
            </div>
            <select className="filter-select" value={filters.dept} onChange={e => setFilters(f => ({ ...f, dept: e.target.value }))}>
              <option value="all">All Departments</option>
              {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
            <select className="filter-select" value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}>
              <option value="all">All Status</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
            <span className="filter-count" style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--text-muted)' }}>{filteredUsers.length} users</span>
          </div>

          <div className="card">
            <div className="table-wrap">
              {uLoading ? <div className="page-loading"><div className="spinner" /></div> : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>User ID</th><th>Name</th><th>Email</th>
                      <th>Role</th><th>Department</th><th>Status</th>
                      <th>Last Login</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredUsers.map(u => (
                      <tr key={u.id}>
                        <td className="id-cell">{u.id}</td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div className="avatar avatar-sm">{u.avatar || u.name?.[0] || 'U'}</div>
                            <span style={{ fontWeight: 600, fontSize: 13 }}>{u.name}</span>
                          </div>
                        </td>
                        <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{u.email}</td>
                        <td style={{ fontSize: 12 }}>{u.role}</td>
                        <td style={{ fontSize: 12 }}>{u.dept}</td>
                        <td><StatusBadge status={u.status} /></td>
                        <td style={{ fontSize: 11, fontFamily: 'var(--font-mono)' }}>
                          {u.lastLogin ? new Date(u.lastLogin).toLocaleDateString() : '—'}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button className="btn-icon" title="Edit user details" onClick={() => { setEditUser(u); setShowUserForm(true); }}>✏</button>
                            <button className="btn-icon" title="Change password" style={{ color: 'var(--primary)' }} onClick={() => setChangePwdUser(u)}>🔑</button>
                            {/* System Administrator rows: NO deactivate / delete — protect the company admin account */}
                            {u.role === 'System Administrator' ? (
                              <span title="System Administrator cannot be deactivated or deleted" style={{ fontSize: 11, color: 'var(--text-muted)', padding: '2px 6px', alignSelf: 'center' }}>Protected</span>
                            ) : u.id === me?.id ? (
                              /* Self-deactivation guard */
                              <button className="btn-icon" title="Cannot deactivate your own account" style={{ color: 'var(--text-muted)', cursor: 'not-allowed', opacity: 0.4 }} disabled>⊘</button>
                            ) : (
                              <>
                                <button
                                  className="btn-icon"
                                  title={u.status === 'active' ? 'Deactivate user' : 'Activate user'}
                                  style={{ color: u.status === 'active' ? 'var(--warning)' : 'var(--success)' }}
                                  onClick={() => handleToggleStatus(u)}
                                >
                                  {u.status === 'active' ? '⊘' : '✓'}
                                </button>
                                <button className="btn-icon" title="Delete user" style={{ color: 'var(--danger)' }} onClick={() => setDeleteUserTarget(u)}>🗑</button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {/* ── Teams tab ──────────────────────────────────────── */}
      {activeTab === 'teams' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tLoading
            ? <div className="page-loading"><div className="spinner" /></div>
            : teams.length === 0
              ? <EmptyState icon="👥" title="No teams yet" subtitle='Click "+ New Team" to create your first team' />
              : teams.map(team => (
                  <TeamCard
                    key={team.id}
                    team={team}
                    allUsers={users}
                    onEdit={() => { setEditTeam(team); setShowTeamForm(true); }}
                    onUpdated={updated => setTeams(prev => prev.map(t => t.id === updated.id ? updated : t))}
                  />
                ))
          }
        </div>
      )}

      {/* ── Roles tab ──────────────────────────────────────── */}
      {activeTab === 'roles' && (
        <div className="card">
          <div className="table-wrap">
            {rLoading ? <div className="page-loading"><div className="spinner" /></div> : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Role ID</th><th>Name</th><th>Code</th>
                    <th>Description</th><th>Type</th><th>Status</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {roles.map(role => (
                    <tr key={role.id}>
                      <td className="id-cell">{role.id}</td>
                      <td style={{ fontWeight: 600, fontSize: 13 }}>{role.name}</td>
                      <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{role.code || '—'}</td>
                      <td style={{ fontSize: 12, maxWidth: 300 }}>{role.description || '—'}</td>
                      <td>
                        {role.isSystem
                          ? <span className="badge badge-in-review">System</span>
                          : <span className="badge badge-draft">Custom</span>}
                      </td>
                      <td><StatusBadge status={role.isActive ? 'active' : 'inactive'} /></td>
                      <td>
                        {role.isSystem
                          ? <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>Protected</span>
                          : (
                            <div style={{ display: 'flex', gap: 4 }}>
                              <button className="btn-icon" title="Edit role"
                                onClick={() => { setEditRole(role); setShowRoleForm(true); }}>✏</button>
                              <button className="btn-icon" title="Deactivate role" style={{ color: 'var(--danger)' }}
                                onClick={() => setDeleteRoleTarget(role)}>🗑</button>
                            </div>
                          )
                        }
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* ── Permission matrix tab ──────────────────────────── */}
      {activeTab === 'permissions' && (
        <div className="card">
          <div className="card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>Role-Based Permission Matrix</span>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 400 }}>
              ✓ Full &nbsp;|&nbsp; <span style={{ color: 'var(--warning)', fontWeight: 700 }}>partial</span> &nbsp;|&nbsp; — None
            </span>
          </div>
          <div className="table-wrap">
            {rLoading
              ? <div className="page-loading"><div className="spinner" /></div>
              : (
                <table className="perm-matrix" style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead>
                    <tr>
                      <th style={{ textAlign: 'left', minWidth: 180, padding: '10px 14px', background: '#dde4ee', color: 'var(--text-primary)', fontWeight: 700, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.5, borderRight: '2px solid var(--border)' }}>
                        Capability
                      </th>
                      {roles.map(r => (
                        <th key={r.id} style={{ padding: '10px 8px', background: r.isSystem ? '#eef2f7' : '#f5f7fa', color: 'var(--text-primary)', fontSize: 11, fontWeight: 700, minWidth: 90, maxWidth: 110, lineHeight: 1.3, textAlign: 'center', border: '1px solid var(--border-light)' }}>
                          {r.name}
                          {r.isSystem && <div style={{ fontSize: 9, fontWeight: 400, color: 'var(--text-muted)', marginTop: 2, textTransform: 'uppercase', letterSpacing: 0.5 }}>System</div>}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {PERM_COLS.map((col, ri) => (
                      <tr key={ri} style={{ background: ri % 2 === 0 ? 'white' : '#fafbfc' }}>
                        <td style={{ padding: '8px 14px', fontWeight: 600, fontSize: 12, color: 'var(--text-secondary)', borderRight: '2px solid var(--border)', background: ri % 2 === 0 ? '#f8f9fb' : '#f4f6f9', whiteSpace: 'nowrap' }}>
                          {col.label}
                        </td>
                        {roles.map(role => {
                          const val = resolvePermission(role.permissions, col.keys);
                          return (
                            <td key={role.id} style={{ textAlign: 'center', padding: '8px 6px', border: '1px solid var(--border-light)', verticalAlign: 'middle' }}>
                              {val === true
                                ? <span className="perm-cell-yes" title="Full access">✓</span>
                                : (val && val !== false)
                                  ? <span className="perm-cell-partial" title={String(val)}>{String(val)}</span>
                                  : <span className="perm-cell-no" title="No access">—</span>
                              }
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            }
          </div>
        </div>
      )}

      {showUserForm && (
        <UserFormModal user={editUser} roles={roles} onClose={() => setShowUserForm(false)}
          onSaved={() => { setShowUserForm(false); refreshUsers(); }} />
      )}
      {changePwdUser && (
        <ChangePasswordModal user={changePwdUser} onClose={() => setChangePwdUser(null)} onSaved={() => setChangePwdUser(null)} />
      )}
      {showTeamForm && (
        <TeamFormModal team={editTeam} users={users} onClose={() => setShowTeamForm(false)}
          onSaved={() => { setShowTeamForm(false); refreshTeams(); }} />
      )}
      {showRoleForm && (
        <RoleFormModal role={editRole} onClose={() => setShowRoleForm(false)}
          onSaved={() => { setShowRoleForm(false); refreshRoles(); }} />
      )}
      {deleteUserTarget && (
        <DeleteConfirmModal
          itemLabel={`User ${deleteUserTarget.name} (${deleteUserTarget.email})`}
          detail="The user account and all associated data will be permanently removed."
          onConfirm={handleDeleteUserConfirm}
          onClose={() => setDeleteUserTarget(null)}
        />
      )}
      {deleteRoleTarget && (
        <DeleteConfirmModal
          itemLabel={`Role "${deleteRoleTarget.name}"`}
          detail="This role will be deactivated. Users assigned to this role will retain their current permissions."
          onConfirm={handleDeleteRoleConfirm}
          onClose={() => setDeleteRoleTarget(null)}
        />
      )}
    </div>
  );
}

/**
 * UserFormModal
 *
 * Create or edit a user within the current tenant.
 *
 * Key behaviors:
 *   1. Available modules are FILTERED by the tenant's enabledServices.
 *      Example: If the tenant only has [documents, parts, change] enabled,
 *      the module checkboxes will only show those three options.
 *      (enabledServices = [] means ALL services are available.)
 *
 *   2. When a role is selected, module permissions are AUTO-FILLED from
 *      ROLE_PERMISSION_PRESETS (intersected with tenant's available modules):
 *        - System Administrator → full access (skip individual selection)
 *        - Team Administrator / Approver → all available tenant modules
 *        - Quality Manager → quality + capa + audit (if tenant has them)
 *        - CAPA Manager → capa only
 *        - Auditor → audit only
 *        - Editor / Contributor / Viewer → no preset (admin decides)
 *
 *   3. The System Administrator checkbox grants ["all"] permissions —
 *      this user can see every module and manage users/workflow/settings.
 *
 * Props:
 *   user    — existing user object when editing, null when creating
 *   roles   — list of roles from DB (used to populate role dropdown)
 *   onClose — callback to close the modal
 *   onSaved — callback after successful save
 */
function UserFormModal({ user, roles = [], onClose, onSaved }) {
  const { addToast }              = useToast();
  const { user: currentUser }     = useAuth(); // needed for tenant's enabledServices

  // ── Compute which modules this tenant has enabled ────────────
  // enabledServices = [] means ALL modules are available for this tenant.
  // enabledServices = ['documents','parts'] means only those two.
  const tenantServices = currentUser?.enabledServices || [];
  const availableModules = tenantServices.length > 0
    ? ASSIGNABLE_PERMISSIONS.filter(p => tenantServices.includes(p))
    : ASSIGNABLE_PERMISSIONS;

  // ── Parse existing user permissions (could be array or JSON string) ──
  const existingPerms = (() => {
    const raw = user?.permissions;
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    try { return JSON.parse(raw); } catch { return []; }
  })();
  const isExistingAdmin = existingPerms.includes('all') || user?.role === 'System Administrator';

  // ── Form state ───────────────────────────────────────────────
  const [form, setForm] = useState({
    name:     user?.name     || '',
    email:    user?.email    || '',
    role:     user?.role     || 'Viewer',
    dept:     user?.dept     || DEPARTMENTS[0],
    status:   user?.status   || 'active',
    password: '',
  });
  const [selectedPerms, setSelectedPerms] = useState(
    isExistingAdmin ? availableModules : existingPerms.filter(p => availableModules.includes(p))
  );
  const [grantAdmin, setGrantAdmin] = useState(isExistingAdmin);
  const [showPwd,    setShowPwd]    = useState(false);
  const [saving,     setSaving]     = useState(false);
  const [emailManuallySet, setEmailManuallySet] = useState(!!user?.email);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Auto-suggest email: firstname@companyname.com using tenant NAME (not code)
  const handleNameChange = (v) => {
    set('name', v);
    if (!user && !emailManuallySet) {
      const firstName  = v.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
      // Derive domain from tenant name: "Bhanu Solutions" → "bhanu"
      const tenantName  = (currentUser?.tenantName || currentUser?.tenantCode || '').toLowerCase();
      const domainWord  = tenantName.replace(/[^a-z0-9 ]/g, '').split(/\s+/).find(w => w.length > 2 && !['the','and','of','ltd','llc','corp','inc','co','solutions','technologies','tech','group','pvt'].includes(w)) || tenantName.split(/\s+/)[0] || '';
      const domain      = domainWord.replace(/[^a-z0-9]/g, '') || (currentUser?.tenantCode || '').toLowerCase();
      if (firstName && domain) set('email', `${firstName}@${domain}.com`);
    }
  };
  const handleEmailChange = (v) => {
    set('email', v);
    if (v) setEmailManuallySet(true);
  };

  const togglePerm = (perm) => {
    setSelectedPerms(prev =>
      prev.includes(perm) ? prev.filter(p => p !== perm) : [...prev, perm]
    );
  };

  // ── Role change: auto-apply permission preset ────────────────
  const handleRoleChange = (roleName) => {
    set('role', roleName);
    const preset = ROLE_PERMISSION_PRESETS[roleName];
    if (preset === undefined) return;                          // unknown role — leave as-is

    if (preset === 'all') {
      // System Administrator — full access
      setGrantAdmin(true);
      setSelectedPerms([]);
    } else {
      setGrantAdmin(false);
      if (preset === 'tenant') {
        // Team Admin / Approver — all tenant-available modules
        setSelectedPerms(availableModules);
      } else if (Array.isArray(preset) && preset.length > 0) {
        // Role-specific preset (e.g. Quality Manager) — filter by what tenant has
        setSelectedPerms(preset.filter(p => availableModules.includes(p)));
      } else {
        // Editor / Contributor / Viewer — no preset, let admin decide
        setSelectedPerms([]);
      }
    }
  };

  // ── Save handler ─────────────────────────────────────────────
  const handleSave = async () => {
    if (!form.name.trim() || !form.email.trim()) {
      addToast('Full name and email are required', 'warning'); return;
    }
    if (!user && !form.password) {
      addToast('Password is required when creating a new user', 'warning'); return;
    }
    setSaving(true);
    try {
      // Build final permissions array
      const permissions = grantAdmin ? ['all'] : selectedPerms;
      const payload = { ...form, permissions };
      if (user) delete payload.password; // password is changed via the 🔑 button separately

      if (user) await usersAPI.update(user.id, payload);
      else      await usersAPI.create(payload);

      addToast(user ? 'User updated successfully' : 'User created successfully', 'success');
      onSaved();
    } catch (err) {
      addToast(err.response?.data?.error || 'Save failed', 'error');
    }
    setSaving(false);
  };

  const roleNames = roles.length
    ? roles.filter(r => r.isActive !== false).map(r => r.name)
    : ['System Administrator', 'Team Administrator', 'Approver', 'Editor', 'Contributor', 'Viewer', 'Quality Manager', 'CAPA Manager', 'Auditor'];

  return (
    <FormModal
      title={user ? 'Edit User' : 'New User'}
      icon="👤"
      onClose={onClose}
      onSave={handleSave}
      saving={saving}
      disabled={!form.name.trim() || !form.email.trim()}
      saveLabel={user ? 'Save Changes' : 'Create User'}
      size="lg"
    >
      {/* ── Basic details ───────────────────────────────────── */}
      <div className="form-grid">
        <div className="form-group full-width">
          <label className="form-label">Full Name <span className="required">*</span></label>
          <input className="form-input" value={form.name} onChange={e => handleNameChange(e.target.value)} autoFocus placeholder="e.g. Jane Smith" />
        </div>

        <div className="form-group full-width">
          <label className="form-label">Email Address <span className="required">*</span></label>
          <input className="form-input" type="email" value={form.email}
            onChange={e => handleEmailChange(e.target.value)} placeholder="jane.smith@company.com" />
        </div>

        <div className="form-group">
          <label className="form-label">
            Role
            <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--text-muted)', marginLeft: 6 }}>
              — auto-fills module access
            </span>
          </label>
          <select className="form-select" value={form.role} onChange={e => handleRoleChange(e.target.value)}>
            {roleNames.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label">Department</label>
          <select className="form-select" value={form.dept} onChange={e => set('dept', e.target.value)}>
            {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>

        {/* Status — only shown when editing an existing user */}
        {user && (
          <div className="form-group">
            <label className="form-label">Account Status</label>
            <select className="form-select" value={form.status} onChange={e => set('status', e.target.value)}>
              <option value="active">Active</option>
              <option value="inactive">Inactive (blocked)</option>
            </select>
          </div>
        )}

        {/* Password — only shown when creating a new user */}
        {!user && (
          <div className="form-group full-width">
            <label className="form-label">Password <span className="required">*</span></label>
            <div style={{ position: 'relative' }}>
              <input
                className="form-input"
                type={showPwd ? 'text' : 'password'}
                value={form.password}
                onChange={e => set('password', e.target.value)}
                placeholder="Set a secure login password (min. 6 characters)"
                style={{ paddingRight: 64 }}
              />
              <button
                type="button"
                onClick={() => setShowPwd(v => !v)}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 11, fontWeight: 600, padding: '1px 7px', border: '1px solid var(--border)', borderRadius: 3, background: 'var(--bg)', color: 'var(--text-muted)', cursor: 'pointer' }}
              >
                {showPwd ? 'Hide' : 'Show'}
              </button>
            </div>
          </div>
        )}

        {/* Password change reminder for edit mode */}
        {user && (
          <div className="form-group full-width">
            <div className="alert alert-info" style={{ fontSize: 12 }}>
              🔑 To change this user's password, use the <strong>Change Password (🔑)</strong> button in the Users table.
            </div>
          </div>
        )}
      </div>

      {/* ── Module access permissions ────────────────────────── */}
      <div style={{ marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 12 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Module Access
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            — only modules enabled for this company are shown
          </span>
        </div>

        {/* System Administrator full-access toggle */}
        <label style={{
          display: 'flex', alignItems: 'flex-start', gap: 10,
          padding: '10px 12px',
          background: grantAdmin ? '#e3f2fd' : 'var(--bg)',
          border: `1px solid ${grantAdmin ? 'var(--active)' : 'var(--border)'}`,
          borderRadius: 4, cursor: 'pointer', marginBottom: 12,
        }}>
          <input
            type="checkbox"
            checked={grantAdmin}
            style={{ marginTop: 2 }}
            onChange={e => {
              setGrantAdmin(e.target.checked);
              if (e.target.checked) setSelectedPerms([]);
            }}
          />
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: grantAdmin ? 'var(--primary)' : 'var(--text-primary)' }}>
              System Administrator — Full Access
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
              Grants access to all modules, user management, workflow configuration, and system settings.
              Cannot be limited to specific modules.
            </div>
          </div>
        </label>

        {/* Individual module checkboxes — hidden when System Admin is checked */}
        {!grantAdmin && (
          <>
            {availableModules.length === 0 ? (
              // Tenant has no modules enabled yet
              <div className="alert alert-warning" style={{ fontSize: 12 }}>
                ⚠ No modules are enabled for this company yet.
                Go to <strong>Tenant Management</strong> and enable at least one module before assigning users.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                {availableModules.map(perm => {
                  const checked = selectedPerms.includes(perm);
                  return (
                    <label
                      key={perm}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 8,
                        padding: '7px 10px',
                        background: checked ? '#f0fff4' : 'var(--bg)',
                        border: `1px solid ${checked ? 'var(--success)' : 'var(--border)'}`,
                        borderRadius: 4, cursor: 'pointer', fontSize: 12,
                        transition: 'border-color 0.15s, background 0.15s',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePerm(perm)}
                      />
                      <span style={{ fontWeight: checked ? 600 : 400 }}>
                        {MODULE_PERMISSION_LABELS[perm] || perm}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}

            {/* Warning when no modules are selected */}
            {availableModules.length > 0 && selectedPerms.length === 0 && (
              <div style={{ fontSize: 11, color: 'var(--warning)', marginTop: 8, display: 'flex', alignItems: 'center', gap: 4 }}>
                ⚠ No modules selected — this user will only see the Dashboard after login.
                Select at least one module, or check the role preset suggestion.
              </div>
            )}

            {/* Helpful hint about role preset */}
            {availableModules.length > 0 && selectedPerms.length === 0 && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                Tip: Change the Role above to auto-fill a suggested set of modules.
              </div>
            )}
          </>
        )}
      </div>
    </FormModal>
  );
}

function ChangePasswordModal({ user, onClose, onSaved }) {
  const { addToast } = useToast();
  const [newPwd, setNewPwd]         = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd]       = useState(false);
  const [saving, setSaving]         = useState(false);

  const handleSave = async () => {
    if (!newPwd.trim())       { addToast('Password cannot be empty', 'warning');              return; }
    if (newPwd.length < 6)    { addToast('Password must be at least 6 characters', 'warning');return; }
    if (newPwd !== confirmPwd){ addToast('Passwords do not match', 'error');                  return; }
    setSaving(true);
    try {
      await usersAPI.update(user.id, { password: newPwd });
      addToast(`Password changed for ${user.name}`, 'success');
      onSaved();
    } catch (err) { addToast(err.response?.data?.error || 'Failed to change password', 'error'); }
    setSaving(false);
  };

  return (
    <FormModal title={`Change Password — ${user.name}`} icon="🔑" onClose={onClose}
      onSave={handleSave} saving={saving} disabled={!newPwd || newPwd !== confirmPwd}
      saveLabel="Change Password" size="sm">
      <div className="alert alert-info" style={{ marginBottom: 16 }}>
        Setting a new password for <strong>{user.name}</strong> ({user.email}).
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="form-group">
          <label className="form-label">New Password <span className="required">*</span></label>
          <div style={{ position: 'relative' }}>
            <input className="form-input" type={showPwd ? 'text' : 'password'} value={newPwd}
              onChange={e => setNewPwd(e.target.value)} placeholder="Min. 6 characters" style={{ paddingRight: 60 }} autoFocus />
            <button type="button" onClick={() => setShowPwd(v => !v)}
              style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 11, fontWeight: 600, padding: '1px 7px', border: '1px solid var(--border)', borderRadius: 3, background: 'var(--bg)', color: 'var(--text-muted)', cursor: 'pointer' }}>
              {showPwd ? 'Hide' : 'Show'}
            </button>
          </div>
        </div>
        <div className="form-group">
          <label className="form-label">Confirm Password <span className="required">*</span></label>
          <input className="form-input" type={showPwd ? 'text' : 'password'} value={confirmPwd}
            onChange={e => setConfirmPwd(e.target.value)} placeholder="Re-enter the new password" />
          {confirmPwd && newPwd !== confirmPwd && <div className="form-error">Passwords do not match</div>}
          {confirmPwd && newPwd === confirmPwd && newPwd.length >= 6 && (
            <div style={{ fontSize: 11, color: 'var(--success)', marginTop: 2 }}>✓ Passwords match</div>
          )}
        </div>
      </div>
    </FormModal>
  );
}

function RoleFormModal({ role, onClose, onSaved }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({ name: role?.name || '', code: role?.code || '', description: role?.description || '' });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!form.name.trim()) { addToast('Role name is required', 'warning'); return; }
    setSaving(true);
    try {
      if (role) await rolesAPI.update(role.id, form);
      else      await rolesAPI.create(form);
      addToast(role ? 'Role updated' : 'Role created', 'success');
      onSaved();
    } catch (err) { addToast(err.response?.data?.error || 'Save failed', 'error'); }
    setSaving(false);
  };

  return (
    <FormModal title={role ? 'Edit Role' : 'New Role'} icon="🔑" onClose={onClose}
      onSave={handleSave} saving={saving} disabled={!form.name.trim()}
      saveLabel={role ? 'Save Changes' : 'Create Role'} size="sm">
      <div className="form-grid">
        <div className="form-group full-width">
          <label className="form-label">Role Name <span className="required">*</span></label>
          <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="Quality Inspector" />
        </div>
        <div className="form-group full-width">
          <label className="form-label">Code</label>
          <input className="form-input" value={form.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="QUALITY_INSPECTOR" maxLength={50} />
          <span className="form-hint">Auto-generated if blank</span>
        </div>
        <div className="form-group full-width">
          <label className="form-label">Description</label>
          <textarea className="form-textarea" rows={2} value={form.description} onChange={e => set('description', e.target.value)} placeholder="Describe what this role can do…" />
        </div>
      </div>
    </FormModal>
  );
}

function TeamCard({ team, allUsers, onEdit, onUpdated }) {
  const { addToast } = useToast();
  const [adding, setAdding] = useState(false);
  const [busy,   setBusy]   = useState(false);

  const nonMembers = allUsers.filter(u =>
    u.status === 'active' && !(team.members || []).find(m => m.userId === u.id)
  );

  const addMember = async (userId, memberRole = 'Editor') => {
    const u = allUsers.find(x => x.id === userId);
    if (!u) return;
    setBusy(true);
    try {
      const { data: updated } = await teamsAPI.addMember(team.id, { userId: u.id, userName: u.name, role: memberRole });
      onUpdated(updated); setAdding(false);
      addToast(`${u.name} added to ${team.name}`, 'success');
    } catch (err) { addToast(err.response?.data?.error || 'Failed', 'error'); }
    setBusy(false);
  };

  const removeMember = async (member) => {
    if (!confirm(`Remove ${member.userName} from ${team.name}?`)) return;
    setBusy(true);
    try {
      const { data: updated } = await teamsAPI.removeMember(team.id, member.userId);
      onUpdated(updated);
      addToast(`${member.userName} removed`, 'success');
    } catch (err) { addToast(err.response?.data?.error || 'Failed', 'error'); }
    setBusy(false);
  };

  const changeRole = async (member, newRole) => {
    setBusy(true);
    try {
      await teamsAPI.removeMember(team.id, member.userId);
      const { data: updated } = await teamsAPI.addMember(team.id, { userId: member.userId, userName: member.userName, role: newRole });
      onUpdated(updated);
      addToast(`Role updated to ${newRole}`, 'success');
    } catch (err) { addToast(err.response?.data?.error || 'Failed', 'error'); }
    setBusy(false);
  };

  return (
    <div className="card">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ background: 'var(--primary)', color: 'white', padding: '2px 10px', borderRadius: 2, fontSize: 11, fontWeight: 700 }}>{team.code}</div>
          <span style={{ fontWeight: 700, fontSize: 14 }}>{team.name}</span>
          {team.type === 'predefined' && <span className="badge badge-in-review">Predefined</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {team.description && <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{team.description}</span>}
          <button className="btn btn-secondary btn-sm" onClick={onEdit}>✏ Edit Info</button>
        </div>
      </div>
      <div className="card-body">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Members ({(team.members || []).length})
          </div>
          {!adding && (
            <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)} disabled={nonMembers.length === 0}>+ Add Member</button>
          )}
        </div>
        {adding && <AddMemberRow users={nonMembers} onAdd={addMember} onCancel={() => setAdding(false)} busy={busy} />}
        {(team.members || []).length === 0 && !adding
          ? <div style={{ color: 'var(--text-muted)', fontSize: 13, fontStyle: 'italic' }}>No members — click "+ Add Member" to get started.</div>
          : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {(team.members || []).map((m, i) => (
                <div key={m.userId || i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 4 }}>
                  <div className="avatar avatar-sm">{m.userName?.[0]?.toUpperCase() || 'U'}</div>
                  <span style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>{m.userName}</span>
                  <select className="form-select" style={{ width: 130, fontSize: 12 }} value={m.role} disabled={busy} onChange={e => changeRole(m, e.target.value)}>
                    {TEAM_MEMBER_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <button className="btn-icon" style={{ color: 'var(--danger)' }} disabled={busy} onClick={() => removeMember(m)}>✕</button>
                </div>
              ))}
            </div>
          )
        }
      </div>
    </div>
  );
}

function AddMemberRow({ users, onAdd, onCancel, busy }) {
  const [selectedId, setSelectedId] = useState('');
  const [role, setRole] = useState('Editor');
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '10px 12px', background: 'var(--active-bg)', border: '1px solid var(--active)', borderRadius: 4, marginBottom: 10 }}>
      <select className="form-select" style={{ flex: 2 }} value={selectedId} onChange={e => setSelectedId(e.target.value)} autoFocus>
        <option value="">— Select user to add —</option>
        {users.map(u => <option key={u.id} value={u.id}>{u.name} ({u.dept})</option>)}
      </select>
      <select className="form-select" style={{ width: 130 }} value={role} onChange={e => setRole(e.target.value)}>
        {TEAM_MEMBER_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
      </select>
      <button className="btn btn-primary btn-sm" disabled={!selectedId || busy} onClick={() => onAdd(selectedId, role)}>{busy ? '…' : 'Add'}</button>
      <button className="btn btn-secondary btn-sm" onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  );
}

function TeamFormModal({ team, onClose, onSaved }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({ name: team?.name || '', code: team?.code || '', description: team?.description || '', members: team?.members || [] });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!form.name.trim() || !form.code.trim()) { addToast('Name and code are required', 'warning'); return; }
    setSaving(true);
    try {
      if (team) await teamsAPI.update(team.id, form);
      else      await teamsAPI.create(form);
      addToast('Team saved', 'success'); onSaved();
    } catch (err) { addToast(err.response?.data?.error || 'Save failed', 'error'); }
    setSaving(false);
  };

  return (
    <FormModal title={team ? 'Edit Team' : 'New Team'} icon="👥" onClose={onClose}
      onSave={handleSave} saving={saving} disabled={!form.name.trim() || !form.code.trim()}
      saveLabel={team ? 'Save Changes' : 'Create Team'} size="sm">
      <div className="form-grid">
        <div className="form-group">
          <label className="form-label">Team Name <span className="required">*</span></label>
          <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="Engineering" />
        </div>
        <div className="form-group">
          <label className="form-label">Code <span className="required">*</span></label>
          <input className="form-input" value={form.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="ENG" maxLength={8} />
        </div>
        <div className="form-group full-width">
          <label className="form-label">Description</label>
          <input className="form-input" value={form.description} onChange={e => set('description', e.target.value)} placeholder="What does this team do?" />
        </div>
      </div>
      {!team && <div className="alert alert-info" style={{ marginTop: 12 }}>ℹ After creating, use "+ Add Member" to assign members.</div>}
    </FormModal>
  );
}
