// ============================================================
// DSS PLM — BomCompare.jsx  (snapshot diff side-by-side view)
// ============================================================
import React, { useState, useEffect } from 'react';
import { partsAPI } from '../../../services/api';
import { useToast }  from '../../../context/ToastContext';

export default function BomCompare({ partId, onClose }) {
  const { addToast }        = useToast();
  const [snapshots, setSnaps] = useState([]);
  const [selA, setSelA]       = useState('');
  const [selB, setSelB]       = useState('');
  const [diff, setDiff]       = useState(null);
  const [loading, setLoading] = useState(false);
  const [snapping, setSnapping] = useState(false);
  const [label, setLabel]     = useState('');

  useEffect(() => {
    partsAPI.bomSnapshots(partId).then(r => setSnaps(r.data || [])).catch(() => {});
  }, [partId]);

  const takeSnapshot = async () => {
    setSnapping(true);
    try {
      await partsAPI.bomSnapshot(partId, label || `Snapshot ${new Date().toLocaleString()}`);
      const { data } = await partsAPI.bomSnapshots(partId);
      setSnaps(data || []);
      setLabel('');
      addToast('Snapshot taken', 'success');
    } catch { addToast('Snapshot failed', 'error'); }
    setSnapping(false);
  };

  const compare = async () => {
    if (!selA || !selB || selA === selB) { addToast('Select two different snapshots', 'warning'); return; }
    setLoading(true);
    try {
      const { data } = await partsAPI.bomCompare(partId, selA, selB);
      setDiff(data);
    } catch { addToast('Compare failed', 'error'); }
    setLoading(false);
  };

  const snapLabel = id => {
    const s = snapshots.find(s => String(s.id) === String(id));
    return s ? `${s.label || 'Snapshot'} · ${new Date(s.createdAt).toLocaleString()} by ${s.createdBy}` : id;
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose?.()}>
      <div className="modal modal-lg" onClick={e => e.stopPropagation()} style={{ maxWidth: 820, maxHeight: '90vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        <div className="modal-header">
          <span className="modal-title">BOM Snapshot Compare · {partId}</span>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>

        <div className="modal-body" style={{ overflowY: 'auto', flex: 1 }}>
          {/* Take snapshot */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
            <input
              className="form-input" value={label} onChange={e => setLabel(e.target.value)}
              placeholder="Snapshot label (optional)…" style={{ flex: 1 }}
            />
            <button className="btn btn-secondary" disabled={snapping} onClick={takeSnapshot}>
              {snapping ? 'Saving…' : '📸 Take Snapshot'}
            </button>
          </div>

          {snapshots.length < 2 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>
              Take at least 2 snapshots to compare.
              <br /><span style={{ fontSize: 12 }}>Current snapshot count: {snapshots.length}</span>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 10, marginBottom: 12, alignItems: 'center' }}>
                <div style={{ flex: 1 }}>
                  <label className="form-label">Snapshot A (Before)</label>
                  <select className="form-select" value={selA} onChange={e => setSelA(e.target.value)}>
                    <option value="">Select snapshot…</option>
                    {snapshots.map(s => <option key={s.id} value={s.id}>{s.label || 'Snapshot'} · {new Date(s.createdAt).toLocaleString()}</option>)}
                  </select>
                </div>
                <div style={{ paddingTop: 20, color: 'var(--text-muted)', fontSize: 18 }}>⟷</div>
                <div style={{ flex: 1 }}>
                  <label className="form-label">Snapshot B (After)</label>
                  <select className="form-select" value={selB} onChange={e => setSelB(e.target.value)}>
                    <option value="">Select snapshot…</option>
                    {snapshots.map(s => <option key={s.id} value={s.id}>{s.label || 'Snapshot'} · {new Date(s.createdAt).toLocaleString()}</option>)}
                  </select>
                </div>
                <button className="btn btn-primary" style={{ marginTop: 20 }} disabled={loading || !selA || !selB} onClick={compare}>
                  {loading ? 'Comparing…' : 'Compare'}
                </button>
              </div>
            </>
          )}

          {diff && (
            <div>
              {/* Summary badges */}
              <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                {[
                  { label: `Added: ${diff.added?.length || 0}`,     color: '#22c55e', bg: 'rgba(34,197,94,.12)'   },
                  { label: `Removed: ${diff.removed?.length || 0}`, color: '#ef4444', bg: 'rgba(239,68,68,.12)'  },
                  { label: `Modified: ${diff.modified?.length || 0}`, color: '#f59e0b', bg: 'rgba(245,158,11,.12)' },
                  { label: `Unchanged: ${diff.unchanged?.length || 0}`, color: 'var(--text-muted)', bg: 'var(--bg-secondary)' },
                ].map(b => (
                  <span key={b.label} style={{ padding: '3px 12px', borderRadius: 99, fontSize: 12, fontWeight: 700, color: b.color, background: b.bg, border: `1px solid ${b.color}33` }}>
                    {b.label}
                  </span>
                ))}
              </div>

              <DiffTable title="🟢 Added" rows={diff.added || []} type="added" />
              <DiffTable title="🔴 Removed" rows={diff.removed || []} type="removed" />
              <DiffTable title="🟡 Modified" rows={diff.modified || []} type="modified" />
              {diff.unchanged?.length > 0 && (
                <details style={{ marginTop: 12 }}>
                  <summary style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                    Unchanged ({diff.unchanged.length})
                  </summary>
                  <DiffTable rows={diff.unchanged} type="unchanged" />
                </details>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DiffTable({ title, rows, type }) {
  if (!rows.length) return null;
  const rowBg = {
    added:     'rgba(34,197,94,.08)',
    removed:   'rgba(239,68,68,.08)',
    modified:  'rgba(245,158,11,.08)',
    unchanged: 'transparent',
  };
  const borderColor = {
    added: '#22c55e', removed: '#ef4444', modified: '#f59e0b', unchanged: 'transparent',
  };

  return (
    <div style={{ marginBottom: 16 }}>
      {title && <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 6 }}>{title}</div>}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <thead>
          <tr style={{ background: 'var(--bg-secondary)' }}>
            <th style={thStyle}>Part ID</th>
            <th style={thStyle}>Name</th>
            <th style={thStyle}>Qty {type === 'modified' && '(before → after)'}</th>
            <th style={thStyle}>UOM</th>
            <th style={thStyle}>Find No</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const entry  = type === 'modified' ? row.after  : row;
            const before = type === 'modified' ? row.before : null;
            return (
              <tr key={i} style={{ background: rowBg[type], borderLeft: `3px solid ${borderColor[type]}` }}>
                <td style={tdStyle('var(--primary)', true)}>{entry.part_id}</td>
                <td style={tdStyle()}>{entry.name}</td>
                <td style={tdStyle('var(--font-mono)')}>
                  {type === 'modified' ? (
                    <span>
                      <span style={{ textDecoration: 'line-through', color: 'var(--text-muted)' }}>{before?.qty}</span>
                      {' → '}
                      <strong>{entry.qty}</strong>
                    </span>
                  ) : entry.qty}
                </td>
                <td style={tdStyle()}>{entry.uom}</td>
                <td style={tdStyle()}>{entry.find_no || '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const thStyle = { padding: '6px 10px', textAlign: 'left', fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '.6px', borderBottom: '1px solid var(--border)' };
const tdStyle = (color, mono) => ({
  padding: '6px 10px', fontSize: 12, borderBottom: '1px solid var(--border)',
  color: color || undefined,
  fontFamily: mono ? 'var(--font-mono)' : undefined,
  fontWeight: mono ? 600 : undefined,
});
