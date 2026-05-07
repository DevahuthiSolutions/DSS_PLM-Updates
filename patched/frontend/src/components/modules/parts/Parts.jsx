// ============================================================
// DSS PLM — Parts.jsx
// ============================================================
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { partsAPI } from '../../../services/api';
import { useToast }  from '../../../context/ToastContext';
import { useAuth }   from '../../../context/AuthContext';
import { useSocket } from '../../../hooks/useSocket';
import { useModuleData, useApiCall } from '../../../hooks/useModuleData';
import {
  PART_TYPE_TREE, PART_TYPES_FLAT, PART_UOM_OPTIONS, WEIGHT_UNITS,
  LIFECYCLE_STATES, PART_LIFECYCLE_FLOW, PART_NUMBER_PREFIX,
} from '../../../config/fields.config';
import ModuleHeader from '../../shared/ModuleHeader';
import StatsGrid    from '../../shared/StatsGrid';
import FilterBar    from '../../shared/FilterBar';
import DataTable    from '../../shared/DataTable';
import StatusBadge  from '../../shared/StatusBadge';
import FormModal    from '../../shared/FormModal';
import LifecycleBar from '../../shared/LifecycleBar';
import PartDetail   from './PartDetail';

const SORT_OPTIONS = [
  { value: 'updated', label: 'Updated ↓' },
  { value: 'name',    label: 'Name A-Z'  },
  { value: 'cost',    label: 'Cost ↑'    },
  { value: 'rev',     label: 'Revision'  },
];

const TABLE_COLUMNS = [
  { key: 'id',       label: 'Part No.',  mono: true },
  { key: 'name',     label: 'Name',      render: r => <strong style={{ fontSize: 13 }}>{r.name}</strong> },
  { key: 'partType', label: 'Type',      render: r => <span style={{ fontSize: 11 }}>{r.partType || r.class}</span> },
  { key: 'rev',      label: 'Rev',       render: r => <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{r.rev}</span> },
  { key: 'status',   label: 'Status',    render: r => <StatusBadge status={r.status} /> },
  { key: 'cost',     label: 'Cost',      render: r => <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12 }}>${(parseFloat(r.cost)||0).toFixed(2)}</span> },
];

export default function Parts({ openItemId, onOpenDetail }) {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const { call }     = useApiCall();

  const [filters, setFilters]   = useState({ q: '', status: 'all', partType: 'all', sort: 'updated' });
  const [showForm, setShowForm] = useState(false);
  const [editPart, setEditPart] = useState(null);
  const [detailId, setDetailId] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [savedSearches, setSavedSearches] = useState([]);

  const { data: parts, setData: setParts, loading, refresh } = useModuleData(
    () => partsAPI.list({
      q: filters.q,
      status: filters.status,
      partType: filters.partType !== 'all' ? filters.partType : undefined,
      sort: filters.sort,
    }),
    { deps: [filters.q, filters.status, filters.partType, filters.sort] }
  );

  useEffect(() => {
    partsAPI.getSavedSearches?.().then(r => setSavedSearches(r.data || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (openItemId && parts.length) {
      const found = parts.find(p => p.id === openItemId);
      if (found) setDetailId(found.id);
    }
  }, [openItemId, parts]);

  useSocket('part:created', useCallback(p => setParts(prev => [p, ...prev]), []));
  useSocket('part:updated', useCallback(p => setParts(prev => prev.map(x => x.id === p.id ? p : x)), []));
  useSocket('part:deleted', useCallback(({ id }) => setParts(prev => prev.filter(p => p.id !== id)), []));

  const handleDelete = useCallback(async (part) => {
    if (!confirm(`Delete part ${part.id} — ${part.name}?`)) return;
    await call(() => partsAPI.delete(part.id), {
      successMsg: `Part ${part.id} deleted`,
      onSuccess:  () => setParts(prev => prev.filter(p => p.id !== part.id)),
    });
  }, [call, setParts]);

  const handleClone = useCallback(async (part) => {
    if (!confirm(`Clone part ${part.id}?`)) return;
    await call(() => partsAPI.clone(part.id), {
      successMsg: 'Part cloned',
      onSuccess: (res) => { setParts(prev => [res.data, ...prev]); setDetailId(res.data.id); },
    });
  }, [call, setParts]);

  const handleSetFilter = (key, val) => setFilters(f => ({ ...f, [key]: val }));

  const handleSaveSearch = async () => {
    const name = prompt('Search name?'); if (!name) return;
    try {
      const { data } = await partsAPI.saveSearch({ name, filters });
      setSavedSearches(prev => [data, ...prev]);
      addToast('Search saved', 'success');
    } catch { addToast('Save failed', 'error'); }
  };

  const handleDeleteSavedSearch = async (id) => {
    await partsAPI.deleteSavedSearch(id);
    setSavedSearches(prev => prev.filter(s => s.id !== id));
  };

  const stats = [
    { label: 'Total Parts', value: parts.length,                                                sub: 'in catalog',       color: 'blue'   },
    { label: 'Completed',   value: parts.filter(p => p.status === 'completed').length,           sub: 'done',             color: 'green'  },
    { label: 'Approved',    value: parts.filter(p => p.status === 'approved').length,            sub: 'ready to complete',color: 'orange' },
    { label: 'In Progress', value: parts.filter(p => ['draft','in_work','in_approval'].includes(p.status)).length, sub: 'in progress', color: 'red' },
  ];

  const canEdit = user?.role !== 'Viewer';

  return (
    <div>
      <ModuleHeader
        title="Parts Catalog"
        subtitle={`Engineering parts and components registry · Prefix: ${PART_NUMBER_PREFIX}`}
        liveIndicator
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            {canEdit && (
              <>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowImport(true)}>⬆ Import</button>
                <button className="btn btn-primary btn-sm" onClick={() => { setEditPart(null); setShowForm(true); }}>+ New Part</button>
              </>
            )}
          </div>
        }
      />

      <StatsGrid stats={stats} columns={4} />

      {savedSearches.length > 0 && (
        <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', alignSelf: 'center', fontWeight: 700 }}>Saved:</span>
          {savedSearches.map(s => (
            <span key={s.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 10px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 99, fontSize: 12, cursor: 'pointer' }}
              onClick={() => { try { const f = typeof s.filters === 'string' ? JSON.parse(s.filters) : s.filters; setFilters(f); } catch {} }}>
              {s.name}
              <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 11, padding: 0, lineHeight: 1 }} onClick={e => { e.stopPropagation(); handleDeleteSavedSearch(s.id); }}>✕</button>
            </span>
          ))}
        </div>
      )}

      <FilterBar
        filters={[
          { type: 'search', key: 'q',        placeholder: 'Search by name, part no.…' },
          { type: 'select', key: 'status',   label: 'All Status', options: [
              { value: 'draft',       label: 'Draft'       },
              { value: 'in_work',     label: 'In Work'     },
              { value: 'in_approval', label: 'In Approval' },
              { value: 'approved',    label: 'Approved'    },
              { value: 'completed',   label: 'Completed'   },
            ]
          },
          { type: 'select', key: 'partType', label: 'All Types', options:
              PART_TYPES_FLAT.map(t => ({ value: t, label: t }))
          },
          { type: 'select', key: 'sort',     label: 'Updated ↓', options: SORT_OPTIONS },
        ]}
        values={filters}
        onChange={handleSetFilter}
        count={parts.length}
        countLabel="parts"
      >
        {canEdit && <button className="btn btn-sm btn-secondary" onClick={handleSaveSearch} title="Save filter">⭐ Save Filter</button>}
      </FilterBar>

      <DataTable
        columns={TABLE_COLUMNS}
        data={parts}
        loading={loading}
        onRowClick={row => setDetailId(row.id)}
        emptyIcon="⚙"
        emptyTitle="No parts found"
        emptySubtitle="Create your first part to get started"
        rowActions={row => (
          <>
            <button className="btn-icon" title="View detail" onClick={() => setDetailId(row.id)}>◉</button>
            {onOpenDetail && <button className="btn-icon" title="Open full page" onClick={() => onOpenDetail?.(row)}>⤢</button>}
            {canEdit && <button className="btn-icon" title="Edit" onClick={() => { setEditPart(row); setShowForm(true); }}>✏</button>}
            {canEdit && <button className="btn-icon" title="Clone" onClick={() => handleClone(row)}>⎘</button>}
            {canEdit && <button className="btn-icon" title="Delete" style={{ color: 'var(--danger)' }} onClick={() => handleDelete(row)}>✕</button>}
          </>
        )}
      />

      {detailId && (
        <PartDetail
          partId={detailId}
          parts={parts}
          onClose={() => setDetailId(null)}
          onEdit={(p) => { setEditPart(p); setShowForm(true); setDetailId(null); }}
          onClone={handleClone}
        />
      )}

      {showForm && (
        <PartFormModal
          part={editPart}
          onClose={() => setShowForm(false)}
          onSaved={(newPartId) => {
            setShowForm(false);
            refresh();
            // Auto-open detail after creation like ENOVIA
            if (newPartId && !editPart) setDetailId(newPartId);
          }}
        />
      )}

      {showImport && (
        <ImportModal onClose={() => setShowImport(false)} onSaved={() => { setShowImport(false); refresh(); }} />
      )}
    </div>
  );
}

// ── Part Type Tree Selector ──────────────────────────────────
function PartTypeSelector({ value, onChange }) {
  const [expanded, setExpanded] = useState({ 'Part': true, 'Hardware Part': false, 'Manufacturing Part': false });

  const toggle = (label) => setExpanded(prev => ({ ...prev, [label]: !prev[label] }));

  const renderNode = (node, depth = 0) => {
    const hasChildren = node.children && node.children.length > 0;
    const isExpanded  = expanded[node.label];
    const isSelected  = value === node.value;

    return (
      <div key={node.value}>
        <div
          style={{
            display: 'flex', alignItems: 'center', gap: 4,
            paddingLeft: depth * 16 + 4,
            paddingTop: 4, paddingBottom: 4,
            cursor: hasChildren || !node.abstract ? 'pointer' : 'default',
            borderRadius: 4,
            background: isSelected ? 'rgba(37,99,235,0.10)' : 'transparent',
            color: isSelected ? 'var(--primary)' : 'var(--text-primary)',
            fontWeight: isSelected ? 700 : 400,
            fontSize: 13,
          }}
          onClick={() => {
            if (hasChildren) toggle(node.label);
            if (!node.abstract) onChange(node.value);
          }}
        >
          {hasChildren ? (
            <span style={{ fontSize: 10, color: 'var(--text-muted)', width: 12, textAlign: 'center' }}>
              {isExpanded ? '▼' : '▶'}
            </span>
          ) : (
            <span style={{ width: 12, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{
                width: 8, height: 8, borderRadius: '50%',
                background: isSelected ? 'var(--primary)' : 'transparent',
                border: `2px solid ${isSelected ? 'var(--primary)' : 'var(--border)'}`,
                display: 'inline-block',
              }} />
            </span>
          )}
          <span>{node.label}</span>
          {node.abstract && <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 4 }}>(abstract)</span>}
        </div>
        {hasChildren && isExpanded && node.children.map(child => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div style={{
      border: '1px solid var(--border)', borderRadius: 6,
      background: 'var(--bg-primary)', padding: '6px 4px',
      maxHeight: 260, overflowY: 'auto',
    }}>
      {PART_TYPE_TREE.map(node => renderNode(node, 0))}
    </div>
  );
}

// ── Part Form Modal ──────────────────────────────────────────
function PartFormModal({ part, onClose, onSaved }) {
  const { addToast } = useToast();

  // Auto-name: true means system generates the name automatically
  const [autoName, setAutoName] = useState(!part);  // default ON for new parts

  const todayStr = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

  const [form, setForm] = useState({
    name:                part?.name               || '',
    partType:            part?.partType || part?.class || 'Mechanical Part',
    uom:                 part?.uom                || '',   // default empty — must choose
    weight:              part?.weight             || '',
    weight_unit:         part?.weightUnit         || 'g',
    cost:                part?.cost               || '',
    target_cost:         part?.targetCost != null ? String(part.targetCost) : '',
    target_release_date: part?.targetReleaseDate  || '',
    spare_part:          part?.sparePart          || false,
    desc:                part?.description        || '',
    material:            part?.material           || '',
    finish:              part?.finish             || '',
    supplier:            part?.supplier           || '',
    drawing_number:      part?.drawingNumber      || '',
    change_reason:       '',
  });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSave = async () => {
    if (!autoName && !form.name.trim()) { addToast('Part name is required', 'warning'); return; }
    if (!form.uom)                       { addToast('Unit of Measure is required', 'warning'); return; }
    if (!form.partType)                  { addToast('Part Type is required', 'warning'); return; }
    setSaving(true);
    try {
      const payload = {
        ...form,
        name:        autoName ? '' : form.name.trim(),  // empty → backend generates auto-name
        auto_name:   autoName,
        part_type:   form.partType,
        class:       form.partType,
        cost:        form.cost        !== '' ? parseFloat(form.cost)        || 0    : 0,
        target_cost: form.target_cost !== '' ? parseFloat(form.target_cost) || null : null,
        target_release_date: form.target_release_date || null,
        spare_part: form.spare_part,
      };
      let res;
      if (part) res = await partsAPI.update(part.id, payload);
      else      res = await partsAPI.create(payload);
      addToast(part ? 'Part updated' : 'Part created', 'success');
      onSaved(res?.data?.id || part?.id);
    } catch (err) {
      addToast(err.response?.data?.error || 'Save failed', 'error');
    }
    setSaving(false);
  };

  const isEdit = !!part;
  const canSave = (autoName || form.name.trim()) && form.uom && form.partType;

  const Lbl = ({ children, req }) => (
    <label className="form-label">
      {children}{req && <span style={{ color: 'var(--danger)', marginLeft: 2 }}>*</span>}
    </label>
  );

  return (
    <FormModal
      title={isEdit ? `Edit Part · ${part.id}` : 'New Part'}
      icon="⚙"
      onClose={onClose}
      onSave={handleSave}
      saving={saving}
      disabled={!canSave}
      saveLabel={isEdit ? 'Save Changes' : 'Create Part'}
    >
      {isEdit && (
        <div style={{ padding: '0 0 12px', color: 'var(--text-muted)', fontSize: 12 }}>
          Part Number: <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--primary)' }}>{part.id}</span>
        </div>
      )}

      <div className="form-grid">

        {/* Part Name + AutoName toggle */}
        <div className="form-group full-width">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <Lbl req={!autoName}>Part Name</Lbl>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer', userSelect: 'none' }}>
              <input
                type="checkbox"
                checked={autoName}
                onChange={e => { setAutoName(e.target.checked); if (e.target.checked) set('name', ''); }}
                style={{ width: 14, height: 14, accentColor: 'var(--primary)', cursor: 'pointer' }}
              />
              <span style={{ color: autoName ? 'var(--primary)' : 'var(--text-muted)', fontWeight: autoName ? 700 : 400 }}>
                AutoName
              </span>
            </label>
          </div>
          {autoName ? (
            <div style={{
              padding: '9px 12px', background: 'var(--bg-secondary)', border: '1px dashed var(--border)',
              borderRadius: 6, fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic'
            }}>
              Name will be auto-generated by the system (e.g. Part-0000001)
            </div>
          ) : (
            <input
              className="form-input"
              value={form.name}
              onChange={e => set('name', e.target.value)}
              autoFocus={!autoName}
              placeholder="e.g. Drive Gear - 48T"
            />
          )}
        </div>

        {/* Part Type — tree selector */}
        <div className="form-group full-width">
          <Lbl req>Part Type</Lbl>
          <PartTypeSelector value={form.partType} onChange={v => set('partType', v)} />
          {form.partType && (
            <div style={{ marginTop: 4, fontSize: 11, color: 'var(--primary)', fontWeight: 600 }}>
              Selected: {form.partType}
            </div>
          )}
        </div>

        {/* Unit of Measure */}
        <div className="form-group">
          <Lbl req>Unit of Measure</Lbl>
          <select className="form-select" value={form.uom} onChange={e => set('uom', e.target.value)}>
            <option value="">— Select UOM —</option>
            {PART_UOM_OPTIONS.map(u => <option key={u} value={u}>{u}</option>)}
          </select>
        </div>

        {/* Estimated Weight */}
        <div className="form-group">
          <Lbl>Estimated Weight</Lbl>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-input" type="number" min="0" step="any" value={form.weight} onChange={e => set('weight', e.target.value)} placeholder="e.g. 2.4" style={{ flex: 1 }} />
            <select className="form-select" value={form.weight_unit} onChange={e => set('weight_unit', e.target.value)} style={{ width: 70 }}>
              {(WEIGHT_UNITS||['cg','g','kg','lb','mg','oz','T']).map(u => <option key={u}>{u}</option>)}
            </select>
          </div>
        </div>

        {/* Estimated Cost */}
        <div className="form-group">
          <Lbl>Estimated Cost ($)</Lbl>
          <input className="form-input" type="number" step="0.01" min="0" value={form.cost} onChange={e => set('cost', e.target.value)} placeholder="0.00" />
        </div>

        {/* Target Cost */}
        <div className="form-group">
          <Lbl>Target Cost ($)</Lbl>
          <input className="form-input" type="number" step="0.01" min="0" value={form.target_cost} onChange={e => set('target_cost', e.target.value)} placeholder="0.00" />
        </div>

        {/* Target Release Date — today or future only */}
        <div className="form-group">
          <Lbl>Target Release Date</Lbl>
          <input
            className="form-input"
            type="date"
            value={form.target_release_date}
            min={todayStr}
            onChange={e => set('target_release_date', e.target.value)}
          />
        </div>

        {/* Spare Part */}
        <div className="form-group">
          <Lbl>Spare Part</Lbl>
          <select className="form-select" value={form.spare_part ? 'Yes' : 'No'} onChange={e => set('spare_part', e.target.value === 'Yes')}>
            <option>No</option>
            <option>Yes</option>
          </select>
        </div>

        {/* Description */}
        <div className="form-group full-width">
          <Lbl>Description</Lbl>
          <textarea className="form-textarea" rows={2} value={form.desc} onChange={e => set('desc', e.target.value)} placeholder="Brief description of the part…" />
        </div>

        {isEdit && (
          <div className="form-group full-width" style={{ background: '#fffbeb', border: '1px solid #fbbf24', borderRadius: 6, padding: '10px 14px', marginTop: 4 }}>
            <Lbl>Reason for Change</Lbl>
            <input className="form-input" value={form.change_reason} onChange={e => set('change_reason', e.target.value)} placeholder="Brief description of what changed and why…" />
          </div>
        )}
      </div>
    </FormModal>
  );
}

// ── Import Modal ─────────────────────────────────────────────
function ImportModal({ onClose, onSaved }) {
  const { addToast } = useToast();
  const [rows, setRows]             = useState(null);
  const [validation, setValidation] = useState(null);
  const [committing, setCommitting] = useState(false);
  const fileRef = useRef();

  const parseCSV = (text) => {
    const lines  = text.trim().split('\n');
    const header = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g,'').toLowerCase().replace(/\s+/g,'_'));
    return lines.slice(1).filter(l => l.trim()).map(line => {
      const vals = line.split(',').map(v => v.trim().replace(/^"|"$/g,''));
      return Object.fromEntries(header.map((h, i) => [h, vals[i]||'']));
    });
  };

  const handleFile = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    const text  = await file.text();
    const parsed = parseCSV(text);
    setRows(parsed);
    const errors = parsed.map((r, i) => !r.name?.trim() ? { row: i+1, error: 'Name required' } : null).filter(Boolean);
    setValidation({ errors, valid: parsed.length - errors.length, total: parsed.length });
  };

  const commit = async () => {
    if (!rows) return;
    setCommitting(true);
    let created = 0;
    for (const row of rows) {
      if (!row.name?.trim()) continue;
      try {
        await partsAPI.create({
          name: row.name, part_type: row.part_type||row.class||'Mechanical Part',
          class: row.part_type||row.class||'Mechanical Part',
          rev: row.rev||'A', material: row.material||'', cost: parseFloat(row.cost)||0,
          uom: row.uom||'Each', supplier: row.supplier||'',
          desc: row.description||'', weight: row.weight||'',
        });
        created++;
      } catch {}
    }
    addToast(`Imported ${created} parts`, 'success');
    onSaved();
    setCommitting(false);
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">⬆ Import Parts from CSV</span>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>
        <div className="modal-body">
          <div style={{ padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 8, marginBottom: 14, fontSize: 12, color: 'var(--text-muted)' }}>
            <strong>Expected columns:</strong> Name, Part Type, Rev, Material, Cost, UOM, Supplier, Description, Weight
          </div>
          <input ref={fileRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={handleFile} />
          <button className="btn btn-secondary" onClick={() => fileRef.current.click()}>Choose CSV File</button>
          {validation && (
            <div style={{ marginTop: 14 }}>
              <div style={{ display: 'flex', gap: 16, marginBottom: 10 }}>
                <span style={{ color: 'var(--success)', fontWeight: 700 }}>✓ Valid: {validation.valid}</span>
                <span style={{ color: 'var(--danger)', fontWeight: 700 }}>✗ Errors: {validation.errors.length}</span>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          {validation && validation.valid > 0 && (
            <button className="btn btn-primary" disabled={committing} onClick={commit}>
              {committing ? 'Importing…' : `Commit Import (${validation.valid} rows)`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
