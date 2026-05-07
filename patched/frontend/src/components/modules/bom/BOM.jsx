// ============================================================
// DSS PLM — BOM.jsx  (full rewrite per prompt spec)
// ============================================================
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { partsAPI, bomAPI } from '../../../services/api';
import { useToast }   from '../../../context/ToastContext';
import { useAuth }    from '../../../context/AuthContext';
import { useSocket }  from '../../../hooks/useSocket';
import { useApiCall } from '../../../hooks/useModuleData';
import StatusBadge    from '../../shared/StatusBadge';
import BomTree        from './BomTree';
import BomCompare     from './BomCompare';
import { BOM_UOM_OPTIONS } from '../../../config/fields.config';

export default function BOM() {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const { call }     = useApiCall();

  const [parts, setParts]             = useState([]);
  const [selectedPartId, setSelectedPartId] = useState('');
  const [selectedPart, setSelectedPart]     = useState(null);
  const [flatBom, setFlatBom]         = useState([]);
  const [rollup, setRollup]           = useState(null);
  const [loading, setLoading]         = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [optionGroups, setOptionGroups] = useState([]);
  const [breadcrumb, setBreadcrumb]   = useState([]); // [{id, name}]
  const [partSearch, setPartSearch]   = useState('');
  const [showPartDropdown, setShowPartDropdown] = useState(false);
  const searchRef = useRef();

  const canEdit = user?.role !== 'Viewer';

  // Load all parts for selector
  useEffect(() => {
    partsAPI.list().then(r => setParts(r.data || [])).catch(() => {});
  }, []);

  const filteredParts = parts.filter(p =>
    !partSearch.trim() ||
    p.name.toLowerCase().includes(partSearch.toLowerCase()) ||
    p.id.toLowerCase().includes(partSearch.toLowerCase())
  );

  const fetchBom = useCallback(async (partId) => {
    if (!partId) return;
    setLoading(true);
    try {
      const [treeRes, rollupRes] = await Promise.all([
        partsAPI.bomTree(partId),
        partsAPI.bomRollup(partId),
      ]);
      setFlatBom(treeRes.data || []);
      setRollup(rollupRes.data || null);
      const part = parts.find(p => p.id === partId);
      if (part && breadcrumb.length === 0) setBreadcrumb([{ id: partId, name: part.name }]);
    } catch {
      // Fall back to flat BOM
      try {
        const { data } = await bomAPI.list(partId);
        setFlatBom((data||[]).map(e => ({ ...e, depth: 0 })));
      } catch { setFlatBom([]); }
    }
    setLoading(false);
  }, [parts, breadcrumb.length]);

  useEffect(() => {
    if (selectedPartId) {
      const p = parts.find(x => x.id === selectedPartId);
      setSelectedPart(p || null);
      setBreadcrumb([{ id: selectedPartId, name: p?.name || selectedPartId }]);
      fetchBom(selectedPartId);
    } else {
      setFlatBom([]); setRollup(null); setSelectedPart(null); setBreadcrumb([]);
    }
  }, [selectedPartId, parts]);

  // Drill into a child part in the tree
  const drillDown = useCallback((partId, partName) => {
    setBreadcrumb(prev => [...prev, { id: partId, name: partName }]);
    setSelectedPartId(partId);
  }, []);

  const handleBreadcrumbClick = useCallback((b) => {
    const idx = breadcrumb.findIndex(x => x.id === b.id);
    if (idx >= 0) {
      setBreadcrumb(prev => prev.slice(0, idx + 1));
      setSelectedPartId(b.id);
    }
  }, [breadcrumb]);

  useSocket('bom:updated', useCallback(({ parentId }) => {
    if (parentId === selectedPartId) fetchBom(selectedPartId);
  }, [selectedPartId, fetchBom]));

  useSocket('bom:entry:added', useCallback(({ parentId }) => {
    if (parentId === selectedPartId) fetchBom(selectedPartId);
  }, [selectedPartId, fetchBom]));

  useSocket('bom:entry:removed', useCallback(({ parentId }) => {
    if (parentId === selectedPartId) fetchBom(selectedPartId);
  }, [selectedPartId, fetchBom]));

  const handleRemove = useCallback(async (node) => {
    if (!confirm(`Remove ${node.partId} — ${node.name} from BOM?`)) return;
    await call(() => bomAPI.remove(selectedPartId, node.id), {
      successMsg: 'Component removed',
      onSuccess: () => fetchBom(selectedPartId),
    });
  }, [selectedPartId, call, fetchBom]);

  const handleInlineEdit = useCallback(async (node, field, value) => {
    const patch = { qty: node.qty, uom: node.uom, findNo: node.findNo, refDesignator: node.refDesignator, notes: node.notes };
    patch[field] = value;
    try {
      await bomAPI.update(selectedPartId, node.id, patch);
      fetchBom(selectedPartId);
    } catch (e) { addToast(e.response?.data?.error || 'Update failed', 'error'); }
  }, [selectedPartId, fetchBom, addToast]);

  const exportCsv = async () => {
    try {
      const r = await partsAPI.bomExport(selectedPartId, 'csv');
      const url = URL.createObjectURL(new Blob([r.data], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = `BOM-${selectedPartId}.csv`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    } catch { addToast('Export failed', 'error'); }
  };

  return (
    <div>
      {/* ── Header ── */}
      <div className="module-header">
        <div>
          <div className="module-title">Bill of Materials</div>
          <div className="module-subtitle">Multi-level BOM tree with traceability, costing and versioning</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot" />Live</span>
          {selectedPartId && (
            <>
              <button className="btn-secondary btn-sm" onClick={exportCsv}>⬇ Export CSV</button>
              <button className="btn-secondary btn-sm" onClick={() => setShowCompare(true)}>📸 Snapshots</button>
              {canEdit && <button className="btn-primary" onClick={() => setShowAddModal(true)}>+ Add Component</button>}
            </>
          )}
        </div>
      </div>

      {/* ── Part Selector ── */}
      <div className="card" style={{ marginBottom: 16, padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 600, flexShrink: 0 }}>Top-Level Assembly:</span>
          <div style={{ position: 'relative', flex: 1, minWidth: 240 }} ref={searchRef}>
            <input
              className="filter-input"
              value={selectedPart ? `${selectedPart.id} — ${selectedPart.name}` : partSearch}
              onChange={e => { setPartSearch(e.target.value); setSelectedPartId(''); setShowPartDropdown(true); }}
              onFocus={() => setShowPartDropdown(true)}
              placeholder="Search by part number or name…"
              style={{ width: '100%', padding: '7px 12px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13, background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
            />
            {showPartDropdown && partSearch && !selectedPartId && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, background: 'var(--bg-primary)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 16px rgba(0,0,0,.15)', maxHeight: 240, overflowY: 'auto', zIndex: 50 }}>
                {filteredParts.slice(0, 30).map(p => (
                  <button key={p.id} onClick={() => { setSelectedPartId(p.id); setShowPartDropdown(false); setPartSearch(''); }}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', padding: '8px 12px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-secondary)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'none'}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)', fontWeight: 600, width: 90, flexShrink: 0 }}>{p.id}</span>
                    <span style={{ fontSize: 13, flex: 1 }}>{p.name}</span>
                    <StatusBadge status={p.status} />
                  </button>
                ))}
                {filteredParts.length === 0 && <div style={{ padding: '10px 12px', color: 'var(--text-muted)', fontSize: 13 }}>No parts found</div>}
              </div>
            )}
          </div>

          {selectedPart && rollup && (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
              {[
                ['Components', flatBom.length],
                ['Total Cost', `$${rollup.totalCost?.toFixed(2) || '0.00'}`],
                ['Lead Time', `${rollup.maxLeadTime || 0}d`],
                ['Status', <StatusBadge key="s" status={selectedPart.status} />],
              ].map(([l, v]) => (
                <div key={l} style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.5px' }}>{l}</div>
                  <div style={{ fontFamily: typeof v === 'string' ? 'var(--font-mono)' : undefined, fontWeight: 700, fontSize: 14 }}>{v}</div>
                </div>
              ))}
              {rollup.missingCostCount > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '4px 10px', background: 'rgba(245,158,11,.12)', borderRadius: 6, fontSize: 12, color: '#d97706', fontWeight: 600 }}>
                  ⚠ {rollup.missingCostCount} missing costs
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── BOM Tree ── */}
      {!selectedPartId ? (
        <div className="empty-state">
          <div className="empty-state-icon">📋</div>
          <div className="empty-state-title">No assembly selected</div>
          <div className="empty-state-text">Search for a top-level assembly above to view its bill of materials</div>
        </div>
      ) : loading ? (
        <div className="page-loading"><div className="spinner" /></div>
      ) : (
        <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
          {/* Top-level row */}
          <div style={{ padding: '10px 14px', background: 'rgba(37,99,235,.06)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 700, color: 'var(--primary)' }}>{selectedPartId}</span>
            <span style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: 13 }}>{selectedPart?.name}</span>
            <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: 4 }}>TOP LEVEL</span>
            {selectedPart && <StatusBadge status={selectedPart.status} />}
          </div>

          <BomTree
            flatNodes={flatBom}
            parentId={selectedPartId}
            parentName={selectedPart?.name}
            optionGroups={optionGroups}
            onRemove={canEdit ? handleRemove : undefined}
            onInlineEdit={canEdit ? handleInlineEdit : undefined}
            canEdit={canEdit}
            breadcrumb={breadcrumb.length > 1 ? breadcrumb : []}
            onBreadcrumbClick={handleBreadcrumbClick}
          />
        </div>
      )}

      {/* Modals */}
      {showAddModal && (
        <AddBomItemModal
          parentId={selectedPartId}
          parts={parts}
          existingIds={new Set(flatBom.map(b => b.partId))}
          onClose={() => setShowAddModal(false)}
          onSaved={() => { setShowAddModal(false); fetchBom(selectedPartId); }}
        />
      )}

      {showCompare && (
        <BomCompare
          partId={selectedPartId}
          onClose={() => setShowCompare(false)}
        />
      )}
    </div>
  );
}

// ── Add BOM Item Modal ────────────────────────────────────────
function AddBomItemModal({ parentId, parts, existingIds, onClose, onSaved }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({ partId: '', qty: 1, uom: 'Each', findNo: '', refDesignator: '', notes: '', effectivityFrom: '', effectivityTo: '' });
  const [loading, setLoading] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = async () => {
    if (!form.partId || !parentId) { addToast('Part is required', 'error'); return; }
    setLoading(true);
    try {
      await bomAPI.add(parentId, form);
      addToast('Component added to BOM', 'success');
      onSaved(); onClose();
    } catch (e) { addToast(e.response?.data?.error || 'Failed to add component', 'error'); }
    setLoading(false);
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">Add Component to: {parentId}</span>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Component Part <span className="required">*</span></label>
              <select className="form-select" value={form.partId} onChange={e => set('partId', e.target.value)}>
                <option value="">Select part…</option>
                {parts.filter(p => p.id !== parentId && !existingIds.has(p.id)).map(p => (
                  <option key={p.id} value={p.id}>{p.id} — {p.name} ({p.status})</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Quantity</label>
              <input className="form-input" type="number" min={0.001} step={0.001} value={form.qty} onChange={e => set('qty', parseFloat(e.target.value)||1)} />
            </div>
            <div className="form-group">
              <label className="form-label">Unit of Measure</label>
              <select className="form-select" value={form.uom} onChange={e => set('uom', e.target.value)}>
                {BOM_UOM_OPTIONS.map(u => <option key={u}>{u}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Find Number</label>
              <input className="form-input" value={form.findNo} onChange={e => set('findNo', e.target.value)} placeholder="10, 20, 30…" />
            </div>
            <div className="form-group">
              <label className="form-label">Ref Designator</label>
              <input className="form-input" value={form.refDesignator} onChange={e => set('refDesignator', e.target.value)} placeholder="R1, C1, U3…" />
            </div>
            <div className="form-group">
              <label className="form-label">Effectivity From</label>
              <input className="form-input" type="date" value={form.effectivityFrom} onChange={e => set('effectivityFrom', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Effectivity To</label>
              <input className="form-input" type="date" value={form.effectivityTo} onChange={e => set('effectivityTo', e.target.value)} />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Notes</label>
              <input className="form-input" value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Optional notes for this BOM line…" />
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={loading || !form.partId}>
            {loading ? 'Adding…' : 'Add to BOM'}
          </button>
        </div>
      </div>
    </div>
  );
}
