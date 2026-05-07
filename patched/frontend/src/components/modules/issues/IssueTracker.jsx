// ============================================================
// DSS PLM — Issue Tracker Module
// Configurable: edit src/config/modules/issues.config.js to change
//   statuses, severities, SLA colors, linked modules, or form fields.
// ============================================================
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { cmIssueAPI, usersAPI, attachmentsAPI, documentsAPI, searchAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { useSocket, useSocketModule } from '../../../hooks/useSocket';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, LineChart, Line, CartesianGrid, Legend } from 'recharts';
import ISSUES_CONFIG from '../../../config/modules/issues.config';
import DeleteConfirmModal from '../../shared/DeleteConfirmModal';

// ── All configurable constants come from issues.config.js ─────
const { STATUSES, TRANSITIONS, SEVERITIES, SEV_COLORS, MODULES, SLA_COLORS } = ISSUES_CONFIG;

const pill   = (color) => ({ display:'inline-block', padding:'2px 10px', borderRadius:20, fontSize:11, fontWeight:600, background:color+'22', color, border:`1px solid ${color}66` });
const sPill  = (id) => { const s=STATUSES.find(x=>x.id===id); return s?pill(s.color):pill('#888'); };
const daysSince = (d) => d?Math.floor((Date.now()-new Date(d).getTime())/86400000):0;

const S = {
  drawer: { position:'fixed', top:0, right:0, width:620, height:'100vh', background:'#fff', boxShadow:'-4px 0 24px rgba(0,0,0,0.18)', zIndex:1000, display:'flex', flexDirection:'column', overflow:'hidden' },
  overlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.35)', zIndex:999 },
  hdr: { background:'#1F3864', color:'#fff', padding:'16px 20px', display:'flex', alignItems:'flex-start', justifyContent:'space-between' },
  body: { flex:1, overflowY:'auto', padding:'0 20px 24px' },
  tabs: { display:'flex', borderBottom:'1px solid #e0e0e0', padding:'0 20px' },
  tab: (a) => ({ padding:'9px 14px', border:'none', background:'none', cursor:'pointer', fontSize:12, fontWeight:a?700:500, color:a?'#2E75B6':'#666', borderBottom:a?'2px solid #2E75B6':'2px solid transparent' }),
  btnP: (bg) => ({ background:bg||'#2E75B6', color:'#fff', border:'none', borderRadius:4, padding:'7px 16px', cursor:'pointer', fontWeight:600, fontSize:13 }),
  btnS: { background:'#f0f0f0', color:'#333', border:'1px solid #ccc', borderRadius:4, padding:'7px 16px', cursor:'pointer', fontSize:13 },
  inp: { width:'100%', padding:'7px 10px', border:'1px solid #ddd', borderRadius:4, fontSize:13, boxSizing:'border-box' },
  lbl: { fontSize:12, fontWeight:600, color:'#444', marginBottom:4, display:'block' },
  fg:  { marginBottom:14 },
  cmt: { background:'#f8f8f8', border:'1px solid #eee', borderRadius:6, padding:10, marginBottom:8 },
  dlg: { position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:1100, display:'flex', alignItems:'center', justifyContent:'center' },
  dlgBox: { background:'#fff', borderRadius:8, padding:24, width:440, maxWidth:'93vw' },
  modal: { position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:2000, display:'flex', alignItems:'center', justifyContent:'center' },
  modalBox: { background:'#fff', borderRadius:8, width:500, maxWidth:'95vw', overflow:'hidden' },
  strip: { padding:'10px 20px', background:'#f5f7fa', borderBottom:'1px solid #e0e0e0', display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' },
};


// ── SearchableSelect — typeahead dropdown ────────────────────────
function SearchableSelect({ value, onChange, options, placeholder = '— Select —', style = {} }) {
  const [q, setQ]       = useState('');
  const [open, setOpen] = useState(false);
  const ref             = useRef(null);

  const selected = options.find(o => o.value === value);
  const filtered = q.trim()
    ? options.filter(o => o.label.toLowerCase().includes(q.toLowerCase()))
    : options;

  useEffect(() => {
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <input
        style={{ width:'100%', padding:'7px 10px', border:'1px solid #ccc', borderRadius:4, fontSize:13, boxSizing:'border-box', ...style }}
        value={open ? q : (selected ? selected.label : '')}
        placeholder={open ? 'Type to search…' : placeholder}
        onFocus={() => { setOpen(true); setQ(''); }}
        onChange={e => { setQ(e.target.value); setOpen(true); }}
      />
      {open && (
        <div style={{ position:'absolute', top:'100%', left:0, right:0, zIndex:9999, background:'#fff', border:'1px solid #bbb', borderRadius:4, boxShadow:'0 4px 12px rgba(0,0,0,.15)', maxHeight:220, overflowY:'auto' }}>
          {filtered.length === 0
            ? <div style={{ padding:'8px 12px', fontSize:12, color:'#aaa' }}>No results</div>
            : filtered.map(o => (
              <div key={o.value}
                style={{ padding:'8px 12px', cursor:'pointer', fontSize:13, background: o.value===value ? '#e8f0fe' : '#fff' }}
                onMouseDown={() => { onChange(o.value, o); setOpen(false); setQ(''); }}>
                {o.label}
              </div>
            ))
          }
        </div>
      )}
    </div>
  );
}

export default function IssueTracker() {
  const { addToast } = useToast();
  const { user } = useAuth();
  const [mainTab,setMainTab]   = useState('list');
  const [boardView,setBoardView] = useState('table');
  const [issues,setIssues]     = useState([]);
  const [loading,setLoading]   = useState(true);
  const [filters,setFilters]   = useState({q:'',status:'',severity:'',module:'',sla_status:''});
  const [page,setPage]         = useState(1);
  const [selected,setSelected] = useState(null);
  const [showNew,setShowNew]   = useState(false);
  const [analytics,setAnalytics] = useState(null);
  const [anaLoading,setAnaLoading] = useState(false);
  const [anaError,setAnaError] = useState(null);
  const [users,setUsers]       = useState([]);
  const PER = 25;

  useSocketModule('issues');
  useSocket('issue:created', useCallback(i=>setIssues(p=>[i,...p]),[]))
  useSocket('issue:updated', useCallback(i=>setIssues(p=>p.map(x=>x.id===i.id?i:x)),[]))
  useSocket('issue:deleted', useCallback(({id})=>setIssues(p=>p.filter(x=>x.id!==id)),[]))

  const fetchIssues = useCallback(async()=>{
    setLoading(true);
    try{
      if(filters.q && filters.q.trim().length>0){
        // Use Typesense for text/ID search (infix, prefix, full-text)
        const tsFilters={module:'issues'};
        if(filters.status) tsFilters.status=filters.status;
        if(filters.severity) tsFilters.severity=filters.severity;
        const{data}=await searchAPI.search(filters.q.trim(),tsFilters,'page');
        const hits=Array.isArray(data?.data)?data.data:Array.isArray(data)?data:[];
        setIssues(hits.map(h=>({
          ...(h._raw||{}),
          id:h.rawId||h._raw?.id||h.id,
          title:h.title,severity:h.severity,status:h.status,
          assignee:h.assignee||h._raw?.assignee,
          description:h.description,
          linked_module:h.linkedModule||h._raw?.linked_module||h._raw?.module,
          updated_at:h.updatedAt,created_date:h.createdAt,
        })));
        setPage(1);
      } else {
        const p={limit:300};
        if(filters.status)     p.status=filters.status;
        if(filters.severity)   p.severity=filters.severity;
        if(filters.module)     p.module=filters.module;
        if(filters.sla_status) p.sla_status=filters.sla_status;
        const{data}=await cmIssueAPI.list(p);
        setIssues(Array.isArray(data)?data:[]);setPage(1);
      }
    }catch{addToast('Failed to load issues','error');}
    setLoading(false);
  },[filters]);

  const fetchAnalytics = useCallback(async()=>{
    setAnaLoading(true);
    setAnaError(null);
    try{
      const{data}=await cmIssueAPI.analytics();
      setAnalytics(data);
    }catch(e){
      const msg = e?.response?.data?.error || 'Failed to load analytics';
      setAnaError(msg);
      addToast(msg,'error');
    }
    setAnaLoading(false);
  },[]);

  useEffect(()=>{fetchIssues();},[fetchIssues]);
  useEffect(()=>{usersAPI.list().then(r=>setUsers(r.data)).catch(()=>{});},[]);
  useEffect(()=>{if(mainTab==='analytics'){ setAnalytics(null); fetchAnalytics(); }},[mainTab]);

  const pageIss   = issues.slice((page-1)*PER,page*PER);
  const totalPg   = Math.ceil(issues.length/PER);
  const stats = {
    open:     issues.filter(i=>i.status!=='completed').length,
    critical: issues.filter(i=>i.severity==='Critical'&&i.status!=='completed').length,
    breached: issues.filter(i=>i.slaStatus==='breached').length,
    done:     issues.filter(i=>i.status==='completed').length,
  };

  return(
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">Issue Tracker</div>
          <div className="module-subtitle">5-state lifecycle: Draft → To Do → In Work → In Approval → Completed</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot"/>Live</span>
          {mainTab==='list'&&(
            <button className="btn btn-secondary btn-sm" onClick={()=>setBoardView(v=>v==='table'?'board':'table')}>
              {boardView==='table'?'⊞ Board':'≡ Table'}
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={()=>setShowNew(true)}>+ New Issue</button>
        </div>
      </div>

      <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:8,marginBottom:16}}>
        {[{l:'Open',v:stats.open,c:'#2E75B6'},{l:'Critical',v:stats.critical,c:'#C00000'},{l:'SLA Breached',v:stats.breached,c:'#E07000'},{l:'Completed',v:stats.done,c:'#107c41'}].map(s=>(
          <div key={s.l} className="stat-card" style={{borderTopColor:s.c}}>
            <div className="stat-label">{s.l}</div>
            <div className="stat-value" style={{color:s.c}}>{s.v}</div>
          </div>
        ))}
      </div>

      <div style={S.tabs}>
        <button style={S.tab(mainTab==='list')} onClick={()=>setMainTab('list')}>Issue List</button>
        <button style={S.tab(mainTab==='analytics')} onClick={()=>setMainTab('analytics')}>📊 Analytics</button>
      </div>

      {mainTab==='list'&&(
        <div style={{marginTop:14}}>
          <div className="filters-bar" style={{marginBottom:12}}>
            <div className="filter-input-wrap">
              <span style={{fontSize:14,color:'var(--text-muted)'}}>🔍</span>
              <input placeholder="Search ID, title…" value={filters.q}
                onChange={e=>{setFilters(f=>({...f,q:e.target.value}));setPage(1);}}/>
            </div>
            <select className="filter-select" value={filters.status} onChange={e=>{setFilters(f=>({...f,status:e.target.value}));setPage(1);}}>
              <option value="">All Status</option>
              <option value="Draft">Draft</option>
              <option value="To Do">To Do</option>
              <option value="In Work">In Work</option>
              <option value="In Approval">In Approval</option>
              <option value="Completed">Completed</option>
              <option value="open">open</option>
              <option value="in_progress">in_progress</option>
              <option value="resolved">resolved</option>
              <option value="closed">closed</option>
            </select>
            <select className="filter-select" value={filters.severity} onChange={e=>{setFilters(f=>({...f,severity:e.target.value}));setPage(1);}}>
              <option value="">All Severity</option>
              {SEVERITIES.map(s=><option key={s}>{s}</option>)}
            </select>
            <select className="filter-select" value={filters.module} onChange={e=>{setFilters(f=>({...f,module:e.target.value}));setPage(1);}}>
              <option value="">All Modules</option>
              {MODULES.map(m=><option key={m.toLowerCase()} value={m.toLowerCase()}>{m}</option>)}
            </select>
            <select className="filter-select" value={filters.sla_status} onChange={e=>{setFilters(f=>({...f,sla_status:e.target.value}));setPage(1);}}>
              <option value="">All SLA</option>
              <option value="on_track">On Track</option>
              <option value="at_risk">At Risk</option>
              <option value="breached">Breached</option>
            </select>
            <span className="filter-count">{issues.length} issues</span>
          </div>

          {(filters.status||filters.severity||filters.module||filters.sla_status)&&(
            <div style={{display:'flex',gap:6,marginBottom:10,flexWrap:'wrap'}}>
              {Object.entries(filters).filter(([k,v])=>v&&k!=='q').map(([k,v])=>(
                <span key={k} style={{...pill('#2E75B6'),cursor:'pointer',fontSize:11}} onClick={()=>setFilters(f=>({...f,[k]:''}))}>{k}: {v} ✕</span>
              ))}
              <span style={{...pill('#C00000'),cursor:'pointer',fontSize:11}} onClick={()=>setFilters({q:'',status:'',severity:'',module:'',sla_status:''})}>Clear all</span>
            </div>
          )}

          {boardView==='board'
            ?<BoardView issues={issues} onSelect={setSelected}/>
            :(
              <div className="card">
                <div className="table-wrap">
                  {loading?<div className="page-loading"><div className="spinner"/></div>
                  :issues.length===0?<div className="empty-state"><span className="empty-state-icon">⚐</span><div className="empty-state-title">No issues found</div></div>
                  :(
                    <table className="data-table">
                      <thead><tr>
                        <th>ID</th><th>Title</th><th>Severity</th><th>Status</th>
                        <th>Assignee</th><th>Module</th><th>SLA</th><th>Created</th><th>Days</th>
                      </tr></thead>
                      <tbody>
                        {pageIss.map(issue=>(
                          <tr key={issue.id} onClick={()=>setSelected(issue)} style={{cursor:'pointer',borderLeft:issue.severity==='Critical'?'3px solid #C00000':'',background:issue.slaStatus==='breached'?'#fff9f9':issue.slaStatus==='at_risk'?'#fffdf0':''}}>
                            <td className="id-cell">{issue.id}</td>
                            <td style={{fontWeight:600,maxWidth:220}}>{issue.title}</td>
                            <td><span style={pill(SEV_COLORS[issue.severity]||'#888')}>{issue.severity}</span></td>
                            <td><span style={sPill(issue.status)}>{STATUSES.find(s=>s.id===issue.status)?.label||issue.status}</span></td>
                            <td style={{fontSize:12}}>{issue.assignee||'—'}</td>
                            <td style={{fontSize:11}}>{issue.module ? issue.module.charAt(0).toUpperCase()+issue.module.slice(1) : '—'}</td>
                            <td>{issue.slaStatus&&<span style={pill(SLA_COLORS[issue.slaStatus]||'#888')}>{issue.slaStatus==='on_track'?'✓ OK':issue.slaStatus==='at_risk'?'⚠ Risk':'✕ Breach'}</span>}</td>
                            <td style={{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--text-muted)'}}>{issue.createdAt?new Date(issue.createdAt).toLocaleDateString():'—'}</td>
                            <td style={{fontSize:12}}>{daysSince(issue.createdAt)}d</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
                {totalPg>1&&(
                  <div style={{padding:'10px 14px',borderTop:'1px solid var(--border-light)'}}>
                    <div className="pagination">
                      {Array.from({length:Math.min(totalPg,7)},(_,i)=>i+1).map(p=>(
                        <button key={p} className={`page-btn${p===page?' active':''}`} onClick={()=>setPage(p)}>{p}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
        </div>
      )}

      {mainTab==='analytics'&&(
        <div style={{marginTop:16}}>
          {anaLoading&&<div className="page-loading"><div className="spinner"/></div>}
          {!anaLoading&&anaError&&(
            <div style={{textAlign:'center',padding:40}}>
              <div style={{color:'#C00000',fontSize:14,marginBottom:12}}>⚠ {anaError}</div>
              <button style={S.btnP()} onClick={fetchAnalytics}>Retry</button>
            </div>
          )}
          {!anaLoading&&!anaError&&analytics&&(
            <>
              <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:8,marginBottom:20}}>
                {[
                  {l:'Total Open',  v:Object.entries(analytics.byStatus||{}).filter(([k])=>k!=='completed').reduce((a,[,v])=>a+v,0), c:'#2E75B6'},
                  {l:'Critical',   v:analytics.bySeverity?.Critical||0, c:'#C00000'},
                  {l:'SLA Compliance', v:`${analytics.slaComplianceRate||0}%`, c:'#107c41'},
                  {l:'Modules Active', v:Object.keys(analytics.byModule||{}).length, c:'#6c63ff'},
                ].map(s=>(
                  <div key={s.l} className="stat-card" style={{borderTopColor:s.c}}>
                    <div className="stat-label">{s.l}</div>
                    <div className="stat-value" style={{color:s.c}}>{s.v}</div>
                  </div>
                ))}
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16,marginBottom:16}}>
                <div className="card" style={{padding:16}}>
                  <div style={{fontWeight:700,fontSize:13,marginBottom:12,color:'#1F3864'}}>Issues by Severity</div>
                  <ResponsiveContainer width="100%" height={200}>
                    <PieChart>
                      <Pie data={Object.entries(analytics.bySeverity||{}).map(([k,v])=>({name:k,value:v}))} cx="50%" cy="50%" outerRadius={75} dataKey="value" label={({name,value})=>`${name}: ${value}`}>
                        {Object.keys(analytics.bySeverity||{}).map(k=><Cell key={k} fill={SEV_COLORS[k]||'#ccc'}/>)}
                      </Pie>
                      <Tooltip/>
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="card" style={{padding:16}}>
                  <div style={{fontWeight:700,fontSize:13,marginBottom:12,color:'#1F3864'}}>Issues by Module</div>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={Object.entries(analytics.byModule||{}).map(([k,v])=>({module:k,count:v}))}>
                      <XAxis dataKey="module" tick={{fontSize:11}}/><YAxis tick={{fontSize:11}}/>
                      <Tooltip/><Bar dataKey="count" fill="#2E75B6" radius={[3,3,0,0]}/>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="card" style={{padding:16}}>
                <div style={{fontWeight:700,fontSize:13,marginBottom:12,color:'#1F3864'}}>Monthly Volume (Last 6 Months)</div>
                <ResponsiveContainer width="100%" height={200}>
                  <LineChart data={analytics.monthlyVolume||[]}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eee"/>
                    <XAxis dataKey="month" tick={{fontSize:11}}/><YAxis tick={{fontSize:11}}/>
                    <Tooltip/><Legend/>
                    <Line type="monotone" dataKey="count" stroke="#2E75B6" strokeWidth={2} dot={{r:4}} name="Issues"/>
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
          {!anaLoading&&!anaError&&!analytics&&(
            <div style={{textAlign:'center',padding:40,color:'#aaa'}}>No analytics data available.</div>
          )}
        </div>
      )}

      {selected&&<IssueDrawer issue={selected} users={users} onClose={()=>setSelected(null)} onRefresh={fetchIssues} addToast={addToast} user={user}/>}
      {showNew&&<IssueFormModal users={users} onClose={()=>setShowNew(false)} onSaved={()=>{setShowNew(false);fetchIssues();}} addToast={addToast}/>}
    </div>
  );
}

function BoardView({issues,onSelect}) {
  return(
    <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:10,alignItems:'start'}}>
      {STATUSES.map(col=>(
        <div key={col.id} style={{background:'#f8f9fa',border:'1px solid #e0e0e0',borderRadius:6,padding:8}}>
          <div style={{fontWeight:700,fontSize:11,color:col.color,textTransform:'uppercase',letterSpacing:'.5px',marginBottom:8,borderBottom:`2px solid ${col.color}`,paddingBottom:4}}>
            {col.label} <span style={{color:'#aaa',fontWeight:400}}>({issues.filter(i=>i.status===col.id).length})</span>
          </div>
          {issues.filter(i=>i.status===col.id).map(issue=>(
            <div key={issue.id} style={{background:'#fff',border:'1px solid #e0e0e0',borderRadius:5,padding:10,marginBottom:8,cursor:'pointer',borderLeft:issue.severity==='Critical'?'3px solid #C00000':''}}
              onClick={()=>onSelect(issue)}>
              <div style={{fontFamily:'monospace',fontSize:10,color:'#2E75B6',marginBottom:2}}>{issue.id}</div>
              <div style={{fontSize:12,fontWeight:600,lineHeight:1.35,marginBottom:6}}>{issue.title}</div>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center'}}>
                <span style={pill(SEV_COLORS[issue.severity]||'#888')}>{issue.severity}</span>
                {issue.slaStatus&&<span style={pill(SLA_COLORS[issue.slaStatus]||'#888')}>{issue.slaStatus==='on_track'?'✓':issue.slaStatus==='at_risk'?'⚠':'✕'}</span>}
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}


// ── History Panel ─────────────────────────────────────────────
function HistoryPanel({ history }) {
  if (!history || history.length === 0) {
    return (
      <div style={{paddingTop:16}}>
        <div style={{textAlign:'center',padding:32,color:'#aaa',background:'#fafafa',borderRadius:8,border:'1px dashed #ddd'}}>
          <div style={{fontSize:28,marginBottom:8}}>📋</div>
          <div style={{fontWeight:600}}>No history yet</div>
          <div style={{fontSize:12,marginTop:4}}>Changes and transitions will appear here</div>
        </div>
      </div>
    );
  }
  const ACTION_COLORS = {
    CREATE:'#107c41', TRANSITION:'#2E75B6', UPDATE:'#E07000',
    DELETE:'#C00000', FORCE_DELETE:'#C00000', AUTO_COMPLETE:'#1F3864',
  };
  return (
    <div style={{paddingTop:16}}>
      <div style={{fontSize:12,color:'#666',marginBottom:12}}>
        {history.length} audit entr{history.length===1?'y':'ies'} — immutable record
      </div>
      {history.map((h,i) => (
        <div key={h.id||i} style={{display:'flex',gap:12,marginBottom:12,paddingBottom:12,borderBottom:'1px solid #f0f0f0'}}>
          <div style={{width:8,height:8,borderRadius:'50%',background:ACTION_COLORS[h.action]||'#888',marginTop:5,flexShrink:0}}/>
          <div style={{flex:1,minWidth:0}}>
            <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:3}}>
              <span style={{fontWeight:600,fontSize:12,color:ACTION_COLORS[h.action]||'#444'}}>
                {h.action?.replace(/_/g,' ')}
              </span>
              <span style={{fontSize:11,color:'#999',whiteSpace:'nowrap',marginLeft:8}}>
                {h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'}
              </span>
            </div>
            <div style={{fontSize:12,color:'#555',marginBottom:2}}>
              <b>{h.userName}</b>
              {h.ipAddress && h.ipAddress !== '127.0.0.1' && <span style={{color:'#aaa',fontSize:11}}> · {h.ipAddress}</span>}
            </div>
            {h.detail && <div style={{fontSize:11,color:'#777',marginTop:2}}>{h.detail}</div>}
            {(h.prevStatus||h.newStatus) && (
              <div style={{display:'flex',gap:6,marginTop:4,alignItems:'center'}}>
                {h.prevStatus && <span style={{fontSize:11,padding:'1px 8px',background:'#f0f0f0',borderRadius:20,color:'#666'}}>{h.prevStatus}</span>}
                {h.prevStatus&&h.newStatus&&<span style={{fontSize:11,color:'#999'}}>→</span>}
                {h.newStatus && <span style={{fontSize:11,padding:'1px 8px',background:'#e8f4fd',borderRadius:20,color:'#2E75B6',fontWeight:600}}>{h.newStatus}</span>}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Attachments Panel (reusable) ──────────────────────────────
function AttachmentsPanel({ entityType, entityId, addToast, currentUser }) {
  const [atts, setAtts]             = useState([]);
  const [loading, setLoading]       = useState(true);
  const [uploading, setUploading]   = useState(false);
  const [showExisting, setShowExisting] = useState(false);
  const [docs, setDocs]             = useState([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docSearch, setDocSearch]   = useState('');
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { const { data } = await attachmentsAPI.list(entityType, entityId); setAtts(Array.isArray(data)?data:[]); }
    catch { addToast('Failed to load attachments', 'error'); }
    setLoading(false);
  }, [entityType, entityId]);

  useEffect(() => { load(); }, [load]);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { addToast('File must be under 5MB', 'error'); return; }
    setUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = async (ev) => {
        try {
          await attachmentsAPI.upload(entityType, entityId, {
            fileName: file.name,
            fileSize: `${(file.size/1024).toFixed(1)} KB`,
            fileType: file.type || 'application/octet-stream',
            fileData: ev.target.result,
          });
          addToast('File uploaded', 'success');
          load();
        } catch(err) { addToast(err?.response?.data?.error||'Upload failed', 'error'); }
        setUploading(false);
      };
      reader.readAsDataURL(file);
    } catch { addToast('Upload failed', 'error'); setUploading(false); }
    e.target.value = '';
  };

  const handleDownload = async (att) => {
    try {
      const { data } = await attachmentsAPI.download(entityType, entityId, att.id);
      const a = document.createElement('a');
      a.href = data.fileData; a.download = data.fileName; a.click();
    } catch { addToast('Download failed', 'error'); }
  };

  const handleDelete = async (att) => {
    if (!confirm(`Delete "${att.fileName}"?`)) return;
    try {
      await attachmentsAPI.delete(entityType, entityId, att.id);
      addToast('Attachment deleted', 'success');
      load();
    } catch(e) { addToast(e?.response?.data?.error||'Delete failed', 'error'); }
  };

  const openExisting = async () => {
    setShowExisting(true);
    setDocsLoading(true);
    setDocSearch('');
    try {
      const { data } = await documentsAPI.list({ limit: 200 });
      setDocs(Array.isArray(data) ? data : (data?.documents || []));
    } catch { addToast('Failed to load documents', 'error'); }
    setDocsLoading(false);
  };

  const linkExistingDoc = async (doc) => {
    try {
      await attachmentsAPI.upload(entityType, entityId, {
        fileName: `${doc.documentNumber || doc.id} — ${doc.title}`,
        fileSize: doc.size || '—',
        fileType: 'application/plm-document',
        fileData: `data:application/plm-document;base64,${btoa(JSON.stringify({ docId: doc.id, docNumber: doc.documentNumber, title: doc.title, status: doc.status, rev: doc.rev }))}`,
      });
      addToast(`Document "${doc.title}" linked`, 'success');
      load();
      setShowExisting(false);
    } catch(err) { addToast(err?.response?.data?.error||'Link failed', 'error'); }
  };

  const iconFor = (type='') => {
    if (type === 'application/plm-document') return '🔗';
    if (type.includes('pdf')) return '📄';
    if (type.includes('image')) return '🖼';
    if (type.includes('spreadsheet') || type.includes('excel') || type.includes('csv')) return '📊';
    if (type.includes('word') || type.includes('document')) return '📝';
    if (type.includes('zip') || type.includes('compressed')) return '🗜';
    return '📎';
  };

  const isLinkedDoc = (att) => att.fileType === 'application/plm-document';
  const filteredDocs = docs.filter(d =>
    !docSearch || d.title?.toLowerCase().includes(docSearch.toLowerCase()) ||
    (d.documentNumber||'').toLowerCase().includes(docSearch.toLowerCase())
  );

  return (
    <div style={{ paddingTop: 16 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
        <div style={{ fontWeight:600, fontSize:13, color:'#1F3864' }}>
          Attachments {atts.length > 0 && <span style={{ color:'#888', fontWeight:400 }}>({atts.length})</span>}
        </div>
        <div style={{ display:'flex', gap:6 }}>
          <input ref={fileRef} type="file" style={{ display:'none' }} onChange={handleUpload}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.gif,.txt,.zip" />
          <button style={{ ...S.btnP('#107c41'), fontSize:12, padding:'5px 14px' }} onClick={openExisting}>
            🔗 Add Existing
          </button>
          <button style={{ ...S.btnP(), fontSize:12, padding:'5px 14px' }}
            onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? '⏳ Uploading…' : '📎 Upload Document'}
          </button>
        </div>
      </div>

      <div style={{ fontSize:11, color:'#aaa', marginBottom:12 }}>
        Upload new files · Max 5MB · or link existing PLM documents
      </div>

      {showExisting && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:3000, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:8, width:620, maxWidth:'95vw', maxHeight:'80vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <div style={{ background:'#1F3864', color:'#fff', padding:'14px 20px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <div>
                <div style={{ fontWeight:700, fontSize:15 }}>Add Existing Document</div>
                <div style={{ fontSize:12, opacity:.8, marginTop:2 }}>Select a PLM document to link to this issue</div>
              </div>
              <button onClick={() => setShowExisting(false)} style={{ background:'none', border:'none', color:'#fff', fontSize:18, cursor:'pointer' }}>✕</button>
            </div>
            <div style={{ padding:'12px 16px', borderBottom:'1px solid #eee' }}>
              <input
                style={{ width:'100%', padding:'8px 12px', border:'1px solid #ddd', borderRadius:4, fontSize:13, boxSizing:'border-box' }}
                placeholder="Search by title or document number…"
                value={docSearch}
                onChange={e => setDocSearch(e.target.value)}
                autoFocus
              />
            </div>
            <div style={{ flex:1, overflowY:'auto', padding:'8px 16px' }}>
              {docsLoading ? (
                <div style={{ textAlign:'center', padding:32, color:'#aaa' }}>Loading documents…</div>
              ) : filteredDocs.length === 0 ? (
                <div style={{ textAlign:'center', padding:32, color:'#aaa' }}>
                  {docSearch ? 'No documents match your search' : 'No documents found'}
                </div>
              ) : (
                filteredDocs.map(doc => (
                  <div key={doc.id} style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 12px', border:'1px solid #e8e8e8', borderRadius:6, marginBottom:6, cursor:'pointer', background:'#fafafa' }}
                    onClick={() => linkExistingDoc(doc)}
                    onMouseEnter={e => e.currentTarget.style.background='#e8f0fe'}
                    onMouseLeave={e => e.currentTarget.style.background='#fafafa'}>
                    <span style={{ fontSize:22 }}>📄</span>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontWeight:600, fontSize:13, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{doc.title}</div>
                      <div style={{ fontSize:11, color:'#888', marginTop:2 }}>
                        {doc.documentNumber || doc.id} · {doc.type || '—'} · Rev {doc.rev || 'A'} ·{' '}
                        <span style={{ fontWeight:600, color: doc.status==='released'?'#107c41':doc.status==='draft'?'#888':'#2E75B6' }}>{doc.status}</span>
                      </div>
                    </div>
                    <button style={{ background:'#107c41', color:'#fff', border:'none', borderRadius:4, padding:'5px 12px', fontSize:11, cursor:'pointer', fontWeight:600, flexShrink:0 }}>
                      Link →
                    </button>
                  </div>
                ))
              )}
            </div>
            <div style={{ padding:'12px 16px', borderTop:'1px solid #eee', display:'flex', justifyContent:'flex-end' }}>
              <button onClick={() => setShowExisting(false)}
                style={{ background:'#f0f0f0', border:'1px solid #ccc', borderRadius:4, padding:'7px 20px', cursor:'pointer', fontSize:13 }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ textAlign:'center', padding:20, color:'#aaa' }}>Loading…</div>
      ) : atts.length === 0 ? (
        <div style={{ textAlign:'center', padding:32, color:'#bbb', border:'2px dashed #e0e0e0', borderRadius:8 }}>
          <div style={{ fontSize:28, marginBottom:8 }}>📎</div>
          <div style={{ fontSize:13 }}>No attachments yet</div>
          <div style={{ fontSize:11, marginTop:4 }}>Upload a file or link an existing PLM document</div>
        </div>
      ) : (
        <div>
          {atts.map(att => (
            <div key={att.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background:isLinkedDoc(att)?'#f0f7ff':'#f8f9fa', border:`1px solid ${isLinkedDoc(att)?'#b3d4f5':'#e8e8e8'}`, borderRadius:6, marginBottom:8 }}>
              <span style={{ fontSize:22 }}>{iconFor(att.fileType)}</span>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ fontWeight:600, fontSize:13, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                  {isLinkedDoc(att) && <span style={{ fontSize:10, background:'#2E75B6', color:'#fff', borderRadius:3, padding:'1px 5px', marginRight:6 }}>PLM DOC</span>}
                  {att.fileName}
                </div>
                <div style={{ fontSize:11, color:'#888', marginTop:2 }}>{att.fileSize} · {att.uploadedBy} · {new Date(att.createdAt).toLocaleDateString()}</div>
              </div>
              {!isLinkedDoc(att) && (
                <button onClick={() => handleDownload(att)}
                  style={{ background:'#2E75B6', color:'#fff', border:'none', borderRadius:4, padding:'4px 10px', fontSize:11, cursor:'pointer', fontWeight:600 }}>
                  ⬇ Download
                </button>
              )}
              <button onClick={() => handleDelete(att)}
                style={{ background:'none', border:'1px solid #ffb3b3', color:'#C00000', borderRadius:4, padding:'4px 8px', fontSize:11, cursor:'pointer' }}>
                🗑
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function IssueDrawer({issue:init,users,onClose,onRefresh,addToast,user}) {
  const [issue,setIssue] = useState(init);
  const [tab,setTab]   = useState('details');
  const [busy,setBusy] = useState(false);
  const [cmts,setCmts] = useState([]);
  const [cmtTxt,setCmtTxt] = useState('');
  const [form,setForm] = useState({title:init.title||'',description:init.description||'',severity:init.severity||'Medium',module:init.module||'general',assigneeId:init.assigneeId||'',assignee:init.assignee||'',linkedCrId:init.linkedCrId||''});
  const [dlg,setDlg]               = useState(null);
  const [dlgCmt,setDlgCmt]         = useState('');
  const [showDeleteModal,setShowDeleteModal] = useState(false);
  const [resSummary,setResSummary] = useState(init.resolutionSummary||'');
  const [reopenReason,setReopenReason] = useState('');
  const [promoting,setPromoting] = useState(false);
  const [history,setHistory] = useState([]);

  const reload = useCallback(async()=>{try{const{data}=await cmIssueAPI.get(issue.id);setIssue(data);}catch{}},[issue.id]);
  useEffect(()=>{reload();},[issue.id]);
  useEffect(()=>{
    if(tab==='comments') cmIssueAPI.comments(issue.id).then(r=>setCmts(r.data)).catch(()=>{});
    if(tab==='history')  cmIssueAPI.history(issue.id).then(r=>setHistory(r.data)).catch(()=>{});
  },[tab,issue.id]);

  const save = async()=>{
    setBusy(true);
    try{
      const u=users.find(x=>x.id===form.assigneeId);
      await cmIssueAPI.update(issue.id,{title:form.title,description:form.description,severity:form.severity,module:form.module,assignee_id:form.assigneeId,assignee:u?.name||form.assignee,linked_cr_id:form.linkedCrId});
      addToast('Issue saved','success');reload();onRefresh();
    }catch(e){addToast(e?.response?.data?.error||'Save failed','error');}
    setBusy(false);
  };

  const doTransition = async()=>{
    const isComplete = dlg==='completed';
    const isReopen   = dlg==='todo'&&issue.status==='completed';
    const isDemoteFromApproval = dlg==='in_work'&&issue.status==='in_approval';
    if(isComplete&&resSummary.trim().length<10){addToast('Resolution Summary must be ≥10 chars','error');return;}
    if(isDemoteFromApproval&&dlgCmt.trim().length<10){addToast('Reason required (min 10 chars)','error');return;}
    if(isReopen&&reopenReason.trim().length<5){addToast('Re-open reason required','error');return;}
    setBusy(true);
    try{
      const extra={};
      if(isComplete) extra.resolutionSummary=resSummary;
      if(isReopen)   extra.reopenReason=reopenReason;
      await cmIssueAPI.transition(issue.id,dlg,dlgCmt,extra);
      addToast(`Issue → ${STATUSES.find(s=>s.id===dlg)?.label}`,'success');
      setDlg(null);setDlgCmt('');reload();onRefresh();
    }catch(e){addToast(e?.response?.data?.error||'Failed','error');}
    setBusy(false);
  };

  const promoteToCR = async()=>{
    setPromoting(true);
    try{const{data}=await cmIssueAPI.promoteToCR(issue.id);addToast(`Promoted to CR ${data.cr.id}`,'success');reload();onRefresh();}
    catch(e){addToast(e?.response?.data?.error||'Failed','error');}
    setPromoting(false);
  };

  const deleteIssue = async () => {
    try {
      const isCompleted = issue.status === 'completed';
      if (isCompleted) await cmIssueAPI.forceDelete(issue.id);
      else await cmIssueAPI.delete(issue.id);
      addToast(`Issue ${issue.id} deleted successfully`, 'success');
      setShowDeleteModal(false);
      onClose(); onRefresh();
    } catch (e) { addToast(e?.response?.data?.error || 'Delete failed', 'error'); }
  };

  const postCmt = async()=>{
    if(!cmtTxt.trim())return;
    try{await cmIssueAPI.addComment(issue.id,cmtTxt);setCmtTxt('');cmIssueAPI.comments(issue.id).then(r=>setCmts(r.data)).catch(()=>{});addToast('Comment added','success');}
    catch{addToast('Failed','error');}
  };

  const allowed = TRANSITIONS[issue.status]||[];
  const slaInfo = ()=>{
    if(!issue.slaResolveDue)return null;
    const rem=new Date(issue.slaResolveDue).getTime()-Date.now();
    if(rem<0)return{label:'SLA Breached',color:'#C00000'};
    const hours=Math.floor(rem/3600000);
    if(hours<24)return{label:`${hours}h remaining`,color:'#E07000'};
    return{label:`${Math.floor(hours/24)}d remaining`,color:'#107c41'};
  };
  const sla=slaInfo();

  return(
    <>
      <div style={S.overlay} onClick={onClose}/>
      <div style={S.drawer}>
        <div style={S.hdr}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:11,opacity:.7,marginBottom:2}}>Issue</div>
            <div style={{fontSize:17,fontWeight:700}}>{issue.id}</div>
            <div style={{fontSize:12,opacity:.85,marginTop:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{issue.title}</div>
            <div style={{display:'flex',gap:6,marginTop:8,flexWrap:'wrap',alignItems:'center'}}>
              <span style={{...pill('#fff'),background:'rgba(255,255,255,.18)',color:'#fff',border:'1px solid rgba(255,255,255,.3)'}}>{issue.severity}</span>
              <span style={{...pill('#fff'),background:'rgba(255,255,255,.18)',color:'#fff',border:'1px solid rgba(255,255,255,.3)'}}>{STATUSES.find(s=>s.id===issue.status)?.label}</span>
              {sla&&<span style={{background:sla.color+'33',color:sla.color,border:`1px solid ${sla.color}66`,padding:'2px 8px',borderRadius:20,fontSize:11,fontWeight:600}}>🕐 {sla.label}</span>}
            </div>
          </div>
          <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:20,cursor:'pointer',marginLeft:8}}>✕</button>
        </div>

        <div style={S.strip}>
          {allowed.map(to=>{
            const s=STATUSES.find(x=>x.id===to);
            const isReopen = to==='todo'&&issue.status==='completed';
            const isDemote = (to==='draft'&&issue.status==='todo') ||
                             (to==='todo'&&issue.status==='in_work') ||
                             (to==='in_work'&&issue.status==='in_approval');
            return(
              <button key={to} style={{...S.btnP(isDemote?'#888':s?.color||'#2E75B6'),fontSize:12,padding:'5px 14px'}}
                onClick={()=>{setDlg(to);setDlgCmt('');setResSummary(issue.resolutionSummary||'');setReopenReason('');}}>
                {isReopen?'↺ Re-open':`→ ${s?.label}`}
              </button>
            );
          })}
          {!issue.linkedCrId&&issue.status!=='draft'&&(
            <button style={{...S.btnS,fontSize:12,padding:'5px 12px'}} onClick={promoteToCR} disabled={promoting}>
              {promoting?'…':'⬆ Promote to CR'}
            </button>
          )}
          {issue.linkedCrId&&<span style={{fontSize:12,color:'#2E75B6',fontWeight:600}}>🔗 CR: {issue.linkedCrId}</span>}
          <button style={{...S.btnP('#C00000'),fontSize:12,padding:'5px 12px',marginLeft:'auto'}}
            onClick={() => setShowDeleteModal(true)} title="Delete this Issue">
            🗑 Delete
          </button>
        </div>

        <div style={S.tabs}>
          {['details','comments','history','attachments'].map(t=>(
            <button key={t} style={S.tab(tab===t)} onClick={()=>setTab(t)}>
              {t==='details'?'Details':t==='comments'?`Comments (${issue.commentCount||0})`:t==='history'?'📋 History':'📎 Attachments'}
            </button>
          ))}
        </div>

        <div style={S.body}>
          {tab==='details'&&(
            <div style={{paddingTop:16}}>
              <div style={S.fg}><label style={S.lbl}>Title *</label>
                <input style={S.inp} value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}/>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
                <div style={S.fg}><label style={S.lbl}>Severity</label>
                  <select style={S.inp} value={form.severity} onChange={e=>setForm(f=>({...f,severity:e.target.value}))}>
                    {SEVERITIES.map(s=><option key={s}>{s}</option>)}
                  </select>
                </div>
                <div style={S.fg}><label style={S.lbl}>Module</label>
                  <select style={S.inp} value={form.module} onChange={e=>setForm(f=>({...f,module:e.target.value}))}>
                    {MODULES.map(m=><option key={m.toLowerCase()} value={m.toLowerCase()}>{m}</option>)}
                  </select>
                </div>
              </div>
              <div style={S.fg}><label style={S.lbl}>Assignee</label>
                <SearchableSelect
                  value={form.assigneeId}
                  placeholder="— Optional —"
                  options={users.filter(u=>u.status==='active').map(u=>({value:u.id,label:`${u.name} (${u.role||u.dept||''})`}))}
                  onChange={(id,o)=>setForm(f=>({...f,assigneeId:id,assignee:o?.label?.split(' (')[0]||''}))}
                />
              </div>
              <div style={S.fg}><label style={S.lbl}>Description</label>
                <textarea style={{...S.inp,height:80,resize:'vertical'}} value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))}/>
              </div>
              <div style={S.fg}><label style={S.lbl}>Linked CR ID</label>
                <input style={S.inp} value={form.linkedCrId} onChange={e=>setForm(f=>({...f,linkedCrId:e.target.value}))} placeholder="CR-2026-001"/>
              </div>
              {issue.resolutionSummary&&(
                <div style={S.fg}><label style={S.lbl}>Resolution Summary</label>
                  <div style={{...S.cmt,fontSize:13}}>{issue.resolutionSummary}</div>
                </div>
              )}
              <div style={{display:'flex',gap:16,marginBottom:16,fontSize:12,color:'#555',flexWrap:'wrap'}}>
                <span><b>Created:</b> {issue.createdAt?new Date(issue.createdAt).toLocaleDateString():'—'}</span>
                <span><b>Days open:</b> {daysSince(issue.createdAt)}</span>
                {issue.slaStatus&&<span><b>SLA:</b> <span style={{color:SLA_COLORS[issue.slaStatus]}}>{issue.slaStatus.replace('_',' ')}</span></span>}
              </div>
              <button style={S.btnP()} onClick={save} disabled={busy}>{busy?'Saving…':'Save Changes'}</button>
            </div>
          )}

          {tab==='comments'&&(
            <div style={{paddingTop:16}}>
              {cmts.length===0&&<div style={{color:'#aaa',textAlign:'center',padding:16}}>No comments yet</div>}
              {cmts.map(c=>(
                <div key={c.id} style={S.cmt}>
                  <div style={{display:'flex',justifyContent:'space-between',marginBottom:4}}>
                    <b style={{fontSize:12}}>{c.author}</b>
                    <span style={{fontSize:11,color:'#999'}}>{new Date(c.createdAt).toLocaleString()}</span>
                  </div>
                  <div style={{fontSize:13}}>{c.body}</div>
                </div>
              ))}
              <div style={{marginTop:12}}>
                <textarea style={{...S.inp,height:70,marginBottom:8}} placeholder="Add comment… use @name to mention someone" value={cmtTxt} onChange={e=>setCmtTxt(e.target.value)}/>
                <button style={S.btnP()} onClick={postCmt} disabled={!cmtTxt.trim()}>Post Comment</button>
              </div>
            </div>
          )}

          {tab==='history'&&(
            <HistoryPanel history={history} />
          )}

          {tab==='attachments'&&(
            <AttachmentsPanel entityType="issue" entityId={issue.id} addToast={addToast} currentUser={user}/>
          )}
        </div>
      </div>

      {dlg&&(
        <div style={S.dlg}>
          <div style={S.dlgBox}>
            <div style={{fontWeight:700,fontSize:15,marginBottom:14}}>
              {dlg==='completed'?'Complete Issue':dlg==='draft'&&issue.status==='in_approval'?'Reject Issue':dlg==='todo'&&issue.status==='completed'?'Re-open Issue':`Move to ${STATUSES.find(s=>s.id===dlg)?.label}`}
            </div>
            {dlg==='completed'&&(
              <div style={S.fg}>
                <label style={S.lbl}>Resolution Summary * (min 10 chars)</label>
                <textarea style={{...S.inp,height:90}} value={resSummary} onChange={e=>setResSummary(e.target.value)} placeholder="How was this issue resolved…"/>
                <div style={{fontSize:11,color:resSummary.trim().length>=10?'#107c41':'#C00000',marginTop:3}}>{resSummary.trim().length}/10 {resSummary.trim().length>=10?'✓':''}</div>
              </div>
            )}
            {dlg==='todo'&&issue.status==='completed'&&(
              <div style={S.fg}>
                <label style={S.lbl}>Re-open Reason *</label>
                <textarea style={{...S.inp,height:70}} value={reopenReason} onChange={e=>setReopenReason(e.target.value)} placeholder="Why is this being re-opened?"/>
              </div>
            )}
            <div style={S.fg}>
              <label style={S.lbl}>{dlg==='in_work'&&issue.status==='in_approval'?'Reason * (min 10 chars)':'Comment (optional)'}</label>
              <textarea style={{...S.inp,height:70}} value={dlgCmt} onChange={e=>setDlgCmt(e.target.value)}/>
              {dlg==='in_work'&&issue.status==='in_approval'&&<div style={{fontSize:11,color:dlgCmt.trim().length>=10?'#107c41':'#C00000',marginTop:3}}>{dlgCmt.trim().length}/10 {dlgCmt.trim().length>=10?'✓':''}</div>}
            </div>
            <div style={{display:'flex',gap:8,justifyContent:'flex-end',marginTop:8}}>
              <button style={S.btnS} onClick={()=>setDlg(null)}>Cancel</button>
              <button style={S.btnP(dlg==='draft'?'#C00000':'#2E75B6')} onClick={doTransition} disabled={busy}>Confirm</button>
            </div>
          </div>
        </div>
      )}
      {showDeleteModal && (
        <DeleteConfirmModal
          itemLabel={`Issue ${issue.id} — "${issue.title}"`}
          detail={issue.status === 'completed' ? 'This issue is completed. It will be permanently removed.' : undefined}
          onConfirm={deleteIssue}
          onClose={() => setShowDeleteModal(false)}
        />
      )}
    </>
  );
}

function IssueFormModal({users,onClose,onSaved,addToast}) {
  const [form,setForm] = useState({title:'',description:'',severity:'Medium',module:'general',assigneeId:'',assignee:''});
  const [errors,setErrors] = useState({});
  const [busy,setBusy] = useState(false);

  const validate = () => {
    const e = {};
    if (!form.title.trim())       e.title       = 'Title is required';
    if (!form.description.trim()) e.description = 'Description is required';
    if (!form.assigneeId)         e.assignee    = 'Assignee is required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async()=>{
    if (!validate()) return;
    setBusy(true);
    try{
      const u=users.find(x=>x.id===form.assigneeId);
      await cmIssueAPI.create({title:form.title,description:form.description,severity:form.severity,module:form.module,assignee_id:form.assigneeId,assignee:u?.name||''});
      addToast('Issue created','success');onSaved();
    }catch(e){addToast(e?.response?.data?.error||'Failed to create issue','error');}
    setBusy(false);
  };

  const inpErr = (f) => ({...S.inp, border: errors[f] ? '1px solid #C00000' : '1px solid #ddd'});
  const errTxt = (f) => errors[f] ? <div style={{color:'#C00000',fontSize:11,marginTop:3}}>⚠ {errors[f]}</div> : null;

  return(
    <div style={S.modal}>
      <div style={S.modalBox}>
        <div style={{...S.hdr,padding:'14px 20px'}}>
          <span style={{fontWeight:700}}>New Issue</span>
          <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:18,cursor:'pointer'}}>✕</button>
        </div>
        <div style={{padding:20}}>
          <div style={S.fg}>
            <label style={S.lbl}>Title <span style={{color:'#C00000'}}>*</span></label>
            <input style={inpErr('title')} value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))} autoFocus placeholder="Describe the issue…"/>
            {errTxt('title')}
          </div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
            <div style={S.fg}>
              <label style={S.lbl}>Severity <span style={{color:'#C00000'}}>*</span></label>
              <select style={S.inp} value={form.severity} onChange={e=>setForm(f=>({...f,severity:e.target.value}))}>
                {SEVERITIES.map(s=><option key={s}>{s}</option>)}
              </select>
            </div>
            <div style={S.fg}>
              <label style={S.lbl}>Module <span style={{color:'#C00000'}}>*</span></label>
              <select style={S.inp} value={form.module} onChange={e=>setForm(f=>({...f,module:e.target.value}))}>
                {MODULES.map(m=><option key={m.toLowerCase()} value={m.toLowerCase()}>{m}</option>)}
              </select>
            </div>
          </div>
          <div style={S.fg}>
            <label style={S.lbl}>Assignee <span style={{color:'#C00000'}}>*</span></label>
            <SearchableSelect
              value={form.assigneeId}
              placeholder="— Select Assignee —"
              options={users.filter(u=>u.status==='active').map(u=>({value:u.id,label:`${u.name} (${u.role||u.dept||''})`}))}
              onChange={(id,o)=>setForm(f=>({...f,assigneeId:id,assignee:o?.label?.split(' (')[0]||''}))}
            />
            {errTxt('assignee')}
          </div>
          <div style={S.fg}>
            <label style={S.lbl}>Description <span style={{color:'#C00000'}}>*</span></label>
            <textarea style={{...inpErr('description'),height:100}} value={form.description}
              onChange={e=>setForm(f=>({...f,description:e.target.value}))}
              placeholder="Describe the issue in detail — what happened, where, and the expected vs actual behaviour…"/>
            {errTxt('description')}
          </div>
        </div>
        <div style={{padding:'12px 20px',borderTop:'1px solid #eee',display:'flex',gap:8,justifyContent:'flex-end'}}>
          <button style={S.btnS} onClick={onClose}>Cancel</button>
          <button style={S.btnP()} onClick={save} disabled={busy}>{busy?'Creating…':'Create Issue'}</button>
        </div>
      </div>
    </div>
  );
}
