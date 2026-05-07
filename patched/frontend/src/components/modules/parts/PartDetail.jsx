// ============================================================
// DSS PLM — PartDetail.jsx   (slide-in detail panel)
// ============================================================
import React, { useState, useEffect, useCallback } from 'react';
import { partsAPI, bomAPI, attachmentsAPI, ecrsAPI, crAPI, caAPI, cmIssueAPI, documentsAPI } from '../../../services/api';
import { useToast }   from '../../../context/ToastContext';
import { useAuth }    from '../../../context/AuthContext';
import { useSocket }  from '../../../hooks/useSocket';
import { useApiCall } from '../../../hooks/useModuleData';
import StatusBadge    from '../../shared/StatusBadge';
import LifecycleBar   from '../../shared/LifecycleBar';
import {
  PART_TYPE_FIELDS, PART_UOM_OPTIONS, WEIGHT_UNITS, LIFECYCLE_STATES,
  PART_LIFECYCLE_TRANSITIONS, ROLES_CAN_RELEASE, BOM_UOM_OPTIONS, RELATED_PART_TYPES,
} from '../../../config/fields.config';

const STATE_LABELS = {
  draft:       'Draft',
  in_work:     'In Work',
  in_approval: 'In Approval',
  approved:    'Approved',
  completed:   'Completed',
};

// Tabs — NO mBOM
const TABS = [
  { key: 'details',     label: 'Details'       },
  { key: 'bom',         label: 'BOM'           },
  { key: 'whereUsed',   label: 'Where Used'    },
  { key: 'related',     label: 'Related Parts' },
  { key: 'history',     label: 'History'       },
  { key: 'attachments', label: 'Attachments'   },
  { key: 'ecrs',        label: 'Linked CM'     },
];

export default function PartDetail({ partId, onClose, onEdit, onClone, parts = [] }) {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const { call }     = useApiCall();
  const [part, setPart]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab]     = useState('details');
  const [rollup, setRollup] = useState(null);

  const fetchPart = useCallback(async () => {
    if (!partId) return;
    setLoading(true);
    try {
      const { data } = await partsAPI.getById(partId);
      setPart(data);
    } catch { addToast('Failed to load part', 'error'); }
    setLoading(false);
  }, [partId]);

  useEffect(() => { fetchPart(); }, [fetchPart]);

  useEffect(() => {
    if (part && tab === 'bom') {
      partsAPI.bomRollup?.(part.id).then(r => setRollup(r.data)).catch(() => {});
    }
  }, [part, tab]);

  useSocket('part:updated', useCallback(p => { if (p.id === partId) setPart(p); }, [partId]));

  if (!partId) return null;

  return (
    <div
      className="part-detail-overlay"
      onClick={e => e.target === e.currentTarget && onClose?.()}
    >
      <div className="part-detail-panel">
        {loading ? (
          <div className="page-loading"><div className="spinner" /></div>
        ) : !part ? (
          <div className="empty-state"><div className="empty-state-title">Part not found</div></div>
        ) : (
          <>
            {/* ── Header ── */}
            <div className="part-detail-header">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  <span style={{
                    fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700,
                    color: 'var(--primary)', background: 'rgba(37,99,235,0.08)',
                    padding: '3px 10px', borderRadius: 4, border: '1px solid rgba(37,99,235,0.2)',
                  }}>
                    {part.id}
                  </span>
                  <StatusBadge status={part.status} label={STATE_LABELS[part.status] || part.status} />
                  <span style={{
                    fontSize: 11, color: 'var(--text-muted)',
                    background: 'var(--bg-secondary)', padding: '2px 8px',
                    borderRadius: 4, border: '1px solid var(--border)',
                  }}>
                    Rev {part.rev}
                  </span>
                  {part.derivedFromId && (
                    <span style={{ fontSize: 11, color: 'var(--text-muted)', background: 'var(--bg-secondary)', padding: '2px 8px', borderRadius: 4 }}>
                      Clone of {part.derivedFromId}
                    </span>
                  )}
                </div>

                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4, lineHeight: 1.3 }}>
                  {part.name}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 10 }}>
                  {part.partType || part.class}
                </div>

                {/* Lifecycle bar */}
                <LifecycleBar states={LIFECYCLE_STATES} current={part.status} />
              </div>

              <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'flex-start' }}>
                {user?.role !== 'Viewer' && (
                  <>
                    <button className="btn btn-sm btn-secondary" onClick={() => onEdit?.(part)}>✏ Edit</button>
                    <button className="btn btn-sm btn-secondary" onClick={() => onClone?.(part)}>⎘ Clone</button>
                  </>
                )}
                <button
                  onClick={onClose}
                  style={{
                    background: 'none', border: '1px solid var(--border)', borderRadius: 4,
                    cursor: 'pointer', color: 'var(--text-muted)', width: 30, height: 30,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 18, lineHeight: 1, flexShrink: 0,
                  }}
                >✕</button>
              </div>
            </div>

            {/* ── Status Transition Bar ── */}
            <StatusTransitionBar part={part} onRefresh={fetchPart} />

            {/* ── Tabs ── */}
            <div className="tabs" style={{ borderBottom: '1px solid var(--border)', padding: '0 24px', flexShrink: 0 }}>
              {TABS.map(t => (
                <button
                  key={t.key}
                  className={`tab${tab === t.key ? ' active' : ''}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* ── Tab Body ── */}
            <div className="part-detail-body">
              {tab === 'details'     && <DetailsTab part={part} onRefresh={fetchPart} />}
              {tab === 'bom'         && <BomTab part={part} rollup={rollup} parts={parts} onRefresh={fetchPart} />}
              {tab === 'whereUsed'   && <WhereUsedTab part={part} />}
              {tab === 'related'     && <RelatedPartsTab part={part} parts={parts} onRefresh={fetchPart} />}
              {tab === 'history'     && <HistoryTab part={part} />}
              {tab === 'attachments' && <AttachmentsTab partId={part.id} />}
              {tab === 'ecrs'        && <EcrsTab part={part} onRefresh={fetchPart} />}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Status Transition Bar (improved lifecycle UI) ─────────────
function StatusTransitionBar({ part, onRefresh }) {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const [pendingState, setPendingState] = useState(null);
  const [comment, setComment]           = useState('');
  const [esig, setEsig]                 = useState('');
  const [busy, setBusy]                 = useState(false);

  const FLOW = ['draft', 'in_work', 'in_approval', 'approved', 'completed'];

  const TRANSITIONS = {
    draft:       ['in_work'],
    in_work:     ['in_approval'],
    in_approval: ['approved', 'in_work'],
    approved:    ['completed', 'in_work'],
    completed:   [],
  };

  // Only Approver/Admin/Release Manager can approve/complete; all other non-Viewers can move forward
  const ROLES_FOR = {
    completed: ['Release Manager', 'Admin', 'System Administrator', 'Team Administrator'],
    approved:  ['Release Manager', 'Admin', 'System Administrator', 'Team Administrator', 'Approver'],
  };

  const canDo = (toState) => {
    if (user?.role === 'Viewer') return false;
    const required = ROLES_FOR[toState];
    if (!required) return true; // no restriction
    return required.includes(user?.role);
  };

  const allNext = TRANSITIONS[part.status] || [];
  const next = allNext.filter(s => canDo(s));
  const blocked = allNext.filter(s => !canDo(s)); // states that exist but user lacks permission

  const needsEsig = pendingState === 'completed' || pendingState === 'approved';

  const doTransition = async () => {
    if (!pendingState) return;
    if (needsEsig && !esig.trim()) { addToast('E-signature password is required', 'warning'); return; }
    setBusy(true);
    try {
      await partsAPI.transition(part.id, { to: pendingState, comment, esig_password: esig });
      addToast(`Status → ${STATE_LABELS[pendingState] || pendingState}`, 'success');
      setPendingState(null); setComment(''); setEsig('');
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.error || 'Transition failed', 'error');
    }
    setBusy(false);
  };

  const currentIdx = FLOW.indexOf(part.status);

  return (
    <div style={{ padding: '12px 24px', background: 'var(--bg-secondary)', borderBottom: '1px solid var(--border)', flexShrink: 0 }}>
      {/* Visual lifecycle stepper */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: next.length > 0 ? 10 : 0 }}>
        {FLOW.map((state, idx) => {
          const isCurrent = state === part.status;
          const isDone = idx < currentIdx;
          const isFuture = idx > currentIdx;
          return (
            <React.Fragment key={state}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 70 }}>
                <div style={{
                  width: 28, height: 28, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: 700, fontSize: 11,
                  background: isCurrent ? 'var(--primary)' : isDone ? '#22c55e' : 'var(--bg-primary)',
                  border: isCurrent ? '2px solid var(--primary)' : isDone ? '2px solid #22c55e' : '2px solid var(--border)',
                  color: (isCurrent || isDone) ? '#fff' : 'var(--text-muted)',
                  boxShadow: isCurrent ? '0 0 0 3px rgba(37,99,235,0.18)' : 'none',
                  transition: 'all 0.2s',
                }}>
                  {isDone ? '✓' : idx + 1}
                </div>
                <span style={{ fontSize: 10, fontWeight: isCurrent ? 700 : 400, color: isCurrent ? 'var(--primary)' : isDone ? '#22c55e' : 'var(--text-muted)', textAlign: 'center', whiteSpace: 'nowrap' }}>
                  {STATE_LABELS[state] || state}
                </span>
              </div>
              {idx < FLOW.length - 1 && (
                <div style={{ flex: 1, height: 2, background: idx < currentIdx ? '#22c55e' : 'var(--border)', margin: '0 2px', marginBottom: 18, minWidth: 16 }} />
              )}
            </React.Fragment>
          );
        })}
      </div>

      {/* Transition action area */}
      {next.length > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', paddingTop: 4 }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>MOVE TO →</span>
          {next.map(s => (
            <button key={s} className={`btn btn-sm${pendingState === s ? ' btn-primary' : ' btn-secondary'}`}
              style={{ fontWeight: 700 }} onClick={() => setPendingState(s === pendingState ? null : s)}>
              {STATE_LABELS[s] || s}
            </button>
          ))}
          {blocked.map(s => (
            <span key={s} title={`Requires Approver or Admin role`} style={{ fontSize: 11, padding: '3px 10px', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-muted)', background: 'var(--bg-secondary)', cursor: 'not-allowed' }}>
              🔒 {STATE_LABELS[s] || s}
            </span>
          ))}
          {pendingState && (
            <>
              <input className="form-input" style={{ flex: 1, minWidth: 140, fontSize: 12, padding: '4px 8px' }}
                placeholder="Comment (optional)" value={comment} onChange={e => setComment(e.target.value)} />
              {needsEsig && (
                <input className="form-input" type="password" style={{ width: 160, fontSize: 12, padding: '4px 8px' }}
                  placeholder="E-signature password *" value={esig} onChange={e => setEsig(e.target.value)} />
              )}
              <button className="btn btn-sm btn-primary" disabled={busy || (needsEsig && !esig.trim())} onClick={doTransition}>
                {busy ? '…' : '✓ Confirm'}
              </button>
              <button className="btn btn-sm btn-secondary" onClick={() => { setPendingState(null); setComment(''); setEsig(''); }}>✕</button>
            </>
          )}
        </div>
      )}
      {next.length === 0 && part.status !== 'completed' && (
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>No transitions available for your role.</div>
      )}
    </div>
  );
}

// ── Details Tab — editable, shows type-specific fields ────────
function DetailsTab({ part, onRefresh }) {
  const { addToast }  = useToast();
  const { user }      = useAuth();
  const canEdit       = user?.role !== 'Viewer';
  const [editing, setEditing] = useState(false);
  const [form, setForm]       = useState(null);
  const [saving, setSaving]   = useState(false);

  // Fields shown for this part type
  const partType     = part.partType || part.class || '';
  const typeFields   = PART_TYPE_FIELDS?.[partType] || [];

  const startEdit = () => {
    setForm({
      name:                part.name              || '',
      uom:                 part.uom               || 'Each',
      weight:              part.weight            || '',
      weight_unit:         part.weightUnit        || 'g',
      cost:                part.cost != null ? String(part.cost) : '',
      target_cost:         part.targetCost != null ? String(part.targetCost) : '',
      target_release_date: part.targetReleaseDate ? part.targetReleaseDate.split('T')[0] : '',
      spare_part:          part.sparePart || false,
      description:         part.description       || '',
      material:            part.material          || '',
      finish:              part.finish            || '',
      supplier:            part.supplier          || '',
      drawing_number:      part.drawingNumber     || '',
      change_reason:       '',
    });
    setEditing(true);
  };

  const cancelEdit = () => { setEditing(false); setForm(null); };

  const saveEdit = async () => {
    setSaving(true);
    try {
      await partsAPI.update(part.id, {
        name:                form.name,
        uom:                 form.uom,
        weight:              form.weight,
        weight_unit:         form.weight_unit,
        cost:                parseFloat(form.cost)        || 0,
        target_cost:         form.target_cost !== '' ? parseFloat(form.target_cost) : null,
        target_release_date: form.target_release_date || null,
        spare_part:          form.spare_part,
        description:         form.description,
        material:            form.material,
        finish:              form.finish,
        supplier:            form.supplier,
        drawing_number:      form.drawing_number,
        change_reason:       form.change_reason,
      });
      addToast('Part updated', 'success');
      setEditing(false); setForm(null);
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.error || 'Update failed', 'error');
    }
    setSaving(false);
  };

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const weightDisplay = part.weight ? `${part.weight} ${part.weightUnit || 'g'}` : '—';

  if (editing && form) {
    return (
      <div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 12 }}>
          <button className="btn btn-sm btn-secondary" onClick={cancelEdit}>Cancel</button>
          <button className="btn btn-sm btn-primary" disabled={saving} onClick={saveEdit}>
            {saving ? 'Saving…' : '✓ Save Changes'}
          </button>
        </div>

        {/* Core fields */}
        <FieldRow label="Part Number"><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--primary)' }}>{part.id}</span></FieldRow>
        <FieldRow label="Name *">
          <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} />
        </FieldRow>
        <FieldRow label="Part Type"><span>{partType}</span></FieldRow>
        <FieldRow label="Revision"><span>{part.rev}</span></FieldRow>
        <FieldRow label="Status"><StatusBadge status={part.status} label={STATE_LABELS[part.status] || part.status} /></FieldRow>
        <FieldRow label="Unit of Measure">
          <select className="form-select" style={{ width: 180 }} value={form.uom} onChange={e => set('uom', e.target.value)}>
            {PART_UOM_OPTIONS.map(u => <option key={u}>{u}</option>)}
          </select>
        </FieldRow>
        <FieldRow label="Estimated Weight">
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-input" type="number" min="0" step="any" value={form.weight} onChange={e => set('weight', e.target.value)} style={{ width: 100 }} />
            <select className="form-select" value={form.weight_unit} onChange={e => set('weight_unit', e.target.value)} style={{ width: 70 }}>
              {(WEIGHT_UNITS||['g','kg','lb','oz']).map(u => <option key={u}>{u}</option>)}
            </select>
          </div>
        </FieldRow>
        <FieldRow label="Estimated Cost ($)">
          <input className="form-input" type="number" step="0.01" value={form.cost} onChange={e => set('cost', e.target.value)} style={{ width: 140 }} />
        </FieldRow>
        <FieldRow label="Target Cost ($)">
          <input className="form-input" type="number" step="0.01" value={form.target_cost} onChange={e => set('target_cost', e.target.value)} style={{ width: 140 }} />
        </FieldRow>
        <FieldRow label="Target Release Date">
          <input className="form-input" type="date" value={form.target_release_date} onChange={e => set('target_release_date', e.target.value)} style={{ width: 180 }} />
        </FieldRow>
        <FieldRow label="Spare Part">
          <select className="form-select" style={{ width: 100 }} value={form.spare_part ? 'Yes' : 'No'} onChange={e => set('spare_part', e.target.value === 'Yes')}>
            <option>No</option><option>Yes</option>
          </select>
        </FieldRow>
        <FieldRow label="Description">
          <textarea className="form-textarea" rows={2} style={{ width: '100%' }} value={form.description} onChange={e => set('description', e.target.value)} />
        </FieldRow>

        {/* Type-specific fields */}
        {typeFields.includes('material') && (
          <FieldRow label="Material">
            <input className="form-input" value={form.material} onChange={e => set('material', e.target.value)} />
          </FieldRow>
        )}
        {typeFields.includes('finish') && (
          <FieldRow label="Finish">
            <input className="form-input" value={form.finish} onChange={e => set('finish', e.target.value)} />
          </FieldRow>
        )}
        {typeFields.includes('supplier') && (
          <FieldRow label="Supplier">
            <input className="form-input" value={form.supplier} onChange={e => set('supplier', e.target.value)} />
          </FieldRow>
        )}
        {typeFields.includes('drawing_number') && (
          <FieldRow label="Drawing No.">
            <input className="form-input" value={form.drawing_number} onChange={e => set('drawing_number', e.target.value)} />
          </FieldRow>
        )}

        {/* Reason for change */}
        <div style={{ marginTop: 12, background: '#fffbeb', border: '1px solid #fbbf24', borderRadius: 6, padding: '10px 14px' }}>
          <label className="form-label">Reason for Change</label>
          <input className="form-input" value={form.change_reason} onChange={e => set('change_reason', e.target.value)} placeholder="Brief description of what changed…" />
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button className="btn btn-sm btn-secondary" onClick={cancelEdit}>Cancel</button>
          <button className="btn btn-sm btn-primary" disabled={saving} onClick={saveEdit}>
            {saving ? 'Saving…' : '✓ Save Changes'}
          </button>
        </div>
      </div>
    );
  }

  // Read-only view
  return (
    <div>
      {canEdit && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
          <button className="btn btn-sm btn-secondary" onClick={startEdit}>✏ Edit Details</button>
        </div>
      )}

      <FieldRow label="Part Number"><span style={{ fontFamily: 'var(--font-mono)', color: 'var(--primary)', fontWeight: 700 }}>{part.id}</span></FieldRow>
      <FieldRow label="Name"><strong>{part.name}</strong></FieldRow>
      <FieldRow label="Part Type"><span>{partType}</span></FieldRow>
      <FieldRow label="Revision"><span>{part.rev}</span></FieldRow>
      <FieldRow label="Status"><StatusBadge status={part.status} label={STATE_LABELS[part.status] || part.status} /></FieldRow>
      <FieldRow label="Unit of Measure"><span>{part.uom || 'Each'}</span></FieldRow>
      <FieldRow label="Estimated Weight"><span>{weightDisplay}</span></FieldRow>
      <FieldRow label="Estimated Cost"><span>${(parseFloat(part.cost)||0).toFixed(2)}</span></FieldRow>
      <FieldRow label="Target Cost"><span>{part.targetCost != null ? `$${parseFloat(part.targetCost).toFixed(2)}` : '—'}</span></FieldRow>
      <FieldRow label="Target Release Date"><span>{part.targetReleaseDate ? new Date(part.targetReleaseDate).toLocaleDateString() : '—'}</span></FieldRow>
      <FieldRow label="Spare Part"><span>{part.sparePart ? 'Yes' : 'No'}</span></FieldRow>
      <FieldRow label="Description"><span>{part.description || '—'}</span></FieldRow>

      {/* Type-specific fields */}
      {typeFields.includes('material') && <FieldRow label="Material"><span>{part.material || '—'}</span></FieldRow>}
      {typeFields.includes('finish')   && <FieldRow label="Finish"><span>{part.finish || '—'}</span></FieldRow>}
      {typeFields.includes('supplier') && <FieldRow label="Supplier"><span>{part.supplier || '—'}</span></FieldRow>}
      {typeFields.includes('drawing_number') && <FieldRow label="Drawing No."><span>{part.drawingNumber || '—'}</span></FieldRow>}

      <FieldRow label="Created"><span>{part.createdAt ? new Date(part.createdAt).toLocaleString() : '—'}</span></FieldRow>
      <FieldRow label="Last Updated"><span>{part.updatedAt ? new Date(part.updatedAt).toLocaleString() : '—'}</span></FieldRow>

      {/* Custom fields */}
      {(() => {
        const cf = part.customFields || {};
        const entries = typeof cf === 'string' ? Object.entries(JSON.parse(cf)||{}) : Object.entries(cf);
        return entries.length > 0 ? (
          <>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', margin: '12px 0 4px', textTransform: 'uppercase', letterSpacing: '.6px' }}>Custom Fields</div>
            {entries.map(([k, v]) => <FieldRow key={k} label={k}><span>{String(v)}</span></FieldRow>)}
          </>
        ) : null;
      })()}
    </div>
  );
}

function FieldRow({ label, children }) {
  return (
    <div className="form-row">
      <div className="form-row-label">{label}</div>
      <div className="form-row-value">{children}</div>
    </div>
  );
}

// ── BOM Tab ───────────────────────────────────────────────────
function BomTab({ part, rollup, parts, onRefresh }) {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const [editCell, setEditCell] = useState(null);
  const [editVal, setEditVal]   = useState('');
  const [showAdd, setShowAdd]   = useState(false);
  const bom = part.bom || [];
  const canEdit = user?.role !== 'Viewer';

  const saveCell = async (entry) => {
    const patch = { qty: entry.qty, uom: entry.uom, findNo: entry.findNo, refDesignator: entry.refDesignator, notes: entry.notes };
    patch[editCell.field] = editVal;
    try { await bomAPI.update(part.id, entry.id, patch); setEditCell(null); onRefresh(); }
    catch { addToast('Update failed', 'error'); }
  };

  const removeEntry = async (entryId) => {
    if (!confirm('Remove this component from BOM?')) return;
    try { await bomAPI.remove(part.id, entryId); onRefresh(); }
    catch { addToast('Remove failed', 'error'); }
  };

  const exportCsv = async () => {
    try {
      const r = await partsAPI.bomExport(part.id, 'csv');
      const url = URL.createObjectURL(new Blob([r.data], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = `BOM-${part.id}.csv`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    } catch { addToast('Export failed', 'error'); }
  };

  const groups = {};
  bom.forEach(e => { const g = e.optionGroupName || '__none__'; if (!groups[g]) groups[g] = []; groups[g].push(e); });

  return (
    <div>
      {rollup && (
        <div style={{ display: 'flex', gap: 20, marginBottom: 14, padding: '10px 14px', background: 'var(--bg-secondary)', borderRadius: 8, flexWrap: 'wrap' }}>
          {[
            ['Total Cost', `$${rollup.totalCost?.toFixed(2) || '0.00'}`],
            ['Total Lines', rollup.totalLines || 0],
          ].map(([l, v]) => (
            <div key={l} style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>{l}</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: 14 }}>{v}</div>
            </div>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        {canEdit && <button className="btn btn-sm btn-primary" onClick={() => setShowAdd(true)}>+ Add Component</button>}
        <button className="btn btn-sm btn-secondary" onClick={exportCsv}>⬇ Export CSV</button>
      </div>

      {bom.length === 0 ? (
        <div className="empty-state" style={{ padding: '24px 0' }}>
          <div className="empty-state-icon">📋</div>
          <div className="empty-state-title">No BOM entries</div>
          {canEdit && <button className="btn btn-primary" style={{ marginTop: 8 }} onClick={() => setShowAdd(true)}>+ Add Component</button>}
        </div>
      ) : (
        Object.entries(groups).map(([groupName, entries]) => (
          <div key={groupName} style={{ marginBottom: 16 }}>
            {groupName !== '__none__' && (
              <div style={{ padding: '4px 8px', background: 'rgba(245,158,11,.12)', borderLeft: '3px solid #f59e0b', fontSize: 12, fontWeight: 700, color: '#d97706', marginBottom: 4, borderRadius: '0 4px 4px 0' }}>
                Option Group: {groupName}
              </div>
            )}
            <table className="part-detail-inline-table">
              <thead><tr><th>Part No.</th><th>Name</th><th>Rev</th><th>Qty</th><th>UOM</th><th>Find No.</th><th>Ref Desig.</th><th>Notes</th>{canEdit && <th></th>}</tr></thead>
              <tbody>
                {entries.map(e => (
                  <tr key={e.id}>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)' }}>{e.childId || e.partId}</td>
                    <td style={{ fontSize: 12, fontWeight: 500 }}>{e.childName || e.name}</td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{e.childRev || e.rev}</td>
                    {['qty','uom','findNo','refDesignator','notes'].map(field => (
                      <td key={field} onClick={() => canEdit && (setEditCell({ entryId: e.id, field }), setEditVal(String(e[field]||'')))} style={{ cursor: canEdit ? 'text' : 'default', fontSize: 12 }}>
                        {editCell?.entryId === e.id && editCell?.field === field ? (
                          field === 'uom' ? (
                            <select className="part-detail-cell-input" autoFocus value={editVal} onChange={ev => setEditVal(ev.target.value)} onBlur={() => saveCell(e)}>
                              {BOM_UOM_OPTIONS.map(u => <option key={u}>{u}</option>)}
                            </select>
                          ) : (
                            <input className="part-detail-cell-input" autoFocus type={['qty'].includes(field) ? 'number' : 'text'} value={editVal} onChange={ev => setEditVal(ev.target.value)} onBlur={() => saveCell(e)} onKeyDown={ev => ev.key === 'Enter' && saveCell(e)} />
                          )
                        ) : (
                          String(e[field] || '—')
                        )}
                      </td>
                    ))}
                    {canEdit && (
                      <td>
                        <button className="btn-icon" style={{ color: 'var(--danger)' }} title="Remove" onClick={() => removeEntry(e.id)}>✕</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))
      )}

      {showAdd && <AddBomModal part={part} parts={parts} onClose={() => setShowAdd(false)} onSaved={onRefresh} />}
    </div>
  );
}

function AddBomModal({ part, parts, onClose, onSaved }) {
  const { addToast } = useToast();
  const todayStr = new Date().toISOString().split('T')[0];
  const [form, setForm] = useState({ partId: '', qty: 1, uom: 'Each', findNo: '', refDesignator: '', notes: '', effectivityFrom: todayStr, effectivityTo: '' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.partId) { addToast('Select a component', 'warning'); return; }
    if (!form.qty || form.qty <= 0) { addToast('Quantity must be > 0', 'warning'); return; }
    setBusy(true);
    try {
      await bomAPI.add(part.id, { ...form, childId: form.partId });
      addToast('Component added to BOM', 'success');
      onSaved(); onClose();
    }
    catch (err) { addToast(err.response?.data?.error || 'Failed to add component', 'error'); }
    setBusy(false);
  };

  const options = (parts || []).filter(p => p.id !== part.id);

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">Add Component to BOM · {part.id}</span>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>
        <div className="modal-body">
          <div style={{ background: 'var(--bg-secondary)', borderRadius: 6, padding: '10px 14px', marginBottom: 14, fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6 }}>
            <strong style={{ color: 'var(--text-primary)' }}>What is a BOM?</strong> — Bill of Materials: a structured list of all components, sub-assemblies, and raw materials needed to manufacture or assemble <strong>{part.name}</strong>. Each entry defines the child part, required quantity, unit, and optional effectivity date range.
          </div>
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Component Part <span style={{color:'var(--danger)'}}>*</span></label>
              <select className="form-select" value={form.partId} onChange={e => set('partId', e.target.value)} autoFocus>
                <option value="">— select child part —</option>
                {options.map(p => <option key={p.id} value={p.id}>{p.id} — {p.name} ({p.partType || p.class || ''})</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Quantity <span style={{color:'var(--danger)'}}>*</span></label>
              <input className="form-input" type="number" min="0.001" step="any" value={form.qty} onChange={e => set('qty', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">UOM</label>
              <select className="form-select" value={form.uom} onChange={e => set('uom', e.target.value)}>
                {(BOM_UOM_OPTIONS || ['Each','Meter','Kilogram','Liter','Set']).map(u => <option key={u}>{u}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Find Number</label>
              <input className="form-input" value={form.findNo} onChange={e => set('findNo', e.target.value)} placeholder="e.g. 10" />
            </div>
            <div className="form-group">
              <label className="form-label">Ref. Designator</label>
              <input className="form-input" value={form.refDesignator} onChange={e => set('refDesignator', e.target.value)} placeholder="e.g. R1, C2" />
            </div>
            <div className="form-group">
              <label className="form-label">Effectivity From</label>
              <input className="form-input" type="date" value={form.effectivityFrom} onChange={e => set('effectivityFrom', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Effectivity To</label>
              <input className="form-input" type="date" value={form.effectivityTo} min={form.effectivityFrom} onChange={e => set('effectivityTo', e.target.value)} />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Notes</label>
              <input className="form-input" value={form.notes} onChange={e => set('notes', e.target.value)} placeholder="Optional notes…" />
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy || !form.partId || !form.qty} onClick={save}>{busy ? 'Adding…' : '+ Add Component'}</button>
        </div>
      </div>
    </div>
  );
}

// ── Where Used Tab ───────────────────────────────────────────
function WhereUsedTab({ part }) {
  const used = part.whereUsed || [];
  return (
    <div>
      {used.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>This part is not used in any assembly.</div>
      ) : (
        <table className="part-detail-inline-table">
          <thead><tr><th>Parent Part No.</th><th>Name</th><th>Rev</th><th>Status</th><th>Qty</th></tr></thead>
          <tbody>
            {used.map((u, i) => (
              <tr key={i}>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)' }}>{u.parentId}</td>
                <td style={{ fontSize: 12 }}>{u.parentName}</td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>{u.rev}</td>
                <td><StatusBadge status={u.status} label={STATE_LABELS[u.status] || u.status} /></td>
                <td style={{ fontSize: 12 }}>{u.qty}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Related Parts Tab ────────────────────────────────────────
function RelatedPartsTab({ part, parts, onRefresh }) {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const [activeSection, setActiveSection] = useState('alternate');
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm]       = useState({ related_part_id: '', type: 'alternate', effectivity_date: '', approval_status: 'pending' });
  const [busy, setBusy]       = useState(false);
  const related = part.related || [];
  const canEdit = user?.role !== 'Viewer';

  const SECTIONS = [
    { key: 'alternate',  label: 'Alternate Parts',  icon: '⇄' },
    { key: 'substitute', label: 'Substitute Parts', icon: '↔' },
    { key: 'spare',      label: 'Spare Parts',      icon: '⚙' },
    { key: 'equivalent', label: 'Equivalents',      icon: '≡' },
  ];

  const filtered = related.filter(r => r.type === activeSection);

  const save = async () => {
    if (!form.related_part_id) { addToast('Select a part', 'warning'); return; }
    setBusy(true);
    try { await partsAPI.addRelated(part.id, { ...form, type: activeSection }); onRefresh(); setShowAdd(false); }
    catch (err) { addToast(err.response?.data?.error || 'Failed', 'error'); }
    setBusy(false);
  };

  const remove = async (relId) => {
    try { await partsAPI.removeRelated(part.id, relId); onRefresh(); }
    catch { addToast('Remove failed', 'error'); }
  };

  return (
    <div>
      {/* Section tabs */}
      <div style={{ display: 'flex', gap: 0, borderBottom: '1px solid var(--border)', marginBottom: 14 }}>
        {SECTIONS.map(s => {
          const count = related.filter(r => r.type === s.key).length;
          return (
            <button
              key={s.key}
              onClick={() => { setActiveSection(s.key); setShowAdd(false); }}
              style={{
                padding: '7px 16px', fontSize: 12, fontWeight: activeSection === s.key ? 700 : 400,
                background: 'none', border: 'none', borderBottom: activeSection === s.key ? '2px solid var(--primary)' : '2px solid transparent',
                color: activeSection === s.key ? 'var(--primary)' : 'var(--text-muted)',
                cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 5,
              }}
            >
              <span>{s.icon}</span>
              <span>{s.label}</span>
              {count > 0 && (
                <span style={{ fontSize: 10, fontWeight: 700, background: activeSection === s.key ? 'var(--primary)' : 'var(--bg-secondary)', color: activeSection === s.key ? '#fff' : 'var(--text-muted)', borderRadius: 99, padding: '1px 6px', minWidth: 18, textAlign: 'center' }}>{count}</span>
              )}
            </button>
          );
        })}
      </div>

      {/* Add button */}
      {canEdit && !showAdd && (
        <button className="btn btn-sm btn-primary" style={{ marginBottom: 12 }} onClick={() => { setForm(f => ({ ...f, related_part_id: '', type: activeSection })); setShowAdd(true); }}>
          + Add {SECTIONS.find(s => s.key === activeSection)?.label.replace(' Parts','').replace('s','')} Part
        </button>
      )}

      {/* Add inline form */}
      {showAdd && (
        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: 8, padding: '14px', marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10, color: 'var(--text-primary)' }}>
            Add {SECTIONS.find(s => s.key === activeSection)?.label}
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 220px' }}>
              <label className="form-label">Part *</label>
              <select className="form-select" value={form.related_part_id} onChange={e => setForm(f => ({ ...f, related_part_id: e.target.value }))}>
                <option value="">— select —</option>
                {(parts||[]).filter(p => p.id !== part.id).map(p => <option key={p.id} value={p.id}>{p.id} — {p.name}</option>)}
              </select>
            </div>
            <div style={{ flex: '0 0 150px' }}>
              <label className="form-label">Effectivity Date</label>
              <input className="form-input" type="date" value={form.effectivity_date} min={new Date().toISOString().split('T')[0]} onChange={e => setForm(f => ({ ...f, effectivity_date: e.target.value }))} />
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-sm btn-primary" disabled={busy || !form.related_part_id} onClick={save}>{busy ? '…' : 'Add'}</button>
              <button className="btn btn-sm btn-secondary" onClick={() => setShowAdd(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Table */}
      {filtered.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>
          No {SECTIONS.find(s => s.key === activeSection)?.label.toLowerCase()} found.
        </div>
      ) : (
        <table className="part-detail-inline-table">
          <thead>
            <tr>
              <th>Part No.</th>
              <th>Name</th>
              <th>Type</th>
              <th>Approval</th>
              <th>Effectivity</th>
              {canEdit && <th></th>}
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => (
              <tr key={i}>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)' }}>{r.relatedPartId}</td>
                <td style={{ fontSize: 12 }}>{r.name}</td>
                <td><StatusBadge status={r.type} label={r.type} /></td>
                <td><StatusBadge status={r.approvalStatus} label={r.approvalStatus} /></td>
                <td style={{ fontSize: 11 }}>{r.effectivityDate ? new Date(r.effectivityDate).toLocaleDateString() : '—'}</td>
                {canEdit && <td><button className="btn-icon" style={{ color: 'var(--danger)' }} title="Remove" onClick={() => remove(r.id)}>✕</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── History Tab ──────────────────────────────────────────────
function HistoryTab({ part }) {
  const { addToast } = useToast();
  const [snapshot, setSnapshot] = useState(null);
  const revs = part.revisionHistory || [];

  const loadSnapshot = async (revId) => {
    try { const { data } = await partsAPI.getRevision(part.id, revId); setSnapshot(data); }
    catch { addToast('Could not load snapshot', 'error'); }
  };

  return (
    <div>
      {revs.length === 0 ? (
        <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No revision history yet.</div>
      ) : (
        <div className="timeline">
          {revs.map((r, i) => (
            <div key={i} className="timeline-item">
              <div className="timeline-dot" />
              <div className="timeline-time">
                {new Date(r.changedAt).toLocaleString()}
                <span style={{ marginLeft: 8, color: 'var(--primary)', fontWeight: 600 }}>{r.changedBy}</span>
              </div>
              <div className="timeline-title">
                Rev <strong>{r.rev}</strong>
                <button className="btn btn-sm btn-secondary" style={{ marginLeft: 10, padding: '1px 8px', fontSize: 11 }} onClick={() => loadSnapshot(r.id)}>
                  View Snapshot
                </button>
              </div>
              {r.changeReason && <div className="timeline-desc">{r.changeReason}</div>}
            </div>
          ))}
        </div>
      )}
      {snapshot && (
        <div className="modal-overlay" onClick={() => setSnapshot(null)}>
          <div className="modal" onClick={e => e.stopPropagation()} style={{ maxHeight: '80vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <span className="modal-title">Snapshot Rev {snapshot.rev}</span>
              <button className="modal-close" onClick={() => setSnapshot(null)}>&#215;</button>
            </div>
            <div className="modal-body">
              {snapshot.snapshot && Object.entries(
                typeof snapshot.snapshot === 'string' ? JSON.parse(snapshot.snapshot) : snapshot.snapshot
              ).map(([k, v]) => (
                <div key={k} className="form-row">
                  <div className="form-row-label" style={{ textTransform: 'none', fontFamily: 'var(--font-mono)', fontSize: 11 }}>{k}</div>
                  <div className="form-row-value">{String(v ?? '—')}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Audit Tab ────────────────────────────────────────────────
function AuditTab({ partId }) {
  const [logs, setLogs]     = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    import('../../../services/api').then(({ auditAPI }) => {
      auditAPI.list({ module: 'Parts', object_ref: partId })
        .then(r => setLogs(r.data?.items || r.data || []))
        .catch(() => {})
        .finally(() => setLoading(false));
    });
  }, [partId]);

  const exportCsv = () => {
    const header = 'Timestamp,User,Action,Detail\n';
    const rows   = logs.map(l =>
      `"${new Date(l.createdAt || l.created_at).toLocaleString()}","${l.userName || l.user_name || ''}","${l.action || ''}","${(l.detail || '').replace(/"/g, '""')}"`
    ).join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `audit-${partId}.csv`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  };

  if (loading) return <div className="page-loading"><div className="spinner" /></div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <button className="btn btn-sm btn-secondary" onClick={exportCsv}>⬇ Export CSV</button>
      </div>
      {logs.length === 0 ? <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No audit entries.</div> : (
        <table className="part-detail-inline-table">
          <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Detail</th></tr></thead>
          <tbody>
            {logs.map((l, i) => (
              <tr key={i}>
                <td style={{ whiteSpace: 'nowrap', fontSize: 11 }}>{new Date(l.createdAt || l.created_at).toLocaleString()}</td>
                <td style={{ fontSize: 12, fontWeight: 600 }}>{l.userName || l.user_name}</td>
                <td><StatusBadge status={l.action?.toLowerCase()} label={l.action} /></td>
                <td style={{ fontSize: 12 }}>{l.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Attachments Tab ──────────────────────────────────────────
function AttachmentsTab({ partId }) {
  const { addToast } = useToast();
  const { user }     = useAuth();
  const [atts, setAtts]           = useState([]);
  const [uploading, setUploading]  = useState(false);
  const [showExisting, setShowExisting] = useState(false);
  const [documents, setDocuments]  = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [searchDoc, setSearchDoc]  = useState('');
  const [linking, setLinking]      = useState(false);
  const fileRef = React.useRef();

  const load = useCallback(async () => {
    try { const { data } = await attachmentsAPI.list('part', partId); setAtts(data || []); }
    catch {}
  }, [partId]);
  useEffect(() => { load(); }, [load]);

  const upload = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploading(true);
    const fd = new FormData(); fd.append('file', file);
    try { await attachmentsAPI.upload('part', partId, fd); addToast('Uploaded', 'success'); load(); }
    catch { addToast('Upload failed', 'error'); }
    setUploading(false);
    e.target.value = '';
  };

  const openExisting = async () => {
    setShowExisting(true);
    setDocsLoading(true);
    try {
      const { data } = await documentsAPI.list({ limit: 200 });
      setDocuments(data?.docs || data?.items || data || []);
    } catch { addToast('Could not load documents', 'error'); }
    setDocsLoading(false);
  };

  const linkDoc = async (doc) => {
    setLinking(true);
    try {
      // Store as a metadata attachment (url-type link to the document)
      const fd = new FormData();
      fd.append('link_type', 'document');
      fd.append('linked_doc_id', doc.id);
      fd.append('linked_doc_title', doc.title || doc.name || doc.id);
      fd.append('original_filename', `[DOC] ${doc.title || doc.name || doc.id}`);
      await attachmentsAPI.upload('part', partId, fd);
      addToast('Document linked', 'success');
      load();
      setShowExisting(false);
    } catch { addToast('Link failed', 'error'); }
    setLinking(false);
  };

  const remove = async (attId) => {
    try { await attachmentsAPI.delete('part', partId, attId); addToast('Removed', 'success'); load(); }
    catch { addToast('Remove failed', 'error'); }
  };

  const filteredDocs = documents.filter(d => {
    const q = searchDoc.toLowerCase();
    return !q || (d.title||d.name||d.id||'').toLowerCase().includes(q) || (d.id||'').toLowerCase().includes(q);
  });

  return (
    <div>
      {user?.role !== 'Viewer' && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          <input ref={fileRef} type="file" style={{ display: 'none' }} onChange={upload} />
          <button className="btn btn-sm btn-primary" disabled={uploading} onClick={() => fileRef.current.click()}>
            {uploading ? 'Uploading…' : '⬆ Upload File'}
          </button>
          <button className="btn btn-sm btn-secondary" onClick={openExisting}>
            🔗 Add Existing Document
          </button>
        </div>
      )}

      {/* Add Existing Document picker */}
      {showExisting && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-secondary)', padding: 14, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>Select Existing Document</span>
            <button className="btn-icon" onClick={() => setShowExisting(false)}>✕</button>
          </div>
          <input className="form-input" style={{ marginBottom: 8 }} placeholder="Search documents…" value={searchDoc} onChange={e => setSearchDoc(e.target.value)} />
          {docsLoading ? <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>Loading…</div> : (
            <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-primary)' }}>
              {filteredDocs.length === 0 ? (
                <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12 }}>No documents found.</div>
              ) : filteredDocs.map((doc, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderBottom: '1px solid var(--border)', gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.title || doc.name || doc.id}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{doc.id} · {doc.status || '—'}</div>
                  </div>
                  <button className="btn btn-sm btn-primary" disabled={linking} onClick={() => linkDoc(doc)}>Link</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {atts.length === 0 ? <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No attachments.</div> : (
        <table className="part-detail-inline-table">
          <thead><tr><th>File / Document</th><th>Size</th><th>Uploaded By</th><th>Date</th><th></th></tr></thead>
          <tbody>
            {atts.map((a, i) => (
              <tr key={i}>
                <td style={{ fontSize: 12, fontWeight: 600 }}>
                  {(a.originalFilename || a.filename || a.name || '').startsWith('[DOC]')
                    ? <span>🔗 {(a.originalFilename || a.filename || a.name).replace('[DOC] ', '')}</span>
                    : (a.originalFilename || a.filename || a.name)}
                </td>
                <td style={{ fontSize: 11 }}>{a.fileSize || a.size || '—'}</td>
                <td style={{ fontSize: 12 }}>{a.uploadedBy || a.createdBy || '—'}</td>
                <td style={{ fontSize: 11 }}>{a.createdAt || a.uploadedAt ? new Date(a.createdAt || a.uploadedAt).toLocaleDateString() : '—'}</td>
                <td style={{ display: 'flex', gap: 4 }}>
                  {!(a.originalFilename||'').startsWith('[DOC]') && (
                    <a href={`/api/attachments/part/${partId}/${a.id}/download`} className="btn btn-sm btn-secondary" target="_blank" rel="noreferrer">⬇</a>
                  )}
                  {user?.role !== 'Viewer' && (
                    <button className="btn btn-sm" style={{ color: 'var(--danger)', background: 'none', border: '1px solid var(--danger)' }} onClick={() => remove(a.id)}>✕</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ── Linked ECRs / CM Tab ─────────────────────────────────────
// WHAT IS THIS TAB?
// -----------------
// In PLM systems, a part goes through engineering changes throughout its lifecycle.
// This tab lets you link Change Management (CM) records to a part so you can track
// WHY the part changed, WHO approved it, and WHAT else was affected.
//
// TYPES you can link:
//   ECR (Engineering Change Request) — A formal request to change this part's design,
//     material, supplier, drawing, etc. ECRs have Types like "Design Change",
//     "Supplier Change", "Process Change", "Documentation Change", "Other".
//     Example: "Switch from aluminium to carbon fibre — need new drawings and tests."
//
//   CR  (Change Request) — A broader change record from the Change Management module
//     that may affect multiple parts, documents, or processes at once.
//     Example: A single CR for a full platform redesign affecting 50 parts.
//
//   CA  (Change Action) — A specific task/action within a CR.
//     Example: "Update drawing PN-00004-A" or "Re-test for vibration spec."
//
//   CM Issue — A quality or manufacturing issue raised against this part.
//     Example: "Supplier delivered wrong material — part fails spec."
//
// HOW TO USE:
//   1. Click "+ Raise ECR" to open a new Engineering Change Request directly on this part.
//   2. Click "+ Link Existing" to pick any existing CR, CA, or CM Issue from
//      the Change Management module and attach it to this part.
//   3. All linked items appear in the table so engineers have full traceability.

function EcrsTab({ part, onRefresh }) {
  const { addToast } = useToast();
  const { user }     = useAuth();

  // ── sub-tab: ecr | cr | ca | issue
  const [subTab, setSubTab]   = useState('ecr');
  const [showRaise, setShowRaise] = useState(false);
  const [showLink, setShowLink]   = useState(false);

  // ECR form
  const [ecrForm, setEcrForm] = useState({ title: '', priority: 'Medium', type: 'Design Change', description: '' });
  const [ecrBusy, setEcrBusy] = useState(false);

  // Link existing — load items from CM module
  const [cmItems, setCmItems]   = useState([]);
  const [cmLoading, setCmLoading] = useState(false);
  const [cmSearch, setCmSearch]  = useState('');
  const [linkBusy, setLinkBusy]  = useState(false);

  const ecrs   = part.linkedEcrs || [];

  const SUB_TABS = [
    { key: 'ecr',   label: 'ECRs',           count: ecrs.length,  desc: 'Engineering Change Requests' },
    { key: 'cr',    label: 'Change Requests', count: 0,            desc: 'Broad CM Change Requests' },
    { key: 'ca',    label: 'Change Actions',  count: 0,            desc: 'Specific change tasks' },
    { key: 'issue', label: 'CM Issues',       count: 0,            desc: 'Quality / manufacturing issues' },
  ];

  const raiseEcr = async () => {
    if (!ecrForm.title.trim()) { addToast('Title is required', 'warning'); return; }
    setEcrBusy(true);
    try {
      await ecrsAPI.create({ ...ecrForm, part_id: part.id });
      addToast('ECR raised successfully', 'success');
      setShowRaise(false);
      setEcrForm({ title: '', priority: 'Medium', type: 'Design Change', description: '' });
      onRefresh();
    } catch (e) { addToast(e.response?.data?.error || 'Failed to raise ECR', 'error'); }
    setEcrBusy(false);
  };

  const openLinkExisting = async () => {
    setShowLink(true);
    setCmLoading(true);
    try {
      let items = [];
      if (subTab === 'ecr') {
        const { data } = await ecrsAPI.list({ limit: 100 });
        items = (data?.ecrs || data?.items || data || []).map(r => ({ ...r, _kind: 'ECR' }));
      } else if (subTab === 'cr') {
        const { data } = await crAPI.list({ limit: 100 });
        items = (data?.requests || data?.items || data || []).map(r => ({ ...r, _kind: 'CR' }));
      } else if (subTab === 'ca') {
        const { data } = await caAPI.list({ limit: 100 });
        items = (data?.actions || data?.items || data || []).map(r => ({ ...r, _kind: 'CA' }));
      } else {
        const { data } = await cmIssueAPI.list({ limit: 100 });
        items = (data?.issues || data?.items || data || []).map(r => ({ ...r, _kind: 'Issue' }));
      }
      setCmItems(items);
    } catch { addToast('Could not load CM items', 'error'); }
    setCmLoading(false);
  };

  const linkExisting = async (item) => {
    setLinkBusy(true);
    try {
      // Link: update the CM item to add this part to its linked_parts list
      if (subTab === 'ecr') {
        await ecrsAPI.update(item.id, { part_id: part.id });
      } else if (subTab === 'cr') {
        const current = Array.isArray(item.linkedParts) ? item.linkedParts : [];
        await crAPI.update(item.id, { linked_parts: [...current, part.id] });
      } else if (subTab === 'ca') {
        const current = Array.isArray(item.linkedParts) ? item.linkedParts : [];
        await caAPI.update(item.id, { linked_parts: [...current, part.id] });
      } else {
        await cmIssueAPI.update(item.id, { part_id: part.id });
      }
      addToast(`${item._kind} ${item.id} linked to ${part.id}`, 'success');
      setShowLink(false);
      onRefresh();
    } catch { addToast('Link failed', 'error'); }
    setLinkBusy(false);
  };

  const filteredCm = cmItems.filter(r => {
    const q = cmSearch.toLowerCase();
    return !q || (r.id||'').toLowerCase().includes(q) || (r.title||r.name||'').toLowerCase().includes(q);
  });

  const canEdit = user?.role !== 'Viewer';

  return (
    <div>
      {/* Sub-tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', marginBottom: 14 }}>
        {SUB_TABS.map(s => (
          <button key={s.key}
            onClick={() => { setSubTab(s.key); setShowRaise(false); setShowLink(false); }}
            title={s.desc}
            style={{
              padding: '6px 14px', fontSize: 12, fontWeight: subTab === s.key ? 700 : 400,
              background: 'none', border: 'none', borderBottom: subTab === s.key ? '2px solid var(--primary)' : '2px solid transparent',
              color: subTab === s.key ? 'var(--primary)' : 'var(--text-muted)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', gap: 5,
            }}>
            {s.label}
            {s.count > 0 && <span style={{ fontSize: 10, fontWeight: 700, background: 'var(--primary)', color: '#fff', borderRadius: 99, padding: '1px 6px' }}>{s.count}</span>}
          </button>
        ))}
      </div>

      {/* Sub-tab description */}
      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 10, fontStyle: 'italic' }}>
        {SUB_TABS.find(s => s.key === subTab)?.desc}
      </div>

      {/* Actions */}
      {canEdit && !showRaise && !showLink && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
          {subTab === 'ecr' && (
            <button className="btn btn-sm btn-primary" onClick={() => setShowRaise(true)}>+ Raise New ECR</button>
          )}
          <button className="btn btn-sm btn-secondary" onClick={openLinkExisting}>🔗 Link Existing {SUB_TABS.find(s=>s.key===subTab)?.label.replace(' Requests','').replace(' Actions','')}</button>
        </div>
      )}

      {/* Raise ECR form */}
      {showRaise && subTab === 'ecr' && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-secondary)', padding: 16, marginBottom: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 12, color: 'var(--primary)' }}>Raise ECR for {part.id}</div>
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Title <span style={{color:'var(--danger)'}}>*</span></label>
              <input className="form-input" autoFocus value={ecrForm.title} onChange={e => setEcrForm(f => ({ ...f, title: e.target.value }))} placeholder="e.g. Switch material from Al to CFRP" />
            </div>
            <div className="form-group">
              <label className="form-label">Type</label>
              <select className="form-select" value={ecrForm.type} onChange={e => setEcrForm(f => ({ ...f, type: e.target.value }))}>
                {['Design Change','Supplier Change','Process Change','Documentation Change','Other'].map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Priority</label>
              <select className="form-select" value={ecrForm.priority} onChange={e => setEcrForm(f => ({ ...f, priority: e.target.value }))}>
                {['Low','Medium','High','Critical'].map(p => <option key={p}>{p}</option>)}
              </select>
            </div>
            <div className="form-group full-width">
              <label className="form-label">Description / Impact</label>
              <textarea className="form-textarea" rows={2} value={ecrForm.description} onChange={e => setEcrForm(f => ({ ...f, description: e.target.value }))} placeholder="Describe what needs to change and why…" />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn btn-sm btn-primary" disabled={ecrBusy || !ecrForm.title.trim()} onClick={raiseEcr}>{ecrBusy ? 'Creating…' : 'Raise ECR'}</button>
            <button className="btn btn-sm btn-secondary" onClick={() => setShowRaise(false)}>Cancel</button>
          </div>
        </div>
      )}

      {/* Link existing picker */}
      {showLink && (
        <div style={{ border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg-secondary)', padding: 14, marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontWeight: 700, fontSize: 13 }}>Link Existing {SUB_TABS.find(s=>s.key===subTab)?.label}</span>
            <button className="btn-icon" onClick={() => setShowLink(false)}>✕</button>
          </div>
          <input className="form-input" style={{ marginBottom: 8 }} placeholder="Search by ID or title…" value={cmSearch} onChange={e => setCmSearch(e.target.value)} />
          {cmLoading ? <div style={{fontSize:12,color:'var(--text-muted)'}}>Loading…</div> : (
            <div style={{ maxHeight: 220, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 6, background: 'var(--bg-primary)' }}>
              {filteredCm.length === 0
                ? <div style={{padding:12,color:'var(--text-muted)',fontSize:12}}>No items found.</div>
                : filteredCm.map((item, i) => (
                  <div key={i} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'8px 12px', borderBottom:'1px solid var(--border)', gap: 8 }}>
                    <div>
                      <div style={{ fontFamily:'var(--font-mono)', fontSize:12, color:'var(--primary)', fontWeight:700 }}>{item.id}</div>
                      <div style={{ fontSize:12 }}>{item.title || item.name || '—'}</div>
                      <div style={{ fontSize:11, color:'var(--text-muted)' }}>{item.status} · {item.priority || item.type || ''}</div>
                    </div>
                    <button className="btn btn-sm btn-primary" disabled={linkBusy} onClick={() => linkExisting(item)}>Link</button>
                  </div>
                ))
              }
            </div>
          )}
        </div>
      )}

      {/* Results table */}
      {subTab === 'ecr' && (
        ecrs.length === 0 ? (
          <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>No ECRs linked to this part.</div>
        ) : (
          <table className="part-detail-inline-table">
            <thead><tr><th>ECR ID</th><th>Title</th><th>Type</th><th>Priority</th><th>Status</th></tr></thead>
            <tbody>
              {ecrs.map((e, i) => (
                <tr key={i}>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)', fontWeight: 700 }}>{e.id}</td>
                  <td style={{ fontSize: 12 }}>{e.title}</td>
                  <td style={{ fontSize: 12 }}>{e.type || '—'}</td>
                  <td><StatusBadge status={(e.priority||'').toLowerCase()} label={e.priority} /></td>
                  <td><StatusBadge status={e.status} label={STATE_LABELS[e.status] || e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}
      {subTab !== 'ecr' && (
        <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          Use "Link Existing" above to attach existing {SUB_TABS.find(s=>s.key===subTab)?.label} from the Change Management module to this part.
        </div>
      )}
    </div>
  );
}
