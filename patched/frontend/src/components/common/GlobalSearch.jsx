// ============================================================
// DSS PLM — Enterprise Global Search  (v5 — fully fixed)
// Fixes:
//  1. ResultsPage syncs with top-bar query (no stale search)
//  2. Clearing + re-searching in results page works correctly
//  3. Module filter in results page maps correctly (documents vs document)
//  4. Export passes current module filter so per-object export works
//  5. Date-range filter in results page
//  6. Status / severity quick filters in results page
//  7. Faster load — suggest mode for quick open, page mode only on full view
// ============================================================
// ============================================================
// FILE: GlobalSearch.jsx
// PATH: src/components/common/GlobalSearch.jsx
//
// PURPOSE: Enterprise-wide search UI. Supports global text search,
// advanced multi-condition search, tenant-aware module filtering,
// pinned items, saved searches, and search history — all isolated
// per tenant so one tenant's data never leaks to another.
// ============================================================
import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { searchAPI, downloadCsv } from '../../services/api';
import { useToast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import SEARCH_FIELDS_CONFIG, { DATE_OPS, NUMBER_OPS, TEXT_OPS, TEXT_OPS_NO_EMPTY } from '../../config/search.config';

const BLUE   = '#1a56db';
const BLUE_L = '#eff6ff';
const BLUE_B = '#bfdbfe';
const GRAY   = '#64748b';
const BORDER = '#e2e8f0';
const TEXT   = '#1e293b';
const MUTED  = '#94a3b8';

const MOD_LABEL = {
  documents: 'Document', parts: 'Part', change: 'ECR/CR',
  change_action: 'Change Action', quality: 'NCR', capa: 'CAPA',
  issues: 'Issue', projects: 'Project', programs: 'Program', users: 'User',
};
// All possible modules (order determines display order)
const ALL_MOD_LIST = ['documents','parts','change','change_action','quality','capa','issues','projects','programs','users'];
// Advanced search excludes 'programs' (same collection as projects, causes confusion)
const ALL_ADV_MOD_LIST = ALL_MOD_LIST.filter(m => m !== 'programs');

// Maps frontend module names → enabledServices keys stored in JWT
const MOD_TO_SERVICE = {
  documents: 'documents', parts: 'parts', change: 'change',
  change_action: 'change',  // change_actions shown when 'change' module is enabled
  quality: 'quality', capa: 'capa', issues: 'issues',
  projects: 'projects', programs: 'programs',
};

// Derive which modules are accessible for the current user/tenant
function getAccessibleModules(user, allMods) {
  if (!user) return allMods;
  // Super admin / System Administrator sees all tenant modules
  const isAdmin = user.role === 'System Administrator' || user.isSuperAdmin ||
    (Array.isArray(user.permissions) && user.permissions.includes('all'));

  const services = Array.isArray(user.enabledServices) && user.enabledServices.length > 0
    ? new Set(user.enabledServices)
    : null;

  const userPerms = Array.isArray(user.permissions) ? user.permissions : [];
  const hasAllPerms = userPerms.includes('all') || isAdmin;

  return allMods.filter(mod => {
    const svcKey = MOD_TO_SERVICE[mod];
    // 1. users module: always available for admins
    if (mod === 'users') return isAdmin;
    // 2. Tenant must have the service enabled (or no restriction = legacy/admin tenant)
    if (services && svcKey && !services.has(svcKey)) return false;
    // 3. User must have permission (admins bypass this)
    if (!hasAllPerms && svcKey && !userPerms.includes(svcKey)) return false;
    return true;
  });
}

// ADV_FIELDS is now config-driven — edit src/config/search.config.js to add/remove fields.
// GlobalSearch.jsx imports and uses SEARCH_FIELDS_CONFIG so no code changes are needed
// when adding new searchable fields to any module.
const ADV_FIELDS = SEARCH_FIELDS_CONFIG;

// Operator aliases from imported config (also config-driven)
const ADV_OPS         = TEXT_OPS;
const ADV_OPS_NO_EMPTY = TEXT_OPS_NO_EMPTY;
const NUM_OPS         = NUMBER_OPS;
// DATE_OPS and NUMBER_OPS imported directly from search.config.js

const ST = { released:'#166534', approved:'#1e40af', draft:'#475569', open:'#991b1b', closed:'#166534', in_review:'#854d0e', implementing:'#1e40af', critical:'#991b1b', investigating:'#854d0e', in_progress:'#1e40af', resolved:'#166534', planning:'#475569', active:'#1e40af', completed:'#166534', 'on-track':'#166534', 'on_track':'#166534', 'at-risk':'#b45309', at_risk:'#b45309', delayed:'#991b1b', cancelled:'#475569', 'to_do':'#475569', 'in_work':'#1e40af', 'in_approval':'#854d0e' };
const SB = { released:'#dcfce7', approved:'#dbeafe', draft:'#f1f5f9', open:'#fee2e2', closed:'#dcfce7', in_review:'#fef9c3', implementing:'#dbeafe', critical:'#fee2e2', investigating:'#fef9c3', in_progress:'#dbeafe', resolved:'#dcfce7', planning:'#f1f5f9', active:'#dbeafe', completed:'#dcfce7', 'on-track':'#dcfce7', 'on_track':'#dcfce7', 'at-risk':'#fef3c7', at_risk:'#fef3c7', delayed:'#fee2e2', cancelled:'#f1f5f9', 'to_do':'#f1f5f9', 'in_work':'#dbeafe', 'in_approval':'#fef9c3' };

function StatusBadge({ s }) {
  if (!s) return null;
  const k = s.toLowerCase().replace(/ /g,'_');
  return <span style={{ fontSize:10, padding:'2px 8px', borderRadius:10, background:SB[k]||'#f1f5f9', color:ST[k]||GRAY, fontWeight:600, textTransform:'capitalize', whiteSpace:'nowrap' }}>{s.replace(/_/g,' ')}</span>;
}

// ── Hover preview popup ───────────────────────────────────────
function HoverPreview({ item, rect, onOpen, onPin, pinned, onCopy, onWhereUsed, hideTimer }) {
  if (!item || !rect) return null;
  const pw = 270;
  let left = rect.right + 10;
  let top  = Math.max(8, Math.min(rect.top - 10, window.innerHeight - 300));
  if (left + pw > window.innerWidth - 8) left = rect.left - pw - 10;
  return (
    <div id="plm-preview" style={{ position:'fixed', top, left, width:pw, zIndex:99999, background:'#fff', border:`1px solid ${BORDER}`, borderRadius:8, boxShadow:'0 8px 32px rgba(0,0,0,0.15)', overflow:'hidden', pointerEvents:'auto' }}
      onMouseEnter={() => clearTimeout(hideTimer.current)}
      onMouseLeave={() => { hideTimer.current = setTimeout(() => {}, 150); }}>
      <div style={{ background:BLUE, padding:'10px 14px' }}>
        <div style={{ fontSize:10, color:'rgba(255,255,255,0.7)', textTransform:'uppercase', fontWeight:600 }}>{MOD_LABEL[item.module]||item.module}</div>
        <div style={{ fontSize:13, fontWeight:700, color:'#fff', marginTop:2 }}>{item.id}</div>
        {item.rev && <div style={{ fontSize:10, color:'rgba(255,255,255,0.65)' }}>Revision: {item.rev}</div>}
      </div>
      <div style={{ padding:'10px 14px' }}>
        <div style={{ fontSize:13, fontWeight:600, color:TEXT, marginBottom:5, lineHeight:1.3 }}>{item.title}</div>
        {item.description && <div style={{ fontSize:11, color:GRAY, marginBottom:7, overflow:'hidden', display:'-webkit-box', WebkitLineClamp:3, WebkitBoxOrient:'vertical' }}>{item.description}</div>}
        <div style={{ display:'flex', flexWrap:'wrap', gap:5 }}>
          {item.status && <StatusBadge s={item.status} />}
          {item.severity && <span style={{ fontSize:10, color:'#991b1b', fontWeight:600, padding:'2px 6px', background:'#fee2e2', borderRadius:10 }}>⚠ {item.severity}</span>}
        </div>
        <div style={{ marginTop:5, display:'flex', gap:10, fontSize:11, color:MUTED }}>
          {item.owner && <span>👤 {item.owner}</span>}
          {item.type && <span>{item.type}</span>}
        </div>
      </div>
      <div style={{ padding:'8px 14px', borderTop:`1px solid ${BORDER}`, display:'flex', gap:5 }}>
        <button onClick={() => onOpen(item)} style={{ flex:1, padding:'5px', fontSize:11, border:'none', borderRadius:5, background:BLUE, color:'#fff', cursor:'pointer', fontWeight:600 }}>Open</button>
        <button onClick={() => onWhereUsed(item)} style={{ flex:1, padding:'5px', fontSize:11, border:`1px solid ${BORDER}`, borderRadius:5, background:'#fff', color:GRAY, cursor:'pointer' }}>Where Used</button>
        <button onClick={() => onPin(item)} style={{ padding:'5px 8px', fontSize:13, border:`1px solid ${BORDER}`, borderRadius:5, background: pinned?BLUE_L:'#fff', color: pinned?BLUE:MUTED, cursor:'pointer' }}>📌</button>
      </div>
    </div>
  );
}

// ── Where Used Modal ──────────────────────────────────────────
function WhereUsedModal({ item, onClose, onOpen }) {
  const [refs, setRefs] = useState(null);
  useEffect(() => {
    // Pass both the entity ID and type so the backend can use proper field filters
    searchAPI.whereUsed(item.rawId||item.id, item.module)
      .then(r => setRefs(r.data?.data?.references||[]))
      .catch(() => setRefs([]));
  }, [item.id]);
  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:999999, display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div style={{ background:'#fff', borderRadius:8, width:'min(540px,95vw)', maxHeight:'80vh', display:'flex', flexDirection:'column', boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }}>
        <div style={{ padding:'14px 18px', borderBottom:`1px solid ${BORDER}`, display:'flex', justifyContent:'space-between', alignItems:'center', background:BLUE, borderRadius:'8px 8px 0 0' }}>
          <div>
            <div style={{ fontSize:14, fontWeight:700, color:'#fff' }}>Where Used — {item.id}</div>
            <div style={{ fontSize:11, color:'rgba(255,255,255,0.7)' }}>{item.title}</div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.8)', fontSize:20, cursor:'pointer' }}>×</button>
        </div>
        <div style={{ flex:1, overflowY:'auto', padding:14 }}>
          {refs === null && <div style={{ textAlign:'center', color:MUTED, padding:20 }}>Searching…</div>}
          {refs?.length === 0 && <div style={{ textAlign:'center', color:MUTED, padding:20 }}><div style={{ fontSize:20, marginBottom:6 }}>—</div>No cross-references found</div>}
          {refs?.map((r, i) => (
            <div key={i} onClick={() => { onOpen(r); onClose(); }}
              style={{ display:'flex', gap:10, padding:'8px 10px', borderRadius:6, cursor:'pointer', border:`1px solid ${BORDER}`, marginBottom:5 }}
              onMouseOver={e => e.currentTarget.style.background=BLUE_L}
              onMouseOut={e => e.currentTarget.style.background='#fff'}>
              <div style={{ flex:1 }}>
                <span style={{ fontSize:11, fontFamily:'monospace', color:BLUE, fontWeight:700 }}>{r.id}</span>
                <span style={{ fontSize:12, color:TEXT, marginLeft:8 }}>{r.title}</span>
              </div>
              <StatusBadge s={r.status} />
              <span style={{ fontSize:10, color:GRAY, textTransform:'uppercase' }}>{MOD_LABEL[r.module]||r.module}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Advanced Search Modal ─────────────────────────────────────
function AdvancedModal({ onClose, onResults, availableMods }) {
  // Default to first available module
  const defaultMod = availableMods && availableMods.length > 0 ? availableMods[0] : 'documents';
  const [mod,        setMod]        = useState(defaultMod);
  const [conditions, setConditions] = useState([{ field:(SEARCH_FIELDS_CONFIG[defaultMod]||[])[0]?.key||'title', op:'contains', value:'' }]);
  const [sortField,  setSortField]  = useState('updated_at');
  const [sortOrder,  setSortOrder]  = useState('DESC');
  const [limit,      setLimit]      = useState(100);
  const [loading,    setLoading]    = useState(false);
  const { addToast } = useToast();
  // Fields come from the centralized search config — no hardcoding in this component
  const fields = SEARCH_FIELDS_CONFIG[mod] || [];

  const addRow = () => setConditions(c => [...c, { field: fields[0]?.key||'title', op:'contains', value:'' }]);
  const delRow = (i) => setConditions(c => c.filter((_,j) => j !== i));
  const upd    = (i, k, v) => setConditions(c => c.map((x,j) => j===i ? { ...x, [k]:v } : x));

  const run = async () => {
    const valid = conditions.filter(c => c.field && c.op && (c.value!==''||c.op==='is_empty'||c.op==='not_empty'));
    if (!valid.length) { addToast('Add at least one condition', 'warning'); return; }
    setLoading(true);
    try {
      const { data } = await searchAPI.advanced({ module:mod, conditions:valid, sortField, sortOrder, limit });
      const advPayload = data?.data || data || {};
      // Backend returns { success, data: hits_array, pagination }
      const advHits = Array.isArray(advPayload) ? advPayload :
                      Array.isArray(advPayload.hits) ? advPayload.hits :
                      Array.isArray(data?.data) ? data.data : [];
      onResults(advHits, mod);
    } catch(e) { addToast('Search failed: '+e.message, 'error'); }
    finally { setLoading(false); }
  };

  return (
    <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.45)', zIndex:999990, display:'flex', alignItems:'center', justifyContent:'center' }}>
      <div style={{ background:'#fff', borderRadius:8, width:'min(700px,96vw)', maxHeight:'92vh', display:'flex', flexDirection:'column', boxShadow:'0 20px 60px rgba(0,0,0,0.22)' }}>
        <div style={{ padding:'13px 18px', background:BLUE, borderRadius:'8px 8px 0 0', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
          <div>
            <div style={{ fontSize:14, fontWeight:700, color:'#fff' }}>Advanced Search — Find Item Revisions</div>
            <div style={{ fontSize:11, color:'rgba(255,255,255,0.65)' }}>Search with multiple conditions across all fields</div>
          </div>
          <button onClick={onClose} style={{ background:'none', border:'none', color:'rgba(255,255,255,0.8)', fontSize:20, cursor:'pointer' }}>×</button>
        </div>
        <div style={{ flex:1, overflowY:'auto', padding:20 }}>
          <div style={{ marginBottom:18 }}>
            <div style={{ fontSize:11, fontWeight:600, color:GRAY, textTransform:'uppercase', letterSpacing:0.5, marginBottom:8 }}>Search In</div>
            <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
              {(availableMods || ALL_ADV_MOD_LIST).filter(m => ADV_FIELDS[m]?.length).map(m => (
                <button key={m} onClick={() => { setMod(m); setConditions([{ field:ADV_FIELDS[m][0]?.key||'title', op:'contains', value:'' }]); }}
                  style={{ padding:'5px 14px', fontSize:12, borderRadius:4, cursor:'pointer', fontWeight: mod===m?600:400,
                    border: `1px solid ${mod===m ? BLUE : BORDER}`,
                    background: mod===m ? BLUE : '#fff',
                    color: mod===m ? '#fff' : GRAY }}>
                  {MOD_LABEL[m]}
                </button>
              ))}
            </div>
          </div>
          <div style={{ border:`1px solid ${BORDER}`, borderRadius:6, overflow:'hidden', marginBottom:16 }}>
            <div style={{ background:'#f8fafc', padding:'8px 14px', borderBottom:`1px solid ${BORDER}`, display:'flex', gap:8, alignItems:'center' }}>
              <span style={{ fontSize:11, fontWeight:600, color:GRAY, flex:1 }}>Search Criteria</span>
              <button onClick={addRow} style={{ fontSize:11, padding:'3px 12px', background:BLUE, color:'#fff', border:'none', borderRadius:4, cursor:'pointer' }}>+ Add Row</button>
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 140px 1fr 28px', gap:1, background:BORDER }}>
              {['Field','Operator','Value',''].map(h => (
                <div key={h} style={{ background:'#f8fafc', padding:'6px 10px', fontSize:10, fontWeight:700, color:GRAY, textTransform:'uppercase' }}>{h}</div>
              ))}
            </div>
            {conditions.map((cond, i) => {
              const fieldMeta = fields.find(f => f.key === cond.field);
              const isDateField   = fieldMeta?.type === 'date';
              const isNumberField = fieldMeta?.type === 'number';
              const opsForField   = isDateField
                ? DATE_OPS
                : isNumberField
                  ? NUM_OPS
                  : (fieldMeta?.noEmpty ? ADV_OPS_NO_EMPTY : ADV_OPS);
              return (
                <div key={i} style={{ display:'grid', gridTemplateColumns:'1fr 140px 1fr 28px', gap:1, background:BORDER, borderTop:`1px solid ${BORDER}` }}>
                  <div style={{ background:'#fff', padding:5 }}>
                    <select value={cond.field} onChange={e => {
                      const newMeta = fields.find(f => f.key === e.target.value);
                      const defaultOp = newMeta?.type === 'date' ? 'after' : 'contains';
                      upd(i,'field',e.target.value);
                      upd(i,'op',defaultOp);
                    }}
                      style={{ width:'100%', padding:'5px 8px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT }}>
                      {fields.map(f => <option key={f.key} value={f.key}>{f.label}</option>)}
                    </select>
                  </div>
                  <div style={{ background:'#fff', padding:5 }}>
                    <select value={cond.op} onChange={e => upd(i,'op',e.target.value)}
                      style={{ width:'100%', padding:'5px 8px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT }}>
                      {opsForField.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
                    </select>
                  </div>
                  <div style={{ background:'#fff', padding:5 }}>
                    {(cond.op==='is_empty'||cond.op==='not_empty') ? (
                      <div style={{ padding:'5px 8px', fontSize:11, color:MUTED, fontStyle:'italic' }}>— no value needed —</div>
                    ) : isDateField ? (
                      <input type="date" value={cond.value} onChange={e => upd(i,'value',e.target.value)}
                        style={{ width:'100%', padding:'5px 8px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT, boxSizing:'border-box' }} />
                    ) : isNumberField ? (
                      <input type="number" value={cond.value} onChange={e => upd(i,'value',e.target.value)}
                        placeholder={`Enter ${fieldMeta?.label||'number'}…`}
                        style={{ width:'100%', padding:'5px 8px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT, boxSizing:'border-box' }} />
                    ) : fieldMeta?.type === 'select' ? (
                      <select value={cond.value} onChange={e => upd(i,'value',e.target.value)}
                        style={{ width:'100%', padding:'5px 8px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT }}>
                        <option value="">— select —</option>
                        {fieldMeta.opts.map(o => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <input value={cond.value} onChange={e => upd(i,'value',e.target.value)}
                        placeholder={`Enter ${fieldMeta?.label||'value'}…`}
                        style={{ width:'100%', padding:'5px 8px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT, boxSizing:'border-box' }} />
                    )}
                  </div>
                  <div style={{ background:'#fff', padding:5, display:'flex', alignItems:'center', justifyContent:'center' }}>
                    {conditions.length > 1 && (
                      <button onClick={() => delRow(i)} style={{ background:'none', border:'none', color:'#ef4444', cursor:'pointer', fontSize:16, lineHeight:1 }}>×</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <div style={{ flex:1, minWidth:160 }}>
              <label style={{ fontSize:11, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:4 }}>Sort By</label>
              <select value={sortField} onChange={e => setSortField(e.target.value)}
                style={{ width:'100%', padding:'6px 9px', border:`1px solid ${BORDER}`, borderRadius:5, fontSize:12 }}>
                <option value="updated_at">Updated Date</option>
                <option value="created_at">Created Date</option>
                <option value="title">Title</option>
                <option value="name">Name</option>
                <option value="status">Status</option>
                {['quality','capa','issues'].includes(mod) && <option value="severity">Severity</option>}
                {mod==='change' && <option value="priority">Priority</option>}
              </select>
            </div>
            <div style={{ minWidth:120 }}>
              <label style={{ fontSize:11, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:4 }}>Order</label>
              <select value={sortOrder} onChange={e => setSortOrder(e.target.value)}
                style={{ width:'100%', padding:'6px 9px', border:`1px solid ${BORDER}`, borderRadius:5, fontSize:12 }}>
                <option value="DESC">Newest first</option>
                <option value="ASC">Oldest first</option>
              </select>
            </div>
            <div style={{ minWidth:90 }}>
              <label style={{ fontSize:11, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:4 }}>Max Results</label>
              <select value={limit} onChange={e => setLimit(parseInt(e.target.value))}
                style={{ width:'100%', padding:'6px 9px', border:`1px solid ${BORDER}`, borderRadius:5, fontSize:12 }}>
                {[20,50,100,200,500].map(n => <option key={n} value={n}>{n} items</option>)}
              </select>
            </div>
          </div>
        </div>
        <div style={{ padding:'12px 18px', borderTop:`1px solid ${BORDER}`, display:'flex', justifyContent:'flex-end', gap:8, background:'#f8fafc', borderRadius:'0 0 8px 8px' }}>
          <button onClick={onClose} style={{ padding:'7px 18px', border:`1px solid ${BORDER}`, borderRadius:5, background:'#fff', cursor:'pointer', fontSize:13 }}>Cancel</button>
          <button onClick={run} disabled={loading}
            style={{ padding:'7px 24px', border:'none', borderRadius:5, background:BLUE, color:'#fff', cursor:loading?'wait':'pointer', fontSize:13, fontWeight:600 }}>
            {loading ? 'Searching…' : 'Search'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Full Results Page ─────────────────────────────────────────
// FIX: query/results are now props, search bar directly runs new search via onSearch
function ResultsPage({ query, results, loading, onClose, onOpen, onPin, isPinned, onExport, exporting, onAdvanced, onSearch }) {
  // FIX: local refine text is separate from the top-level query
  // When user types here we call onSearch after debounce — this replaces the top-bar search
  const [refine,    setRefine]    = useState('');
  const [filter,    setFilter]    = useState('all');   // module filter
  const [sortBy,    setSortBy]    = useState('relevance');
  const [statusF,   setStatusF]   = useState('all');
  const [severityF, setSeverityF] = useState('all');
  const [dateFrom,  setDateFrom]  = useState('');
  const [dateTo,    setDateTo]    = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const debRef = useRef(null);

  // Sync refine bar when parent query changes (e.g. coming from saved search)
  useEffect(() => { setRefine(query||''); }, [query]);

  // FIX: when refine changes, debounce and call onSearch so the backend re-fetches
  const handleRefineChange = (val) => {
    setRefine(val);
    clearTimeout(debRef.current);
    debRef.current = setTimeout(() => {
      if (val.trim() !== query.trim()) onSearch(val.trim());
    }, 300);
  };

  // Clear refine + trigger empty search to reload all
  const clearRefine = () => {
    setRefine('');
    clearTimeout(debRef.current);
    onSearch('');
  };

  // FIX: client-side filter only applies module + sort + status/severity/date
  // The text search is always server-side (via onSearch)
  const filtered = useMemo(() => {
    let r = results;
    // Module filter
    if (filter !== 'all') r = r.filter(x => x.module === filter);
    // Status filter
    if (statusF !== 'all') r = r.filter(x => (x.status||'').toLowerCase() === statusF.toLowerCase());
    // Severity filter
    if (severityF !== 'all') r = r.filter(x => (x.severity||'').toLowerCase() === severityF.toLowerCase());
    // Date from/to
    if (dateFrom) r = r.filter(x => x.updatedAt && new Date(x.updatedAt) >= new Date(dateFrom));
    if (dateTo)   r = r.filter(x => x.updatedAt && new Date(x.updatedAt) <= new Date(dateTo + 'T23:59:59'));
    // Sort
    if (sortBy === 'title')  r = [...r].sort((a,b) => (a.title||'').localeCompare(b.title||''));
    if (sortBy === 'date')   r = [...r].sort((a,b) => new Date(b.updatedAt||0) - new Date(a.updatedAt||0));
    if (sortBy === 'module') r = [...r].sort((a,b) => (a.module||'').localeCompare(b.module||''));
    return r;
  }, [results, filter, sortBy, statusF, severityF, dateFrom, dateTo]);

  const counts = useMemo(() => results.reduce((acc,r) => { acc[r.module]=(acc[r.module]||0)+1; return acc; }, {}), [results]);

  // Collect unique statuses & severities from current results for filter dropdowns
  const statuses   = useMemo(() => [...new Set(results.map(r => r.status).filter(Boolean))].sort(), [results]);
  const severities = useMemo(() => [...new Set(results.map(r => r.severity).filter(Boolean))].sort(), [results]);

  // Export with current module filter
  const handleExport = () => onExport(filter !== 'all' ? filter : undefined);

  const hasActiveFilters = statusF !== 'all' || severityF !== 'all' || dateFrom || dateTo;

  return (
    <div style={{ position:'fixed', inset:0, zIndex:9900, background:'#f1f5f9', display:'flex', flexDirection:'column' }}>
      {/* Top bar */}
      <div style={{ background:BLUE, padding:'10px 18px', display:'flex', alignItems:'center', gap:10, boxShadow:'0 2px 8px rgba(0,0,0,0.2)' }}>
        <button onClick={onClose} title="Back"
          style={{ background:'rgba(255,255,255,0.15)', border:'1px solid rgba(255,255,255,0.3)', borderRadius:6, color:'#fff', fontSize:16, cursor:'pointer', width:32, height:32, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>←</button>
        {/* FIX: This search bar is now the real search — triggers server fetch */}
        <div style={{ flex:1, position:'relative' }}>
          <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'rgba(255,255,255,0.55)', fontSize:13, pointerEvents:'none' }}>
            {loading ? '⟳' : '🔍'}
          </span>
          <input value={refine} onChange={e => handleRefineChange(e.target.value)}
            onKeyDown={e => { if(e.key==='Enter') { clearTimeout(debRef.current); onSearch(refine.trim()); } }}
            placeholder="Search results… (type to refine, Enter to search)"
            style={{ width:'100%', paddingLeft:32, paddingRight: refine?32:12, height:36, fontSize:13, border:'none', borderRadius:6,
              background:'rgba(255,255,255,0.18)', color:'#fff', outline:'none', boxSizing:'border-box' }} />
          {refine && (
            <button onClick={clearRefine}
              style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', color:'rgba(255,255,255,0.7)', cursor:'pointer', fontSize:18, lineHeight:1, padding:0 }}>×</button>
          )}
        </div>
        <button onClick={() => setShowFilters(v => !v)}
          style={{ padding:'5px 12px', background: hasActiveFilters ? '#fff' : 'rgba(255,255,255,0.15)',
            border:'1px solid rgba(255,255,255,0.3)', borderRadius:5, color: hasActiveFilters ? BLUE : '#fff',
            fontSize:12, cursor:'pointer', fontWeight:600, whiteSpace:'nowrap', flexShrink:0 }}>
          {hasActiveFilters ? '⬤ Filters' : '⚙ Filters'}
        </button>
        <button onClick={onAdvanced}
          style={{ padding:'5px 12px', background:'rgba(255,255,255,0.15)', border:'1px solid rgba(255,255,255,0.3)', borderRadius:5, color:'#fff', fontSize:12, cursor:'pointer', fontWeight:600, whiteSpace:'nowrap', flexShrink:0 }}>
          Advanced
        </button>
        <button onClick={handleExport} disabled={exporting}
          style={{ padding:'5px 12px', background:'rgba(255,255,255,0.15)', border:'1px solid rgba(255,255,255,0.3)', borderRadius:5, color:'#fff', fontSize:12, cursor:'pointer', whiteSpace:'nowrap', flexShrink:0 }}>
          {exporting ? 'Exporting…' : '⬇ CSV'}
        </button>
        <span style={{ color:'rgba(255,255,255,0.75)', fontSize:12, whiteSpace:'nowrap', flexShrink:0 }}>
          {loading ? 'Searching…' : `${filtered.length} / ${results.length} results`}
        </span>
      </div>

      {/* Filters bar */}
      {showFilters && (
        <div style={{ background:'#fff', padding:'10px 18px', borderBottom:`1px solid ${BORDER}`, display:'flex', gap:12, flexWrap:'wrap', alignItems:'flex-end' }}>
          <div>
            <label style={{ fontSize:10, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:3 }}>Status</label>
            <select value={statusF} onChange={e => setStatusF(e.target.value)}
              style={{ padding:'5px 9px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT, minWidth:120 }}>
              <option value="all">All Statuses</option>
              {statuses.map(s => <option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}
            </select>
          </div>
          {severities.length > 0 && (
            <div>
              <label style={{ fontSize:10, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:3 }}>Severity</label>
              <select value={severityF} onChange={e => setSeverityF(e.target.value)}
                style={{ padding:'5px 9px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT, minWidth:100 }}>
                <option value="all">All</option>
                {severities.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          )}
          <div>
            <label style={{ fontSize:10, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:3 }}>Updated From</label>
            <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)}
              style={{ padding:'5px 9px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT }} />
          </div>
          <div>
            <label style={{ fontSize:10, fontWeight:600, color:GRAY, textTransform:'uppercase', display:'block', marginBottom:3 }}>Updated To</label>
            <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)}
              style={{ padding:'5px 9px', border:`1px solid ${BORDER}`, borderRadius:4, fontSize:12, color:TEXT }} />
          </div>
          {hasActiveFilters && (
            <button onClick={() => { setStatusF('all'); setSeverityF('all'); setDateFrom(''); setDateTo(''); }}
              style={{ padding:'5px 12px', border:`1px solid #ef4444`, borderRadius:4, background:'#fff', color:'#ef4444', fontSize:12, cursor:'pointer' }}>
              ✕ Clear Filters
            </button>
          )}
        </div>
      )}

      <div style={{ display:'flex', flex:1, overflow:'hidden' }}>
        {/* Left sidebar */}
        <div style={{ width:190, background:'#fff', borderRight:`1px solid ${BORDER}`, overflowY:'auto', flexShrink:0, padding:12 }}>
          <div style={{ fontSize:10, fontWeight:700, color:MUTED, textTransform:'uppercase', marginBottom:8, letterSpacing:0.5 }}>Module</div>
          {[{id:'all',label:'All Results',count:results.length}, ...ALL_MOD_LIST.filter(m=>counts[m]).map(m=>({id:m,label:MOD_LABEL[m],count:counts[m]}))].map(item => (
            <div key={item.id} onClick={() => setFilter(item.id)}
              style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 8px', borderRadius:5, cursor:'pointer', marginBottom:2,
                background: filter===item.id ? BLUE_L : 'transparent',
                color: filter===item.id ? BLUE : TEXT,
                fontWeight: filter===item.id ? 600 : 400 }}
              onMouseOver={e => { if(filter!==item.id) e.currentTarget.style.background='#f8fafc'; }}
              onMouseOut={e => { if(filter!==item.id) e.currentTarget.style.background='transparent'; }}>
              <span style={{ fontSize:12, flex:1 }}>{item.label}</span>
              <span style={{ fontSize:10, padding:'1px 6px', borderRadius:8, background: filter===item.id?BLUE_B:'#f1f5f9', color: filter===item.id?BLUE:GRAY }}>{item.count}</span>
            </div>
          ))}

          <div style={{ fontSize:10, fontWeight:700, color:MUTED, textTransform:'uppercase', marginTop:16, marginBottom:8 }}>Sort By</div>
          {[{v:'relevance',l:'Relevance'},{v:'title',l:'Title'},{v:'date',l:'Date'},{v:'module',l:'Module'}].map(s => (
            <div key={s.v} onClick={() => setSortBy(s.v)}
              style={{ padding:'5px 8px', borderRadius:5, cursor:'pointer', marginBottom:2, fontSize:12,
                background: sortBy===s.v ? BLUE_L : 'transparent',
                color: sortBy===s.v ? BLUE : GRAY, fontWeight: sortBy===s.v?600:400 }}
              onMouseOver={e => { if(sortBy!==s.v) e.currentTarget.style.background='#f8fafc'; }}
              onMouseOut={e => { if(sortBy!==s.v) e.currentTarget.style.background='transparent'; }}>
              {s.l}
            </div>
          ))}
        </div>

        {/* Results list */}
        <div style={{ flex:1, overflowY:'auto', padding:16 }}>
          {loading && (
            <div style={{ textAlign:'center', padding:40, color:MUTED }}>
              <div style={{ fontSize:24, marginBottom:8, animation:'spin 1s linear infinite' }}>⟳</div>
              <div style={{ fontSize:13, color:GRAY }}>Searching…</div>
            </div>
          )}
          {!loading && filtered.length === 0 && results.length > 0 && (
            <div style={{ textAlign:'center', padding:40, color:MUTED }}>
              <div style={{ fontSize:24, marginBottom:8 }}>🔍</div>
              <div style={{ fontSize:14, fontWeight:500, color:GRAY }}>No results match your active filters</div>
              <div style={{ fontSize:12, color:MUTED, marginTop:6 }}>Try changing module, status, or date filters</div>
            </div>
          )}
          {!loading && results.length === 0 && (
            <div style={{ textAlign:'center', padding:40, color:MUTED }}>
              <div style={{ fontSize:24, marginBottom:8 }}>😕</div>
              <div style={{ fontSize:14, fontWeight:500, color:GRAY }}>No results found</div>
              <div style={{ fontSize:12, color:MUTED, marginTop:6 }}>Try a different search term or use Advanced Search</div>
            </div>
          )}
          {!loading && filtered.map((item, i) => (
            <div key={`${item.module}-${item.id}-${i}`} onClick={() => onOpen(item)}
              style={{ display:'flex', gap:12, padding:'12px 16px', background:'#fff', border:`1px solid ${BORDER}`, borderRadius:7, marginBottom:7, cursor:'pointer', transition:'box-shadow 0.15s, border-color 0.15s' }}
              onMouseOver={e => { e.currentTarget.style.boxShadow='0 2px 12px rgba(26,86,219,0.1)'; e.currentTarget.style.borderColor=BLUE_B; }}
              onMouseOut={e => { e.currentTarget.style.boxShadow='none'; e.currentTarget.style.borderColor=BORDER; }}>
              <div style={{ width:140, flexShrink:0 }}>
                <div style={{ fontSize:11, fontFamily:'monospace', fontWeight:700, color:BLUE }}>{item.id}</div>
                {item.rev && <div style={{ fontSize:10, color:MUTED }}>Rev: {item.rev}</div>}
                <div style={{ fontSize:9, marginTop:3, padding:'1px 6px', borderRadius:4, display:'inline-block', background:BLUE_L, color:BLUE, fontWeight:600, textTransform:'uppercase' }}>{MOD_LABEL[item.module]||item.module}</div>
              </div>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontSize:13, fontWeight:600, color:TEXT, marginBottom:3 }}>{item.title}</div>
                {item.description && <div style={{ fontSize:11, color:GRAY, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{item.description}</div>}
                <div style={{ display:'flex', gap:10, marginTop:5, flexWrap:'wrap', alignItems:'center' }}>
                  {item.owner && <span style={{ fontSize:10, color:MUTED }}>👤 {item.owner}</span>}
                  {item.type && <span style={{ fontSize:10, color:MUTED }}>📋 {item.type}</span>}
                  {item.severity && <span style={{ fontSize:10, color:'#ef4444', fontWeight:600, padding:'1px 6px', background:'#fee2e2', borderRadius:8 }}>⚠ {item.severity}</span>}
                  {item.updatedAt && <span style={{ fontSize:10, color:MUTED }}>🕐 {new Date(item.updatedAt).toLocaleDateString()}</span>}
                </div>
              </div>
              <div style={{ display:'flex', flexDirection:'column', alignItems:'flex-end', gap:6, flexShrink:0 }}>
                {item.status && <StatusBadge s={item.status} />}
                <button onClick={e => { e.stopPropagation(); onPin(item); }}
                  style={{ background:'none', border:'none', fontSize:14, cursor:'pointer', color: isPinned(item)?BLUE:MUTED }}
                  title={isPinned(item)?'Unpin':'Pin'}>📌</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ── Main GlobalSearch ─────────────────────────────────────────
export default function GlobalSearch({ searchRef, onOpenItem }) {
  const { addToast } = useToast();
  const { user } = useAuth();
  const inputRef    = useRef(null);
  const debounce    = useRef(null);
  const hideTimer   = useRef(null);

  // Compute accessible modules for this tenant+user — used in sidebar and advanced search
  const MOD_LIST     = useMemo(() => getAccessibleModules(user, ALL_MOD_LIST),     [user]);
  const ADV_MOD_LIST = useMemo(() => getAccessibleModules(user, ALL_ADV_MOD_LIST), [user]);

  const [query,      setQuery]      = useState('');
  const [results,    setResults]    = useState([]);
  const [pageResults,setPageResults]= useState([]);
  const [loading,    setLoading]    = useState(false);
  const [pageLoading,setPageLoading]= useState(false);
  const [open,       setOpen]       = useState(false);
  const [preview,    setPreview]    = useState(null);
  const [showFull,   setShowFull]   = useState(false);
  const [showAdv,    setShowAdv]    = useState(false);
  const [advResults, setAdvResults] = useState(null);
  const [advMod,     setAdvMod]     = useState('');
  const [whereItem,  setWhereItem]  = useState(null);
  const [panel,      setPanel]      = useState(null);
  const [showSave,   setShowSave]   = useState(false);
  const [saveName,   setSaveName]   = useState('');
  const [exporting,  setExporting]  = useState(false);

  const [pins,    setPins]    = useState([]);
  const [saved,   setSaved]   = useState([]);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    searchAPI.getPins().then(r => setPins(r.data?.data||[])).catch(()=>{});
    searchAPI.getSaved().then(r => setSaved(r.data?.data||[])).catch(()=>{});
    searchAPI.getHistory().then(r => setHistory(r.data?.data||[])).catch(()=>{});
  }, []);

  // Ctrl+K shortcut
  useEffect(() => {
    const h = e => {
      if ((e.ctrlKey||e.metaKey) && e.key==='k') { e.preventDefault(); inputRef.current?.focus(); setOpen(true); }
      if (e.key==='Escape') { setOpen(false); setPreview(null); setPanel(null); }
    };
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, []);

  // Close on outside click
  useEffect(() => {
    const h = e => {
      const popup = document.getElementById('plm-preview');
      if (popup?.contains(e.target)) return;
      if (searchRef?.current?.contains(e.target)) return;
      setOpen(false); setPreview(null); setPanel(null);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [searchRef]);

  // Debounced suggest search (top bar dropdown)
  useEffect(() => {
    clearTimeout(debounce.current);
    if (!query || query.trim().length < 1) { setResults([]); return; }
    debounce.current = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await searchAPI.search(query.trim(), {}, 'suggest');
        // searchAll returns { hits, grouped, totalHits } — extract hits array
        const payload = data?.data || data || [];
        const items = Array.isArray(payload) ? payload : (payload.hits || []);
        setResults(items);
        setOpen(true);
        searchAPI.logHistory({ query:query.trim(), resultCount:items.length }).catch(()=>{});
        setHistory(prev => [{ query:query.trim(), result_count:items.length }, ...prev.filter(h=>h.query!==query.trim())].slice(0,10));
      } catch { setResults([]); }
      finally { setLoading(false); }
    }, 200);
  }, [query]);

  // Open item
  const openItem = useCallback((item) => {
    setQuery(''); setResults([]); setOpen(false); setPreview(null); setPanel(null);
    setShowFull(false); setAdvResults(null); setPageResults([]);
    // Ensure rawId is set — DetailPage uses it to fetch full object from PG API
    const enriched = { ...item, rawId: item.rawId || item._id || item.id };
    onOpenItem(enriched);
  }, [onOpenItem]);

  // FIX: Fetch full page results — called both on initial open AND when refine changes in ResultsPage
  const fetchPageResults = useCallback(async (q) => {
    const searchQ = (q !== undefined ? q : query).trim();
    setPageLoading(true);
    try {
      const { data } = await searchAPI.search(searchQ || '*', {}, 'page');
      const payload2 = data?.data || data || [];
      setPageResults(Array.isArray(payload2) ? payload2 : (payload2.hits || []));
    } catch { setPageResults([]); }
    finally { setPageLoading(false); }
  }, [query]);

  // Open full page
  const openFullPage = useCallback(async (q) => {
    const searchQ = (q !== undefined ? q : query).trim();
    setOpen(false); setPreview(null); setPanel(null);
    if (q !== undefined) setQuery(q);
    // FIXED: only skip re-fetch if we JUST opened advanced results (advResults set)
    // Don't skip if user is doing a fresh search from top-bar
    setShowFull(true);
    if (advResults !== null && q === undefined) return; // keep adv results if no new query
    setAdvResults(null); // clear adv results when doing fresh search
    setAdvMod('');
    await fetchPageResults(searchQ);
  }, [query, advResults, fetchPageResults]);

  // FIX: Called from ResultsPage when user types in its search bar
  // Must clear advResults so stale advanced search doesn't persist
  const handlePageSearch = useCallback(async (newQ) => {
    setQuery(newQ);
    setAdvResults(null); // FIXED: clear advanced results when user types new search
    setAdvMod('');
    setPageLoading(true);
    try {
      const { data } = await searchAPI.search(newQ.trim() || '*', {}, 'page');
      const payload3 = data?.data || data || [];
      setPageResults(Array.isArray(payload3) ? payload3 : (payload3.hits || []));
    } catch { setPageResults([]); }
    finally { setPageLoading(false); }
  }, []);

  // Pin toggle
  const togglePin = useCallback(async (item) => {
    const already = pins.find(p => p.entity_id===item.id && p.module===item.module);
    if (already) {
      await searchAPI.removePin(item.id, item.module).catch(()=>{});
      setPins(p => p.filter(x => !(x.entity_id===item.id && x.module===item.module)));
      addToast('Unpinned', 'info');
    } else {
      await searchAPI.addPin({ entityId:item.id, entityType:item.module, title:item.title, number:item.number||item.id, module:item.module }).catch(()=>{});
      setPins(p => [{ entity_id:item.id, title:item.title, module:item.module, pinned_at:new Date() }, ...p]);
      addToast('📌 Pinned: '+item.title, 'success');
    }
    setPreview(null);
  }, [pins, addToast]);

  const isPinned = useCallback((item) => pins.some(p => p.entity_id===item.id && p.module===item.module), [pins]);
  const copyId   = useCallback((item) => { navigator.clipboard.writeText(item.id).then(()=>addToast('Copied: '+item.id,'success')).catch(()=>{}); setPreview(null); }, [addToast]);

  // FIXED: Export — handle blob errors, pass correct query, ensure module filter works
  const doExport = useCallback(async (modFilter) => {
    const rawQ = (query||'').trim();
    setExporting(true);
    try {
      const filters = {};
      if (modFilter && modFilter !== 'all') filters.module = modFilter;
      // Pass '*' as q when empty to avoid server treating empty q differently
      const exportQ = rawQ || '';
      const resp = await searchAPI.exportCsv(exportQ, filters);

      // Check if response is actually an error JSON blob
      if (resp.data instanceof Blob && resp.data.type && resp.data.type.includes('application/json')) {
        const text = await resp.data.text();
        let errMsg = 'Export failed';
        try { errMsg = JSON.parse(text)?.error || errMsg; } catch {}
        addToast('Export failed: ' + errMsg, 'error');
        return;
      }

      const label = modFilter && modFilter !== 'all' ? (MOD_LABEL[modFilter]||modFilter) : 'all';
      downloadCsv(resp, `plm-${label}-${(rawQ||'all').replace(/[^a-z0-9]/gi,'-')}-${Date.now()}.csv`);
      addToast('✅ CSV downloaded', 'success');
    } catch(e) {
      const msg = e?.response?.data?.error || e?.message || 'unknown error';
      addToast('Export failed: ' + msg, 'error');
    }
    finally { setExporting(false); }
  }, [query, addToast]);

  // Save search
  const doSave = useCallback(async () => {
    if (!saveName.trim()||!query) return;
    try {
      const { data } = await searchAPI.saveSearch({ name:saveName.trim(), query, module:'all' });
      setSaved(p => [data?.data||data, ...p]);
      addToast('Saved: '+saveName, 'success');
      setSaveName(''); setShowSave(false);
    } catch { addToast('Save failed','error'); }
  }, [saveName, query, addToast]);

  const deleteSaved = useCallback(async (id) => {
    await searchAPI.deleteSaved(id).catch(()=>{});
    setSaved(p => p.filter(s=>s.id!==id));
  }, []);

  const showHover = useCallback((item, e) => {
    clearTimeout(hideTimer.current);
    const rect = e.currentTarget.getBoundingClientRect();
    hideTimer.current = setTimeout(() => setPreview({ item, rect }), 350);
  }, []);
  const hideHover = useCallback(() => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      const popup = document.getElementById('plm-preview');
      if (!popup?.matches(':hover')) setPreview(null);
    }, 180);
  }, []);

  const grouped = useMemo(() => results.reduce((acc,r) => { (acc[r.module]=acc[r.module]||[]).push(r); return acc; }, {}), [results]);

  // FIXED: advResults is only used when explicitly set (advanced search mode)
  // When user searches again in ResultsPage, advResults is cleared so pageResults is used
  const allPageResults = advResults !== null ? advResults : pageResults;
  const showDrop = open && !showFull;

  return (
    <>
    <div className="topbar-search" ref={searchRef} style={{ position:'relative', overflow:'visible' }}>
      <span style={{ position:'absolute', left:9, top:'50%', transform:'translateY(-50%)', color:'rgba(255,255,255,0.5)', fontSize:13, pointerEvents:'none' }}>
        {loading ? '⟳' : '🔍'}
      </span>
      <input ref={inputRef} value={query}
        onChange={e => { setQuery(e.target.value); setAdvResults(null); if(e.target.value) setOpen(true); else setOpen(false); }}
        onFocus={() => { if(query) setOpen(true); }}
        onKeyDown={e => {
        if (e.key==='Enter' && query.trim()) {
          openFullPage();
          // Clear the top search bar after opening full results — user can type next search
          setTimeout(() => setQuery(''), 10);
        }
      }}
        placeholder="Search all modules… (Ctrl+K)"
        style={{ paddingLeft:30, paddingRight: query ? 32 : 12 }}
      />
      {query && (
        <button onClick={() => { setQuery(''); setResults([]); setOpen(false); setAdvResults(null); setPageResults([]); }}
          style={{ position:'absolute', right:7, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', color:'rgba(255,255,255,0.6)', cursor:'pointer', fontSize:18, lineHeight:1 }}>×</button>
      )}

      {/* Dropdown */}
      {showDrop && (
        <div style={{ position:'absolute', top:'calc(100% + 6px)', left:0, right:0, background:'#fff', border:`1px solid ${BORDER}`, borderRadius:8, boxShadow:'0 12px 40px rgba(0,0,0,0.16)', zIndex:9000, maxHeight:500, overflowY:'auto' }}>
          {/* Toolbar */}
          <div style={{ display:'flex', gap:5, padding:'8px 12px 6px', borderBottom:`1px solid #f1f5f9`, flexWrap:'wrap' }}>
            <button onClick={() => setShowAdv(true)} style={{ padding:'4px 12px', fontSize:11, border:`1px solid ${BLUE}`, borderRadius:4, background:BLUE, color:'#fff', cursor:'pointer', fontWeight:600 }}>⚙ Advanced</button>
            {[{id:'pins',l:'📌 Pinned'},{id:'saved',l:'🔖 Saved'},{id:'history',l:'🕐 History'}].map(b => (
              <button key={b.id} onClick={() => setPanel(panel===b.id?null:b.id)}
                style={{ padding:'4px 10px', fontSize:11, border:`1px solid ${panel===b.id?BLUE:BORDER}`, borderRadius:4, background:panel===b.id?BLUE_L:'#fff', color:panel===b.id?BLUE:GRAY, cursor:'pointer' }}>
                {b.l}
              </button>
            ))}
          </div>

          {/* Panels */}
          {panel==='pins' && (
            <div style={{ padding:'6px 0' }}>
              <div style={{ padding:'4px 14px 2px', fontSize:10, fontWeight:700, color:MUTED, textTransform:'uppercase' }}>Pinned Items</div>
              {!pins.length && <div style={{ padding:'12px 14px', fontSize:12, color:MUTED, textAlign:'center' }}>No pinned items — hover any result and click 📌</div>}
              {pins.map((p,i) => {
                const item = { id:p.entity_id, rawId:p.entity_id, title:p.entity_title||p.title||p.entity_id, module:p.module };
                return (
                  <div key={i} style={{ display:'flex', gap:10, padding:'7px 14px', cursor:'pointer', alignItems:'center' }}
                    onMouseOver={e => e.currentTarget.style.background=BLUE_L} onMouseOut={e => e.currentTarget.style.background='transparent'}
                    onMouseEnter={e => showHover(item, e)} onMouseLeave={hideHover}>
                    <div style={{ flex:1, minWidth:0 }} onClick={() => openItem(item)}>
                      <span style={{ fontSize:11, fontFamily:'monospace', color:BLUE, fontWeight:700 }}>{p.entity_id}</span>
                      <span style={{ fontSize:12, color:TEXT, marginLeft:8 }}>{p.entity_title||p.title||p.entity_id}</span>
                    </div>
                    <span style={{ fontSize:9, color:GRAY, textTransform:'uppercase', flexShrink:0 }}>{MOD_LABEL[p.module]||p.module}</span>
                    <button onClick={() => togglePin(item)} style={{ background:'none', border:'none', color:BLUE, cursor:'pointer', fontSize:12, flexShrink:0 }}>×</button>
                  </div>
                );
              })}
            </div>
          )}

          {panel==='saved' && (
            <div style={{ padding:'6px 0' }}>
              <div style={{ padding:'4px 14px 2px', fontSize:10, fontWeight:700, color:MUTED, textTransform:'uppercase' }}>Saved Searches</div>
              {!saved.length && <div style={{ padding:'12px 14px', fontSize:12, color:MUTED, textAlign:'center' }}>No saved searches yet</div>}
              {saved.map((s,i) => (
                <div key={i} style={{ display:'flex', alignItems:'center', gap:8, padding:'7px 14px', borderBottom:`1px solid #f8fafc` }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:12, fontWeight:600, color:TEXT }}>{s.name}</div>
                    <div style={{ fontSize:10, color:MUTED }}>"{s.query}"</div>
                  </div>
                  <button onClick={() => { setQuery(s.query||''); setPanel(null); setOpen(true); openFullPage(s.query||''); }}
                    style={{ padding:'3px 10px', fontSize:11, border:'none', borderRadius:4, background:BLUE, color:'#fff', cursor:'pointer', fontWeight:600, flexShrink:0 }}>▶ Run</button>
                  <button onClick={() => deleteSaved(s.id)} style={{ background:'none', border:'none', color:'#ef4444', cursor:'pointer', fontSize:14 }}>🗑</button>
                </div>
              ))}
            </div>
          )}

          {panel==='history' && (
            <div style={{ padding:'6px 0' }}>
              <div style={{ display:'flex', justifyContent:'space-between', padding:'4px 14px 2px', alignItems:'center' }}>
                <span style={{ fontSize:10, fontWeight:700, color:MUTED, textTransform:'uppercase' }}>Search History</span>
                {history.length>0 && <button onClick={() => { searchAPI.clearHistory().catch(()=>{}); setHistory([]); }} style={{ background:'none', border:'none', color:MUTED, cursor:'pointer', fontSize:10 }}>Clear</button>}
              </div>
              {!history.length && <div style={{ padding:'12px 14px', fontSize:12, color:MUTED, textAlign:'center' }}>No history yet</div>}
              {history.map((h,i) => (
                <div key={i} onClick={() => { setQuery(h.query||''); setPanel(null); setOpen(true); }}
                  style={{ display:'flex', alignItems:'center', gap:10, padding:'7px 14px', cursor:'pointer' }}
                  onMouseOver={e => e.currentTarget.style.background=BLUE_L} onMouseOut={e => e.currentTarget.style.background='transparent'}>
                  <span style={{ fontSize:11, color:MUTED }}>🕐</span>
                  <span style={{ fontSize:12, color:TEXT, flex:1 }}>{h.query}</span>
                  {h.result_count!=null && <span style={{ fontSize:10, color:MUTED }}>{h.result_count} results</span>}
                </div>
              ))}
            </div>
          )}

          {/* Empty state */}
          {!query && !panel && (
            <div style={{ padding:'20px 14px', textAlign:'center', color:MUTED }}>
              <div style={{ fontSize:20, marginBottom:6 }}>🔍</div>
              <div style={{ fontSize:13, fontWeight:500, color:GRAY }}>Search all PLM modules</div>
              <div style={{ fontSize:11, marginTop:4, color:MUTED, lineHeight:1.8 }}>
                Documents · Parts · ECR · NCR · CAPA · Issues · Projects<br/>
                Type <strong>ncr</strong> for all NCRs · <strong>ecr</strong> for all ECRs<br/>
                Press <strong>Enter</strong> or click → to open full results page
              </div>
            </div>
          )}

          {loading && <div style={{ padding:'14px', textAlign:'center', color:MUTED, fontSize:12 }}>Searching…</div>}

          {/* Suggestion results */}
          {!loading && !panel && query && results.length > 0 && (
            <>
              {Object.entries(grouped).map(([mod, items]) => (
                <div key={mod}>
                  <div style={{ padding:'6px 14px 2px' }}>
                    <span style={{ fontSize:10, fontWeight:700, color:MUTED, textTransform:'uppercase' }}>{MOD_LABEL[mod]||mod} ({items.length})</span>
                  </div>
                  {items.map((item, i) => (
                    <div key={i}
                      style={{ display:'flex', alignItems:'center', gap:10, padding:'7px 14px', cursor:'pointer' }}
                      onMouseOver={e => e.currentTarget.style.background=BLUE_L}
                      onMouseOut={e => e.currentTarget.style.background='transparent'}
                      onMouseEnter={e => showHover(item, e)}
                      onMouseLeave={hideHover}
                      onClick={() => openItem(item)}>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                          <span style={{ fontSize:10, fontFamily:'monospace', fontWeight:700, color:BLUE, flexShrink:0 }}>{item.id}</span>
                          {item.rev && <span style={{ fontSize:10, color:MUTED, flexShrink:0 }}>rev {item.rev}</span>}
                          <span style={{ fontSize:12, fontWeight:500, color:TEXT, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{item.title}</span>
                        </div>
                        <div style={{ display:'flex', gap:8, marginTop:1, alignItems:'center' }}>
                          {item.owner && <span style={{ fontSize:10, color:MUTED }}>👤 {item.owner}</span>}
                          {item.status && <StatusBadge s={item.status} />}
                          {item.severity && <span style={{ fontSize:10, color:'#ef4444', fontWeight:600 }}>⚠ {item.severity}</span>}
                        </div>
                      </div>
                      <button onClick={e => { e.stopPropagation(); togglePin(item); }}
                        style={{ background:'none', border:'none', fontSize:13, cursor:'pointer', color:isPinned(item)?BLUE:MUTED, flexShrink:0, padding:'2px 4px' }}>📌</button>
                    </div>
                  ))}
                </div>
              ))}

              <div style={{ borderTop:`1px solid #f1f5f9` }}>
                <div onClick={() => openFullPage()}
                  style={{ padding:'9px 14px', fontSize:12, color:BLUE, fontWeight:600, cursor:'pointer', textAlign:'center' }}
                  onMouseOver={e => e.currentTarget.style.background=BLUE_L}
                  onMouseOut={e => e.currentTarget.style.background='transparent'}>
                  View all results for "{query}" →
                </div>
                <div style={{ display:'flex', gap:8, padding:'0 14px 9px', justifyContent:'center' }}>
                  <button onClick={() => setShowSave(true)}
                    style={{ fontSize:11, padding:'3px 12px', background:BLUE_L, color:BLUE, border:`1px solid ${BLUE_B}`, borderRadius:5, cursor:'pointer' }}>
                    🔖 Save Search
                  </button>
                  <button onClick={() => doExport()} disabled={exporting}
                    style={{ fontSize:11, padding:'3px 12px', background:'#f0fdf4', color:'#166534', border:'1px solid #bbf7d0', borderRadius:5, cursor:'pointer' }}>
                    {exporting?'…':'⬇ Export CSV'}
                  </button>
                </div>
              </div>
            </>
          )}

          {/* No results */}
          {!loading && !panel && query && results.length===0 && (
            <div style={{ padding:'20px 14px', textAlign:'center', color:MUTED }}>
              <div style={{ fontSize:20, marginBottom:6 }}>😕</div>
              <div style={{ fontSize:13, fontWeight:500, color:GRAY }}>No results for "{query}"</div>
              <div style={{ fontSize:11, marginTop:4 }}>
                Try a number, title, or use{' '}
                <button onClick={() => setShowAdv(true)} style={{ background:'none', border:'none', color:BLUE, cursor:'pointer', fontSize:11, fontWeight:600, textDecoration:'underline', padding:0 }}>Advanced Search</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>

    {/* Hover preview */}
    {preview && !showFull && (
      <div onMouseEnter={() => clearTimeout(hideTimer.current)} onMouseLeave={hideHover}>
        <HoverPreview
          item={preview.item} rect={preview.rect}
          pinned={isPinned(preview.item)} hideTimer={hideTimer}
          onOpen={openItem} onPin={togglePin} onCopy={copyId}
          onWhereUsed={item => { setWhereItem(item); setPreview(null); }}
        />
      </div>
    )}

    {/* Full results page */}
    {showFull && (
      <ResultsPage
        query={query}
        results={allPageResults}
        loading={pageLoading}
        onClose={() => { setShowFull(false); setAdvResults(null); setPageResults([]); }}
        onOpen={openItem}
        onPin={togglePin}
        isPinned={isPinned}
        onExport={doExport}
        exporting={exporting}
        onAdvanced={() => setShowAdv(true)}
        onSearch={handlePageSearch}
      />
    )}

    {/* Advanced Search Modal */}
    {showAdv && (
      <AdvancedModal onClose={() => setShowAdv(false)}
        availableMods={ADV_MOD_LIST}
        onResults={(res, mod) => { setAdvResults(res); setAdvMod(mod); setShowAdv(false); setShowFull(true); }}
      />
    )}

    {/* Where Used Modal */}
    {whereItem && <WhereUsedModal item={whereItem} onClose={() => setWhereItem(null)} onOpen={openItem} />}

    {/* Save search dialog */}
    {showSave && (
      <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.4)', zIndex:999999, display:'flex', alignItems:'center', justifyContent:'center' }}>
        <div style={{ background:'#fff', borderRadius:8, padding:22, width:340, boxShadow:'0 20px 60px rgba(0,0,0,0.2)' }}>
          <h3 style={{ margin:'0 0 6px', fontSize:15, color:TEXT }}>Save Search</h3>
          <div style={{ fontSize:12, color:GRAY, marginBottom:12 }}>Query: <strong>"{query}"</strong></div>
          <input autoFocus value={saveName} onChange={e=>setSaveName(e.target.value)}
            onKeyDown={e=>e.key==='Enter'&&doSave()}
            placeholder="Name this search…"
            style={{ width:'100%', padding:'8px 11px', border:`1px solid ${BORDER}`, borderRadius:5, fontSize:13, boxSizing:'border-box', marginBottom:13 }} />
          <div style={{ display:'flex', gap:8, justifyContent:'flex-end' }}>
            <button onClick={() => { setShowSave(false); setSaveName(''); }} style={{ padding:'6px 16px', border:`1px solid ${BORDER}`, borderRadius:5, background:'#fff', cursor:'pointer', fontSize:13 }}>Cancel</button>
            <button onClick={doSave} style={{ padding:'6px 18px', border:'none', borderRadius:5, background:BLUE, color:'#fff', cursor:'pointer', fontSize:13, fontWeight:600 }}>Save</button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
