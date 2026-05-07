import React, { useState, useCallback, useEffect } from 'react';
import { auditAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';

const MODULES = ['all','Documents','Quality','Change','CAPA','Admin','Auth'];
const ACTIONS = ['all','Create','Update','Delete','Submit for Review','Release Document','Approve','Reject','Login','Status Change'];

export default function Audit() {
  const { addToast } = useToast();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ q:'', module:'all', action:'all', dateFrom:'', dateTo:'' });
  const [page, setPage] = useState(1);
  const PER_PAGE = 20;

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filters.q) params.q = filters.q;
      if (filters.module !== 'all') params.module = filters.module;
      if (filters.action !== 'all') params.action = filters.action;
      const { data } = await auditAPI.list(params);
      setLogs(data||[]);
      setPage(1);
    } catch { addToast('Failed to load audit logs', 'error'); }
    setLoading(false);
  }, [filters]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);

  const ACTION_COLOR = {
    'Create':'var(--success)', 'Login':'var(--info)', 'Release Document':'var(--success)',
    'Approve':'var(--success)', 'Delete':'var(--danger)', 'Reject':'var(--danger)',
    'Status Change':'var(--warning)', 'Submit for Review':'var(--info)',
  };

  const totalPages = Math.ceil(logs.length / PER_PAGE);
  const pageLogs = logs.slice((page-1)*PER_PAGE, page*PER_PAGE);

  return (
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">Audit & Compliance</div>
          <div className="module-subtitle">Immutable audit trail for regulatory compliance (ISO 9001, FDA 21 CFR Part 11) — {logs.length} records</div>
        </div>
        <div className="header-actions">
          <button className="btn btn-secondary btn-sm" onClick={fetchLogs}>&#8635; Refresh</button>
          <button className="btn btn-secondary btn-sm">&#8615; Export CSV</button>
        </div>
      </div>

      <div className="alert alert-info" style={{marginBottom:16}}>
        &#8505; Audit records are immutable and append-only. All user actions that modify system state are captured with timestamp, user identity, and IP address. Records satisfy FDA 21 CFR Part 11 and ISO 9001 requirements.
      </div>

      <div className="stats-grid" style={{gridTemplateColumns:'repeat(4,1fr)'}}>
        <div className="stat-card blue"><div className="stat-label">Total Records</div><div className="stat-value">{logs.length}</div><div className="stat-sub">Immutable audit trail</div></div>
        <div className="stat-card green"><div className="stat-label">Today's Events</div><div className="stat-value">{logs.filter(l=>l.createdAt&&new Date(l.createdAt).toDateString()===new Date().toDateString()).length}</div><div className="stat-sub">Last 24 hours</div></div>
        <div className="stat-card orange"><div className="stat-label">Unique Users</div><div className="stat-value">{new Set(logs.map(l=>l.user)).size}</div><div className="stat-sub">Distinct actors</div></div>
        <div className="stat-card purple"><div className="stat-label">Modules Covered</div><div className="stat-value">{new Set(logs.map(l=>l.module)).size}</div><div className="stat-sub">System-wide coverage</div></div>
      </div>

      <div className="filters-bar">
        <div className="filter-input-wrap">
          <span style={{fontSize:14,color:'var(--text-muted)'}}>&#128269;</span>
          <input placeholder="Search user, object, detail..." value={filters.q} onChange={e=>setFilters(f=>({...f,q:e.target.value}))} />
        </div>
        <select className="filter-select" value={filters.module} onChange={e=>setFilters(f=>({...f,module:e.target.value}))}>
          {MODULES.map(m=><option key={m} value={m}>{m==='all'?'All Modules':m}</option>)}
        </select>
        <select className="filter-select" value={filters.action} onChange={e=>setFilters(f=>({...f,action:e.target.value}))}>
          {ACTIONS.map(a=><option key={a} value={a}>{a==='all'?'All Actions':a}</option>)}
        </select>
        <input className="filter-select" type="date" value={filters.dateFrom} onChange={e=>setFilters(f=>({...f,dateFrom:e.target.value}))} />
        <input className="filter-select" type="date" value={filters.dateTo} onChange={e=>setFilters(f=>({...f,dateTo:e.target.value}))} />
        <span className="filter-count">{logs.length} records</span>
      </div>

      <div className="card">
        <div className="table-wrap">
          {loading ? <div className="page-loading"><div className="spinner" /></div> : pageLogs.length === 0 ? (
            <div className="empty-state"><span className="empty-state-icon">&#128273;</span><div className="empty-state-title">No audit records found</div></div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>User</th>
                  <th>Module</th>
                  <th>Action</th>
                  <th>Object</th>
                  <th>Detail</th>
                  <th>IP Address</th>
                </tr>
              </thead>
              <tbody>
                {pageLogs.map((log,i)=>(
                  <tr key={log.id||i}>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:11,whiteSpace:'nowrap'}}>{log.createdAt?new Date(log.createdAt).toLocaleString():'—'}</td>
                    <td>
                      <div style={{display:'flex',alignItems:'center',gap:6}}>
                        <div className="avatar avatar-sm">{log.user?.[0]||'?'}</div>
                        <span style={{fontSize:12,fontWeight:600}}>{log.user}</span>
                      </div>
                    </td>
                    <td><span style={{fontSize:11,background:'var(--active-bg)',color:'var(--primary)',padding:'2px 6px',borderRadius:2,fontWeight:600}}>{log.module}</span></td>
                    <td>
                      <span style={{fontSize:12,fontWeight:600,color:ACTION_COLOR[log.action]||'var(--text-primary)'}}>{log.action}</span>
                    </td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:11,color:'var(--primary)'}}>{log.obj}</td>
                    <td style={{fontSize:12,color:'var(--text-secondary)'}} className="truncate">{log.detail}</td>
                    <td style={{fontFamily:'var(--font-mono)',fontSize:11,color:'var(--text-muted)'}}>{log.ip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {totalPages > 1 && (
          <div style={{padding:'8px 14px',borderTop:'1px solid var(--border)'}}>
            <div className="pagination">
              <button className="page-btn" disabled={page===1} onClick={()=>setPage(1)}>&#171;</button>
              <button className="page-btn" disabled={page===1} onClick={()=>setPage(p=>p-1)}>&#8249;</button>
              {Array.from({length:Math.min(totalPages,7)},(_,i)=>i+1).map(p=>(
                <button key={p} className={`page-btn${page===p?' active':''}`} onClick={()=>setPage(p)}>{p}</button>
              ))}
              <button className="page-btn" disabled={page===totalPages} onClick={()=>setPage(p=>p+1)}>&#8250;</button>
              <button className="page-btn" disabled={page===totalPages} onClick={()=>setPage(totalPages)}>&#187;</button>
              <span style={{fontSize:11,color:'var(--text-muted)',marginLeft:8}}>Page {page} of {totalPages}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
