/**
 * FILE: TenantManagement.jsx
 * PATH: src/components/modules/tenants/TenantManagement.jsx
 *
 * PURPOSE:
 *   Platform-level administration of company (tenant) accounts.
 *   Visible ONLY to users with isSuperAdmin = true (platform super-admin).
 *
 * FEATURES:
 *   - List all tenants with user count and enabled modules
 *   - Create new tenant: name, code, admin email/password, module selection
 *   - Edit existing tenant: name, enabled modules, admin credentials
 *   - Deactivate / Reactivate tenant (soft disable — data kept)
 *   - PERMANENT DELETE with two-step confirmation:
 *       Step 1 — warning modal showing exactly what will be deleted
 *       Step 2 — user must type the company code to confirm; then destroy executes
 *
 * IMPORTANT — PERMANENT DELETE:
 *   Deleting a tenant is IRREVERSIBLE. It:
 *     • Closes all active DB connections to the tenant database
 *     • Executes DROP DATABASE for the entire tenant database
 *     • Removes the tenant record from the platform DB
 *   The company code confirmation prevents accidental deletion.
 *
 * DEPENDENCIES:
 *   tenantsAPI (services/api.js), useAuth (AuthContext), useToast (ToastContext)
 */

import React, { useState, useCallback, useEffect } from 'react';
import { tenantsAPI } from '../../../services/api';
import { useToast }   from '../../../context/ToastContext';
import { useAuth }    from '../../../context/AuthContext';

export default function TenantManagement() {
  const { user }     = useAuth();
  const { addToast } = useToast();

  const [tenants,     setTenants]     = useState([]);
  const [loading,     setLoading]     = useState(true);
  const [showModal,   setShowModal]   = useState(false);
  const [editTenant,  setEditTenant]  = useState(null);
  const [deleteTenant,setDeleteTenant]= useState(null); // tenant being deleted

  const fetchTenants = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await tenantsAPI.list();
      setTenants(data || []);
    } catch { addToast('Failed to load tenants', 'error'); }
    setLoading(false);
  }, []);

  useEffect(() => { fetchTenants(); }, [fetchTenants]);

  // ── Soft deactivate (reversible) ─────────────────────────────
  const handleDeactivate = async (tenant) => {
    if (!confirm(`Deactivate "${tenant.name}"?\n\nUsers will no longer be able to log in. Data is preserved and the tenant can be reactivated later.`)) return;
    try {
      await tenantsAPI.deactivate(tenant.id);
      addToast(`Tenant "${tenant.name}" deactivated`, 'success');
      fetchTenants();
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to deactivate', 'error');
    }
  };

  // ── Reactivate ────────────────────────────────────────────────
  const handleReactivate = async (tenant) => {
    try {
      await tenantsAPI.update(tenant.id, { status: 'active' });
      addToast(`Tenant "${tenant.name}" reactivated`, 'success');
      fetchTenants();
    } catch { addToast('Failed to reactivate', 'error'); }
  };

  const activeTenants   = tenants.filter(t => t.status === 'active').length;
  const inactiveTenants = tenants.filter(t => t.status !== 'active').length;
  const totalUsers      = tenants.reduce((a, t) => a + (parseInt(t.userCount) || 0), 0);

  return (
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">Tenant Management</div>
          <div className="module-subtitle">
            Multi-tenant SaaS administration — company accounts and isolated data environments
          </div>
        </div>
        <div className="header-actions">
          <button className="btn btn-secondary btn-sm" onClick={fetchTenants}>&#8635; Refresh</button>
          <button className="btn btn-primary btn-sm" onClick={() => setShowModal(true)}>+ New Tenant</button>
        </div>
      </div>

      <div className="alert alert-info" style={{ marginBottom: 16 }}>
        &#8505; Each tenant is a fully isolated company environment. Users, documents, parts, workflows, and all PLM data are strictly separated by tenant database. This page is only visible to platform super-administrators.
      </div>

      {/* KPI stats */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginBottom: 16 }}>
        <div className="stat-card blue">
          <div className="stat-label">Total Tenants</div>
          <div className="stat-value">{tenants.length}</div>
          <div className="stat-sub">company accounts</div>
        </div>
        <div className="stat-card green">
          <div className="stat-label">Active</div>
          <div className="stat-value">{activeTenants}</div>
          <div className="stat-sub">enabled accounts</div>
        </div>
        <div className="stat-card orange">
          <div className="stat-label">Inactive</div>
          <div className="stat-value">{inactiveTenants}</div>
          <div className="stat-sub">disabled accounts</div>
        </div>
        <div className="stat-card blue">
          <div className="stat-label">Total Users</div>
          <div className="stat-value">{totalUsers}</div>
          <div className="stat-sub">across all tenants</div>
        </div>
      </div>

      {/* Tenant table */}
      <div className="card">
        <div className="table-wrap">
          {loading ? (
            <div className="page-loading"><div className="spinner" /></div>
          ) : tenants.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon">&#127970;</span>
              <div className="empty-state-title">No tenants found</div>
              <div className="empty-state-sub">Click "+ New Tenant" to create the first company account.</div>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tenant ID</th>
                  <th>Company Name</th>
                  <th>Code</th>
                  <th>Status</th>
                  <th>Users</th>
                  <th>Modules</th>
                  <th>Created</th>
                  <th>Database</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {tenants.map(tenant => {
                  const isOwn = tenant.id === user?.tenantId;
                  return (
                    <tr key={tenant.id}>
                      <td className="id-cell">{tenant.id}</td>

                      <td>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{tenant.name}</div>
                        {isOwn && (
                          <span style={{ fontSize: 10, color: 'var(--primary)', fontWeight: 700 }}>
                            &#9654; Your Tenant
                          </span>
                        )}
                      </td>

                      <td>
                        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: 13, color: 'var(--primary)', background: 'var(--active-bg)', padding: '2px 8px', borderRadius: 2 }}>
                          {tenant.code}
                        </span>
                      </td>

                      <td>
                        <span className={`badge ${tenant.status === 'active' ? 'badge-approved' : 'badge-obsolete'}`}>
                          {tenant.status}
                        </span>
                      </td>

                      <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                        {tenant.userCount || 0}
                      </td>

                      <td style={{ fontSize: 11 }}>
                        {(!tenant.enabledServices || tenant.enabledServices.length === 0)
                          ? <span style={{ color: 'var(--success)', fontWeight: 600 }}>All modules</span>
                          : <span style={{ color: 'var(--primary)', fontWeight: 600 }}>{tenant.enabledServices.length} modules</span>
                        }
                      </td>

                      <td style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        {tenant.createdAt ? new Date(tenant.createdAt).toLocaleDateString() : '—'}
                      </td>

                      <td style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        {tenant.dbName || '—'}
                      </td>

                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {/* Edit */}
                          <button
                            className="btn btn-sm"
                            style={{ fontSize: 11, border: '1px solid var(--primary)', color: 'var(--primary)', background: 'none' }}
                            onClick={() => setEditTenant(tenant)}
                            title="Edit company details and module access"
                          >
                            &#9998; Edit
                          </button>

                          {/* Deactivate / Reactivate */}
                          {tenant.status === 'active' ? (
                            <button
                              className="btn btn-sm"
                              style={{ fontSize: 11, border: '1px solid var(--warning)', color: 'var(--warning)', background: 'none' }}
                              onClick={() => handleDeactivate(tenant)}
                              disabled={isOwn}
                              title={isOwn ? 'Cannot deactivate your own tenant' : 'Disable login access — data is preserved'}
                            >
                              &#8856; Deactivate
                            </button>
                          ) : (
                            <button
                              className="btn btn-sm"
                              style={{ fontSize: 11, border: '1px solid var(--success)', color: 'var(--success)', background: 'none' }}
                              onClick={() => handleReactivate(tenant)}
                              title="Re-enable login access for this tenant"
                            >
                              &#10003; Reactivate
                            </button>
                          )}

                          {/* PERMANENT DELETE — only for other tenants */}
                          {!isOwn && (
                            <button
                              className="btn btn-sm"
                              style={{ fontSize: 11, border: '1px solid var(--danger)', color: 'var(--danger)', background: 'none', fontWeight: 700 }}
                              onClick={() => setDeleteTenant(tenant)}
                              title="Permanently delete this tenant and its entire database — IRREVERSIBLE"
                            >
                              &#128465; Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* New Tenant modal */}
      {showModal && (
        <NewTenantModal
          onClose={() => setShowModal(false)}
          onSaved={() => { setShowModal(false); fetchTenants(); }}
        />
      )}

      {/* Edit Tenant modal */}
      {editTenant && (
        <EditTenantModal
          tenant={editTenant}
          onClose={() => setEditTenant(null)}
          onSaved={() => { setEditTenant(null); fetchTenants(); addToast('Company updated successfully', 'success'); }}
        />
      )}

      {/* PERMANENT DELETE — two-step confirmation modal */}
      {deleteTenant && (
        <DeleteTenantModal
          tenant={deleteTenant}
          onClose={() => setDeleteTenant(null)}
          onDeleted={() => {
            setDeleteTenant(null);
            fetchTenants();
            addToast('Tenant permanently deleted', 'success');
          }}
        />
      )}
    </div>
  );
}

// ── Email validation helper ────────────────────────────────────
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email || '').trim());
}

// ── Auto-suggest email from admin name + company name ──────────
// Uses company NAME (e.g. "Bhanu Solutions" → "bhanu") not the company code.
// Takes the first significant word from the company name as the domain.
function suggestEmail(adminName, companyName) {
  if (!adminName) return '';
  const firstName   = adminName.trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z0-9]/g, '');
  // Use company name: strip "solutions", "corp", "ltd", etc. if present, take first word
  const cleanName   = (companyName || '').trim().toLowerCase().replace(/[^a-z0-9 ]/g, '');
  const domainWord  = cleanName.split(/\s+/).find(w => w.length > 2 && !['the','and','of','ltd','llc','corp','inc','co','solutions','technologies','tech','group','pvt'].includes(w)) || cleanName.split(/\s+/)[0] || '';
  const domain      = domainWord.replace(/[^a-z0-9]/g, '');
  return firstName && domain ? `${firstName}@${domain}.com` : '';
}

// ── Module dependency rules ────────────────────────────────────
// When a module is selected its deps are auto-selected.
// Change this config to add/remove cascades without touching UI code.
const MODULE_DEPS = {
  documents: ['capa', 'quality'],               // documents → capa + quality/NCR
  projects:  ['programs'],                       // projects → programs
  change:    ['issues'],                         // change management → issues
  parts:     ['bom', 'change', 'issues'],        // parts → bom + change + issues
};
// Dashboard is always included and shown as locked (cannot be deselected)
const ALWAYS_INCLUDED_MODULES = ['dashboard'];

function applyModuleDeps(selected, changedId, isNowSelected) {
  let next = isNowSelected
    ? [...new Set([...selected, changedId])]
    : selected.filter(s => s !== changedId);

  if (isNowSelected) {
    // Auto-add dependencies
    const deps = MODULE_DEPS[changedId] || [];
    deps.forEach(dep => { if (!next.includes(dep)) next.push(dep); });
  }
  // Always keep dashboard
  ALWAYS_INCLUDED_MODULES.forEach(m => { if (!next.includes(m)) next.push(m); });
  return next;
}

// ── Available services list (used by Create + Edit modals) ────
const ALL_SERVICES = [
  { section: 'Core (always included)' },
  { id: 'dashboard',  label: 'Dashboard', alwaysOn: true },
  { section: 'Documents & Parts' },
  { id: 'documents',  label: 'Document Management' },
  { id: 'parts',      label: 'Parts Catalog' },
  { id: 'bom',        label: 'Bill of Materials' },
  { section: 'Change & Quality' },
  { id: 'change',     label: 'Change Management' },
  { id: 'issues',     label: 'Issue Tracker' },
  { id: 'quality',    label: 'Quality / NCR' },
  { id: 'capa',       label: 'CAPA Management' },
  { section: 'Portfolio' },
  { id: 'projects',   label: 'Projects' },
  { id: 'programs',   label: 'Programs' },
  { section: 'Administration' },
  { id: 'users',      label: 'Users & Teams' },
  { id: 'workflow',   label: 'Workflow Engine' },
  { id: 'audit',      label: 'Audit & Compliance' },
];

// ════════════════════════════════════════════════════════════
// PERMANENT DELETE MODAL — two-step confirmation
// Step 1: Shows a full warning screen explaining what will be destroyed
// Step 2: User must type the exact company code, then click Confirm Delete
// ════════════════════════════════════════════════════════════
function DeleteTenantModal({ tenant, onClose, onDeleted }) {
  const { addToast } = useToast();
  const [step,        setStep]        = useState(1); // 1 = warning, 2 = type-to-confirm
  const [confirmCode, setConfirmCode] = useState('');
  const [deleting,    setDeleting]    = useState(false);
  const [error,       setError]       = useState('');

  const codeMatches = confirmCode.trim().toUpperCase() === tenant.code.toUpperCase();

  const handleDelete = async () => {
    if (!codeMatches) {
      setError(`Code does not match. Type exactly: ${tenant.code}`);
      return;
    }
    setDeleting(true);
    setError('');
    try {
      await tenantsAPI.destroy(tenant.id, confirmCode.trim().toUpperCase());
      onDeleted();
    } catch (err) {
      setError(err.response?.data?.error || 'Delete failed — please try again.');
      setDeleting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !deleting && onClose()}>
      <div className="modal modal-sm" onClick={e => e.stopPropagation()}>

        {/* ── Header ─────────────────────────────────────────── */}
        <div className="modal-header" style={{ background: '#c53030' }}>
          <span className="modal-title">
            &#9888; Permanent Delete — {tenant.name}
          </span>
          <button className="modal-close" onClick={onClose} disabled={deleting}>&#215;</button>
        </div>

        {/* ── Step 1: Warning screen ─────────────────────────── */}
        {step === 1 && (
          <>
            <div className="modal-body">
              {/* Big danger icon */}
              <div style={{ textAlign: 'center', padding: '16px 0 12px' }}>
                <div style={{ fontSize: 52, lineHeight: 1 }}>&#128465;</div>
                <div style={{ fontSize: 17, fontWeight: 700, color: '#c53030', marginTop: 8 }}>
                  This action is irreversible
                </div>
              </div>

              {/* What will be deleted */}
              <div style={{ background: '#fff5f5', border: '1px solid #fed7d7', borderRadius: 4, padding: '14px 16px', marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#c53030', marginBottom: 10, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Everything below will be permanently destroyed:
                </div>
                <ul style={{ fontSize: 13, color: '#742a2a', paddingLeft: 18, lineHeight: 2 }}>
                  <li>The entire <strong>{tenant.dbName}</strong> database</li>
                  <li>All <strong>{tenant.userCount || 0} user accounts</strong> in this company</li>
                  <li>All <strong>documents, parts, BOMs</strong> and version history</li>
                  <li>All <strong>change requests, NCRs, CAPAs</strong></li>
                  <li>All <strong>projects, workflows, audit logs</strong></li>
                  <li>The tenant record <strong>({tenant.id} — {tenant.code})</strong></li>
                </ul>
              </div>

              {/* Tenant details card */}
              <div style={{ background: '#f8f9fa', border: '1px solid var(--border)', borderRadius: 4, padding: '10px 14px', fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingBottom: 6, borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase' }}>Company</span>
                  <span style={{ fontWeight: 700 }}>{tenant.name}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, paddingBottom: 6, borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase' }}>Company Code</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--primary)' }}>{tenant.code}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, paddingBottom: 6, borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase' }}>Database</span>
                  <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{tenant.dbName}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6 }}>
                  <span style={{ color: 'var(--text-muted)', fontSize: 11, fontWeight: 600, textTransform: 'uppercase' }}>Users</span>
                  <span style={{ fontWeight: 700, color: '#c53030' }}>{tenant.userCount || 0} accounts will be deleted</span>
                </div>
              </div>

              <div style={{ marginTop: 14, padding: '10px 14px', background: '#fffbeb', border: '1px solid #fbd38d', borderRadius: 4, fontSize: 12, color: '#744210' }}>
                &#9888; <strong>There is no undo.</strong> Deleted data cannot be recovered by any means. Make sure you have exported or backed up any data you need before proceeding.
              </div>
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={onClose}>Cancel — Keep Tenant</button>
              <button
                className="btn btn-danger"
                onClick={() => setStep(2)}
              >
                I understand, proceed to confirm &#8594;
              </button>
            </div>
          </>
        )}

        {/* ── Step 2: Type-to-confirm screen ─────────────────── */}
        {step === 2 && (
          <>
            <div className="modal-body">
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#c53030' }}>Final Confirmation Required</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  Type the company code to confirm you want to delete this tenant forever.
                </div>
              </div>

              <div style={{ background: '#fff5f5', border: '1px solid #fed7d7', borderRadius: 4, padding: '12px 14px', marginBottom: 14, textAlign: 'center' }}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>Type this code exactly to confirm:</div>
                <div style={{ fontSize: 22, fontWeight: 800, fontFamily: 'var(--font-mono)', color: '#c53030', letterSpacing: 3 }}>
                  {tenant.code}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">
                  Company Code <span className="required">*</span>
                </label>
                <input
                  className="form-input"
                  value={confirmCode}
                  onChange={e => { setConfirmCode(e.target.value); setError(''); }}
                  placeholder={`Type ${tenant.code} to confirm`}
                  autoFocus
                  style={{
                    borderColor: confirmCode ? (codeMatches ? 'var(--success)' : 'var(--danger)') : 'var(--border)',
                    fontSize: 15, fontWeight: 700, fontFamily: 'var(--font-mono)', letterSpacing: 2,
                    textTransform: 'uppercase',
                  }}
                  onKeyDown={e => e.key === 'Enter' && codeMatches && !deleting && handleDelete()}
                />
                {confirmCode && !codeMatches && (
                  <div className="form-error">Code does not match — type: {tenant.code}</div>
                )}
                {confirmCode && codeMatches && (
                  <div style={{ fontSize: 12, color: 'var(--success)', marginTop: 4 }}>
                    ✓ Code confirmed — you may now delete
                  </div>
                )}
              </div>

              {error && (
                <div className="alert alert-danger" style={{ marginTop: 10, fontSize: 12 }}>
                  {error}
                </div>
              )}

              <div style={{ marginTop: 12, padding: '8px 12px', background: '#f8f9fa', borderRadius: 4, fontSize: 11, color: 'var(--text-muted)' }}>
                &#8505; After clicking Confirm Delete, the database <strong>{tenant.dbName}</strong> will be permanently dropped and cannot be recovered.
              </div>
            </div>

            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => { setStep(1); setConfirmCode(''); setError(''); }} disabled={deleting}>
                &#8592; Back
              </button>
              <button className="btn btn-secondary" onClick={onClose} disabled={deleting}>
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={handleDelete}
                disabled={!codeMatches || deleting}
                style={{ fontWeight: 700 }}
              >
                {deleting ? (
                  <span>&#9203; Deleting database…</span>
                ) : (
                  <span>&#128465; Confirm Delete — {tenant.name}</span>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Edit Tenant Modal ──────────────────────────────────────────
function EditTenantModal({ tenant, onClose, onSaved }) {
  const { addToast } = useToast();
  const allServiceIds = ALL_SERVICES.filter(s => s.id && !s.alwaysOn).map(s => s.id);

  const initialServices = (!tenant.enabledServices || tenant.enabledServices.length === 0)
    ? allServiceIds
    : tenant.enabledServices.filter(s => allServiceIds.includes(s));

  const [name,             setName]             = useState(tenant.name || '');
  const [adminEmail,       setAdminEmail]       = useState(tenant.adminEmail || '');
  const [adminPassword,    setAdminPassword]    = useState('');
  const [selectedServices, setSelectedServices] = useState(initialServices);
  const [saving,           setSaving]           = useState(false);

  const emailOk = !adminEmail || isValidEmail(adminEmail);

  const toggleService = (id) => {
    setSelectedServices(prev => applyModuleDeps(prev, id, !prev.includes(id)));
  };

  const toggleAll = () => {
    setSelectedServices(prev =>
      prev.length === allServiceIds.length ? [...ALWAYS_INCLUDED_MODULES] : allServiceIds
    );
  };

  const handleSave = async () => {
    if (!name.trim()) { addToast('Company name is required', 'warning'); return; }
    if (adminEmail && !emailOk) { addToast('Enter a valid email address', 'warning'); return; }
    setSaving(true);
    try {
      const finalServices = [...new Set([...ALWAYS_INCLUDED_MODULES, ...selectedServices])];
      const enabledServices = finalServices.length === allServiceIds.length + ALWAYS_INCLUDED_MODULES.length ? [] : finalServices;
      const payload = { name: name.trim(), enabledServices };
      if (adminEmail)    payload.adminEmail    = adminEmail;
      if (adminPassword) payload.adminPassword = adminPassword;

      await tenantsAPI.update(tenant.id, payload);
      onSaved();
    } catch (err) {
      addToast(err.response?.data?.error || 'Update failed', 'error');
    }
    setSaving(false);
  };

  const allSelected = selectedServices.length === allServiceIds.length;

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">&#9998; Edit Company — {tenant.code}</span>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Company Name <span className="required">*</span></label>
              <input className="form-input" value={name} onChange={e => setName(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Admin Email (optional update)</label>
              <input className="form-input" type="email" value={adminEmail} onChange={e => setAdminEmail(e.target.value)} placeholder="admin@company.com" />
            </div>
            <div className="form-group">
              <label className="form-label">Admin Password (optional update)</label>
              <input className="form-input" type="password" value={adminPassword} onChange={e => setAdminPassword(e.target.value)} placeholder="Leave blank to keep current" />
            </div>
          </div>

          <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Enabled Modules
              </span>
              <button className="btn btn-secondary btn-sm" onClick={toggleAll}>
                {allSelected ? 'Deselect All' : 'Select All'}
              </button>
            </div>
            <div>
              {ALL_SERVICES.map((s, i) => {
                if (s.section) return (
                  <div key={i} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 1, padding: '8px 0 4px' }}>
                    {s.section}
                  </div>
                );
                if (s.alwaysOn) {
                  return (
                    <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', marginBottom: 2, background: '#f0fff4', border: '1px solid var(--success)', borderRadius: 4, cursor: 'not-allowed', fontSize: 13, opacity: 0.8 }}>
                      <input type="checkbox" checked disabled />
                      <span style={{ fontWeight: 600, flex: 1 }}>{s.label}</span>
                      <span style={{ fontSize: 10, color: 'var(--success)' }}>Always included</span>
                    </label>
                  );
                }
                const checked = selectedServices.includes(s.id);
                return (
                  <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', marginBottom: 2, background: checked ? '#f0fff4' : 'none', border: `1px solid ${checked ? 'var(--success)' : 'var(--border-light)'}`, borderRadius: 4, cursor: 'pointer', fontSize: 13 }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleService(s.id)} />
                    <span style={{ fontWeight: checked ? 600 : 400, flex: 1 }}>{s.label}</span>
                    {MODULE_DEPS[s.id] && <span style={{ fontSize: 10, color: 'var(--primary)', fontStyle: 'italic' }}>→ adds {MODULE_DEPS[s.id].join(', ')}</span>}
                  </label>
                );
              })}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              {selectedServices.length} of {allServiceIds.length} modules selected
              {allSelected ? ' (all modules enabled)' : ''}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSave} disabled={saving || !name.trim() || !emailOk}>
            {saving ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── New Tenant Modal ───────────────────────────────────────────
function NewTenantModal({ onClose, onSaved }) {
  const { addToast } = useToast();
  const allServiceIds = ALL_SERVICES.filter(s => s.id && !s.alwaysOn).map(s => s.id);

  const [form, setForm] = useState({
    name: '', code: '', adminEmail: '', adminPassword: '', adminName: 'System Administrator',
  });
  // Default: dashboard always on + all others selected
  const [selectedServices, setSelectedServices] = useState(allServiceIds);
  const [emailTouched, setEmailTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  // Auto-suggest email: adminName@companyname.com (using company NAME not code)
  const handleAdminNameChange = (v) => {
    set('adminName', v);
    if (!emailTouched) set('adminEmail', suggestEmail(v, form.name));
  };
  const handleNameChange = (v) => {
    set('name', v);
    if (!emailTouched) set('adminEmail', suggestEmail(form.adminName, v));
  };
  const handleCodeChange = (v) => {
    const code = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
    set('code', code);
    // Don't change email suggestion when code changes — company name is the domain source
  };
  const handleEmailChange = (v) => { set('adminEmail', v); setEmailTouched(!!v); };

  const toggleService = (id) => {
    setSelectedServices(prev => applyModuleDeps(prev, id, !prev.includes(id)));
  };

  const toggleAll = () => {
    setSelectedServices(prev =>
      prev.length === allServiceIds.length ? [...ALWAYS_INCLUDED_MODULES] : allServiceIds
    );
  };

  const emailOk = isValidEmail(form.adminEmail);

  const handleSave = async () => {
    if (!form.name.trim())         { addToast('Company name is required',   'warning'); return; }
    if (!form.code.trim())         { addToast('Company code is required',   'warning'); return; }
    if (!form.adminEmail.trim())   { addToast('Admin email is required',    'warning'); return; }
    if (!emailOk)                  { addToast('Enter a valid email address (e.g. admin@company.com)', 'warning'); return; }
    if (!form.adminPassword.trim()){ addToast('Admin password is required', 'warning'); return; }
    setSaving(true);
    try {
      // Always include dashboard; if all selected, send empty array (= all modules enabled)
      const finalServices = [...new Set([...ALWAYS_INCLUDED_MODULES, ...selectedServices])];
      const enabledServices = finalServices.length === allServiceIds.length + ALWAYS_INCLUDED_MODULES.length ? [] : finalServices;
      await tenantsAPI.create({ ...form, code: form.code.toUpperCase(), enabledServices });
      addToast(`Company "${form.name}" created successfully`, 'success');
      onSaved();
    } catch (err) {
      addToast(err.response?.data?.error || 'Create failed', 'error');
    }
    setSaving(false);
  };

  const allSelected = selectedServices.length === allServiceIds.length;

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">&#127970; New Company Account</span>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Company Name <span className="required">*</span></label>
              <input className="form-input" value={form.name} onChange={e => handleNameChange(e.target.value)} placeholder="Acme Manufacturing Co." autoFocus />
            </div>
            <div className="form-group">
              <label className="form-label">Company Code <span className="required">*</span></label>
              <input className="form-input" value={form.code} onChange={e => handleCodeChange(e.target.value)} placeholder="ACME" maxLength={12} />
              <span className="form-hint">Short unique code used for login. Cannot be changed later.</span>
            </div>
            <div className="form-group">
              <label className="form-label">Admin Name</label>
              <input className="form-input" value={form.adminName} onChange={e => handleAdminNameChange(e.target.value)} placeholder="System Administrator" />
            </div>
            <div className="form-group">
              <label className="form-label">Admin Email <span className="required">*</span></label>
              <input
                className="form-input"
                type="email"
                value={form.adminEmail}
                onChange={e => handleEmailChange(e.target.value)}
                placeholder="admin@company.com"
                style={{ borderColor: form.adminEmail ? (emailOk ? 'var(--success)' : 'var(--danger)') : undefined }}
              />
              {form.adminEmail && !emailOk && (
                <span className="form-error">Enter a valid email (e.g. admin@company.com)</span>
              )}
            </div>
            <div className="form-group">
              <label className="form-label">Admin Password <span className="required">*</span></label>
              <input className="form-input" type="password" value={form.adminPassword} onChange={e => set('adminPassword', e.target.value)} placeholder="Set a secure password" />
            </div>
          </div>

          <div style={{ marginTop: 16, borderTop: '1px solid var(--border)', paddingTop: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                Modules to Enable
              </span>
              <button className="btn btn-secondary btn-sm" onClick={toggleAll}>
                {allSelected ? 'Deselect All' : 'Select All'}
              </button>
            </div>
            <div style={{ fontSize: 11, color: 'var(--primary)', marginBottom: 6 }}>
              &#8505; Dashboard is always included. Some modules auto-select their dependencies.
            </div>
            <div>
              {ALL_SERVICES.map((s, i) => {
                if (s.section) return (
                  <div key={i} style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 1, padding: '8px 0 4px' }}>
                    {s.section}
                  </div>
                );
                if (s.alwaysOn) {
                  // Dashboard — always checked, not editable
                  return (
                    <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', marginBottom: 2, background: '#f0fff4', border: '1px solid var(--success)', borderRadius: 4, cursor: 'not-allowed', fontSize: 13, opacity: 0.8 }}>
                      <input type="checkbox" checked disabled />
                      <span style={{ fontWeight: 600 }}>{s.label}</span>
                      <span style={{ fontSize: 10, color: 'var(--success)', marginLeft: 'auto' }}>Always included</span>
                    </label>
                  );
                }
                const checked = selectedServices.includes(s.id);
                const depsOf  = Object.entries(MODULE_DEPS).filter(([, deps]) => deps.includes(s.id)).map(([m]) => m);
                const depHint = depsOf.length > 0 ? `Auto-selected with: ${depsOf.join(', ')}` : '';
                return (
                  <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', marginBottom: 2, background: checked ? '#f0fff4' : 'none', border: `1px solid ${checked ? 'var(--success)' : 'var(--border-light)'}`, borderRadius: 4, cursor: 'pointer', fontSize: 13 }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleService(s.id)} />
                    <span style={{ fontWeight: checked ? 600 : 400, flex: 1 }}>{s.label}</span>
                    {depHint && <span style={{ fontSize: 10, color: 'var(--text-muted)', fontStyle: 'italic' }}>{depHint}</span>}
                    {MODULE_DEPS[s.id] && <span style={{ fontSize: 10, color: 'var(--primary)', fontStyle: 'italic' }}>→ adds {MODULE_DEPS[s.id].join(', ')}</span>}
                  </label>
                );
              })}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>
              {selectedServices.length} of {allServiceIds.length} modules selected
              {allSelected ? ' (all modules — recommended for new accounts)' : ''}
            </div>
          </div>

          <div className="alert alert-info" style={{ marginTop: 14, fontSize: 12 }}>
            &#8505; A new isolated PostgreSQL database <strong>dss_plm_{(form.code || 'CODE').toLowerCase()}</strong> will be created automatically for this company. The admin account will be created inside it.
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSave}
            disabled={saving || !form.name || !form.code || !form.adminEmail || !emailOk || !form.adminPassword}>
            {saving ? 'Creating…' : '🏢 Create Company'}
          </button>
        </div>
      </div>
    </div>
  );
}
