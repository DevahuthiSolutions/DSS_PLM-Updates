// ============================================================
// DSS PLM — Change Management Module
// Configurable: edit src/config/modules/change.config.js to change
//   CR/CA statuses, priority levels, colors, or state transitions.
// ============================================================
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { crAPI, caAPI, usersAPI, attachmentsAPI, documentsAPI, partsAPI, cmIssueAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { useSocket, useSocketModule } from '../../../hooks/useSocket';
import CHANGE_CONFIG from '../../../config/modules/change.config';
import DeleteConfirmModal from '../../shared/DeleteConfirmModal';

// ── All configurable constants come from change.config.js ─────
const { CR_STATUSES, CA_STATUSES, CR_TRANSITIONS, CA_TRANSITIONS, PRIORITIES, PRI_COLORS } = CHANGE_CONFIG;

const pill   = (color) => ({ display:'inline-block', padding:'2px 10px', borderRadius:20, fontSize:11, fontWeight:600, background:color+'22', color, border:`1px solid ${color}66` });
const sPill  = (list, id) => { const s=list.find(x=>x.id===id); return s?pill(s.color):pill('#888'); };
const daysSince = (d) => d?Math.floor((Date.now()-new Date(d).getTime())/86400000):0;
const initials  = (n) => n?n.split(' ').map(w=>w[0]).join('').toUpperCase().slice(0,2):'?';

const S = {
  drawer:  { position:'fixed', top:0, right:0, width:620, height:'100vh', background:'#fff', boxShadow:'-4px 0 28px rgba(0,0,0,0.18)', zIndex:1000, display:'flex', flexDirection:'column', overflow:'hidden' },
  overlay: { position:'fixed', inset:0, background:'rgba(0,0,0,0.35)', zIndex:999 },
  hdr:     { background:'#1F3864', color:'#fff', padding:'16px 20px', display:'flex', alignItems:'flex-start', justifyContent:'space-between' },
  body:    { flex:1, overflowY:'auto', padding:'0 20px 24px' },
  tabBar:  { display:'flex', borderBottom:'1px solid #e0e0e0', padding:'0 20px' },
  tab:     (a) => ({ padding:'9px 14px', border:'none', background:'none', cursor:'pointer', fontSize:12, fontWeight:a?700:500, color:a?'#2E75B6':'#666', borderBottom:a?'2px solid #2E75B6':'2px solid transparent' }),
  btnP:    (bg) => ({ background:bg||'#2E75B6', color:'#fff', border:'none', borderRadius:4, padding:'7px 16px', cursor:'pointer', fontWeight:600, fontSize:13 }),
  btnS:    { background:'#f0f0f0', color:'#333', border:'1px solid #ccc', borderRadius:4, padding:'7px 16px', cursor:'pointer', fontSize:13 },
  inp:     { width:'100%', padding:'7px 10px', border:'1px solid #ddd', borderRadius:4, fontSize:13, boxSizing:'border-box' },
  lbl:     { fontSize:12, fontWeight:600, color:'#444', marginBottom:4, display:'block' },
  fg:      { marginBottom:14 },
  cmt:     { background:'#f8f8f8', border:'1px solid #eee', borderRadius:6, padding:10, marginBottom:8 },
  dlg:     { position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:1100, display:'flex', alignItems:'center', justifyContent:'center' },
  dlgBox:  { background:'#fff', borderRadius:8, padding:24, width:440, maxWidth:'93vw' },
  modal:   { position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:2000, display:'flex', alignItems:'center', justifyContent:'center' },
  modalBox:{ background:'#fff', borderRadius:8, width:520, maxWidth:'95vw', overflow:'hidden' },
  strip:   { padding:'10px 20px', background:'#f5f7fa', borderBottom:'1px solid #e0e0e0', display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' },
  caBtn:   { background:'#107c41', color:'#fff', border:'none', borderRadius:4, padding:'8px 18px', cursor:'pointer', fontWeight:700, fontSize:13, display:'flex', alignItems:'center', gap:6 },
};

// ─── Main Component ───────────────────────────────────────────

// ── SearchableSelect — typeahead dropdown ────────────────────────
function SearchableSelect({ value, onChange, options, placeholder = '— Select —', style = {} }) {
  const [q, setQ]           = React.useState('');
  const [open, setOpen]     = React.useState(false);
  const ref                 = React.useRef(null);

  const selected = options.find(o => o.value === value);

  const filtered = q.trim()
    ? options.filter(o => o.label.toLowerCase().includes(q.toLowerCase()))
    : options;

  React.useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const inputStyle = {
    width: '100%', padding: '7px 10px', border: '1px solid #ccc',
    borderRadius: 4, fontSize: 13, boxSizing: 'border-box',
    background: '#fff', cursor: 'text', ...style,
  };
  const dropStyle = {
    position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
    background: '#fff', border: '1px solid #bbb', borderRadius: 4,
    boxShadow: '0 4px 12px rgba(0,0,0,.15)', maxHeight: 220, overflowY: 'auto',
  };
  const itemStyle = (active) => ({
    padding: '8px 12px', cursor: 'pointer', fontSize: 13,
    background: active ? '#e8f0fe' : '#fff',
  });

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <input
        style={inputStyle}
        value={open ? q : (selected ? selected.label : '')}
        placeholder={open ? 'Type to search…' : placeholder}
        onFocus={() => { setOpen(true); setQ(''); }}
        onChange={e => { setQ(e.target.value); setOpen(true); }}
      />
      {open && (
        <div style={dropStyle}>
          {filtered.length === 0 ? (
            <div style={{ padding: '8px 12px', fontSize: 12, color: '#aaa' }}>No results</div>
          ) : (
            filtered.map(o => (
              <div
                key={o.value}
                style={itemStyle(o.value === value)}
                onMouseDown={() => { onChange(o.value, o); setOpen(false); setQ(''); }}
              >
                {o.label}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function ChangeManagement() {
  const { addToast } = useToast();
  const { user } = useAuth();
  const [mainTab, setMainTab] = useState('cr');
  const [crs, setCrs]         = useState([]);
  const [cas, setCas]         = useState([]);
  const [loadCR, setLoadCR]   = useState(true);
  const [loadCA, setLoadCA]   = useState(true);
  const [crView, setCrView]   = useState('table');
  const [crF, setCrF]         = useState({ q:'', status:'', priority:'' });
  const [caF, setCaF]         = useState({ status:'', all:false });
  const [crPage, setCrPage]   = useState(1);
  const [selCR, setSelCR]     = useState(null);
  const [selCA, setSelCA]     = useState(null);
  const [newCR, setNewCR]     = useState(false);
  const [newCA, setNewCA]     = useState(null); // crId string or 'standalone'
  const [newStandaloneCA, setNewStandaloneCA] = useState(false);
  const [users, setUsers]     = useState([]);
  const PER = 25;

  useSocketModule('change');
  useSocket('cr:created', useCallback(c => setCrs(p=>[c,...p]),[]));
  useSocket('cr:updated', useCallback(c => setCrs(p=>p.map(x=>x.id===c.id?c:x)),[]));
  useSocket('cr:moved',   useCallback(c => setCrs(p=>p.map(x=>x.id===c.id?c:x)),[]));
  useSocket('cr:deleted', useCallback(({id}) => setCrs(p=>p.filter(x=>x.id!==id)),[]));
  useSocket('ca:created', useCallback(c => setCas(p=>[c,...p]),[]));
  useSocket('ca:updated', useCallback(c => setCas(p=>p.map(x=>x.id===c.id?c:x)),[]));
  useSocket('ca:deleted', useCallback(({id}) => setCas(p=>p.filter(x=>x.id!==id)),[]));

  const loadCRs = useCallback(async () => {
    setLoadCR(true);
    try {
      const p = { limit:500 };
      if (crF.q)        p.q        = crF.q;
      if (crF.status)   p.status   = crF.status;
      if (crF.priority) p.priority = crF.priority;
      const { data } = await crAPI.list(p);
      setCrs(Array.isArray(data) ? data : (data.data||[]));
      setCrPage(1);
    } catch(e) { addToast('Failed to load CRs','error'); }
    setLoadCR(false);
  }, [crF]);

  const loadCAs = useCallback(async () => {
    setLoadCA(true);
    try {
      const p = { limit:500 };
      if (caF.status) p.status = caF.status;
      if (!caF.all)   p.assignee_id = user?.id;
      const { data } = await caAPI.list(p);
      setCas(Array.isArray(data) ? data : []);
    } catch(e) { addToast('Failed to load CAs','error'); }
    setLoadCA(false);
  }, [caF, user]);

  useEffect(() => { loadCRs(); }, [loadCRs]);
  useEffect(() => { loadCAs(); }, [loadCAs]);
  useEffect(() => { usersAPI.list().then(r=>setUsers(r.data)).catch(()=>{}); }, []);

  const pageCRs  = crs.slice((crPage-1)*PER, crPage*PER);
  const totalPg  = Math.ceil(crs.length/PER);

  return (
    <div>
      {/* Header */}
      <div className="module-header">
        <div>
          <div className="module-title">Change Management</div>
          <div className="module-subtitle">Change Requests & Change Actions — 5-state lifecycle</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot"/>Live</span>
          {mainTab==='cr' && <>
            <button className="btn btn-secondary btn-sm" onClick={()=>setCrView(v=>v==='table'?'kanban':'table')}>
              {crView==='table'?'⊞ Kanban':'≡ Table'}
            </button>
            <button className="btn btn-primary btn-sm" onClick={()=>setNewCR(true)}>+ New CR</button>
            <button style={{marginLeft:6,background:'#E07000',color:'#fff',border:'none',borderRadius:4,padding:'6px 14px',cursor:'pointer',fontWeight:600,fontSize:12}} onClick={()=>setNewStandaloneCA(true)}>⚡ Fast-Track CA</button>
          </>}
        </div>
      </div>

      {/* Status stat strip */}
      <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:8,marginBottom:16}}>
        {CR_STATUSES.map(s=>(
          <div key={s.id} className="stat-card" style={{borderTopColor:s.color,cursor:'pointer'}}
            onClick={()=>setCrF(f=>({...f,status:f.status===s.id?'':s.id}))}>
            <div className="stat-label">{s.label}</div>
            <div className="stat-value" style={{color:s.color}}>{crs.filter(c=>c.status===s.id).length}</div>
          </div>
        ))}
      </div>

      {/* Main tabs */}
      <div style={S.tabBar}>
        <button style={S.tab(mainTab==='cr')} onClick={()=>setMainTab('cr')}>Change Requests</button>
        <button style={S.tab(mainTab==='ca')} onClick={()=>setMainTab('ca')}>
          Change Actions (My Work)
          {cas.length>0 && <span style={{marginLeft:6,...pill('#2E75B6'),fontSize:10,padding:'1px 6px'}}>{cas.length}</span>}
        </button>
      </div>

      {/* ── CR Tab ── */}
      {mainTab==='cr' && (
        <div style={{marginTop:14}}>
          <div className="filters-bar" style={{marginBottom:12}}>
            <div className="filter-input-wrap">
              <span style={{fontSize:14,color:'var(--text-muted)'}}>🔍</span>
              <input placeholder="Search ID, title…" value={crF.q}
                onChange={e=>setCrF(f=>({...f,q:e.target.value}))}/>
            </div>
            <select className="filter-select" value={crF.status} onChange={e=>setCrF(f=>({...f,status:e.target.value}))}>
              <option value="">All Status</option>
              {CR_STATUSES.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <select className="filter-select" value={crF.priority} onChange={e=>setCrF(f=>({...f,priority:e.target.value}))}>
              <option value="">All Priority</option>
              {PRIORITIES.map(p=><option key={p}>{p}</option>)}
            </select>
            <span className="filter-count">{crs.length} CRs</span>
          </div>

          {crView==='kanban'
            ? <KanbanView crs={crs} onSelect={setSelCR} onAddCA={setNewCA}/>
            : (
              <div className="card">
                <div className="table-wrap">
                  {loadCR
                    ? <div className="page-loading"><div className="spinner"/></div>
                    : crs.length===0
                      ? <div className="empty-state"><span className="empty-state-icon">⟲</span><div className="empty-state-title">No Change Requests found</div></div>
                      : (
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>CR ID</th><th>Title</th><th>Priority</th><th>Status</th>
                              <th>Initiator</th><th>Approver</th><th>Created</th><th>Days</th><th>Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pageCRs.map(cr=>(
                              <tr key={cr.id} style={{cursor:'pointer', borderLeft:cr.priority==='Critical'?'3px solid #C00000':''}}>
                                <td className="id-cell" onClick={()=>setSelCR(cr)}>{cr.id}</td>
                                <td style={{fontWeight:600,maxWidth:200}} onClick={()=>setSelCR(cr)}>
                                  {cr.fastTrack && <span style={{fontSize:10,background:'#E07000',color:'#fff',borderRadius:3,padding:'1px 6px',marginRight:5,fontWeight:700,verticalAlign:'middle'}}>⚡ Fast-Track</span>}
                                  {cr.title}
                                  {cr.revision>1 && <span style={{...pill('#888'),marginLeft:6,fontSize:10}}>Rev {cr.revision}</span>}
                                </td>
                                <td onClick={()=>setSelCR(cr)}><span style={pill(PRI_COLORS[cr.priority]||'#888')}>{cr.priority}</span></td>
                                <td onClick={()=>setSelCR(cr)}><span style={sPill(CR_STATUSES,cr.status)}>{CR_STATUSES.find(s=>s.id===cr.status)?.label||cr.status}</span></td>
                                <td style={{fontSize:12}} onClick={()=>setSelCR(cr)}>{cr.initiator}</td>
                                <td style={{fontSize:12}} onClick={()=>setSelCR(cr)}>{cr.approver||'—'}</td>
                                <td style={{fontSize:11,fontFamily:'var(--font-mono)',color:'var(--text-muted)'}} onClick={()=>setSelCR(cr)}>{cr.createdAt?new Date(cr.createdAt).toLocaleDateString():'—'}</td>
                                <td style={{fontSize:12}} onClick={()=>setSelCR(cr)}>{daysSince(cr.createdAt)}d</td>
                                <td onClick={e=>e.stopPropagation()}>
                                  {cr.status==='approved' && (
                                    <button
                                      style={{background:'#107c41',color:'#fff',border:'none',borderRadius:4,padding:'4px 10px',cursor:'pointer',fontWeight:600,fontSize:11,whiteSpace:'nowrap'}}
                                      onClick={()=>setNewCA(cr.id)}
                                      title="Add Change Action to this CR">
                                      + Add CA
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                </div>
                {totalPg>1 && (
                  <div style={{padding:'10px 14px',borderTop:'1px solid var(--border-light)'}}>
                    <div className="pagination">
                      {Array.from({length:Math.min(totalPg,7)},(_,i)=>i+1).map(p=>(
                        <button key={p} className={`page-btn${p===crPage?' active':''}`} onClick={()=>setCrPage(p)}>{p}</button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
        </div>
      )}

      {/* ── CA Tab ── */}
      {mainTab==='ca' && (
        <div style={{marginTop:14}}>
          <div className="filters-bar" style={{marginBottom:12}}>
            <select className="filter-select" value={caF.status} onChange={e=>setCaF(f=>({...f,status:e.target.value}))}>
              <option value="">Active (In Work / In Approval)</option>
              {CA_STATUSES.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
            <label style={{display:'flex',alignItems:'center',gap:6,fontSize:12}}>
              <input type="checkbox" checked={caF.all} onChange={e=>setCaF(f=>({...f,all:e.target.checked}))}/>
              Show all users
            </label>
            <span className="filter-count">{cas.length} CAs</span>
          </div>
          <div className="card">
            <div className="table-wrap">
              {loadCA
                ? <div className="page-loading"><div className="spinner"/></div>
                : cas.length===0
                  ? <div className="empty-state"><span className="empty-state-icon">✓</span><div className="empty-state-title">No Change Actions assigned to you</div></div>
                  : (
                    <table className="data-table">
                      <thead><tr><th>CA ID</th><th>CR ID</th><th>Title</th><th>Assignee</th><th>Status</th><th>Due Date</th><th>Overdue</th></tr></thead>
                      <tbody>
                        {cas.map(ca=>(
                          <tr key={ca.id} onClick={()=>setSelCA(ca)} style={{cursor:'pointer',background:ca.isOverdue?'#fff5f5':''}}>
                            <td className="id-cell">{ca.id}</td>
                            <td className="id-cell" style={{color:'#2E75B6'}}>{ca.crId}</td>
                            <td style={{fontWeight:600}}>{ca.title}</td>
                            <td style={{fontSize:12}}>{ca.assignee||'—'}</td>
                            <td><span style={sPill(CA_STATUSES,ca.status)}>{CA_STATUSES.find(s=>s.id===ca.status)?.label||ca.status}</span></td>
                            <td style={{fontSize:12}}>{ca.dueDate?new Date(ca.dueDate).toLocaleDateString():'—'}</td>
                            <td>{ca.isOverdue&&<span style={pill('#C00000')}>Overdue</span>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
            </div>
          </div>
        </div>
      )}

      {/* Drawers & Modals */}
      {selCR && (
        <CRDrawer
          cr={selCR}
          users={users}
          onClose={()=>setSelCR(null)}
          onRefresh={loadCRs}
          addToast={addToast}
          user={user}
          onOpenCA={ca=>{setSelCA(ca);}}
          onNewCA={crId=>setNewCA(crId)}
        />
      )}
      {selCA && (
        <CADrawer
          ca={selCA}
          users={users}
          onClose={()=>setSelCA(null)}
          onRefresh={()=>{loadCAs();loadCRs();}}
          addToast={addToast}
          user={user}
        />
      )}
      {newCR && (
        <CRFormModal
          users={users}
          onClose={()=>setNewCR(false)}
          onSaved={()=>{setNewCR(false);loadCRs();}}
          addToast={addToast}
        />
      )}
      {newCA && (
        <CAFormModal
          crId={newCA}
          users={users}
          onClose={()=>setNewCA(null)}
          onSaved={()=>{setNewCA(null);loadCRs();loadCAs();}}
          addToast={addToast}
        />
      )}
      {newStandaloneCA && (
        <CAFormModal
          crId={null}
          fastTrack={true}
          users={users}
          onClose={()=>setNewStandaloneCA(false)}
          onSaved={()=>{setNewStandaloneCA(false);loadCRs();loadCAs();}}
          addToast={addToast}
        />
      )}
    </div>
  );
}

// ── Kanban View ───────────────────────────────────────────────
function KanbanView({ crs, onSelect, onAddCA }) {
  return (
    <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:10,alignItems:'start'}}>
      {CR_STATUSES.map(col=>(
        <div key={col.id} style={{background:'#f8f9fa',border:'1px solid #e0e0e0',borderRadius:6,padding:8}}>
          <div style={{fontWeight:700,fontSize:11,color:col.color,textTransform:'uppercase',letterSpacing:'.5px',marginBottom:8,borderBottom:`2px solid ${col.color}`,paddingBottom:4}}>
            {col.label} <span style={{color:'#aaa',fontWeight:400}}>({crs.filter(c=>c.status===col.id).length})</span>
          </div>
          {crs.filter(c=>c.status===col.id).map(cr=>(
            <div key={cr.id} style={{background:'#fff',border:'1px solid #e0e0e0',borderRadius:5,padding:10,marginBottom:8,cursor:'pointer',borderLeft:cr.priority==='Critical'?'3px solid #C00000':''}}>
              <div onClick={()=>onSelect(cr)}>
                <div style={{fontFamily:'monospace',fontSize:10,color:'#2E75B6',marginBottom:2}}>
                  {cr.id}{cr.revision>1?` · Rev${cr.revision}`:''}
                  {cr.fastTrack && <span style={{marginLeft:6,fontSize:9,background:'#E07000',color:'#fff',borderRadius:3,padding:'1px 5px',fontWeight:700}}>⚡ FT</span>}
                </div>
                <div style={{fontSize:12,fontWeight:600,lineHeight:1.35,marginBottom:6}}>{cr.title}</div>
                <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:6}}>
                  <span style={pill(PRI_COLORS[cr.priority]||'#888')}>{cr.priority}</span>
                  <div style={{width:22,height:22,borderRadius:'50%',background:'#2E75B6',color:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontSize:9,fontWeight:700}}>{initials(cr.initiator)}</div>
                </div>
                <div style={{fontSize:10,color:'#aaa'}}>{daysSince(cr.createdAt)}d open</div>
              </div>
              {cr.status==='approved' && (
                <button
                  style={{marginTop:8,width:'100%',background:'#107c41',color:'#fff',border:'none',borderRadius:4,padding:'5px 8px',cursor:'pointer',fontWeight:600,fontSize:11}}
                  onClick={e=>{e.stopPropagation();onAddCA(cr.id);}}>
                  + Add CA
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// ── CR Drawer ─────────────────────────────────────────────────
function CRDrawer({ cr:init, users, onClose, onRefresh, addToast, user, onOpenCA, onNewCA }) {
  const [cr, setCr]     = useState(null); // null = loading
  const [tab, setTab]   = useState('details');
  const [busy, setBusy] = useState(false);
  const [cmts, setCmts] = useState([]);
  const [cmtTxt, setCmtTxt] = useState('');
  const [form, setForm] = useState({ title:'', description:'', priority:'Medium', approverId:'', approver:'' });
  const [dlg, setDlg]                   = useState(null);
  const [dlgCmt, setDlgCmt]             = useState('');
  const [history, setHistory]           = useState([]);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  // Always load full CR (with changeActions) from API
  const reload = useCallback(async () => {
    try {
      const { data } = await crAPI.get(init.id);
      setCr(data);
      setForm({
        title:      data.title        || '',
        description:data.description  || '',
        priority:   data.priority     || 'Medium',
        approverId: data.approverId   || '',
        approver:   data.approver     || '',
      });
    } catch(e) {
      addToast('Failed to load CR details','error');
    }
  }, [init.id]);

  useEffect(() => { reload(); }, [init.id]);
  useEffect(() => {
    if (tab==='comments') crAPI.comments(init.id).then(r=>setCmts(r.data)).catch(()=>{});
    if (tab==='history')  crAPI.history(init.id).then(r=>setHistory(r.data)).catch(()=>{});
  }, [tab, init.id]);

  const save = async () => {
    setBusy(true);
    try {
      await crAPI.update(cr.id, { title:form.title, description:form.description, priority:form.priority, approver:form.approver, approver_id:form.approverId });
      addToast('CR saved','success'); reload(); onRefresh();
    } catch(e) { addToast(e?.response?.data?.error||'Save failed','error'); }
    setBusy(false);
  };

  const doTransition = async () => {
    const isRej = dlg==='draft' && cr.status==='in_approval';
    if (isRej && dlgCmt.trim().length<10) { addToast('Rejection reason must be ≥10 chars','error'); return; }
    setBusy(true);
    try {
      await crAPI.transition(cr.id, dlg, dlgCmt);
      addToast(`CR moved to ${CR_STATUSES.find(s=>s.id===dlg)?.label}`,'success');
      setDlg(null); setDlgCmt(''); reload(); onRefresh();
    } catch(e) { addToast(e?.response?.data?.error||'Transition failed','error'); }
    setBusy(false);
  };

  const deleteCR = async () => {
    const isCompleted = cr.status === 'completed';
    try {
      if (isCompleted) await crAPI.forceDelete(cr.id);
      else await crAPI.delete(cr.id);
      addToast(`CR ${cr.id} deleted successfully`, 'success');
      setShowDeleteModal(false);
      onClose(); onRefresh();
    } catch(e) { addToast(e?.response?.data?.error || 'Delete failed', 'error'); }
  };

  const postCmt = async () => {
    if (!cmtTxt.trim()) return;
    try {
      await crAPI.addComment(cr.id, cmtTxt);
      setCmtTxt('');
      crAPI.comments(cr.id).then(r=>setCmts(r.data)).catch(()=>{});
      addToast('Comment added','success');
    } catch { addToast('Failed','error'); }
  };

  // While loading, show spinner using init data for header
  if (!cr) {
    return (
      <>
        <div style={S.overlay} onClick={onClose}/>
        <div style={S.drawer}>
          <div style={S.hdr}>
            <div>
              <div style={{fontSize:11,opacity:.7}}>Change Request</div>
              <div style={{fontSize:17,fontWeight:700}}>{init.id}</div>
            </div>
            <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:20,cursor:'pointer'}}>✕</button>
          </div>
          <div style={{display:'flex',alignItems:'center',justifyContent:'center',flex:1}}>
            <div className="spinner"/>
          </div>
        </div>
      </>
    );
  }

  const allowed = CR_TRANSITIONS[cr.status] || [];
  const isApproved = cr.status === 'approved';
  const caCount = (cr.changeActions||[]).length;

  return (
    <>
      <div style={S.overlay} onClick={onClose}/>
      <div style={S.drawer}>

        {/* Header */}
        <div style={S.hdr}>
          <div style={{flex:1,minWidth:0}}>
            <div style={{fontSize:11,opacity:.7,marginBottom:2}}>Change Request</div>
            <div style={{fontSize:17,fontWeight:700}}>{cr.id}</div>
            <div style={{fontSize:12,opacity:.85,marginTop:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{cr.title}</div>
            <div style={{display:'flex',gap:6,marginTop:8,flexWrap:'wrap'}}>
              <span style={{...pill('#fff'),background:'rgba(255,255,255,.18)',color:'#fff',border:'1px solid rgba(255,255,255,.3)'}}>{cr.priority}</span>
              <span style={{...pill('#fff'),background:'rgba(255,255,255,.18)',color:'#fff',border:'1px solid rgba(255,255,255,.3)'}}>{CR_STATUSES.find(s=>s.id===cr.status)?.label}</span>
              {cr.revision>1 && <span style={{...pill('#fff'),background:'rgba(255,255,255,.12)',color:'#fff',border:'1px solid rgba(255,255,255,.25)'}}>Rev {cr.revision}</span>}
              {cr.fastTrack && <span style={{...pill('#fff'),background:'#E07000',color:'#fff',border:'none',fontWeight:700}}>⚡ Fast-Track</span>}
            </div>
          </div>
          <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:20,cursor:'pointer',marginLeft:8}}>✕</button>
        </div>

        {/* ── ACTION STRIP — transition buttons + Delete ── */}
        <div style={S.strip}>
          {/* Lifecycle transition buttons */}
          {allowed.map(to=>{
            const s = CR_STATUSES.find(x=>x.id===to);
            const isRej = to==='draft' && cr.status==='in_approval';
            return (
              <button key={to}
                style={{...S.btnP(isRej?'#C00000':s?.color), fontSize:12, padding:'6px 14px'}}
                onClick={()=>{setDlg(to); setDlgCmt('');}}>
                {isRej ? '↩ Reject' : `→ ${s?.label}`}
              </button>
            );
          })}

          {/* Delete button — all states; completed = admin force-delete */}
          <button style={{...S.btnP('#C00000'), fontSize:12, padding:'6px 12px', marginLeft:'auto'}}
            onClick={() => setShowDeleteModal(true)} title="Delete this CR">
            🗑 Delete
          </button>
        </div>

        {/* ── CA QUICK BANNER — visible regardless of active tab ── */}
        {isApproved && (
          <div style={{padding:'10px 20px', background:'#f0faf4', borderBottom:'1px solid #b7dfca', display:'flex', alignItems:'center', justifyContent:'space-between'}}>
            <div style={{fontSize:12, color:'#107c41', fontWeight:600}}>
              ✅ CR Approved — Add Change Actions below. CR will <b>auto-complete</b> when all CAs are completed.
              {caCount>0 && <span style={{marginLeft:8, fontWeight:400, color:'#555'}}>{caCount} CA{caCount>1?'s':''} linked</span>}
            </div>
            <button style={{...S.caBtn, padding:'5px 14px', fontSize:12}} onClick={()=>{onNewCA(cr.id);}}>
              ＋ Add CA
            </button>
          </div>
        )}
        {cr.status==='completed' && (
          <div style={{padding:'10px 20px', background:'#e8f5e9', borderBottom:'1px solid #a5d6a7', display:'flex', alignItems:'center', gap:8}}>
            <span style={{fontSize:16}}>🏁</span>
            <div style={{fontSize:12, color:'#2e7d32', fontWeight:600}}>
              CR Completed — all {caCount} Change Action{caCount!==1?'s':''} were completed. This CR is now archived.
            </div>
          </div>
        )}

        {/* Tabs */}
        <div style={S.tabBar}>
          {['details','actions','affected','issues','comments','history','attachments'].map(t=>(
            <button key={t} style={S.tab(tab===t)} onClick={()=>setTab(t)}>
              {t==='details' ? 'Details'
               : t==='actions' ? `Change Actions (${caCount})`
               : t==='affected' ? `🔩 Affected Items (${(() => { try { const p = typeof cr.linkedParts==='string'?JSON.parse(cr.linkedParts):cr.linkedParts; const d = typeof cr.linkedDocuments==='string'?JSON.parse(cr.linkedDocuments):cr.linkedDocuments; const c = typeof cr.linkedCad==='string'?JSON.parse(cr.linkedCad):cr.linkedCad; return (Array.isArray(p)?p.length:0)+(Array.isArray(d)?d.length:0)+(Array.isArray(c)?c.length:0); } catch{return 0;} })()})`
               : t==='issues' ? `🔗 Issues (${(() => { try { const i = typeof cr.linkedIssues==='string'?JSON.parse(cr.linkedIssues):cr.linkedIssues; return Array.isArray(i)?i.length:(cr.linkedIssueId?1:0); } catch{return cr.linkedIssueId?1:0;} })()})`
               : t==='comments' ? 'Comments'
               : t==='history' ? '📋 History'
               : '📎 Attachments'}
            </button>
          ))}
        </div>

        {/* Tab content */}
        <div style={S.body}>

          {/* Details Tab */}
          {tab==='details' && (
            <div style={{paddingTop:16}}>
              <div style={S.fg}>
                <label style={S.lbl}>Title *</label>
                <input style={S.inp} value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}/>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
                <div style={S.fg}>
                  <label style={S.lbl}>Priority</label>
                  <select style={S.inp} value={form.priority} onChange={e=>setForm(f=>({...f,priority:e.target.value}))}>
                    {PRIORITIES.map(p=><option key={p}>{p}</option>)}
                  </select>
                </div>
                <div style={S.fg}>
                  <label style={S.lbl}>Approver</label>
                  <SearchableSelect
                  value={form.approverId}
                  placeholder="— Select Approver —"
                  options={users.filter(u=>u.status==='active').map(u=>({value:u.id,label:`${u.name} (${u.role||u.dept||''})`}))}
                  onChange={(id,o)=>setForm(f=>({...f,approverId:id,approver:o?.label?.split(' (')[0]||''}))}
                />
                </div>
              </div>
              <div style={S.fg}>
                <label style={S.lbl}>Description</label>
                <textarea style={{...S.inp,height:90,resize:'vertical'}} value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))}/>
              </div>
              <div style={{display:'flex',gap:16,marginBottom:16,fontSize:12,color:'#555'}}>
                <span><b>Initiator:</b> {cr.initiator}</span>
                <span><b>Created:</b> {cr.createdAt?new Date(cr.createdAt).toLocaleDateString():'—'}</span>
                <span><b>Days open:</b> {daysSince(cr.createdAt)}</span>
              </div>
              {cr.fastTrack && (
                <div style={{marginBottom:16,padding:'10px 14px',background:'#fff8e1',border:'2px solid #E07000',borderRadius:6,fontSize:12,color:'#7a4a00'}}>
                  <div style={{fontWeight:700,marginBottom:4}}>⚡ Fast-Track CR</div>
                  <div>This CR was auto-created via the Fast-Track CA flow, bypassing the normal approval cycle.</div>
                  <div style={{marginTop:6}}><b>Reason:</b> {cr.fastTrackReason || '—'}</div>
                </div>
              )}
              <button style={S.btnP()} onClick={save} disabled={busy}>{busy?'Saving…':'Save Changes'}</button>
            </div>
          )}

          {/* Change Actions Tab */}
          {tab==='actions' && (
            <div style={{paddingTop:16}}>
              {!isApproved && cr.status !== 'completed' && (
                <div style={{padding:'10px 14px', background:'#fffbe6', border:'1px solid #ffe58f', borderRadius:6, marginBottom:14, fontSize:12, color:'#856404'}}>
                  <b>Change Actions can only be added when CR status is Approved.</b><br/>
                  Current status: <b>{CR_STATUSES.find(s=>s.id===cr.status)?.label}</b>
                  {(cr.status==='draft'||cr.status==='in_work') && ' — Use the transition buttons above to advance the CR.'}
                  {cr.status==='in_approval' && ' — Waiting for approver to approve.'}
                </div>
              )}

              {caCount===0 ? (
                <div style={{textAlign:'center', padding:32, color:'#aaa', background:'#fafafa', borderRadius:8, border:'1px dashed #ddd'}}>
                  <div style={{fontSize:32, marginBottom:8}}>📋</div>
                  <div style={{fontWeight:600, marginBottom:4}}>No Change Actions yet</div>
                  {isApproved && <div style={{fontSize:12}}>Click the green button above to create the first one</div>}
                </div>
              ) : (
                (cr.changeActions||[]).map(ca=>(
                  <div key={ca.id}
                    style={{background:'#fff',border:'1px solid #e0e0e0',borderRadius:6,padding:12,marginBottom:8,cursor:'pointer',transition:'box-shadow .15s'}}
                    onClick={()=>onOpenCA(ca)}
                    onMouseEnter={e=>e.currentTarget.style.boxShadow='0 2px 8px rgba(0,0,0,0.1)'}
                    onMouseLeave={e=>e.currentTarget.style.boxShadow='none'}>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start'}}>
                      <div>
                        <span style={{fontFamily:'monospace',fontSize:11,color:'#2E75B6'}}>{ca.id}</span>
                        <div style={{fontWeight:600,fontSize:13,marginTop:2}}>{ca.title}</div>
                      </div>
                      <span style={sPill(CA_STATUSES,ca.status)}>{CA_STATUSES.find(s=>s.id===ca.status)?.label||ca.status}</span>
                    </div>
                    <div style={{display:'flex',gap:14,marginTop:8,fontSize:11,color:'#666'}}>
                      <span>👤 {ca.assignee||'—'}</span>
                      <span>📅 {ca.dueDate?new Date(ca.dueDate).toLocaleDateString():'—'}</span>
                      {ca.isOverdue && <span style={pill('#C00000')}>Overdue</span>}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab==='affected' && cr && (
            <AffectedItemsPanel cr={cr} addToast={addToast} onRefresh={() => { reload(); onRefresh(); }} isLocked={cr.status==='completed'} />
          )}

          {tab==='issues' && cr && (
            <LinkedIssuesPanel cr={cr} addToast={addToast} onRefresh={() => { reload(); onRefresh(); }} isLocked={cr.status==='completed'} />
          )}

          {tab==='comments' && (
            <div style={{paddingTop:16}}>
              {cmts.length===0 && <div style={{color:'#aaa',textAlign:'center',padding:16}}>No comments yet</div>}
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
                <textarea style={{...S.inp,height:70,marginBottom:8}} placeholder="Add comment…"
                  value={cmtTxt} onChange={e=>setCmtTxt(e.target.value)}/>
                <button style={S.btnP()} onClick={postCmt} disabled={!cmtTxt.trim()}>Post Comment</button>
              </div>
            </div>
          )}

          {tab==='history' && (
            <HistoryPanel history={history} />
          )}

          {tab==='attachments' && cr && (
            <AttachmentsPanel entityType="cr" entityId={cr.id} addToast={addToast} currentUser={user} isLocked={cr.status==='completed'}/>
          )}
        </div>
      </div>

      {/* Transition Dialog */}
      {dlg && (
        <div style={S.dlg}>
          <div style={S.dlgBox}>
            <div style={{fontWeight:700,fontSize:15,marginBottom:14}}>
              {dlg==='draft' && cr.status==='in_approval' ? 'Reject CR' : `Move to ${CR_STATUSES.find(s=>s.id===dlg)?.label}`}
            </div>
            <div style={S.fg}>
              <label style={S.lbl}>
                {dlg==='draft' && cr.status==='in_approval' ? 'Rejection Reason * (min 10 chars)' : 'Comment (optional)'}
              </label>
              <textarea style={{...S.inp,height:80}} value={dlgCmt} onChange={e=>setDlgCmt(e.target.value)}
                placeholder={dlg==='draft' && cr.status==='in_approval' ? 'Reason for rejection…' : 'Optional comment…'}/>
            </div>
            <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button style={S.btnS} onClick={()=>setDlg(null)}>Cancel</button>
              <button style={S.btnP(dlg==='draft' && cr.status==='in_approval' ? '#C00000' : '#2E75B6')}
                onClick={doTransition} disabled={busy}>Confirm</button>
            </div>
          </div>
        </div>
      )}
      {showDeleteModal && cr && (
        <DeleteConfirmModal
          itemLabel={`CR ${cr.id} — "${cr.title}"`}
          detail="All linked Change Actions will also be permanently removed."
          onConfirm={deleteCR}
          onClose={() => setShowDeleteModal(false)}
        />
      )}
    </>
  );
}

// ── CA Drawer ─────────────────────────────────────────────────
function CADrawer({ ca:init, users, onClose, onRefresh, addToast, user }) {
  const [ca, setCa]     = useState(null);
  const [tab, setTab]   = useState('details');
  const [busy, setBusy] = useState(false);
  const [cmts, setCmts] = useState([]);
  const [cmtTxt, setCmtTxt] = useState('');
  const [form, setForm] = useState({ title:'', description:'', assigneeId:'', assignee:'', verifierId:'', verifier:'', dueDate:'' });
  const [dlg, setDlg]                     = useState(null);
  const [dlgCmt, setDlgCmt]               = useState('');
  const [compNotes, setCompNotes]         = useState('');
  const [history, setHistory]             = useState([]);
  const [showCADeleteModal, setShowCADeleteModal] = useState(false);

  const reload = useCallback(async () => {
    try {
      const { data } = await caAPI.get(init.id);
      setCa(data);
      setForm({
        title:      data.title      || '',
        description:data.description|| '',
        assigneeId: data.assigneeId ? String(data.assigneeId) : '',
        assignee:   data.assignee   || '',
        verifierId: data.verifierId ? String(data.verifierId) : '',
        verifier:   data.verifier   || '',
        dueDate:    data.dueDate ? data.dueDate.slice(0,10) : '',
      });
      setCompNotes(data.completionNotes || '');
    } catch(e) { addToast('Failed to load CA','error'); }
  }, [init.id]);

  useEffect(() => { reload(); }, [init.id]);
  useEffect(() => {
    if (tab==='comments') caAPI.comments(init.id).then(r=>setCmts(r.data)).catch(()=>{});
    if (tab==='history')  caAPI.history(init.id).then(r=>setHistory(r.data)).catch(()=>{});
  }, [tab, init.id]);

  const save = async () => {
    setBusy(true);
    try {
      await caAPI.update(ca.id, {
        title:form.title, description:form.description,
        assignee_id:form.assigneeId, assignee:form.assignee,
        verifier_id:form.verifierId, verifier:form.verifier,
        due_date:form.dueDate,
      });
      addToast('CA saved','success'); reload(); onRefresh();
    } catch(e) { addToast(e?.response?.data?.error||'Save failed','error'); }
    setBusy(false);
  };

  const doTransition = async () => {
    if (dlg==='in_approval' && compNotes.trim().length<10) { addToast('Completion Notes must be ≥10 chars','error'); return; }
    if (dlg==='draft' && ca.status==='in_approval' && dlgCmt.trim().length<10) { addToast('Rejection reason must be ≥10 chars','error'); return; }
    setBusy(true);
    try {
      const extra = dlg==='in_approval' ? { completionNotes:compNotes } : {};
      await caAPI.transition(ca.id, dlg, dlgCmt, extra);
      addToast(`CA moved to ${CA_STATUSES.find(s=>s.id===dlg)?.label}`,'success');
      setDlg(null); setDlgCmt(''); reload(); onRefresh();
    } catch(e) { addToast(e?.response?.data?.error||'Transition failed','error'); }
    setBusy(false);
  };

  const postCmt = async () => {
    if (!cmtTxt.trim()) return;
    try {
      await caAPI.addComment(ca.id, cmtTxt);
      setCmtTxt('');
      caAPI.comments(ca.id).then(r=>setCmts(r.data)).catch(()=>{});
      addToast('Comment added','success');
    } catch { addToast('Failed','error'); }
  };

  const deleteCA = async () => {
    const isCompleted = ca.status === 'completed';
    try {
      if (isCompleted) await caAPI.forceDelete(ca.id);
      else await caAPI.delete(ca.id);
      addToast(`CA ${ca.id} deleted successfully`, 'success');
      setShowCADeleteModal(false);
      onClose(); onRefresh();
    } catch(e) { addToast(e?.response?.data?.error || 'Delete failed', 'error'); }
  };

  if (!ca) {
    return (
      <>
        <div style={{...S.overlay,zIndex:1050}} onClick={onClose}/>
        <div style={{...S.drawer,zIndex:1060,width:560}}>
          <div style={S.hdr}>
            <div>
              <div style={{fontSize:11,opacity:.7}}>Change Action</div>
              <div style={{fontSize:16,fontWeight:700}}>{init.id}</div>
            </div>
            <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:20,cursor:'pointer'}}>✕</button>
          </div>
          <div style={{display:'flex',alignItems:'center',justifyContent:'center',flex:1}}>
            <div className="spinner"/>
          </div>
        </div>
      </>
    );
  }

  const allowed = CA_TRANSITIONS[ca.status] || [];

  return (
    <>
      <div style={{...S.overlay,zIndex:1050}} onClick={onClose}/>
      <div style={{...S.drawer,zIndex:1060,width:560}}>
        <div style={S.hdr}>
          <div>
            <div style={{fontSize:11,opacity:.7}}>Change Action</div>
            <div style={{fontSize:16,fontWeight:700}}>{ca.id}</div>
            <div style={{fontSize:12,opacity:.8}}>Parent CR: {ca.crId} — {ca.crTitle||''}</div>
            <div style={{display:'flex',gap:6,marginTop:6}}>
              <span style={{...pill('#fff'),background:'rgba(255,255,255,.18)',color:'#fff',border:'1px solid rgba(255,255,255,.3)'}}>
                {CA_STATUSES.find(s=>s.id===ca.status)?.label}
              </span>
              {ca.isOverdue && <span style={{background:'#C00000',color:'#fff',padding:'2px 8px',borderRadius:20,fontSize:11,fontWeight:600}}>Overdue</span>}
            </div>
          </div>
          <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:20,cursor:'pointer',marginLeft:8}}>✕</button>
        </div>

        <div style={S.strip}>
          {allowed.map(to=>{
            const s = CA_STATUSES.find(x=>x.id===to);
            const isRej = to==='draft' && ca.status==='in_approval';
            return (
              <button key={to}
                style={{...S.btnP(isRej?'#C00000':s?.color), fontSize:12, padding:'6px 14px'}}
                onClick={()=>{setDlg(to);setDlgCmt('');}}>
                {isRej ? '↩ Reject' : `→ ${s?.label}`}
              </button>
            );
          })}
          <button style={{...S.btnP('#C00000'), fontSize:12, padding:'6px 12px', marginLeft:'auto'}}
            onClick={() => setShowCADeleteModal(true)} title="Delete this CA">
            🗑 Delete
          </button>
        </div>

        <div style={S.tabBar}>
          {['details','comments','history','attachments'].map(t=>(
            <button key={t} style={S.tab(tab===t)} onClick={()=>setTab(t)}>
              {t==='details' ? 'Details' : t==='comments' ? 'Comments' : t==='history' ? '📋 History' : '📎 Attachments'}
            </button>
          ))}
        </div>

        <div style={S.body}>
          {tab==='details' && (
            <div style={{paddingTop:16}}>
              <div style={S.fg}><label style={S.lbl}>Title</label>
                <input style={S.inp} value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}/>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
                <div style={S.fg}><label style={S.lbl}>Assignee</label>
                  <SearchableSelect
                    value={form.assigneeId}
                    placeholder="— Select Assignee —"
                    options={users.filter(u=>u.status==='active').map(u=>({value:String(u.id),label:`${u.name} (${u.role||u.dept||''})`}))}
                    onChange={(id,o)=>setForm(f=>({...f,assigneeId:id,assignee:o?.label?.split(' (')[0]||''}))}
                  />
                </div>
                <div style={S.fg}><label style={S.lbl}>Reviewer</label>
                  <SearchableSelect
                    value={form.verifierId}
                    placeholder="— Select Reviewer —"
                    options={users.filter(u=>u.status==='active').map(u=>({value:String(u.id),label:`${u.name} (${u.role||u.dept||''})`}))}
                    onChange={(id,o)=>setForm(f=>({...f,verifierId:id,verifier:o?.label?.split(' (')[0]||''}))}
                  />
                </div>
              </div>
              <div style={S.fg}><label style={S.lbl}>Due Date</label>
                <input style={S.inp} type="date" value={form.dueDate} onChange={e=>setForm(f=>({...f,dueDate:e.target.value}))}/>
              </div>
              <div style={S.fg}><label style={S.lbl}>Description</label>
                <textarea style={{...S.inp,height:70}} value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))}/>
              </div>
              {ca.completionNotes && (
                <div style={S.fg}><label style={S.lbl}>Completion Notes</label>
                  <div style={{...S.cmt,fontSize:13}}>{ca.completionNotes}</div>
                </div>
              )}
              <div style={{display:'flex',gap:16,marginBottom:16,fontSize:12,color:'#555'}}>
                <span><b>CR:</b> {ca.crId}</span>
                <span><b>Due:</b> {ca.dueDate?new Date(ca.dueDate).toLocaleDateString():'—'}</span>
              </div>
              <button style={S.btnP()} onClick={save} disabled={busy}>{busy?'Saving…':'Save'}</button>
            </div>
          )}

          {tab==='comments' && (
            <div style={{paddingTop:16}}>
              {cmts.length===0 && <div style={{color:'#aaa',textAlign:'center',padding:16}}>No comments yet</div>}
              {cmts.map(c=>(
                <div key={c.id} style={S.cmt}>
                  <div style={{display:'flex',justifyContent:'space-between',marginBottom:4}}>
                    <b style={{fontSize:12}}>{c.author}</b>
                    <span style={{fontSize:11,color:'#999'}}>{new Date(c.createdAt).toLocaleString()}</span>
                  </div>
                  <div style={{fontSize:13}}>{c.body}</div>
                </div>
              ))}
              <textarea style={{...S.inp,height:70,marginTop:12,marginBottom:8}} placeholder="Add comment…"
                value={cmtTxt} onChange={e=>setCmtTxt(e.target.value)}/>
              <button style={S.btnP()} onClick={postCmt} disabled={!cmtTxt.trim()}>Post</button>
            </div>
          )}

          {tab==='history' && (
            <HistoryPanel history={history} />
          )}

          {tab==='attachments' && ca && (
            <AttachmentsPanel entityType="ca" entityId={ca.id} addToast={addToast} currentUser={null}/>
          )}
        </div>
      </div>

      {dlg && (
        <div style={{...S.dlg,zIndex:1200}}>
          <div style={S.dlgBox}>
            <div style={{fontWeight:700,marginBottom:14}}>
              {dlg==='in_approval' ? 'Request Approval'
               : dlg==='draft' ? 'Reject CA'
               : `Move to ${CA_STATUSES.find(s=>s.id===dlg)?.label}`}
            </div>
            {dlg==='in_approval' && (
              <div style={S.fg}>
                <label style={S.lbl}>Completion Notes * (min 10 chars)</label>
                <textarea style={{...S.inp,height:80}} value={compNotes} onChange={e=>setCompNotes(e.target.value)} placeholder="Describe what was done…"/>
                <div style={{fontSize:11,color:compNotes.trim().length>=10?'#107c41':'#C00000',marginTop:3}}>
                  {compNotes.trim().length}/10 {compNotes.trim().length>=10?'✓':''}
                </div>
              </div>
            )}
            <div style={S.fg}>
              <label style={S.lbl}>
                {dlg==='draft' && ca.status==='in_approval' ? 'Reason * (min 10 chars)' : 'Comment (optional)'}
              </label>
              <textarea style={{...S.inp,height:70}} value={dlgCmt} onChange={e=>setDlgCmt(e.target.value)}/>
            </div>
            <div style={{display:'flex',gap:8,justifyContent:'flex-end',marginTop:8}}>
              <button style={S.btnS} onClick={()=>setDlg(null)}>Cancel</button>
              <button style={S.btnP(dlg==='draft'?'#C00000':'#2E75B6')} onClick={doTransition} disabled={busy}>Confirm</button>
            </div>
          </div>
        </div>
      )}
      {showCADeleteModal && ca && (
        <DeleteConfirmModal
          itemLabel={`CA ${ca.id} — "${ca.title}"`}
          detail={ca.status === 'completed' ? 'This Change Action is completed and will be permanently removed.' : undefined}
          onConfirm={deleteCA}
          onClose={() => setShowCADeleteModal(false)}
        />
      )}
    </>
  );
}

// ── Linked Issues Panel ───────────────────────────────────────
function LinkedIssuesPanel({ cr, addToast, onRefresh, isLocked = false }) {
  const [linkedIssues, setLinkedIssues] = React.useState([]);
  const [search, setSearch]             = React.useState('');
  const [searchResults, setSearchResults] = React.useState([]);
  const [searching, setSearching]       = React.useState(false);
  const [saving, setSaving]             = React.useState(false);
  const [showSearch, setShowSearch]     = React.useState(false);
  const searchTimer                     = React.useRef(null);

  const SEV_COLOR = { Critical:'#C00000', High:'#E07000', Medium:'#2E75B6', Low:'#888888' };
  const STAT_COLOR = { completed:'#107c41', in_work:'#2E75B6', in_approval:'#E07000', draft:'#888', todo:'#888' };
  const STAT_LABEL = { draft:'Draft', todo:'To Do', in_work:'In Work', in_approval:'In Approval', completed:'Completed' };

  // Parse linked_issues JSON from CR
  React.useEffect(() => {
    let parsed = [];
    try {
      if (cr.linkedIssues) {
        parsed = typeof cr.linkedIssues === 'string' ? JSON.parse(cr.linkedIssues) : cr.linkedIssues;
      } else if (cr.linkedIssueId) {
        // Backwards-compat: single linked_issue_id
        parsed = [{ id: cr.linkedIssueId, title: cr.linkedIssue?.title || cr.linkedIssueId, severity: cr.linkedIssue?.severity || '—', status: cr.linkedIssue?.status || '—' }];
      }
    } catch { parsed = []; }
    setLinkedIssues(Array.isArray(parsed) ? parsed : []);
  }, [cr.linkedIssues, cr.linkedIssueId]);

  // Live search issues
  React.useEffect(() => {
    if (!search.trim()) { setSearchResults([]); return; }
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      setSearching(true);
      try {
        const { data } = await cmIssueAPI.list({ q: search, limit: 20 });
        const results = Array.isArray(data) ? data : [];
        const linkedIds = linkedIssues.map(i => i.id);
        setSearchResults(results.filter(i => !linkedIds.includes(i.id)));
      } catch { setSearchResults([]); }
      setSearching(false);
    }, 300);
    return () => clearTimeout(searchTimer.current);
  }, [search, linkedIssues]);

  const saveLinked = async (newLinked) => {
    setSaving(true);
    try {
      await crAPI.update(cr.id, {
        linked_issues: newLinked,
        // Keep single linked_issue_id for backwards compat (use first linked issue)
        linked_issue_id: newLinked.length > 0 ? newLinked[0].id : '',
      });
      setLinkedIssues(newLinked);
      onRefresh();
    } catch (e) { addToast(e?.response?.data?.error || 'Failed to update linked issues', 'error'); }
    setSaving(false);
  };

  const linkIssue = async (issue) => {
    const newLinked = [...linkedIssues, { id: issue.id, title: issue.title, severity: issue.severity, status: issue.status, module: issue.module }];
    await saveLinked(newLinked);
    // Also set back-reference on the issue: linked_cr_id
    try { await cmIssueAPI.update(issue.id, { linked_cr_id: cr.id }); } catch {}
    setSearch(''); setSearchResults([]);
    addToast(`Issue "${issue.id}" linked to ${cr.id}`, 'success');
  };

  const unlinkIssue = async (issueId) => {
    const newLinked = linkedIssues.filter(i => i.id !== issueId);
    await saveLinked(newLinked);
    // Clear back-reference
    try { await cmIssueAPI.update(issueId, { linked_cr_id: '' }); } catch {}
    addToast('Issue unlinked', 'success');
  };

  return (
    <div style={{ paddingTop: 16 }}>
      {/* Lock banner */}
      {isLocked && (
        <div style={{ display:'flex', alignItems:'center', gap:8, background:'#f0f4ff', border:'1px solid #c5d0f5', borderRadius:6, padding:'8px 12px', marginBottom:14, fontSize:12, color:'#1F3864' }}>
          🔒 <span><b>Read-only:</b> This CR is completed. Linked issues are locked for audit traceability.</span>
        </div>
      )}
      {/* Header */}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
        <div style={{ fontWeight:600, fontSize:13, color:'#1F3864' }}>
          Linked Issues {linkedIssues.length > 0 && <span style={{ color:'#888', fontWeight:400 }}>({linkedIssues.length})</span>}
        </div>
        {!isLocked && (
        <button
          style={{ background:'#2E75B6', color:'#fff', border:'none', borderRadius:4, padding:'5px 14px', cursor:'pointer', fontWeight:600, fontSize:12 }}
          onClick={() => setShowSearch(s => !s)}>
          {showSearch ? '✕ Cancel' : '🔗 Link Issue'}
        </button>
        )}
      </div>

      {/* Issue search panel */}
      {showSearch && (
        <div style={{ marginBottom:14, background:'#f0f4ff', border:'1px solid #c5d0f5', borderRadius:6, padding:12 }}>
          <div style={{ fontSize:12, fontWeight:600, color:'#1F3864', marginBottom:8 }}>Search Issues</div>
          <div style={{ position:'relative' }}>
            <input
              style={{ width:'100%', padding:'7px 10px', border:'1px solid #ddd', borderRadius:4, fontSize:13, boxSizing:'border-box' }}
              placeholder="Type issue ID or title…"
              value={search}
              onChange={e => setSearch(e.target.value)}
              autoFocus
            />
            {searching && (
              <span style={{ position:'absolute', right:10, top:'50%', transform:'translateY(-50%)', fontSize:11, color:'#888' }}>Searching…</span>
            )}
          </div>
          {searchResults.length > 0 && (
            <div style={{ marginTop:8, maxHeight:220, overflowY:'auto', border:'1px solid #ddd', borderRadius:4, background:'#fff' }}>
              {searchResults.map(iss => (
                <div key={iss.id}
                  style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 12px', borderBottom:'1px solid #f0f0f0', cursor:'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.background='#e8f0fe'}
                  onMouseLeave={e => e.currentTarget.style.background='#fff'}
                  onClick={() => linkIssue(iss)}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:2 }}>
                      <span style={{ fontFamily:'monospace', fontSize:11, color:'#2E75B6', flexShrink:0 }}>{iss.id}</span>
                      <span style={{ fontWeight:600, fontSize:13, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{iss.title}</span>
                    </div>
                    <div style={{ fontSize:11, color:'#888', display:'flex', gap:8 }}>
                      <span style={{ color: SEV_COLOR[iss.severity]||'#888', fontWeight:600 }}>{iss.severity}</span>
                      <span>·</span>
                      <span style={{ color: STAT_COLOR[iss.status]||'#888' }}>{STAT_LABEL[iss.status]||iss.status}</span>
                      {iss.module && <><span>·</span><span>{iss.module}</span></>}
                    </div>
                  </div>
                  <button style={{ background:'#2E75B6', color:'#fff', border:'none', borderRadius:4, padding:'4px 10px', fontSize:11, cursor:'pointer', fontWeight:600, flexShrink:0 }}
                    disabled={saving}>
                    Link →
                  </button>
                </div>
              ))}
            </div>
          )}
          {search.trim() && !searching && searchResults.length === 0 && (
            <div style={{ marginTop:8, fontSize:12, color:'#aaa', textAlign:'center', padding:8 }}>No issues found matching "{search}"</div>
          )}
        </div>
      )}

      {/* Linked issues list */}
      {linkedIssues.length === 0 ? (
        <div style={{ textAlign:'center', padding:32, color:'#bbb', border:'2px dashed #e0e0e0', borderRadius:8 }}>
          <div style={{ fontSize:28, marginBottom:8 }}>🔗</div>
          <div style={{ fontSize:13 }}>No issues linked yet</div>
          <div style={{ fontSize:11, marginTop:4 }}>Click "🔗 Link Issue" to associate issues with this Change Request</div>
        </div>
      ) : (
        <div>
          {linkedIssues.map(iss => (
            <div key={iss.id}
              style={{ display:'flex', alignItems:'center', gap:10, padding:'11px 14px', background:'#f8f9fa', border:'1px solid #e0e8f5', borderRadius:6, marginBottom:8 }}>
              <div style={{ width:4, height:36, borderRadius:2, background: SEV_COLOR[iss.severity]||'#888', flexShrink:0 }}/>
              <div style={{ flex:1, minWidth:0 }}>
                <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:3 }}>
                  <span style={{ fontFamily:'monospace', fontSize:11, color:'#2E75B6', flexShrink:0 }}>{iss.id}</span>
                  <span style={{ fontWeight:600, fontSize:13, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{iss.title}</span>
                </div>
                <div style={{ display:'flex', gap:8, fontSize:11 }}>
                  <span style={{ ...{ display:'inline-block', padding:'1px 7px', borderRadius:20, fontSize:10, fontWeight:600 }, background:(SEV_COLOR[iss.severity]||'#888')+'22', color:SEV_COLOR[iss.severity]||'#888', border:`1px solid ${(SEV_COLOR[iss.severity]||'#888')}66` }}>{iss.severity}</span>
                  <span style={{ ...{ display:'inline-block', padding:'1px 7px', borderRadius:20, fontSize:10, fontWeight:600 }, background:(STAT_COLOR[iss.status]||'#888')+'22', color:STAT_COLOR[iss.status]||'#888', border:`1px solid ${(STAT_COLOR[iss.status]||'#888')}66` }}>{STAT_LABEL[iss.status]||iss.status}</span>
                  {iss.module && <span style={{ color:'#888' }}>{iss.module}</span>}
                </div>
              </div>
              {!isLocked && (
              <button
                onClick={() => unlinkIssue(iss.id)}
                disabled={saving}
                style={{ background:'none', border:'1px solid #ffb3b3', color:'#C00000', borderRadius:4, padding:'4px 8px', fontSize:11, cursor:'pointer' }}
                title="Unlink this issue">
                🗑
              </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Affected Items Panel ──────────────────────────────────────
function AffectedItemsPanel({ cr, addToast, onRefresh, isLocked = false }) {
  const [activeType, setActiveType] = React.useState('parts'); // 'parts' | 'documents' | 'cad'
  const [linkedParts, setLinkedParts]     = React.useState([]);
  const [linkedDocuments, setLinkedDocuments] = React.useState([]);
  const [linkedCad, setLinkedCad]         = React.useState([]);
  const [search, setSearch]         = React.useState('');
  const [searchResults, setSearchResults] = React.useState([]);
  const [searching, setSearching]   = React.useState(false);
  const [saving, setSaving]         = React.useState(false);
  const [showSearch, setShowSearch] = React.useState(false);
  const searchTimer                 = React.useRef(null);

  const parseJson = (val) => { try { const v = typeof val === 'string' ? JSON.parse(val) : val; return Array.isArray(v) ? v : []; } catch { return []; } };

  React.useEffect(() => { setLinkedParts(parseJson(cr.linkedParts)); }, [cr.linkedParts]);
  React.useEffect(() => { setLinkedDocuments(parseJson(cr.linkedDocuments)); }, [cr.linkedDocuments]);
  React.useEffect(() => { setLinkedCad(parseJson(cr.linkedCad)); }, [cr.linkedCad]);

  // When switching type, reset search
  React.useEffect(() => { setSearch(''); setSearchResults([]); setShowSearch(false); }, [activeType]);

  // Live search based on active type
  React.useEffect(() => {
    if (!search.trim()) { setSearchResults([]); return; }
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(async () => {
      setSearching(true);
      try {
        let results = [];
        if (activeType === 'parts') {
          const { data } = await partsAPI.list({ q: search, limit: 20 });
          const all = Array.isArray(data) ? data : [];
          const ids = linkedParts.map(p => p.id);
          results = all.filter(p => !ids.includes(p.id));
        } else if (activeType === 'documents') {
          const { data } = await documentsAPI.list({ q: search, limit: 20 });
          const all = Array.isArray(data?.data ?? data) ? (data?.data ?? data) : [];
          const ids = linkedDocuments.map(d => d.id);
          results = all.filter(d => !ids.includes(d.id));
        } else if (activeType === 'cad') {
          // CAD/Drawings are documents with type 'cad', 'drawing', 'design', or searched by keyword
          const { data } = await documentsAPI.list({ q: search, limit: 20 });
          const all = Array.isArray(data?.data ?? data) ? (data?.data ?? data) : [];
          const ids = linkedCad.map(c => c.id);
          results = all.filter(d => !ids.includes(d.id));
        }
        setSearchResults(results);
      } catch { setSearchResults([]); }
      setSearching(false);
    }, 300);
    return () => clearTimeout(searchTimer.current);
  }, [search, activeType, linkedParts, linkedDocuments, linkedCad]);

  const linkItem = async (item) => {
    setSaving(true);
    try {
      if (activeType === 'parts') {
        const newLinked = [...linkedParts, { id: item.id, name: item.name, partNumber: item.partNumber || item.id, rev: item.rev || 'A', status: item.status || '—' }];
        await crAPI.update(cr.id, { linked_parts: newLinked });
        setLinkedParts(newLinked);
        addToast(`Part "${item.name}" linked`, 'success');
      } else if (activeType === 'documents') {
        const newLinked = [...linkedDocuments, { id: item.id, name: item.title || item.name, docNumber: item.docNumber || item.id, rev: item.currentVersion || item.rev || '1', status: item.status || '—', type: item.type || 'Document' }];
        await crAPI.update(cr.id, { linked_documents: newLinked });
        setLinkedDocuments(newLinked);
        addToast(`Document "${item.title || item.name}" linked`, 'success');
      } else if (activeType === 'cad') {
        const newLinked = [...linkedCad, { id: item.id, name: item.title || item.name, docNumber: item.docNumber || item.id, rev: item.currentVersion || item.rev || '1', status: item.status || '—', type: item.type || 'CAD' }];
        await crAPI.update(cr.id, { linked_cad: newLinked });
        setLinkedCad(newLinked);
        addToast(`"${item.title || item.name}" linked as CAD/Drawing`, 'success');
      }
      setSearch(''); setSearchResults([]);
      onRefresh();
    } catch (e) { addToast(e?.response?.data?.error || 'Failed to link item', 'error'); }
    setSaving(false);
  };

  const unlinkItem = async (itemId) => {
    setSaving(true);
    try {
      if (activeType === 'parts') {
        const newLinked = linkedParts.filter(p => p.id !== itemId);
        await crAPI.update(cr.id, { linked_parts: newLinked });
        setLinkedParts(newLinked);
      } else if (activeType === 'documents') {
        const newLinked = linkedDocuments.filter(d => d.id !== itemId);
        await crAPI.update(cr.id, { linked_documents: newLinked });
        setLinkedDocuments(newLinked);
      } else if (activeType === 'cad') {
        const newLinked = linkedCad.filter(c => c.id !== itemId);
        await crAPI.update(cr.id, { linked_cad: newLinked });
        setLinkedCad(newLinked);
      }
      addToast('Item removed', 'success');
      onRefresh();
    } catch (e) { addToast(e?.response?.data?.error || 'Failed to remove item', 'error'); }
    setSaving(false);
  };

  const STATUS_COLOR = { released: '#107c41', draft: '#888', in_review: '#2E75B6', obsolete: '#C00000', approved: '#107c41', active: '#107c41' };

  const TYPES = [
    { key: 'parts',     label: '🔩 Parts',          count: linkedParts.length,     addLabel: '+ Add Part',         placeholder: 'Type part name, number…' },
    { key: 'documents', label: '📄 Documents',       count: linkedDocuments.length,  addLabel: '+ Add Document',     placeholder: 'Type document title or number…' },
    { key: 'cad',       label: '📐 CAD / Drawings',  count: linkedCad.length,        addLabel: '+ Add CAD/Drawing',  placeholder: 'Type CAD file or drawing title…' },
  ];

  const currentItems = activeType === 'parts' ? linkedParts : activeType === 'documents' ? linkedDocuments : linkedCad;
  const currentType  = TYPES.find(t => t.key === activeType);

  const itemIcon = (type, itemType) => {
    if (type === 'parts') return '🔩';
    if (type === 'cad') return itemType?.toLowerCase().includes('draw') ? '📐' : '🖥️';
    return '📄';
  };
  const itemBadge = (type, itemType) => {
    if (type === 'parts') return { label: 'PART', color: '#2E75B6' };
    if (type === 'cad') return { label: (itemType || 'CAD').toUpperCase().slice(0,7), color: '#7b3f8c' };
    return { label: (itemType || 'DOC').toUpperCase().slice(0,7), color: '#0078d4' };
  };

  return (
    <div style={{ paddingTop: 16 }}>
      {/* Lock banner */}
      {isLocked && (
        <div style={{ display:'flex', alignItems:'center', gap:8, background:'#f0f4ff', border:'1px solid #c5d0f5', borderRadius:6, padding:'8px 12px', marginBottom:14, fontSize:12, color:'#1F3864' }}>
          🔒 <span><b>Read-only:</b> This CR is completed. Affected items are locked for audit traceability.</span>
        </div>
      )}
      {/* Type sub-tabs */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, borderBottom: '2px solid #e8e8e8', paddingBottom: 0 }}>
        {TYPES.map(t => (
          <button key={t.key}
            onClick={() => setActiveType(t.key)}
            style={{ background: 'none', border: 'none', borderBottom: activeType === t.key ? '2px solid #2E75B6' : '2px solid transparent',
              color: activeType === t.key ? '#2E75B6' : '#666', fontWeight: activeType === t.key ? 700 : 400,
              fontSize: 12, padding: '6px 10px', cursor: 'pointer', marginBottom: -2, whiteSpace: 'nowrap' }}>
            {t.label} {t.count > 0 && <span style={{ background: '#2E75B6', color: '#fff', borderRadius: 8, padding: '1px 6px', fontSize: 10, marginLeft: 4 }}>{t.count}</span>}
          </button>
        ))}
      </div>

      {/* Header row */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontWeight: 600, fontSize: 13, color: '#1F3864' }}>
          {activeType === 'parts' ? 'Affected Parts' : activeType === 'documents' ? 'Affected Documents' : 'CAD Files & Drawings'}
        </div>
        {!isLocked && (
        <button
          style={{ background: '#107c41', color: '#fff', border: 'none', borderRadius: 4, padding: '5px 14px', cursor: 'pointer', fontWeight: 600, fontSize: 12 }}
          onClick={() => setShowSearch(s => !s)}>
          {showSearch ? '✕ Cancel' : currentType.addLabel}
        </button>
        )}
      </div>

      {/* Search panel */}
      {showSearch && (
        <div style={{ marginBottom: 14, background: '#f5f8ff', border: '1px solid #c5d8f5', borderRadius: 6, padding: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: '#1F3864', marginBottom: 8 }}>
            {activeType === 'parts' ? 'Search Parts Catalog' : activeType === 'documents' ? 'Search Documents' : 'Search CAD Files & Drawings'}
          </div>
          <div style={{ position: 'relative' }}>
            <input
              style={{ width:'100%', padding:'7px 10px', border:'1px solid #ddd', borderRadius:4, fontSize:13, boxSizing:'border-box' }}
              placeholder={currentType.placeholder}
              value={search}
              onChange={e => setSearch(e.target.value)}
              autoFocus
            />
            {searching && <span style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', fontSize: 11, color: '#888' }}>Searching…</span>}
          </div>
          {searchResults.length > 0 && (
            <div style={{ marginTop: 8, maxHeight: 200, overflowY: 'auto', border: '1px solid #ddd', borderRadius: 4, background: '#fff' }}>
              {searchResults.map(item => {
                const name = item.title || item.name;
                const sub  = activeType === 'parts'
                  ? `${item.partNumber || item.id} · Rev ${item.rev || 'A'} · ${item.status || '—'}`
                  : `${item.docNumber || item.id} · v${item.currentVersion || item.rev || '1'} · ${item.status || '—'}${item.type ? ` · ${item.type}` : ''}`;
                return (
                  <div key={item.id}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderBottom: '1px solid #f0f0f0', cursor: 'pointer' }}
                    onMouseEnter={e => e.currentTarget.style.background = '#e8f0fe'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                    onClick={() => linkItem(item)}>
                    <span style={{ fontSize: 18 }}>{itemIcon(activeType, item.type)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
                      <div style={{ fontSize: 11, color: '#888', marginTop: 1 }}>{sub}</div>
                    </div>
                    <button style={{ background: '#107c41', color: '#fff', border: 'none', borderRadius: 4, padding: '4px 10px', fontSize: 11, cursor: 'pointer', fontWeight: 600, flexShrink: 0 }} disabled={saving}>
                      + Link
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {search.trim() && !searching && searchResults.length === 0 && (
            <div style={{ marginTop: 8, fontSize: 12, color: '#aaa', textAlign: 'center', padding: 8 }}>No results found for "{search}"</div>
          )}
        </div>
      )}

      {/* Linked items list */}
      {currentItems.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 32, color: '#bbb', border: '2px dashed #e0e0e0', borderRadius: 8 }}>
          <div style={{ fontSize: 28, marginBottom: 8 }}>{activeType === 'parts' ? '🔩' : activeType === 'documents' ? '📄' : '📐'}</div>
          <div style={{ fontSize: 13 }}>No {activeType === 'parts' ? 'parts' : activeType === 'documents' ? 'documents' : 'CAD files / drawings'} linked yet</div>
          <div style={{ fontSize: 11, marginTop: 4 }}>Click "{currentType.addLabel}" to associate items affected by this change</div>
        </div>
      ) : (
        <div>
          {currentItems.map(item => {
            const badge = itemBadge(activeType, item.type);
            const name  = item.name || item.title;
            const sub   = activeType === 'parts'
              ? `${item.partNumber || item.id} · Rev ${item.rev || 'A'}`
              : `${item.docNumber || item.id} · v${item.rev || '1'}`;
            return (
              <div key={item.id}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', background: '#f8f9fa', border: '1px solid #e8e8e8', borderRadius: 6, marginBottom: 8 }}>
                <span style={{ fontSize: 22 }}>{itemIcon(activeType, item.type)}</span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</div>
                  <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
                    {sub} · <span style={{ color: STATUS_COLOR[item.status] || '#888', fontWeight: 600 }}>{item.status || '—'}</span>
                  </div>
                </div>
                <span style={{ fontSize: 10, background: badge.color, color: '#fff', borderRadius: 3, padding: '2px 6px', fontWeight: 600, flexShrink: 0 }}>{badge.label}</span>
                {!isLocked && (
                <button
                  onClick={() => unlinkItem(item.id)}
                  disabled={saving}
                  style={{ background: 'none', border: '1px solid #ffb3b3', color: '#C00000', borderRadius: 4, padding: '4px 8px', fontSize: 11, cursor: 'pointer' }}
                  title="Remove">🗑</button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── New CR Modal ──────────────────────────────────────────────
function CRFormModal({ users, onClose, onSaved, addToast }) {
  const [form, setForm] = useState({ title:'', description:'', priority:'Medium', approverId:'', approver:'' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const validate = () => {
    const e = {};
    if (!form.title.trim())       e.title       = 'Title is required';
    if (!form.description.trim()) e.description = 'Description is required';
    if (!form.approverId)         e.approver    = 'Approver is required';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const save = async () => {
    if (!validate()) return;
    setBusy(true);
    try {
      await crAPI.create({ title:form.title, description:form.description, priority:form.priority, approver:form.approver, approver_id:form.approverId });
      addToast('Change Request created','success'); onSaved();
    } catch(e) { addToast(e?.response?.data?.error||'Failed to create CR','error'); }
    setBusy(false);
  };

  const inpStyle = (field) => ({...S.inp, border: errors[field] ? '1px solid #C00000' : '1px solid #ddd'});
  const errMsg   = (field) => errors[field] ? <div style={{color:'#C00000',fontSize:11,marginTop:3}}>⚠ {errors[field]}</div> : null;

  return (
    <div style={S.modal}>
      <div style={S.modalBox}>
        <div style={{...S.hdr,padding:'14px 20px'}}>
          <span style={{fontWeight:700}}>New Change Request</span>
          <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:18,cursor:'pointer'}}>✕</button>
        </div>
        <div style={{padding:20}}>
          <div style={S.fg}>
            <label style={S.lbl}>Title <span style={{color:'#C00000'}}>*</span></label>
            <input style={inpStyle('title')} value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}
              placeholder="What needs to change and why…" autoFocus/>
            {errMsg('title')}
          </div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
            <div style={S.fg}>
              <label style={S.lbl}>Priority <span style={{color:'#C00000'}}>*</span></label>
              <select style={S.inp} value={form.priority} onChange={e=>setForm(f=>({...f,priority:e.target.value}))}>
                {PRIORITIES.map(p=><option key={p}>{p}</option>)}
              </select>
            </div>
            <div style={S.fg}>
              <label style={S.lbl}>Approver <span style={{color:'#C00000'}}>*</span></label>
              <SearchableSelect
                value={form.approverId}
                placeholder="— Select Approver —"
                style={form.errors?.approver ? {borderColor:'#C00000'} : {}}
                options={users.filter(u=>u.status==='active').map(u=>({value:u.id,label:`${u.name} (${u.role||u.dept||''})`}))}
                onChange={(id,o)=>setForm(f=>({...f,approverId:id,approver:o?.label?.split(' (')[0]||''}))}
              />
              {errMsg('approver')}
            </div>
          </div>
          <div style={S.fg}>
            <label style={S.lbl}>Description <span style={{color:'#C00000'}}>*</span></label>
            <textarea style={{...inpStyle('description'),height:100}} value={form.description}
              onChange={e=>setForm(f=>({...f,description:e.target.value}))}
              placeholder="Describe what needs to change, why it needs to change, and the expected impact…"/>
            {errMsg('description')}
          </div>
          <div style={{padding:'8px 12px',background:'#e8f4fd',border:'1px solid #bee3f8',borderRadius:6,fontSize:12,color:'#1a6fa8'}}>
            ℹ️ Once Approved, you will add Change Actions. The CR completes <b>automatically</b> when all Change Actions are completed.
          </div>
        </div>
        <div style={{padding:'12px 20px',borderTop:'1px solid #eee',display:'flex',gap:8,justifyContent:'flex-end'}}>
          <button style={S.btnS} onClick={onClose}>Cancel</button>
          <button style={S.btnP()} onClick={save} disabled={busy}>{busy?'Creating…':'Create CR'}</button>
        </div>
      </div>
    </div>
  );
}

// ── CA Form Modal (linked to CR  OR  Fast-Track) ─────────────
function CAFormModal({ crId, fastTrack, users, onClose, onSaved, addToast }) {
  const isFT = fastTrack || !crId;
  const [form, setForm] = useState({
    title:'', description:'', assigneeId:'', assignee:'',
    reviewerId:'', reviewer:'', dueDate:'', fastTrackReason:'',
  });
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!form.title.trim())  return addToast('Title is required','error');
    if (!form.assigneeId)    return addToast('Assignee is required','error');
    if (!form.dueDate)       return addToast('Due date is required','error');
    if (isFT && !form.fastTrackReason.trim())
                             return addToast('Fast-track reason is required','error');
    if (isFT && form.fastTrackReason.trim().length < 5)
                             return addToast('Fast-track reason must be at least 5 characters','error');
    setBusy(true);
    try {
      await caAPI.create({
        cr_id:             isFT ? null : crId,
        fast_track:        isFT,
        fast_track_reason: isFT ? form.fastTrackReason.trim() : '',
        title:             form.title.trim(),
        description:       form.description,
        assignee:          form.assignee,
        assignee_id:       form.assigneeId,
        verifier:          form.reviewer,
        verifier_id:       form.reviewerId,
        due_date:          form.dueDate,
      });
      addToast(
        isFT
          ? '⚡ Fast-Track CA created — a Fast-Track CR was auto-approved'
          : 'Change Action created successfully',
        'success'
      );
      onSaved();
    } catch(e) { addToast(e?.response?.data?.error||'Failed to create CA','error'); }
    setBusy(false);
  };

  return (
    <div style={{...S.modal,zIndex:2100}}>
      <div style={{...S.modalBox,width:560,maxHeight:'92vh',display:'flex',flexDirection:'column',overflow:'hidden'}}>

        {/* ── Header ── */}
        <div style={{...S.hdr,padding:'14px 20px',background: isFT ? '#7a4a00' : '#1F3864',flexShrink:0}}>
          <div>
            <div style={{fontWeight:700,fontSize:15,color:'#fff'}}>
              {isFT ? '⚡ New Fast-Track Change Action' : 'New Change Action'}
            </div>
            <div style={{fontSize:12,opacity:.8,marginTop:2,color:'#fff'}}>
              {isFT
                ? 'Skips approval cycle — a Fast-Track CR will be created in Approved state'
                : `Linked to CR: ${crId}`}
            </div>
          </div>
          <button onClick={onClose} style={{background:'none',border:'none',color:'#fff',fontSize:18,cursor:'pointer'}}>✕</button>
        </div>

        <div style={{padding:20,overflowY:'auto',flex:1}}>

          {/* Fast-Track reason — only for FT flow */}
          {isFT && (
            <div style={{marginBottom:16,padding:'12px 14px',background:'#fff8e1',border:'2px solid #E07000',borderRadius:6}}>
              <div style={{fontWeight:700,fontSize:12,color:'#7a4a00',marginBottom:6}}>
                ⚡ Fast-Track Justification *
              </div>
              <textarea
                style={{...S.inp,height:72,fontSize:12,margin:0,resize:'vertical'}}
                value={form.fastTrackReason}
                onChange={e=>setForm(f=>({...f,fastTrackReason:e.target.value}))}
                placeholder="Why is this being fast-tracked? e.g. Urgent customer escalation, production line stoppage, regulatory deadline…"
                autoFocus
              />
              <div style={{fontSize:11,color:'#a06000',marginTop:4}}>
                This reason will be used as the CR title and is visible to all users with full audit trail.
              </div>
            </div>
          )}

          <div style={S.fg}>
            <label style={S.lbl}>Title * — What action must be performed?</label>
            <input style={S.inp} value={form.title}
              onChange={e=>setForm(f=>({...f,title:e.target.value}))}
              autoFocus={!isFT}
              placeholder="e.g. Update engineering drawing Rev C…"/>
          </div>

          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
            <div style={S.fg}>
              <label style={S.lbl}>Assignee *</label>
              <SearchableSelect
                value={form.assigneeId}
                placeholder="— Select Assignee —"
                options={users.filter(u=>u.status==='active').map(u=>({value:u.id,label:`${u.name} (${u.role||u.dept||''})`}))}
                onChange={(id,o)=>setForm(f=>({...f,assigneeId:id,assignee:o?.label?.split(' (')[0]||''}))}
              />
            </div>
            <div style={S.fg}>
              <label style={S.lbl}>Due Date *</label>
              <input style={S.inp} type="date" value={form.dueDate}
                min={new Date().toISOString().split('T')[0]}
                onChange={e=>setForm(f=>({...f,dueDate:e.target.value}))}/>
            </div>
          </div>

          <div style={S.fg}>
            <label style={S.lbl}>Reviewer (optional)</label>
            <SearchableSelect
              value={form.reviewerId}
              placeholder="— Select Reviewer —"
              options={users.filter(u=>u.status==='active').map(u=>({value:u.id,label:u.name}))}
              onChange={(id,o)=>setForm(f=>({...f,reviewerId:id,reviewer:o?.label||''}))}
            />
          </div>

          <div style={S.fg}>
            <label style={S.lbl}>Description</label>
            <textarea style={{...S.inp,height:72}} value={form.description}
              onChange={e=>setForm(f=>({...f,description:e.target.value}))}
              placeholder="Describe the action in detail…"/>
          </div>

          {/* Info box — only for normal (non-FT) flow */}
          {!isFT && (
            <div style={{padding:'10px 14px',background:'#e8f5e9',border:'1px solid #a5d6a7',borderRadius:6,fontSize:12,color:'#2e7d32'}}>
              ℹ️ CA will be created in Draft status. Move it to In Work once the assignee starts working.
            </div>
          )}
        </div>

        <div style={{padding:'14px 20px',borderTop:'1px solid #eee',display:'flex',gap:10,justifyContent:'flex-end',background:'#fafafa'}}>
          <button
            style={{background:'#f0f0f0',color:'#333',border:'1px solid #ccc',borderRadius:4,padding:'8px 20px',cursor:'pointer',fontSize:13,fontWeight:600}}
            onClick={onClose}>
            Cancel
          </button>
          <button
            style={{
              background: isFT ? '#E07000' : '#107c41',
              color:'#fff', border:'none', borderRadius:4,
              padding:'8px 24px', cursor: busy ? 'not-allowed' : 'pointer',
              fontSize:13, fontWeight:700,
              opacity: busy ? 0.7 : 1,
              minWidth:180
            }}
            onClick={save} disabled={busy}>
            {busy ? 'Creating…' : isFT ? '⚡ Create Fast-Track CA' : '✓ Create Change Action'}
          </button>
        </div>
      </div>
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
            {(h.prevStatus || h.newStatus) && (
              <div style={{display:'flex',gap:6,marginTop:4,alignItems:'center'}}>
                {h.prevStatus && <span style={{fontSize:11,padding:'1px 8px',background:'#f0f0f0',borderRadius:20,color:'#666'}}>{h.prevStatus}</span>}
                {h.prevStatus && h.newStatus && <span style={{fontSize:11,color:'#999'}}>→</span>}
                {h.newStatus && <span style={{fontSize:11,padding:'1px 8px',background:'#e8f4fd',borderRadius:20,color:'#2E75B6',fontWeight:600}}>{h.newStatus}</span>}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Attachments Panel ─────────────────────────────────────────
function AttachmentsPanel({ entityType, entityId, addToast, currentUser, isLocked = false }) {
  const [atts, setAtts]             = React.useState([]);
  const [loading, setLoading]       = React.useState(true);
  const [uploading, setUploading]   = React.useState(false);
  const [showExisting, setShowExisting] = React.useState(false);
  const [docs, setDocs]             = React.useState([]);
  const [docsLoading, setDocsLoading] = React.useState(false);
  const [docSearch, setDocSearch]   = React.useState('');
  const fileRef = React.useRef(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try { const { data } = await attachmentsAPI.list(entityType, entityId); setAtts(Array.isArray(data)?data:[]); }
    catch { addToast('Failed to load attachments', 'error'); }
    setLoading(false);
  }, [entityType, entityId]);

  React.useEffect(() => { load(); }, [load]);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { addToast('File must be under 5MB', 'error'); return; }
    setUploading(true);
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
    try { await attachmentsAPI.delete(entityType, entityId, att.id); addToast('Deleted', 'success'); load(); }
    catch(e) { addToast(e?.response?.data?.error||'Delete failed', 'error'); }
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
    if (type.includes('spreadsheet')||type.includes('excel')||type.includes('csv')) return '📊';
    if (type.includes('word')||type.includes('document')) return '📝';
    if (type.includes('zip')||type.includes('compressed')) return '🗜';
    return '📎';
  };

  const isLinkedDoc = (att) => att.fileType === 'application/plm-document';

  const filteredDocs = docs.filter(d =>
    !docSearch || d.title?.toLowerCase().includes(docSearch.toLowerCase()) ||
    (d.documentNumber||'').toLowerCase().includes(docSearch.toLowerCase())
  );

  const S2 = {
    btnP: (bg) => ({ background:bg||'#2E75B6', color:'#fff', border:'none', borderRadius:4, padding:'7px 16px', cursor:'pointer', fontWeight:600, fontSize:13 }),
  };

  return (
    <div style={{ paddingTop: 16 }}>
      {/* Lock banner */}
      {isLocked && (
        <div style={{ display:'flex', alignItems:'center', gap:8, background:'#f0f4ff', border:'1px solid #c5d0f5', borderRadius:6, padding:'8px 12px', marginBottom:14, fontSize:12, color:'#1F3864' }}>
          🔒 <span><b>Read-only:</b> This CR is completed. Attachments can be downloaded but not modified.</span>
        </div>
      )}
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
        <div style={{ fontWeight:600, fontSize:13, color:'#1F3864' }}>
          Attachments {atts.length > 0 && <span style={{ color:'#888', fontWeight:400 }}>({atts.length})</span>}
        </div>
        {!isLocked && (
        <div style={{ display:'flex', gap:6 }}>
          <input ref={fileRef} type="file" style={{ display:'none' }} onChange={handleUpload}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.gif,.txt,.zip" />
          <button style={{ ...S2.btnP('#107c41'), fontSize:12, padding:'5px 14px' }}
            onClick={openExisting}>
            🔗 Add Existing
          </button>
          <button style={{ ...S2.btnP(), fontSize:12, padding:'5px 14px' }}
            onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? '⏳ Uploading…' : '📎 Upload Document'}
          </button>
        </div>
        )}
      </div>
      {!isLocked && <div style={{ fontSize:11, color:'#aaa', marginBottom:12 }}>Upload new files · Max 5MB · or link existing PLM documents</div>}

      {/* Add Existing Documents Modal */}
      {showExisting && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.5)', zIndex:3000, display:'flex', alignItems:'center', justifyContent:'center' }}>
          <div style={{ background:'#fff', borderRadius:8, width:620, maxWidth:'95vw', maxHeight:'80vh', display:'flex', flexDirection:'column', overflow:'hidden' }}>
            <div style={{ background:'#1F3864', color:'#fff', padding:'14px 20px', display:'flex', justifyContent:'space-between', alignItems:'center' }}>
              <div>
                <div style={{ fontWeight:700, fontSize:15 }}>Add Existing Document</div>
                <div style={{ fontSize:12, opacity:.8, marginTop:2 }}>Select a PLM document to link to this record</div>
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
                        <span style={{ fontWeight:600, color: doc.status==='released'?'#107c41': doc.status==='draft'?'#888':'#2E75B6' }}>
                          {doc.status}
                        </span>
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
            <div key={att.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 12px', background: isLinkedDoc(att)?'#f0f7ff':'#f8f9fa', border:`1px solid ${isLinkedDoc(att)?'#b3d4f5':'#e8e8e8'}`, borderRadius:6, marginBottom:8 }}>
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
              {!isLocked && (
              <button onClick={() => handleDelete(att)}
                style={{ background:'none', border:'1px solid #ffb3b3', color:'#C00000', borderRadius:4, padding:'4px 8px', fontSize:11, cursor:'pointer' }}>
                🗑
              </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
