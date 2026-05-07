// ── ItemSuggest — generic data-backed typeahead ───────────────
// Used for Parts and NCRs (and any other entity).
// Props:
//   value        – current string value (display text or ID)
//   onChange     – (displayValue, item?) => void
//   placeholder
//   fetchItems   – async () => [{ id, label, sub? }]
//   icon         – emoji / char shown in the suggestion row
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useRef } from 'react';

function ItemSuggest({ value, onChange, placeholder = 'Search…', fetchItems, icon = '▸' }) {
  const [items, setItems]   = useState([]);
  const [open, setOpen]     = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => { fetchItems().then(setItems).catch(() => {}); }, []);

  useEffect(() => {
    const h = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const filtered = value.length >= 1
    ? items.filter(it =>
        it.id?.toLowerCase().includes(value.toLowerCase()) ||
        it.label?.toLowerCase().includes(value.toLowerCase())
      )
    : [];

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <input
        className="form-input"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onChange={e => { onChange(e.target.value, null); setOpen(true); }}
        onFocus={() => { if (filtered.length) setOpen(true); }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
      />
      {open && filtered.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
          background: 'var(--bg-card,#fff)', border: '1px solid var(--border,#ddd)',
          borderTop: 'none', borderRadius: '0 0 4px 4px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: 200, overflowY: 'auto',
        }}>
          {filtered.slice(0, 10).map(item => (
            <div
              key={item.id}
              onMouseDown={e => { e.preventDefault(); onChange(item.id, item); setOpen(false); }}
              style={{
                padding: '7px 12px', cursor: 'pointer', fontSize: 13,
                display: 'flex', alignItems: 'center', gap: 10,
                borderBottom: '1px solid var(--border-light,#f0f0f0)',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--active-bg,#f0f4ff)'}
              onMouseLeave={e => e.currentTarget.style.background = ''}
            >
              <span style={{
                width: 26, height: 26, borderRadius: 3, flexShrink: 0,
                background: 'var(--bg,#f5f5f5)', border: '1px solid var(--border,#ddd)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 13,
              }}>{icon}</span>
              <div>
                <div style={{ fontWeight: 600, fontFamily: 'var(--font-mono,monospace)', fontSize: 12 }}>{item.id}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted,#999)' }}>{item.label}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── PartSuggest ───────────────────────────────────────────────
import api from '../../services/api';

let _partsCache = null;
export async function fetchPartsForSuggest() {
  if (_partsCache) return _partsCache;
  const { data } = await api.get('/parts', { params: { limit: 500 } });
  _partsCache = (data || []).map(p => ({ id: p.id, label: p.name, sub: p.type }));
  return _partsCache;
}
export function clearPartsCache() { _partsCache = null; }

export function PartSuggest({ value, onChange, placeholder = 'Search part number or name…' }) {
  return (
    <ItemSuggest
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      fetchItems={fetchPartsForSuggest}
      icon="⚙"
    />
  );
}

// ── NCRSuggest ────────────────────────────────────────────────
// No module-level cache — always fetch fresh so newly created NCRs appear immediately
export async function fetchNcrsForSuggest() {
  const { data } = await api.get('/ncrs');
  return (data || []).map(n => ({ id: n.id, label: n.title, sub: n.severity }));
}
export function clearNcrsCache() { /* no-op — cache removed */ }

export function NCRSuggest({ value, onChange, placeholder = 'Search NCR number or title…' }) {
  return (
    <ItemSuggest
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      fetchItems={fetchNcrsForSuggest}
      icon="⚠"
    />
  );
}

// ── CAPASuggest ───────────────────────────────────────────────
export async function fetchCapasForSuggest() {
  const { data } = await api.get('/capas');
  return (data || []).map(c => ({ id: c.capaNumber || c.id, label: c.title, sub: c.severity }));
}

export function CAPASuggest({ value, onChange, placeholder = 'Search CAPA number or title…' }) {
  return (
    <ItemSuggest
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      fetchItems={fetchCapasForSuggest}
      icon="⚡"
    />
  );
}

// ── DocSuggest (multi-pick) ───────────────────────────────────
// value = string[] of document IDs already selected
// onChange = (newArray) => void
// No module-level cache — always fetch fresh so newly created documents appear immediately.
export async function fetchDocsForSuggest() {
  const { data } = await api.get('/documents');
  return (data || []).map(d => ({
    id:    d.id,
    label: d.documentNumber || d.title || d.name || d.id,
    sub:   `${d.type || ''} · ${d.lifecycleState || d.status || ''}`.trim().replace(/^·\s*/, ''),
  }));
}
export function clearDocsCache() { /* no-op — always fetches fresh */ }

export function MultiDocSuggest({ value = [], onChange, placeholder = 'Search document number or title…' }) {
  const [items, setItems] = useState([]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  // Fetch fresh every time the component mounts — no stale cache
  useEffect(() => { fetchDocsForSuggest().then(setItems).catch(() => {}); }, []);

  useEffect(() => {
    const h = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  // filtered must be computed before handleFocus uses it
  const filtered = query.length >= 1
    ? items.filter(it =>
        !value.includes(it.id) &&
        (it.id?.toLowerCase().includes(query.toLowerCase()) ||
         it.label?.toLowerCase().includes(query.toLowerCase()))
      ).slice(0, 10)
    : items.filter(it => !value.includes(it.id)).slice(0, 10);

  // Re-fetch when the input is focused so newly created docs appear without page refresh
  const handleFocus = () => {
    fetchDocsForSuggest().then(setItems).catch(() => {});
    setOpen(true);
  };

  const addDoc = (item) => {
    onChange([...value, item.id]);
    setQuery('');
    setOpen(false);
  };

  const removeDoc = (id) => onChange(value.filter(x => x !== id));

  return (
    <div ref={wrapRef}>
      {value.length > 0 && (
        <div style={{ display:'flex', flexWrap:'wrap', gap:6, marginBottom:8 }}>
          {value.map(id => (
            <span key={id} style={{
              fontFamily:'var(--font-mono)', fontSize:12,
              background:'#ebf8ff', border:'1px solid #3182ce',
              borderRadius:3, padding:'2px 8px', color:'#3182ce',
              display:'flex', alignItems:'center', gap:6,
            }}>
              📄 {id}
              <span
                onClick={() => removeDoc(id)}
                style={{ cursor:'pointer', fontWeight:700, fontSize:14, lineHeight:1, color:'#3182ce', opacity:0.7 }}
                title="Remove"
              >×</span>
            </span>
          ))}
        </div>
      )}
      <div style={{ position:'relative' }}>
        <input
          className="form-input"
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          onChange={e => { setQuery(e.target.value); setOpen(true); }}
          onFocus={handleFocus}
          onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
        />
        {open && filtered.length > 0 && (
          <div style={{
            position:'absolute', top:'100%', left:0, right:0, zIndex:9999,
            background:'var(--bg-card,#fff)', border:'1px solid var(--border,#ddd)',
            borderTop:'none', borderRadius:'0 0 4px 4px',
            boxShadow:'0 4px 12px rgba(0,0,0,0.12)', maxHeight:200, overflowY:'auto',
          }}>
            {filtered.map(item => (
              <div
                key={item.id}
                onMouseDown={e => { e.preventDefault(); addDoc(item); }}
                style={{
                  padding:'7px 12px', cursor:'pointer', fontSize:13,
                  display:'flex', alignItems:'center', gap:10,
                  borderBottom:'1px solid var(--border-light,#f0f0f0)',
                }}
                onMouseEnter={e => e.currentTarget.style.background = 'var(--active-bg,#f0f4ff)'}
                onMouseLeave={e => e.currentTarget.style.background = ''}
              >
                <span style={{
                  width:26, height:26, borderRadius:3, flexShrink:0,
                  background:'var(--bg,#f5f5f5)', border:'1px solid var(--border,#ddd)',
                  display:'flex', alignItems:'center', justifyContent:'center', fontSize:13,
                }}>📄</span>
                <div>
                  <div style={{ fontWeight:600, fontFamily:'var(--font-mono,monospace)', fontSize:12 }}>{item.id}</div>
                  <div style={{ fontSize:11, color:'var(--text-muted,#999)' }}>{item.label}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default ItemSuggest;
