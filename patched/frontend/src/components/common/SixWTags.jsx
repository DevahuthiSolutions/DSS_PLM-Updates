// ============================================================
// DSS PLM — 6W Tags (Enovia-style faceted filtering)
// WHO · WHAT · WHEN · WHERE · WHY · HOW
// ============================================================
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { searchAPI } from '../../services/api';

// Module icon map
const MODULE_ICON = {
  documents: '▣', parts: '⚙', change: '⟲', quality: '✓',
  capa: '⚒', issues: '⚐', programs: '▦',
};

// Status badge map (reuse from app)
const STATUS_BADGE = {
  draft: 'badge-draft', in_review: 'badge-in-review', 'in-review': 'badge-in-review',
  approved: 'badge-approved', released: 'badge-released', obsolete: 'badge-critical',
  open: 'badge-open', closed: 'badge-closed', in_progress: 'badge-in-review',
  resolved: 'badge-approved', Critical: 'badge-critical', Major: 'badge-pending',
  Minor: 'badge-approved', High: 'badge-critical', Medium: 'badge-pending',
  Low: 'badge-low', 'on-track': 'badge-approved', 'at-risk': 'badge-pending',
  delayed: 'badge-critical', complete: 'badge-released',
};

const W_LABELS = {
  who:   { label: 'WHO',   title: 'Owner / Responsible',   icon: '◉' },
  what:  { label: 'WHAT',  title: 'Object Type',           icon: '▣' },
  when:  { label: 'WHEN',  title: 'Time Period',           icon: '◑' },
  where: { label: 'WHERE', title: 'Module / Location',     icon: '⊡' },
  why:   { label: 'WHY',   title: 'Status / Lifecycle',    icon: '⟲' },
  how:   { label: 'HOW',   title: 'Priority / Severity',   icon: '⚡' },
};

const W_ORDER = ['who', 'what', 'when', 'where', 'why', 'how'];

// ─── Main Component ───────────────────────────────────────────
export default function SixWTags({ onOpenDetail, onClose }) {
  const [loading, setLoading]     = useState(true);
  const [facets, setFacets]       = useState({});
  const [allItems, setAllItems]   = useState([]);
  const [filters, setFilters]     = useState({});  // { who: Set, what: Set, ... }
  const [expandedW, setExpandedW] = useState(null); // which W column is expanded on mobile
  const [searchQ, setSearchQ]     = useState('');

  useEffect(() => {
    setLoading(true);
    searchAPI.facets()
      .then(({ data }) => {
        setFacets(data.facets || {});
        setAllItems(data.items || []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  // ── Filter logic: same W = OR, different W = AND ──────────
  const filteredItems = useCallback(() => {
    const activeWs = Object.entries(filters).filter(([, set]) => set && set.size > 0);
    let result = allItems;

    // Text search
    if (searchQ.trim()) {
      const q = searchQ.toLowerCase();
      result = result.filter(i => i.title?.toLowerCase().includes(q) || i.id?.toLowerCase().includes(q));
    }

    // Tag filters: AND across Ws, OR within same W
    activeWs.forEach(([w, set]) => {
      result = result.filter(i => set.has(i[w]));
    });

    return result;
  }, [allItems, filters, searchQ]);

  const results = filteredItems();

  const toggleTag = (w, value) => {
    setFilters(prev => {
      const next = { ...prev };
      const s = new Set(next[w] || []);
      if (s.has(value)) s.delete(value); else s.add(value);
      next[w] = s;
      return next;
    });
  };

  const clearAll = () => setFilters({});

  const activeTagCount = Object.values(filters).reduce((sum, s) => sum + (s?.size || 0), 0);

  // Compute live facet counts from current filtered items (excluding that dimension)
  const liveCounts = (w) => {
    const activeOtherWs = Object.entries(filters).filter(([k, s]) => k !== w && s && s.size > 0);
    let base = allItems;
    if (searchQ.trim()) {
      const q = searchQ.toLowerCase();
      base = base.filter(i => i.title?.toLowerCase().includes(q) || i.id?.toLowerCase().includes(q));
    }
    activeOtherWs.forEach(([k, s]) => { base = base.filter(i => s.has(i[k])); });
    const m = {};
    base.forEach(i => { if (i[w]) m[i[w]] = (m[i[w]] || 0) + 1; });
    return m;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg)', overflow: 'hidden' }}>

      {/* ── Header ──────────────────────────────────────────── */}
      <div style={{
        background: 'var(--primary)', padding: '0 18px', height: 48,
        display: 'flex', alignItems: 'center', gap: 14,
        borderBottom: '1px solid var(--primary-hover)', flexShrink: 0,
      }}>
        <button
          onClick={onClose}
          style={{ padding: '3px 10px', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 2, color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
          onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,0.25)'}
          onMouseLeave={e => e.currentTarget.style.background = 'rgba(255,255,255,0.15)'}
        >
          ← Back
        </button>
        <span style={{ fontSize: 13, fontWeight: 700, color: '#fff', letterSpacing: 0.5 }}>
          ⬡ 6W Tags
        </span>
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>Faceted multi-dimension filter</span>
        {activeTagCount > 0 && (
          <span style={{ background: '#fff', color: 'var(--primary)', borderRadius: 10, fontSize: 11, fontWeight: 700, padding: '1px 8px' }}>
            {activeTagCount} active
          </span>
        )}
        <div style={{ flex: 1 }} />
        {/* Inline search */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <span style={{ position: 'absolute', left: 8, fontSize: 12, color: 'rgba(255,255,255,0.5)' }}>🔍</span>
          <input
            value={searchQ}
            onChange={e => setSearchQ(e.target.value)}
            placeholder="Filter results…"
            style={{
              background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.25)',
              borderRadius: 3, padding: '4px 10px 4px 26px', color: '#fff',
              fontSize: 12, width: 200, outline: 'none',
            }}
          />
        </div>
        {activeTagCount > 0 && (
          <button onClick={clearAll} style={{ padding: '3px 10px', background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.25)', borderRadius: 2, color: '#fff', fontSize: 11, cursor: 'pointer', fontWeight: 600 }}>
            ✕ Clear All
          </button>
        )}
      </div>

      {/* ── Active tag chips ──────────────────────────────────── */}
      {activeTagCount > 0 && (
        <div style={{
          background: 'var(--active-bg)', borderBottom: '1px solid var(--border)',
          padding: '6px 18px', display: 'flex', gap: 6, flexWrap: 'wrap',
          alignItems: 'center', flexShrink: 0,
        }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--primary)', marginRight: 4 }}>Active:</span>
          {W_ORDER.map(w =>
            filters[w] && [...filters[w]].map(v => (
              <span key={`${w}:${v}`} style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                background: 'var(--primary)', color: '#fff', borderRadius: 12,
                fontSize: 11, fontWeight: 600, padding: '2px 8px 2px 10px',
              }}>
                <span style={{ fontSize: 9, opacity: 0.7 }}>{W_LABELS[w]?.label}</span>
                {' '}{v}
                <span
                  onClick={() => toggleTag(w, v)}
                  style={{ cursor: 'pointer', marginLeft: 2, opacity: 0.8, fontWeight: 700 }}
                >×</span>
              </span>
            ))
          )}
          {/* AND/OR logic note */}
          <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 6 }}>
            Same dimension = OR · Different dimensions = AND
          </span>
        </div>
      )}

      {/* ── Body: facet columns + results ────────────────────── */}
      <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>

        {/* Facet panel */}
        <div style={{
          width: 560, flexShrink: 0, background: '#fff',
          borderRight: '1px solid var(--border)', overflowY: 'auto',
          display: 'flex', flexDirection: 'column',
        }}>
          {loading ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 200 }}>
              <div className="spinner" />
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 0 }}>
              {W_ORDER.map((w, wi) => {
                const meta   = W_LABELS[w];
                const counts = liveCounts(w);
                const facetValues = (facets[w] || []).filter(f => counts[f.value] !== undefined);
                const selected = filters[w] || new Set();

                return (
                  <div key={w} style={{
                    borderRight: wi % 3 !== 2 ? '1px solid var(--border-light)' : 'none',
                    borderBottom: wi < 3 ? '1px solid var(--border)' : 'none',
                  }}>
                    {/* W header */}
                    <div style={{
                      padding: '8px 14px', background: 'var(--primary)',
                      color: '#fff', display: 'flex', alignItems: 'center', gap: 6,
                    }}>
                      <span style={{ fontSize: 14, fontWeight: 700 }}>{meta.icon}</span>
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 800, letterSpacing: 0.5 }}>{meta.label}</div>
                        <div style={{ fontSize: 10, opacity: 0.75 }}>{meta.title}</div>
                      </div>
                      {selected.size > 0 && (
                        <span style={{ marginLeft: 'auto', background: '#fff', color: 'var(--primary)', borderRadius: 10, fontSize: 10, fontWeight: 700, padding: '1px 6px' }}>
                          {selected.size}
                        </span>
                      )}
                    </div>

                    {/* Tag values */}
                    <div style={{ padding: '6px 0', maxHeight: 220, overflowY: 'auto' }}>
                      {facetValues.length === 0 ? (
                        <div style={{ padding: '8px 14px', fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>No data</div>
                      ) : (
                        facetValues.map(({ value, count }) => {
                          const liveCount = counts[value] || 0;
                          const isOn      = selected.has(value);
                          if (!liveCount && !isOn) return null;
                          return (
                            <button
                              key={value}
                              onClick={() => toggleTag(w, value)}
                              style={{
                                display: 'flex', alignItems: 'center', gap: 6,
                                width: '100%', padding: '5px 14px', border: 'none',
                                background: isOn ? 'var(--active-bg)' : 'transparent',
                                cursor: 'pointer', textAlign: 'left',
                                borderLeft: isOn ? '3px solid var(--primary)' : '3px solid transparent',
                                transition: 'all 0.1s',
                              }}
                              onMouseEnter={e => { if (!isOn) e.currentTarget.style.background = '#f5f8fc'; }}
                              onMouseLeave={e => { if (!isOn) e.currentTarget.style.background = 'transparent'; }}
                            >
                              <span style={{
                                width: 13, height: 13, borderRadius: 2, flexShrink: 0,
                                background: isOn ? 'var(--primary)' : 'transparent',
                                border: `2px solid ${isOn ? 'var(--primary)' : 'var(--border)'}`,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                              }}>
                                {isOn && <span style={{ fontSize: 8, color: '#fff', fontWeight: 700 }}>✓</span>}
                              </span>
                              <span style={{ fontSize: 12, color: isOn ? 'var(--primary)' : 'var(--text-secondary)', flex: 1, fontWeight: isOn ? 700 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {value}
                              </span>
                              <span style={{
                                fontSize: 10, fontWeight: 700,
                                color: isOn ? 'var(--primary)' : 'var(--text-muted)',
                                background: isOn ? 'var(--primary)18' : 'var(--border)',
                                borderRadius: 8, padding: '1px 6px', flexShrink: 0,
                              }}>
                                {liveCount}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Results panel */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '14px 18px' }}>
          {/* Results header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.6 }}>
              Results
            </span>
            <span style={{
              background: 'var(--primary)', color: '#fff',
              borderRadius: 10, fontSize: 11, fontWeight: 700, padding: '1px 8px',
            }}>
              {results.length}
            </span>
            {activeTagCount === 0 && !searchQ && (
              <span style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                — Select tags to filter, or results show all items
              </span>
            )}
          </div>

          {loading ? (
            <div className="page-loading"><div className="spinner" /></div>
          ) : results.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
              <div style={{ fontSize: 32, marginBottom: 10, opacity: 0.4 }}>⬡</div>
              <div style={{ fontSize: 13 }}>No items match the selected tags.</div>
              <button onClick={clearAll} className="btn btn-secondary btn-sm" style={{ marginTop: 10 }}>Clear Filters</button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {results.map((item, i) => (
                <ResultRow key={`${item.module}-${item.id}-${i}`} item={item} filters={filters} onOpenDetail={onOpenDetail} />
              ))}
              {results.length >= 100 && (
                <div style={{ textAlign: 'center', padding: '12px 0', fontSize: 12, color: 'var(--text-muted)' }}>
                  Showing first 100 results. Refine filters to narrow down.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Result Row ───────────────────────────────────────────────
function ResultRow({ item, filters, onOpenDetail }) {
  const activeWs = Object.entries(filters).filter(([, s]) => s && s.size > 0);

  return (
    <div
      onClick={() => onOpenDetail(item.module, item)}
      style={{
        background: '#fff', border: '1px solid var(--border)',
        borderRadius: 3, padding: '9px 14px',
        display: 'flex', alignItems: 'center', gap: 12,
        cursor: 'pointer', transition: 'all 0.1s',
      }}
      onMouseEnter={e => { e.currentTarget.style.background = 'var(--active-bg)'; e.currentTarget.style.borderColor = 'var(--primary)'; }}
      onMouseLeave={e => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = 'var(--border)'; }}
    >
      {/* Module icon */}
      <div style={{
        width: 30, height: 30, borderRadius: 3, flexShrink: 0,
        background: 'var(--active-bg)', border: '1px solid var(--border)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontSize: 14, color: 'var(--primary)',
      }}>
        {MODULE_ICON[item.module] || '▸'}
      </div>

      {/* ID + Title */}
      <div style={{ flex: 1, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--primary)', flexShrink: 0 }}>{item.id}</span>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
        </div>
        {/* Matched tag highlights */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {activeWs.map(([w, set]) =>
            set.has(item[w]) ? (
              <span key={w} style={{
                fontSize: 10, fontWeight: 600,
                background: 'var(--primary)18', color: 'var(--primary)',
                border: '1px solid var(--primary)33', borderRadius: 10, padding: '1px 6px',
              }}>
                {W_LABELS[w]?.label}: {item[w]}
              </span>
            ) : null
          )}
          {/* Module badge */}
          <span style={{
            fontSize: 10, color: 'var(--text-muted)',
            background: 'var(--bg)', border: '1px solid var(--border-light)',
            borderRadius: 10, padding: '1px 6px',
          }}>
            {item.where}
          </span>
        </div>
      </div>

      {/* Status badge */}
      {item.why && (
        <span className={`badge ${STATUS_BADGE[item.why] || 'badge-draft'}`} style={{ fontSize: 10, flexShrink: 0 }}>
          {item.why.replace(/[_-]/g, ' ')}
        </span>
      )}

      {/* Open arrow */}
      <span style={{ fontSize: 14, color: 'var(--text-muted)', flexShrink: 0 }}>⤢</span>
    </div>
  );
}
