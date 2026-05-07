// ============================================================
// DSS PLM — Full-Page Detail View (Enovia-inspired)
// Left sidebar nav · Right property table · Edit mode
// ============================================================
import React, { useState, useEffect, useRef } from 'react';
import {
  documentsAPI, partsAPI, bomAPI, capaAPI,
  ncrsAPI, ecrsAPI, issuesAPI, projectsAPI, workflowAPI,
} from '../../services/api';
import { useToast } from '../../context/ToastContext';

// ─── Module config ────────────────────────────────────────────
const MODULE_META = {
  documents: {
    label: 'Document Management', icon: '▣',
    idField:     r => r.documentNumber || r.id,
    titleField:  r => r.title,
    statusField: r => r.lifecycleState || r.status,
    ownerField:  r => r.owner,
    modifiedField: r => r.modified,
    nav: [
      { id: 'overview',  label: 'Properties' },
      { id: 'versions',  label: 'File Versions' },
      { id: 'lifecycle', label: 'Lifecycle' },
      { id: 'workflow',  label: 'Workflow' },
      { id: 'upload',    label: 'Upload File' },
    ],
    editFields: [
      { key: 'title',           label: 'Title',            type: 'text' },
      { key: 'type',            label: 'Type',             type: 'select', options: ['Design','Specification','Procedure','Report','Drawing','Other'] },
      { key: 'owner',           label: 'Owner',            type: 'text' },
      { key: 'confidentiality', label: 'Confidentiality',  type: 'select', options: ['Public','Internal','Confidential','Restricted'] },
      { key: 'retentionYears',  label: 'Retention (yrs)',  type: 'number' },
      { key: 'description',     label: 'Description',      type: 'textarea' },
      { key: 'tags',            label: 'Tags',             type: 'text' },
    ],
    saveAPI: (id, d) => documentsAPI.update(id, d),
  },
  parts: {
    label: 'Parts Catalog', icon: '⚙',
    idField:     r => r.id,
    titleField:  r => r.name,
    statusField: r => r.status,
    ownerField:  r => r.supplier,
    modifiedField: r => null,
    nav: [
      { id: 'overview', label: 'Properties' },
      { id: 'bom',      label: 'Bill of Materials' },
    ],
    editFields: [
      { key: 'name',        label: 'Name',         type: 'text' },
      { key: 'class',       label: 'Class',        type: 'select', options: ['Mechanical','Electrical','Software','Assembly','Raw Material','Other'] },
      { key: 'rev',         label: 'Revision',     type: 'text' },
      { key: 'status',      label: 'Status',       type: 'select', options: ['active','obsolete','under-change','draft'] },
      { key: 'material',    label: 'Material',     type: 'text' },
      { key: 'cost',        label: 'Unit Cost',    type: 'number' },
      { key: 'supplier',    label: 'Supplier',     type: 'text' },
      { key: 'leadTime',    label: 'Lead Time (days)', type: 'number' },
      { key: 'weight',      label: 'Weight (kg)',  type: 'number' },
      { key: 'description', label: 'Description',  type: 'textarea' },
      { key: 'notes',       label: 'Notes',        type: 'textarea' },
    ],
    saveAPI: (id, d) => partsAPI.update(id, d),
  },
  change: {
    label: 'Change Management', icon: '⟲',
    idField:     r => r.id,
    titleField:  r => r.title,
    statusField: r => r.status,
    ownerField:  r => r.requestedBy,
    modifiedField: r => r.date,
    nav: [
      { id: 'overview', label: 'Properties' },
      { id: 'impact',   label: 'Impact & Description' },
    ],
    editFields: [
      { key: 'title',       label: 'Title',        type: 'text' },
      { key: 'type',        label: 'Type',         type: 'select', options: ['Design Change','Process Change','Material Change','Software Change','Other'] },
      { key: 'priority',    label: 'Priority',     type: 'select', options: ['Critical','High','Medium','Low'] },
      { key: 'status',      label: 'Status',       type: 'select', options: ['open','in_review','approved','rejected','closed'] },
      { key: 'requestedBy', label: 'Requested By', type: 'text' },
      { key: 'partId',      label: 'Part Reference', type: 'text' },
      { key: 'description', label: 'Description',  type: 'textarea' },
      { key: 'impact',      label: 'Impact Assessment', type: 'textarea' },
    ],
    saveAPI: (id, d) => ecrsAPI.update(id, d),
  },
  quality: {
    label: 'Quality / NCR', icon: '✓',
    idField:     r => r.id,
    titleField:  r => r.title,
    statusField: r => r.status,
    ownerField:  r => r.assignee,
    modifiedField: r => r.date,
    nav: [
      { id: 'overview', label: 'Properties' },
      { id: 'details',  label: 'Disposition Details' },
    ],
    editFields: [
      { key: 'title',       label: 'Title',        type: 'text' },
      { key: 'severity',    label: 'Severity',     type: 'select', options: ['Critical','Major','Minor','Low'] },
      { key: 'status',      label: 'Status',       type: 'select', options: ['open','in_progress','resolved','closed'] },
      { key: 'partId',      label: 'Part Number',  type: 'text' },
      { key: 'qty',         label: 'Qty Affected', type: 'number' },
      { key: 'disposition', label: 'Disposition',  type: 'select', options: ['Use As Is','Rework','Return to Supplier','Scrap'] },
      { key: 'assignee',    label: 'Assignee',     type: 'text' },
      { key: 'description', label: 'Description',  type: 'textarea' },
    ],
    saveAPI: (id, d) => ncrsAPI.update(id, d),
  },
  capa: {
    label: 'CAPA Management', icon: '⚒',
    idField:     r => r.capaNumber || r.id,
    titleField:  r => r.title,
    statusField: r => r.status,
    ownerField:  r => r.owner,
    modifiedField: r => r.dueDate,
    nav: [
      { id: 'overview', label: 'Properties' },
      { id: 'rca',      label: 'Root Cause Analysis' },
      { id: 'actions',  label: 'Action Items' },
    ],
    editFields: [
      { key: 'title',             label: 'Title',            type: 'text' },
      { key: 'type',              label: 'Type',             type: 'select', options: ['Corrective','Preventive','Both'] },
      { key: 'severity',          label: 'Severity',         type: 'select', options: ['Critical','Major','Minor','Low'] },
      { key: 'status',            label: 'Status',           type: 'select', options: ['open','in_progress','resolved','closed'] },
      { key: 'owner',             label: 'Owner',            type: 'text' },
      { key: 'dueDate',           label: 'Due Date',         type: 'date' },
      { key: 'source',            label: 'Source',           type: 'text' },
      { key: 'ncrId',             label: 'Linked NCR',       type: 'text' },
      { key: 'description',       label: 'Description',      type: 'textarea' },
      { key: 'rootCause',         label: 'Root Cause',       type: 'textarea' },
      { key: 'correctiveAction',  label: 'Corrective Action',type: 'textarea' },
      { key: 'preventiveAction',  label: 'Preventive Action',type: 'textarea' },
    ],
    saveAPI: (id, d) => capaAPI.update(id, d),
  },
  issues: {
    label: 'Issue Tracker', icon: '⚐',
    idField:     r => r.id,
    titleField:  r => r.title,
    statusField: r => r.status,
    ownerField:  r => r.assignee,
    modifiedField: r => r.created,
    nav: [
      { id: 'overview', label: 'Properties' },
      { id: 'details',  label: 'Full Details' },
    ],
    editFields: [
      { key: 'title',       label: 'Title',    type: 'text' },
      { key: 'severity',    label: 'Severity', type: 'select', options: ['Critical','High','Medium','Low'] },
      { key: 'status',      label: 'Status',   type: 'select', options: ['open','in_progress','resolved','closed'] },
      { key: 'module',      label: 'Module',   type: 'select', options: ['general','documents','parts','change','quality','capa','projects'] },
      { key: 'assignee',    label: 'Assignee', type: 'text' },
      { key: 'description', label: 'Description', type: 'textarea' },
    ],
    saveAPI: (id, d) => issuesAPI.update(id, d),
  },
  projects: {
    label: 'Projects', icon: '◈',
    idField:     r => r.code || r.id,
    titleField:  r => r.name || r.title,
    statusField: r => r.status,
    ownerField:  r => r.pm,
    modifiedField: r => r.endDate || r.updatedAt,
    nav: [
      { id: 'overview',  label: 'Properties' },
      { id: 'budget',    label: 'Budget & Resources' },
      { id: 'timeline',  label: 'Timeline' },
    ],
    editFields: [
      { key: 'name',     label: 'Project Name',    type: 'text' },
      { key: 'type',     label: 'Type',            type: 'text' },
      { key: 'phase',    label: 'Phase',           type: 'text' },
      { key: 'status',   label: 'Status',          type: 'select', options: ['on-track','at-risk','delayed','complete'] },
      { key: 'pm',       label: 'Project Manager', type: 'text' },
      { key: 'progress', label: 'Progress (%)',    type: 'number' },
      { key: 'budget',   label: 'Budget ($)',      type: 'number' },
      { key: 'spent',    label: 'Spent ($)',       type: 'number' },
      { key: 'start',    label: 'Start Date',      type: 'date' },
      { key: 'end',      label: 'End Date',        type: 'date' },
      { key: 'description', label: 'Description',  type: 'textarea' },
    ],
    saveAPI: (id, d) => projectsAPI.update(id, d),
  },
  programs: {
    label: 'Programs', icon: '▦',
    idField:     r => r.code || r.id,
    titleField:  r => r.name,
    statusField: r => r.status,
    ownerField:  r => r.pm,
    modifiedField: r => r.endDate,
    nav: [
      { id: 'overview',  label: 'Properties' },
      { id: 'budget',    label: 'Budget & Resources' },
      { id: 'timeline',  label: 'Timeline' },
    ],
    editFields: [
      { key: 'name',     label: 'Program Name', type: 'text' },
      { key: 'type',     label: 'Type',         type: 'text' },
      { key: 'phase',    label: 'Phase',        type: 'text' },
      { key: 'status',   label: 'Status',       type: 'select', options: ['on-track','at-risk','delayed','complete'] },
      { key: 'pm',       label: 'Program Manager', type: 'text' },
      { key: 'progress', label: 'Progress (%)', type: 'number' },
      { key: 'budget',   label: 'Budget ($)',   type: 'number' },
      { key: 'spent',    label: 'Spent ($)',    type: 'number' },
      { key: 'startDate',label: 'Start Date',  type: 'date' },
      { key: 'endDate',  label: 'End Date',    type: 'date' },
      { key: 'description', label: 'Description', type: 'textarea' },
    ],
    saveAPI: (id, d) => projectsAPI.update(id, d),
  },
  bom: {
    label: 'Bill of Materials', icon: '⊟',
    idField:     r => r.id,
    titleField:  r => r.name,
    statusField: r => r.status,
    ownerField:  r => null,
    modifiedField: r => null,
    nav: [
      { id: 'overview', label: 'Properties' },
      { id: 'bom',      label: 'BOM Tree' },
    ],
    editFields: [
      { key: 'name',        label: 'Name',        type: 'text' },
      { key: 'class',       label: 'Class',       type: 'text' },
      { key: 'rev',         label: 'Revision',    type: 'text' },
      { key: 'status',      label: 'Status',      type: 'text' },
      { key: 'description', label: 'Description', type: 'textarea' },
    ],
    saveAPI: (id, d) => partsAPI.update(id, d),
  },
};

// ─── Status badge map ─────────────────────────────────────────
const STATUS_BADGE = {
  draft: 'badge-draft', in_review: 'badge-in-review', 'in-review': 'badge-in-review',
  approved: 'badge-approved', released: 'badge-released', obsolete: 'badge-critical',
  open: 'badge-open', closed: 'badge-closed', in_progress: 'badge-in-review',
  resolved: 'badge-approved', Critical: 'badge-critical', Major: 'badge-pending',
  Minor: 'badge-approved', High: 'badge-critical', Medium: 'badge-pending',
  Low: 'badge-low', 'on-track': 'badge-approved', 'at-risk': 'badge-pending',
  delayed: 'badge-critical', complete: 'badge-released',
};

// ─── Small helpers ────────────────────────────────────────────
function StatusBadge({ text }) {
  if (!text) return null;
  return <span className={`badge ${STATUS_BADGE[text] || 'badge-draft'}`}>{text.replace(/[_-]/g, ' ')}</span>;
}

// Property table row  ── label left, value right (Enovia style)
function PropRow({ label, value, mono, isEven, editMode, fieldKey, editForm, onEdit, type, options }) {
  if (!editMode && (value === null || value === undefined || value === '')) return null;
  const bg = isEven ? 'var(--bg)' : '#fff';
  return (
    <tr style={{ background: bg }}>
      <td style={{
        width: 200, padding: '7px 16px 7px 20px', fontSize: 12,
        fontWeight: 600, color: 'var(--text-muted)',
        borderBottom: '1px solid var(--border-light)',
        verticalAlign: 'top', whiteSpace: 'nowrap',
      }}>
        {label}
      </td>
      <td style={{
        padding: '7px 20px', fontSize: 13, color: 'var(--text-primary)',
        fontFamily: mono ? 'var(--font-mono)' : undefined,
        borderBottom: '1px solid var(--border-light)',
        verticalAlign: 'top',
      }}>
        {editMode && fieldKey ? (
          type === 'textarea' ? (
            <textarea
              className="form-input"
              rows={3}
              style={{ fontSize: 12, padding: '4px 8px', resize: 'vertical', width: '100%' }}
              value={editForm[fieldKey] ?? ''}
              onChange={e => onEdit(fieldKey, e.target.value)}
            />
          ) : type === 'select' ? (
            <select
              className="form-select"
              style={{ fontSize: 12, height: 28, padding: '0 8px', width: '100%' }}
              value={editForm[fieldKey] ?? ''}
              onChange={e => onEdit(fieldKey, e.target.value)}
            >
              {(options || []).map(o => <option key={o} value={o}>{o}</option>)}
            </select>
          ) : (
            <input
              className="form-input"
              type={type || 'text'}
              style={{ fontSize: 12, padding: '4px 8px', height: 28, width: '100%' }}
              value={editForm[fieldKey] ?? ''}
              onChange={e => onEdit(fieldKey, e.target.value)}
            />
          )
        ) : (
          String(value ?? '')
        )}
      </td>
    </tr>
  );
}

// Section header row (grey bar like Enovia)
function SectionRow({ label }) {
  return (
    <tr>
      <td colSpan={2} style={{
        padding: '6px 20px', fontWeight: 700, fontSize: 12,
        background: '#dce5ef', color: 'var(--primary)',
        borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)',
        letterSpacing: 0.3,
      }}>
        {label}
      </td>
    </tr>
  );
}

function EmptyState({ icon, text }) {
  return (
    <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)', fontSize: 13 }}>
      <div style={{ fontSize: 28, marginBottom: 10, opacity: 0.4 }}>{icon}</div>
      {text}
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────
export default function DetailPage({ module: moduleName, item: initialItem, onClose }) {
  const { addToast } = useToast();
  const meta = MODULE_META[moduleName] || MODULE_META.documents;
  const [activeNav, setActiveNav] = useState(meta.nav[0].id);
  const [item, setItem]           = useState(initialItem);
  const [loading, setLoading]     = useState(false);
  const [editMode, setEditMode]   = useState(false);
  const [editForm, setEditForm]   = useState({});
  const [saving, setSaving]       = useState(false);

  // Fetch full item data using rawId (from search) or id
  useEffect(() => {
    const itemId = initialItem.rawId || initialItem.id;
    const fetchers = {
      documents: () => documentsAPI.get(itemId),
      parts:     () => partsAPI.get(itemId),
      change:    () => ecrsAPI.get(itemId),
      quality:   () => ncrsAPI.get(itemId),
      capa:      () => capaAPI.get(itemId),
      issues:    () => issuesAPI.get(itemId),
      projects:  () => projectsAPI.get(itemId),
    };
    const fetcher = fetchers[moduleName];
    setItem(initialItem); // show immediately with search data
    if (!fetcher) return;
    setLoading(true);
    fetcher()
      .then(({ data }) => {
        // API may return { success, data: {...} } or the object directly
        const resolved = data?.data ?? data;
        if (resolved && typeof resolved === 'object' && !Array.isArray(resolved)) {
          setItem(resolved);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [initialItem.id, moduleName]);

  const startEdit = () => {
    const form = {};
    (meta.editFields || []).forEach(f => { form[f.key] = item[f.key] ?? ''; });
    setEditForm(form);
    setEditMode(true);
  };

  const cancelEdit = () => { setEditMode(false); setEditForm({}); };

  const saveEdit = async () => {
    setSaving(true);
    try {
      const { data: updated } = await meta.saveAPI(item.id, editForm);
      setItem(prev => ({ ...prev, ...editForm, ...(updated || {}) }));
      addToast('Saved successfully', 'success');
      setEditMode(false);
    } catch (err) {
      addToast(err.response?.data?.error || 'Save failed', 'error');
    }
    setSaving(false);
  };

  const setField = (key, val) => setEditForm(f => ({ ...f, [key]: val }));

  const itemId    = meta.idField(item);
  const itemTitle = meta.titleField(item);
  const status    = meta.statusField(item);
  const owner     = meta.ownerField(item);
  const modified  = meta.modifiedField(item);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: '#f0f4f8', overflow: 'hidden' }}>

      {/* ── Top header: blue bar with ID + title ─────────── */}
      <div style={{
        background: 'var(--primary)', flexShrink: 0,
        padding: '8px 18px',
        display: 'flex', alignItems: 'center', gap: 14,
        borderBottom: '1px solid var(--primary-hover)',
      }}>
        <button
          onClick={onClose}
          style={{
            padding: '3px 10px', background: 'rgba(255,255,255,0.15)',
            border: '1px solid rgba(255,255,255,0.3)', borderRadius: 2,
            color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer',
            flexShrink: 0,
          }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.25)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.15)'}
        >
          ← Back
        </button>
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.65)', fontWeight: 600 }}>
          {meta.icon} {meta.label}
        </span>
        <span style={{ color: 'rgba(255,255,255,0.4)' }}>/</span>
        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700, color: '#fff' }}>{itemId}</span>
        <span style={{ color: 'rgba(255,255,255,0.4)' }}>·</span>
        <span style={{ fontSize: 13, fontWeight: 500, color: '#fff', flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{itemTitle}</span>
        {status && <StatusBadge text={status} />}
      </div>

      {/* ── Sub-header: meta info + action toolbar ────────── */}
      <div style={{
        background: '#fff', borderBottom: '2px solid var(--border)',
        padding: '6px 18px', flexShrink: 0,
        display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap',
      }}>
        {/* Meta info */}
        <div style={{ display: 'flex', gap: 20, fontSize: 12, color: 'var(--text-muted)', flex: 1, flexWrap: 'wrap' }}>
          {owner    && <span>Owner: <strong style={{ color: 'var(--text-primary)' }}>{owner}</strong></span>}
          {modified && <span>Modified: <strong style={{ color: 'var(--text-primary)' }}>{modified}</strong></span>}
          {status   && <span>State: <StatusBadge text={status} /></span>}
        </div>
        {/* Action buttons */}
        <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
          {!editMode ? (
            <button className="btn btn-primary btn-sm" onClick={startEdit}>✏ Edit</button>
          ) : (
            <>
              <button className="btn btn-primary btn-sm" onClick={saveEdit} disabled={saving}>
                {saving ? 'Saving…' : '✓ Save'}
              </button>
              <button className="btn btn-secondary btn-sm" onClick={cancelEdit}>✕ Cancel</button>
            </>
          )}
        </div>
      </div>

      {/* ── Body ─────────────────────────────────────────── */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>

        {/* Left nav — Enovia style: plain text items */}
        <div style={{
          width: 190, flexShrink: 0, background: '#fff',
          borderRight: '1px solid var(--border)',
          overflowY: 'auto', paddingTop: 4,
        }}>
          {/* Item type header in sidebar */}
          <div style={{
            padding: '10px 16px 8px', fontSize: 11, fontWeight: 700,
            color: 'var(--primary)', borderBottom: '1px solid var(--border-light)',
            textTransform: 'uppercase', letterSpacing: 0.5,
          }}>
            {meta.icon} {meta.label}
          </div>
          {meta.nav.map(n => {
            const isActive = activeNav === n.id;
            return (
              <button
                key={n.id}
                onClick={() => setActiveNav(n.id)}
                style={{
                  display: 'block', width: '100%', textAlign: 'left',
                  padding: '9px 16px', border: 'none',
                  fontSize: 13, cursor: 'pointer',
                  color: isActive ? 'var(--primary)' : 'var(--text-secondary)',
                  fontWeight: isActive ? 700 : 400,
                  borderLeft: `3px solid ${isActive ? 'var(--primary)' : 'transparent'}`,
                  background: isActive ? 'var(--active-bg)' : 'transparent',
                  transition: 'all 0.1s',
                }}
                onMouseEnter={e => { if (!isActive) { e.currentTarget.style.background = 'var(--active-bg)'; e.currentTarget.style.color = 'var(--primary)'; } }}
                onMouseLeave={e => { if (!isActive) { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)'; } }}
              >
                {n.label}
              </button>
            );
          })}
        </div>

        {/* Right content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
          {loading ? (
            <div className="page-loading"><div className="spinner" /></div>
          ) : (
            <ContentArea
              moduleName={moduleName}
              activeNav={activeNav}
              item={item}
              setItem={setItem}
              editMode={editMode}
              editForm={editForm}
              onEdit={setField}
              addToast={addToast}
              meta={meta}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Content area router ──────────────────────────────────────
function ContentArea({ moduleName, activeNav, item, setItem, editMode, editForm, onEdit, addToast, meta }) {
  const sharedProps = { item, editMode, editForm, onEdit, meta };

  if (activeNav === 'upload')    return <UploadSection    item={item} setItem={setItem} addToast={addToast} />;
  if (activeNav === 'workflow')  return <WorkflowSection  item={item} setItem={setItem} addToast={addToast} />;
  if (activeNav === 'versions')  return <VersionsSection  item={item} />;
  if (activeNav === 'lifecycle') return <LifecycleSection item={item} />;
  if (activeNav === 'bom')       return <BomSection       item={item} />;
  if (activeNav === 'actions')   return <ActionsSection   item={item} />;

  // All "overview / properties" and module-specific sections use the property table
  return <PropertiesSection moduleName={moduleName} activeNav={activeNav} {...sharedProps} />;
}

// ─── Properties / Overview — Enovia-style property table ──────
function PropertiesSection({ moduleName, activeNav, item, editMode, editForm, onEdit, meta }) {
  let rows = [];    // array of { label, value, mono, fieldKey, type, options } | 'section:Title'
  let idx = 0;

  const row = (label, value, mono, fieldKey, type, options) => {
    const r = { label, value, mono, fieldKey, type, options, idx: idx++ };
    rows.push(r);
  };
  const sec = (label) => { rows.push({ isSec: true, label }); idx = 0; };

  // ── Documents ──
  if (moduleName === 'documents' && activeNav === 'overview') {
    row('Document Number', item.documentNumber || item.id, true);
    row('Title',           editMode ? editForm.title        : item.title, false, 'title', 'text');
    row('Type',            editMode ? editForm.type         : item.type,  false, 'type',  'select', ['Design','Specification','Procedure','Report','Drawing','Other']);
    row('Revision',        item.rev,         true);
    row('State',           item.lifecycleState || item.status);
    row('Owner',           editMode ? editForm.owner        : item.owner, false, 'owner', 'text');
    row('File Size',       item.size);
    row('Last Modified',   item.modified);
    row('Confidentiality', editMode ? editForm.confidentiality : item.confidentiality, false, 'confidentiality', 'select', ['Public','Internal','Confidential','Restricted']);
    row('Controlled',      item.isControlled ? 'Yes' : 'No');
    row('Retention (yrs)', editMode ? editForm.retentionYears : item.retentionYears, false, 'retentionYears', 'number');
    row('Version Count',   item.versionCount || item.versions?.length);
    sec('Description & Tags');
    row('Description',     editMode ? editForm.description : item.description, false, 'description', 'textarea');
    row('Tags',            editMode ? editForm.tags : (Array.isArray(item.tags) ? item.tags.join(', ') : item.tags), false, 'tags', 'text');
  }

  // ── Parts ──
  if ((moduleName === 'parts' || moduleName === 'bom') && activeNav === 'overview') {
    row('Part Number',  item.id,     true);
    row('Name',         editMode ? editForm.name        : item.name,     false, 'name', 'text');
    row('Class',        editMode ? editForm.class       : item.class,    false, 'class', 'select', ['Mechanical','Electrical','Software','Assembly','Raw Material','Other']);
    row('Revision',     editMode ? editForm.rev         : item.rev,      true,  'rev', 'text');
    row('Status',       editMode ? editForm.status      : item.status,   false, 'status', 'select', ['active','obsolete','under-change','draft']);
    row('Material',     editMode ? editForm.material    : item.material, false, 'material', 'text');
    row('Supplier',     editMode ? editForm.supplier    : item.supplier, false, 'supplier', 'text');
    row('Lead Time',    editMode ? editForm.leadTime    : (item.leadTime ? `${item.leadTime} days` : null), false, 'leadTime', 'number');
    row('Weight (kg)',  editMode ? editForm.weight      : item.weight,   false, 'weight', 'number');
    row('Unit Cost',    editMode ? editForm.cost        : (item.cost ? `$${parseFloat(item.cost).toFixed(2)}` : null), false, 'cost', 'number');
    sec('Notes');
    row('Description',  editMode ? editForm.description : item.description, false, 'description', 'textarea');
    row('Notes',        editMode ? editForm.notes       : item.notes,       false, 'notes', 'textarea');
  }

  // ── Change / ECR ──
  if (moduleName === 'change') {
    if (activeNav === 'overview') {
      row('ECR Number',     item.id,             true);
      row('Title',          editMode ? editForm.title       : item.title,       false, 'title', 'text');
      row('Type',           editMode ? editForm.type        : item.type,        false, 'type', 'select', ['Design Change','Process Change','Material Change','Software Change','Other']);
      row('Priority',       editMode ? editForm.priority    : item.priority,    false, 'priority', 'select', ['Critical','High','Medium','Low']);
      row('Status',         editMode ? editForm.status      : item.status,      false, 'status', 'select', ['open','in_review','approved','rejected','closed']);
      row('Requested By',   editMode ? editForm.requestedBy : item.requestedBy, false, 'requestedBy', 'text');
      row('Date',           item.date);
      row('Part Reference', editMode ? editForm.partId      : item.partId,      true,  'partId', 'text');
    }
    if (activeNav === 'impact') {
      sec('Description');
      row('Description',   editMode ? editForm.description : item.description, false, 'description', 'textarea');
      sec('Impact Assessment');
      row('Impact',        editMode ? editForm.impact      : item.impact,      false, 'impact', 'textarea');
    }
  }

  // ── Quality / NCR ──
  if (moduleName === 'quality') {
    if (activeNav === 'overview') {
      row('NCR Number',    item.id, true);
      row('Title',         editMode ? editForm.title       : item.title,       false, 'title', 'text');
      row('Severity',      editMode ? editForm.severity    : item.severity,    false, 'severity', 'select', ['Critical','Major','Minor','Low']);
      row('Status',        editMode ? editForm.status      : item.status,      false, 'status', 'select', ['open','in_progress','resolved','closed']);
      row('Part Number',   editMode ? editForm.partId      : item.partId,      true,  'partId', 'text');
      row('Qty Affected',  editMode ? editForm.qty         : item.qty,         false, 'qty', 'number');
      row('Disposition',   editMode ? editForm.disposition : item.disposition, false, 'disposition', 'select', ['Use As Is','Rework','Return to Supplier','Scrap']);
      row('Assignee',      editMode ? editForm.assignee    : item.assignee,    false, 'assignee', 'text');
      row('Date',          item.date);
      row('Linked CAPA',   item.linkedCapa, true);
    }
    if (activeNav === 'details') {
      sec('Disposition Details');
      row('Disposition',  editMode ? editForm.disposition : item.disposition, false, 'disposition', 'select', ['Use As Is','Rework','Return to Supplier','Scrap']);
      row('Linked CAPA',  item.linkedCapa, true);
      sec('Description');
      row('Description',  editMode ? editForm.description : item.description, false, 'description', 'textarea');
    }
  }

  // ── CAPA ──
  if (moduleName === 'capa') {
    if (activeNav === 'overview') {
      row('CAPA Number', item.capaNumber || item.id, true);
      row('Title',       editMode ? editForm.title     : item.title,    false, 'title', 'text');
      row('Type',        editMode ? editForm.type      : item.type,     false, 'type', 'select', ['Corrective','Preventive','Both']);
      row('Severity',    editMode ? editForm.severity  : item.severity, false, 'severity', 'select', ['Critical','Major','Minor','Low']);
      row('Phase',       item.phase);
      row('Status',      editMode ? editForm.status    : item.status,   false, 'status', 'select', ['open','in_progress','resolved','closed']);
      row('Owner',       editMode ? editForm.owner     : item.owner,    false, 'owner', 'text');
      row('Due Date',    editMode ? editForm.dueDate   : item.dueDate,  false, 'dueDate', 'date');
      row('Source',      editMode ? editForm.source    : item.source,   false, 'source', 'text');
      row('Linked NCR',  editMode ? editForm.ncrId     : item.ncrId,    true,  'ncrId', 'text');
      sec('Description');
      row('Description', editMode ? editForm.description : item.description, false, 'description', 'textarea');
    }
    if (activeNav === 'rca') {
      sec('Root Cause Analysis');
      row('Root Cause',           editMode ? editForm.rootCause        : item.rootCause,        false, 'rootCause', 'textarea');
      row('Containment Action',   item.containmentAction || item.d3);
      sec('Corrective & Preventive');
      row('Corrective Action',    editMode ? editForm.correctiveAction : item.correctiveAction, false, 'correctiveAction', 'textarea');
      row('Preventive Action',    editMode ? editForm.preventiveAction : item.preventiveAction, false, 'preventiveAction', 'textarea');
      row('Effectiveness Check',  item.effectivenessCheck);
    }
  }

  // ── Issues ──
  if (moduleName === 'issues') {
    if (activeNav === 'overview') {
      row('Issue ID',   item.id, true);
      row('Title',      editMode ? editForm.title    : item.title,    false, 'title', 'text');
      row('Severity',   editMode ? editForm.severity : item.severity, false, 'severity', 'select', ['Critical','High','Medium','Low']);
      row('Status',     editMode ? editForm.status   : item.status,   false, 'status', 'select', ['open','in_progress','resolved','closed']);
      row('Module',     editMode ? editForm.module   : item.module,   false, 'module', 'select', ['general','documents','parts','change','quality','capa','projects']);
      row('Assignee',   editMode ? editForm.assignee : item.assignee, false, 'assignee', 'text');
      row('Created',    item.created);
    }
    if (activeNav === 'details') {
      sec('Full Details');
      row('Description', editMode ? editForm.description : item.description, false, 'description', 'textarea');
    }
  }

  // ── Projects ──
  if (moduleName === 'projects') {
    if (activeNav === 'overview') {
      row('Project Code',    item.code || item.id, true);
      row('Project Name',    editMode ? editForm.name     : item.name,     false, 'name', 'text');
      row('Type',            editMode ? editForm.type     : item.type,     false, 'type', 'text');
      row('Phase',           editMode ? editForm.phase    : item.phase,    false, 'phase', 'text');
      row('Status',          editMode ? editForm.status   : item.status,   false, 'status', 'select', ['on-track','at-risk','delayed','complete']);
      row('Project Manager', editMode ? editForm.pm       : item.pm,       false, 'pm', 'text');
      row('Progress (%)',    item.progress !== undefined  ? `${item.progress}%` : null);
      row('Start Date',      item.start   || item.startDate);
      row('End Date',        item.end     || item.endDate);
      row('Budget',          item.budget  ? `$${(parseFloat(item.budget)/1000).toFixed(1)}K` : null);
      row('Spent',           item.spent   ? `$${(parseFloat(item.spent) /1000).toFixed(1)}K` : null);
      sec('Description');
      row('Description',     editMode ? editForm.description : item.description, false, 'description', 'textarea');
    }
    if (activeNav === 'budget') {
      const budget = parseFloat(item.budget) || 0;
      const spent  = parseFloat(item.spent)  || 0;
      sec('Budget Information');
      row('Total Budget', budget ? `$${(budget/1000).toFixed(1)}K` : null);
      row('Spent',        spent  ? `$${(spent /1000).toFixed(1)}K`  : null);
      row('Remaining',    budget > 0 ? `$${((budget-spent)/1000).toFixed(1)}K` : null);
      row('Utilization',  budget > 0 ? `${((spent/budget)*100).toFixed(1)}%`   : null);
    }
    if (activeNav === 'timeline') {
      sec('Timeline');
      row('Start Date', item.start || item.startDate);
      row('End Date',   item.end   || item.endDate);
      row('Phase',      item.phase);
      row('Progress',   item.progress !== undefined ? `${item.progress}%` : null);
    }
  }

  // ── Programs ──
  if (moduleName === 'programs') {
    if (activeNav === 'overview') {
      row('Code',            item.code, true);
      row('Program Name',    editMode ? editForm.name   : item.name,   false, 'name', 'text');
      row('Type',            editMode ? editForm.type   : item.type,   false, 'type', 'text');
      row('Phase',           editMode ? editForm.phase  : item.phase,  false, 'phase', 'text');
      row('Status',          editMode ? editForm.status : item.status, false, 'status', 'select', ['on-track','at-risk','delayed','complete']);
      row('Program Manager', editMode ? editForm.pm     : item.pm,     false, 'pm', 'text');
      row('Progress (%)',    editMode ? editForm.progress : item.progress, false, 'progress', 'number');
      row('Start Date',      editMode ? editForm.startDate : item.startDate, false, 'startDate', 'date');
      row('End Date',        editMode ? editForm.endDate   : item.endDate,   false, 'endDate', 'date');
      sec('Description');
      row('Description',     editMode ? editForm.description : item.description, false, 'description', 'textarea');
    }
    if (activeNav === 'budget') {
      const budget = parseFloat(item.budget) || 0;
      const spent  = parseFloat(item.spent)  || 0;
      const pct    = budget > 0 ? ((spent / budget) * 100).toFixed(1) : 0;
      sec('Budget Information');
      row('Total Budget', editMode ? editForm.budget : (budget ? `$${(budget/1000).toFixed(1)}K` : null), false, 'budget', 'number');
      row('Spent',        editMode ? editForm.spent  : (spent  ? `$${(spent /1000).toFixed(1)}K` : null), false, 'spent',  'number');
      row('Remaining',    budget > 0 ? `$${((budget - spent)/1000).toFixed(1)}K` : null);
      row('Utilization',  budget > 0 ? `${pct}%` : null);
    }
    if (activeNav === 'timeline') {
      sec('Timeline');
      row('Start Date', editMode ? editForm.startDate : item.startDate, false, 'startDate', 'date');
      row('End Date',   editMode ? editForm.endDate   : item.endDate,   false, 'endDate',   'date');
      row('Phase',      editMode ? editForm.phase     : item.phase,     false, 'phase', 'text');
      row('Progress',   item.progress !== undefined ? `${item.progress}%` : null);
    }
  }

  if (rows.length === 0) return (
    <EmptyState icon="◉" text="No properties to display" />
  );

  return (
    <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 2 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <tbody>
          {rows.map((r, i) =>
            r.isSec ? (
              <SectionRow key={`sec-${i}`} label={r.label} />
            ) : (
              <PropRow
                key={`row-${i}`}
                label={r.label}
                value={r.value}
                mono={r.mono}
                isEven={r.idx % 2 === 0}
                editMode={editMode && !!r.fieldKey}
                fieldKey={r.fieldKey}
                editForm={editForm}
                onEdit={onEdit}
                type={r.type}
                options={r.options}
              />
            )
          )}
        </tbody>
      </table>
    </div>
  );
}

// ─── Versions ────────────────────────────────────────────────
function VersionsSection({ item }) {
  const versions = item.versions || [];
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        File Versions ({versions.length})
      </div>
      {versions.length === 0 ? <EmptyState icon="⊞" text="No file versions uploaded yet" /> : (
        <div className="card" style={{ margin: 0 }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Version</th><th>Label</th><th>File Name</th><th>Size</th><th>Uploaded By</th><th>Date</th></tr>
              </thead>
              <tbody>
                {[...versions].reverse().map((v, i) => (
                  <tr key={v.id || i}>
                    <td className="id-cell">v{v.versionNumber}</td>
                    <td style={{ fontSize: 12 }}>{v.revisionLabel || v.versionNumber}</td>
                    <td style={{ fontSize: 12 }}>{v.originalFilename || '—'}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{v.fileSize || '—'}</td>
                    <td style={{ fontSize: 12 }}>{v.createdBy || '—'}</td>
                    <td style={{ fontSize: 11, color: 'var(--text-muted)' }}>{v.createdAt ? new Date(v.createdAt).toLocaleDateString() : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Lifecycle ───────────────────────────────────────────────
function LifecycleSection({ item }) {
  const history = item.lifecycleHistory || item.history || [];
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        Lifecycle History ({history.length})
      </div>
      {history.length === 0 ? <EmptyState icon="⟲" text="No lifecycle transitions recorded" /> : (
        <div style={{ position: 'relative', paddingLeft: 2 }}>
          <div style={{ position: 'absolute', left: 17, top: 6, bottom: 6, width: 2, background: 'var(--border)' }} />
          {history.map((h, i) => (
            <div key={i} style={{ display: 'flex', gap: 14, paddingBottom: 12 }}>
              <div style={{
                width: 20, height: 20, borderRadius: '50%', flexShrink: 0,
                background: 'var(--primary)', border: '3px solid #f0f4f8',
                boxShadow: '0 0 0 2px var(--primary)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 9, color: '#fff', fontWeight: 700, zIndex: 1, marginTop: 2,
              }}>✓</div>
              <div style={{ flex: 1, background: '#fff', border: '1px solid var(--border)', borderRadius: 2, padding: '8px 14px' }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                  <StatusBadge text={h.fromState} />
                  <span style={{ color: 'var(--text-muted)', fontSize: 12, fontWeight: 700 }}>→</span>
                  <StatusBadge text={h.toState} />
                </div>
                {h.comment && <div style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic', marginBottom: 3 }}>"{h.comment}"</div>}
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  <strong style={{ color: 'var(--text-secondary)' }}>{h.changedBy}</strong>
                  {' · '}{h.changedAt ? new Date(h.changedAt).toLocaleString() : '—'}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Workflow ────────────────────────────────────────────────
function WorkflowSection({ item, setItem, addToast }) {
  const [wfInstances, setWfInstances] = useState([]);
  const [wfTemplates, setWfTemplates] = useState([]);
  const [selectedTpl, setSelectedTpl] = useState('');

  useEffect(() => {
    workflowAPI.list().then(r => setWfTemplates(r.data || [])).catch(() => {});
    workflowAPI.instances({ documentId: item.id }).then(r => setWfInstances(r.data || [])).catch(() => {});
  }, [item.id]);

  const startWorkflow = async () => {
    if (!selectedTpl) return;
    try {
      await documentsAPI.startWorkflow(item.id, { templateId: selectedTpl });
      addToast('Workflow started', 'success');
      const { data: updated } = await documentsAPI.get(item.id);
      setItem(updated);
      const wfRes = await workflowAPI.instances({ documentId: item.id });
      setWfInstances(wfRes.data || []);
    } catch (err) { addToast(err.response?.data?.error || 'Failed to start workflow', 'error'); }
  };

  const active = wfInstances.filter(w => w.status === 'ACTIVE');

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        Workflow ({active.length} active)
      </div>
      {active.length === 0 ? (
        <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 2, padding: '12px 16px', marginBottom: 16, fontSize: 13, color: 'var(--text-muted)' }}>
          No active workflow instance.
        </div>
      ) : (
        active.map(w => (
          <div key={w.id} style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 2, padding: '12px 16px', marginBottom: 10 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14 }}>{w.templateName}</div>
            <div style={{ display: 'flex', alignItems: 'center', overflowX: 'auto', paddingBottom: 4 }}>
              {(w.steps || []).map((s, i) => {
                const isDone   = s.status === 'APPROVED';
                const isActive = s.status === 'ACTIVE';
                return (
                  <React.Fragment key={i}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 70 }}>
                      <div style={{
                        width: 30, height: 30, borderRadius: '50%',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 11, fontWeight: 700,
                        background: isDone ? 'var(--approved)' : isActive ? 'var(--primary)' : 'var(--bg)',
                        border: `2px solid ${isDone ? 'var(--approved)' : isActive ? 'var(--primary)' : 'var(--border)'}`,
                        color: (isDone || isActive) ? '#fff' : 'var(--text-muted)',
                      }}>
                        {isDone ? '✓' : i + 1}
                      </div>
                      <div style={{ fontSize: 10, color: isDone ? 'var(--approved)' : isActive ? 'var(--primary)' : 'var(--text-muted)', textAlign: 'center', fontWeight: isActive ? 700 : 400, maxWidth: 70, lineHeight: 1.3 }}>
                        {s.stepName}
                      </div>
                      {isActive && <span style={{ fontSize: 9, background: 'var(--active-bg)', color: 'var(--primary)', borderRadius: 2, padding: '1px 5px', fontWeight: 700 }}>Active</span>}
                    </div>
                    {i < (w.steps || []).length - 1 && (
                      <div style={{ flex: 1, height: 2, background: isDone ? 'var(--approved)' : 'var(--border)', minWidth: 20, marginBottom: 24 }} />
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        ))
      )}
      {!item.currentWorkflowId && (
        <div style={{ background: '#fff', border: '1px solid var(--border)', borderRadius: 2, padding: '12px 16px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>Start New Workflow</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <select className="filter-select" value={selectedTpl} onChange={e => setSelectedTpl(e.target.value)} style={{ flex: 1, height: 34 }}>
              <option value="">Select workflow template…</option>
              {wfTemplates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <button className="btn btn-primary btn-sm" onClick={startWorkflow} disabled={!selectedTpl}>Start</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Upload File ──────────────────────────────────────────────
function UploadSection({ item, setItem, addToast }) {
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver]   = useState(false);
  const fileRef = useRef();

  const doUpload = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('changeDescription', 'File upload from detail view');
      await documentsAPI.uploadFile(item.id, fd);
      addToast('File uploaded successfully', 'success');
      const { data: updated } = await documentsAPI.get(item.id);
      setItem(updated);
    } catch (err) { addToast(err.response?.data?.error || 'Upload failed', 'error'); }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        Upload New File Version
      </div>
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); doUpload(e.dataTransfer.files?.[0]); }}
        onClick={() => fileRef.current?.click()}
        style={{
          border: `2px dashed ${dragOver ? 'var(--primary)' : 'var(--border)'}`,
          borderRadius: 4, padding: '40px 32px', textAlign: 'center',
          cursor: 'pointer', background: dragOver ? 'var(--active-bg)' : '#fff',
          transition: 'all 0.15s', marginBottom: 12,
        }}
      >
        <div style={{
          width: 52, height: 52, borderRadius: '50%', background: 'var(--active-bg)',
          border: '2px solid var(--primary)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', fontSize: 20, color: 'var(--primary)',
          margin: '0 auto 12px',
        }}>↑</div>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 5 }}>
          {dragOver ? 'Drop file here' : 'Drag & drop or click to select'}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          PDF, Word, Excel, PowerPoint, Images, CAD · Max 100 MB
        </div>
        <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={e => doUpload(e.target.files?.[0])} />
      </div>
      {uploading && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', background: 'var(--active-bg)', border: '1px solid var(--primary)', borderRadius: 3, color: 'var(--primary)', fontSize: 13, fontWeight: 600 }}>
          <div className="spinner" style={{ width: 16, height: 16 }} /> Uploading…
        </div>
      )}
    </div>
  );
}

// ─── BOM ─────────────────────────────────────────────────────
function BomSection({ item }) {
  const [bom, setBom]       = useState([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    bomAPI.list(item.id).then(r => { setBom(r.data || []); setLoading(false); }).catch(() => setLoading(false));
  }, [item.id]);
  if (loading) return <div className="page-loading"><div className="spinner" /></div>;
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        Bill of Materials ({bom.length})
      </div>
      {bom.length === 0 ? <EmptyState icon="⊟" text="No BOM defined for this part" /> : (
        <div className="card" style={{ margin: 0 }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>#</th><th>Part ID</th><th>Name</th><th>Qty</th><th>UOM</th><th>Notes</th></tr></thead>
              <tbody>
                {bom.map((row, i) => (
                  <tr key={row.id || i}>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.findNo || i + 1}</td>
                    <td className="id-cell">{row.partId}</td>
                    <td style={{ fontWeight: 500, fontSize: 13 }}>{row.name}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>{row.qty}</td>
                    <td style={{ fontSize: 12 }}>{row.uom}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{row.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── CAPA Action Items ────────────────────────────────────────
function ActionsSection({ item }) {
  const actions = item.actions || item.actionItems || [];
  return (
    <div>
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.6 }}>
        Action Items ({actions.length})
      </div>
      {actions.length === 0 ? <EmptyState icon="☑" text="No action items defined" /> : (
        <div className="card" style={{ margin: 0 }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Description</th><th>Type</th><th>Assignee</th><th>Due Date</th><th>Status</th></tr></thead>
              <tbody>
                {actions.map((a, i) => {
                  const isOverdue = a.dueDate && a.status !== 'COMPLETED' && new Date(a.dueDate) < new Date();
                  return (
                    <tr key={a.id || i}>
                      <td style={{ fontSize: 13, fontWeight: 500 }}>{a.description}</td>
                      <td style={{ fontSize: 12 }}>{a.actionType || '—'}</td>
                      <td style={{ fontSize: 12 }}>{a.assignedTo || '—'}</td>
                      <td style={{ fontSize: 12, color: isOverdue ? 'var(--danger)' : 'inherit', fontWeight: isOverdue ? 700 : 400 }}>{a.dueDate || '—'}</td>
                      <td><span className={`badge ${a.status === 'COMPLETED' ? 'badge-approved' : a.status === 'IN_PROGRESS' ? 'badge-in-review' : 'badge-draft'}`} style={{ fontSize: 10 }}>{a.status?.replace(/_/g, ' ')}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
