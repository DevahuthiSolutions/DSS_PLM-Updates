// ============================================================
// DSS PLM — CAPA Management Module
// Configurable: edit src/config/modules/capa.config.js to change
//   phases, statuses, types, sources, fishbone categories, or badge classes.
// ============================================================
import React, { useState, useCallback, useEffect } from 'react';
import { capaAPI, ncrsAPI, documentsAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useSocket } from '../../../hooks/useSocket';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import RCATools from './RCATools';
import UserSuggest from '../../common/UserSuggest';
import { NCRSuggest, MultiDocSuggest } from '../../common/ItemSuggest';
import CAPA_CONFIG from '../../../config/modules/capa.config';
import DeleteConfirmModal from '../../shared/DeleteConfirmModal';

// ── All configurable constants come from capa.config.js ───────
const { PHASES, STATUSES, SOURCES, SEVERITIES, TYPES, FISHBONE_CATEGORIES, STATUS_BADGE, SEV_BADGE, PHASE_COLORS } = CAPA_CONFIG;

export default function CAPA({ openItemId, onOpenDetail }) {
  const { addToast } = useToast();
  const [capas, setCapas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ q:'', status:'all', type:'all', severity:'all' });
  const [showModal, setShowModal] = useState(false);
  const [editCapa, setEditCapa] = useState(null);
  const [viewCapa, setViewCapa] = useState(null);
  const [activeTab,    setActiveTab]    = useState('list');
  const [deleteTarget, setDeleteTarget] = useState(null);

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await capaAPI.delete(deleteTarget.id);
      setCapas(p => p.filter(x => x.id !== deleteTarget.id));
      if (viewCapa?.id === deleteTarget.id) setViewCapa(null);
      setDeleteTarget(null);
      addToast('CAPA deleted', 'success');
    } catch { addToast('Delete failed', 'error'); }
  };

  const fetchCapas = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await capaAPI.list({ q:filters.q, status:filters.status==='all'?undefined:filters.status, type:filters.type==='all'?undefined:filters.type });
      setCapas(data);
    } catch { addToast('Failed to load CAPAs', 'error'); }
    setLoading(false);
  }, [filters]);

  useEffect(() => { fetchCapas(); }, [fetchCapas]);
  useSocket('capa:created',             useCallback(c => setCapas(p => [c, ...p]), []));
  useSocket('capa:updated',             useCallback(c => setCapas(p => p.map(x => x.id === c.id ? c : x)), []));
  useSocket('capa:deleted',             useCallback(({ id }) => setCapas(p => p.filter(x => x.id !== id)), []));
  useSocket('document:revision-required', useCallback(({ message }) => {
    addToast(`📋 ${message}`, 'info');
  }, [addToast]));

  // Open specific CAPA from global search
  useEffect(() => {
    if (!openItemId || !capas.length) return;
    const found = capas.find(c => c.id === openItemId || c.capaNumber === openItemId);
    if (found) setViewCapa(found);
  }, [openItemId, capas]);

  const filtered = capas.filter(c => {
    if (filters.severity !== 'all' && c.severity !== filters.severity) return false;
    return true;
  });

  const statusCounts = STATUSES.map(s => ({ name:s.replace(/_/g,' '), value:capas.filter(c=>c.status===s).length }));
  const openCapas = capas.filter(c => c.status !== 'closed' && c.status !== 'cancelled');
  const overdueCapas = openCapas.filter(c => c.dueDate && new Date(c.dueDate) < new Date()).length;
  const closedThisMonth = capas.filter(c => c.status === 'closed' && c.updatedAt && new Date(c.updatedAt) > new Date(Date.now()-30*86400000)).length;
  const COLORS = ['#e53e3e','#3182ce','#d69e2e','#38a169','#718096'];

  return (
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">CAPA Management</div>
          <div className="module-subtitle">Corrective and Preventive Actions — ISO 9001 / 8D Methodology — {capas.length} records</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot" />Live</span>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditCapa(null); setShowModal(true); }}>+ New CAPA</button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid" style={{gridTemplateColumns:'repeat(auto-fit,minmax(140px,1fr))'}}>
        <div className="stat-card red"><div className="stat-label">Open CAPAs</div><div className="stat-value">{openCapas.length}</div><div className="stat-sub">{overdueCapas} overdue</div></div>
        <div className="stat-card orange"><div className="stat-label">Critical</div><div className="stat-value">{capas.filter(c=>c.severity==='Critical'&&c.status!=='closed').length}</div><div className="stat-sub">Immediate action needed</div></div>
        <div className="stat-card blue"><div className="stat-label">In Progress</div><div className="stat-value">{capas.filter(c=>c.status==='in_progress').length}</div><div className="stat-sub">Active investigation</div></div>
        <div className="stat-card purple"><div className="stat-label">Pending Verify</div><div className="stat-value">{capas.filter(c=>c.status==='pending_verification').length}</div><div className="stat-sub">Effectiveness check</div></div>
        <div className="stat-card green"><div className="stat-label">Closed (30d)</div><div className="stat-value">{closedThisMonth}</div><div className="stat-sub">This month</div></div>
      </div>

      {/* Tabs */}
      <div className="tabs">
        {[['list','CAPA Register'],['analytics','Analytics'],['rca','RCA Tools']].map(([t,l]) => (
          <button key={t} className={`tab${activeTab===t?' active':''}`} onClick={() => setActiveTab(t)}>{l}</button>
        ))}
      </div>

      {activeTab === 'list' && (
        <>
          <div className="filters-bar">
            <div className="filter-input-wrap">
              <span style={{fontSize:14,color:'var(--text-muted)'}}>&#128269;</span>
              <input placeholder="Search by number, title..." value={filters.q} onChange={e => setFilters(f=>({...f,q:e.target.value}))} />
            </div>
            <select className="filter-select" value={filters.status} onChange={e => setFilters(f=>({...f,status:e.target.value}))}>
              <option value="all">All Status</option>
              {STATUSES.map(s => <option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}
            </select>
            <select className="filter-select" value={filters.type} onChange={e => setFilters(f=>({...f,type:e.target.value}))}>
              <option value="all">All Types</option>
              {TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <select className="filter-select" value={filters.severity} onChange={e => setFilters(f=>({...f,severity:e.target.value}))}>
              <option value="all">All Severity</option>
              {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <div className="card">
            <div className="table-wrap">
              {loading ? <div className="page-loading"><div className="spinner" /></div> : filtered.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">&#9762;</span>
                  <div className="empty-state-title">No CAPAs found</div>
                </div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>CAPA #</th><th>Title</th><th>Type</th><th>Severity</th><th>Phase</th><th>Status</th><th>Owner</th><th>Due Date</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map(c => {
                      const isOverdue = c.dueDate && c.status !== 'closed' && new Date(c.dueDate) < new Date();
                      const phaseIdx = PHASES.indexOf(c.phase);
                      return (
                        <tr key={c.id}>
                          <td className="id-cell" style={{cursor:'pointer'}} onClick={() => setViewCapa(c)}>{c.capaNumber||c.id}</td>
                          <td className="truncate" style={{maxWidth:240}}>
                            <span style={{cursor:'pointer',fontWeight:500}} onClick={() => setViewCapa(c)}>{c.title}</span>
                          </td>
                          <td><span className="badge badge-draft">{c.type}</span></td>
                          <td><span className={`badge ${SEV_BADGE[c.severity]||'badge-medium'}`}>{c.severity}</span></td>
                          <td>
                            <div style={{display:'flex',alignItems:'center',gap:6}}>
                              <div style={{width:6,height:6,borderRadius:'50%',background:PHASE_COLORS[phaseIdx]||'#718096'}} />
                              <span style={{fontSize:11}}>{c.phase}</span>
                            </div>
                          </td>
                          <td><span className={`badge ${STATUS_BADGE[c.status]||'badge-draft'}`}>{c.status?.replace(/_/g,' ')}</span></td>
                          <td style={{fontSize:12}}>{c.owner}</td>
                          <td style={{fontSize:12,color:isOverdue?'var(--danger)':'inherit',fontWeight:isOverdue?700:'inherit'}}>
                            {c.dueDate||'—'}{isOverdue&&' ⚠'}
                          </td>
                          <td>
                            <div style={{display:'flex',gap:4}}>
                              <button className="btn-icon" title="View" onClick={() => setViewCapa(c)}>◉</button>
                              <button className="btn-icon" title="Open full page" onClick={() => onOpenDetail?.(c)}>⤢</button>
                              <button className="btn-icon" title="Edit" onClick={() => { setEditCapa(c); setShowModal(true); }}>✏</button>
                              <button className="btn-icon" title="Delete" style={{ color: 'var(--danger)' }} onClick={() => setDeleteTarget(c)}>🗑</button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {activeTab === 'analytics' && <CAPAAnalytics capas={capas} statusCounts={statusCounts} COLORS={COLORS} />}
      {activeTab === 'rca' && <RCATools capas={capas} />}

      {viewCapa && (
        <CAPADetailModal
          capa={viewCapa}
          onClose={() => setViewCapa(null)}
          onEdit={() => { setEditCapa(viewCapa); setShowModal(true); setViewCapa(null); }}
          onUpdated={c => { setCapas(p => p.map(x => x.id===c.id?c:x)); setViewCapa(c); }}
        />
      )}
      {deleteTarget && (
        <DeleteConfirmModal
          itemLabel={`CAPA ${deleteTarget.capaNumber || deleteTarget.id} — ${deleteTarget.title}`}
          onConfirm={handleDeleteConfirm}
          onClose={() => setDeleteTarget(null)}
        />
      )}
      {showModal && (
        <CAPAFormModal
          capa={editCapa}
          onClose={() => setShowModal(false)}
          onSaved={() => { setShowModal(false); fetchCapas(); addToast(editCapa ? 'CAPA updated' : 'CAPA created', 'success'); }}
        />
      )}
    </div>
  );
}

/* ── Analytics Tab ── */
function CAPAAnalytics({ capas, statusCounts, COLORS }) {
  const phaseData = PHASES.map(p => ({ name: p.split(' ').slice(0,2).join(' '), value: capas.filter(c => c.phase === p && c.status !== 'closed').length }));
  const sevData = SEVERITIES.map(s => ({ name:s, value:capas.filter(c=>c.severity===s).length }));
  const SEV_COLORS = ['#e53e3e','#d69e2e','#38a169'];
  const sourceData = SOURCES.map(s => ({ name:s, value:capas.filter(c=>c.source===s).length })).filter(d=>d.value>0).sort((a,b)=>b.value-a.value);
  const total = sourceData.reduce((a,d)=>a+d.value,0);
  let cum = 0;
  const paretoData = sourceData.map(d => { cum+=d.value; return { ...d, pct: Math.round(cum/total*100) }; });

  return (
    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16}}>
      <div className="card">
        <div className="card-header">CAPA Status Distribution</div>
        <div className="card-body" style={{display:'flex',alignItems:'center',gap:20}}>
          <PieChart width={160} height={160}>
            <Pie data={statusCounts.filter(d=>d.value>0)} cx={75} cy={75} innerRadius={45} outerRadius={70} dataKey="value">
              {statusCounts.filter(d=>d.value>0).map((_,i) => <Cell key={i} fill={COLORS[i%COLORS.length]} />)}
            </Pie>
          </PieChart>
          <div className="donut-legend">
            {statusCounts.filter(d=>d.value>0).map((d,i)=>(
              <div key={d.name} className="donut-legend-item">
                <div className="donut-legend-color" style={{background:COLORS[i%COLORS.length]}} />
                <span className="donut-legend-label">{d.name}</span>
                <span className="donut-legend-value">{d.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="card">
        <div className="card-header">Severity Distribution</div>
        <div className="card-body" style={{display:'flex',alignItems:'center',gap:20}}>
          <PieChart width={160} height={160}>
            <Pie data={sevData.filter(d=>d.value>0)} cx={75} cy={75} innerRadius={45} outerRadius={70} dataKey="value">
              {sevData.filter(d=>d.value>0).map((_,i)=><Cell key={i} fill={SEV_COLORS[i]} />)}
            </Pie>
          </PieChart>
          <div className="donut-legend">
            {sevData.filter(d=>d.value>0).map((d,i)=>(
              <div key={d.name} className="donut-legend-item">
                <div className="donut-legend-color" style={{background:SEV_COLORS[i]}} />
                <span className="donut-legend-label">{d.name}</span>
                <span className="donut-legend-value">{d.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="card" style={{gridColumn:'1/-1'}}>
        <div className="card-header">CAPA Source — Pareto Analysis (80/20)</div>
        <div className="card-body">
          {paretoData.length === 0 ? <div style={{color:'var(--text-muted)',fontSize:13}}>No data available</div> : paretoData.map((d,i) => (
            <div key={d.name} className="pareto-row">
              <span className="pareto-label">{d.name}</span>
              <span className="pareto-count">{d.value}</span>
              <div className="pareto-bar-bg"><div className="pareto-bar" style={{width:`${Math.round(d.value/total*100)}%`,background:d.pct<=80?'var(--primary)':'#a0aec0'}} /></div>
              <span className="pareto-pct">{d.pct}%</span>
              {(d.pct <= 80 || (i > 0 && paretoData[i-1].pct < 80 && d.pct > 80)) && <span style={{fontSize:10,color:'var(--danger)',fontWeight:700}}>80%</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="card" style={{gridColumn:'1/-1'}}>
        <div className="card-header">Open CAPAs by Phase</div>
        <div className="card-body">
          <ResponsiveContainer width="100%" height={180}>
            <BarChart data={phaseData.filter(d=>d.value>0)}>
              <XAxis dataKey="name" tick={{fontSize:11}} />
              <YAxis allowDecimals={false} tick={{fontSize:11}} />
              <Tooltip />
              <Bar dataKey="value" fill="var(--primary)" radius={[2,2,0,0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

/* ── Enterprise Fishbone SVG ── */
function FishboneSVG({ problem, data, activeCat, onCatClick }) {
  const W = 980, H = 480, spineY = 240;
  const HEAD_X = 900, TAIL_X = 50;

  const CATS = [
    { name:'Man (People)',        upper:true,  anchorX:205, tipX:82,  tipY:68,  color:'#3182ce', short:'Man / People'    },
    { name:'Method (Process)',    upper:true,  anchorX:415, tipX:292, tipY:68,  color:'#805ad5', short:'Method / Process' },
    { name:'Environment',         upper:true,  anchorX:625, tipX:502, tipY:68,  color:'#38a169', short:'Environment'      },
    { name:'Machine (Equipment)', upper:false, anchorX:205, tipX:82,  tipY:412, color:'#e53e3e', short:'Machine / Equip.' },
    { name:'Material',            upper:false, anchorX:415, tipX:292, tipY:412, color:'#d69e2e', short:'Material'         },
    { name:'Measurement',         upper:false, anchorX:625, tipX:502, tipY:412, color:'#319795', short:'Measurement'      },
  ];

  return (
    <div className="fishbone-svg-wrap" style={{overflowX:'auto'}}>
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{minWidth:700,display:'block'}} id="fishbone-svg-el">
        <defs>
          <marker id="fb-arrow" markerWidth="9" markerHeight="7" refX="8" refY="3.5" orient="auto">
            <polygon points="0 0, 9 3.5, 0 7" fill="#2d3748" />
          </marker>
        </defs>
        <rect width={W} height={H} fill="#f8fafc" rx={4} />
        <rect x={0} y={0} width={W} height={32} fill="#2d3748" rx={4} />
        <rect x={0} y={28} width={W} height={4} fill="#2d3748" />
        <text x={W/2} y={21} textAnchor="middle" fontSize={11} fontWeight="700" fill="white" letterSpacing={1.5}>
          FISHBONE (ISHIKAWA) — CAUSE AND EFFECT DIAGRAM
        </text>
        {/* Spine */}
        <line x1={TAIL_X+56} y1={spineY} x2={HEAD_X-54} y2={spineY}
          stroke="#2d3748" strokeWidth={5} strokeLinecap="round" markerEnd="url(#fb-arrow)" />
        {/* Tail */}
        <polygon points={`${TAIL_X},${spineY} ${TAIL_X+38},${spineY-44} ${TAIL_X+56},${spineY} ${TAIL_X+38},${spineY+44}`} fill="#4a5568" />
        {/* Head */}
        <ellipse cx={HEAD_X} cy={spineY} rx={54} ry={52} fill="#e53e3e" />
        <ellipse cx={HEAD_X} cy={spineY} rx={54} ry={52} fill="none" stroke="#c53030" strokeWidth={2.5} />
        <circle cx={HEAD_X+22} cy={spineY-22} r={8} fill="white" />
        <circle cx={HEAD_X+24} cy={spineY-21} r={4} fill="#1a202c" />
        {/* Problem text */}
        {(() => {
          const words = (problem || 'EFFECT').split(' ');
          const lines = []; let cur = '';
          words.forEach(w => { if ((cur+' '+w).trim().length<=8) cur=(cur+' '+w).trim(); else{if(cur)lines.push(cur);cur=w;} });
          if(cur)lines.push(cur);
          const display = lines.slice(0,4);
          return display.map((line,i) => (
            <text key={i} x={HEAD_X} y={spineY-(display.length-1)*9+i*18}
              textAnchor="middle" dominantBaseline="middle" fill="white" fontSize={10} fontWeight="700">{line}</text>
          ));
        })()}
        {/* Anchor dots */}
        {[205,415,625].map(x => <circle key={x} cx={x} cy={spineY} r={6} fill="#2d3748" stroke="#f8fafc" strokeWidth={2} />)}
        {/* Category bones */}
        {CATS.map(({ name, upper, anchorX, tipX, tipY, color, short }) => {
          const isActive = activeCat === name;
          const rawCauses = data[name] || [];
          const causeTexts = rawCauses.map(c => typeof c==='string'?c:c?.text||'').filter(Boolean);
          return (
            <g key={name} onClick={() => onCatClick&&onCatClick(name)} style={{cursor:onCatClick?'pointer':'default'}}>
              {isActive && <line x1={anchorX} y1={spineY} x2={tipX} y2={tipY} stroke={color} strokeWidth={14} opacity={0.18} strokeLinecap="round" />}
              <line x1={anchorX} y1={spineY} x2={tipX} y2={tipY} stroke={isActive?color:color+'aa'} strokeWidth={isActive?4:2.8} strokeLinecap="round" />
              <rect x={tipX-58} y={upper?tipY-27:tipY+8} width={116} height={20} rx={4} fill={isActive?color:'white'} stroke={color} strokeWidth={1.8} />
              <text x={tipX} y={upper?tipY-13:tipY+21} textAnchor="middle" fontSize={10} fontWeight="700" fill={isActive?'white':color}>{short}</text>
              {causeTexts.length > 0 && (
                <g>
                  <circle cx={tipX+56} cy={upper?tipY-16:tipY+16} r={10} fill={color} />
                  <text x={tipX+56} y={upper?tipY-13:tipY+19} textAnchor="middle" fontSize={9} fill="white" fontWeight="700">{causeTexts.length}</text>
                </g>
              )}
              {causeTexts.slice(0,8).map((cause, j) => {
                const t = 0.16+j*0.105;
                const bx = anchorX+(tipX-anchorX)*t;
                const by = spineY+(tipY-spineY)*t;
                const sx = bx-38, sy = upper?by-38:by+38;
                return (
                  <g key={j}>
                    <line x1={bx} y1={by} x2={sx} y2={sy} stroke={color+'90'} strokeWidth={1.5} strokeLinecap="round" />
                    <circle cx={bx} cy={by} r={2.5} fill={color} opacity={0.85} />
                    <text x={sx-4} y={upper?sy-4:sy+10} textAnchor="end" fontSize={8.5} fill="#2d3748">
                      {cause.length>17?cause.slice(0,16)+'…':cause}
                    </text>
                  </g>
                );
              })}
              {causeTexts.length > 8 && (
                <text x={(anchorX+tipX)/2-5} y={upper?spineY-30:spineY+40} textAnchor="middle" fontSize={8} fill={color} fontStyle="italic">
                  +{causeTexts.length-8} more
                </text>
              )}
            </g>
          );
        })}
        <text x={W-8} y={H-6} textAnchor="end" fontSize={8} fill="#a0aec0" fontStyle="italic">DSS PLM — Quality &amp; CAPA Management</text>
      </svg>
    </div>
  );
}




/* ── CAPA Detail Modal ── */
function CAPADetailModal({ capa, onClose, onEdit, onUpdated }) {
  const [activeTab, setActiveTab]           = useState('overview');
  const [showActionForm, setShowActionForm] = useState(false);
  const [actionForm, setActionForm]         = useState({ actionType:'CORRECTIVE', description:'', assignedTo:'', dueDate:'' });
  const [ncrDetail, setNcrDetail]           = useState(null);
  const [loadingNcr, setLoadingNcr]         = useState(false);
  const [linkedDocDetails, setLinkedDocDetails] = useState([]);  // full doc objects
  const [revisionsBanner, setRevisionsBanner]   = useState(null); // set after CAPA closure
  const { addToast } = useToast();

  // Fetch full details of each linked document
  useEffect(() => {
    const docIds = Array.isArray(capa.linkedDocuments) ? capa.linkedDocuments : [];
    if (!docIds.length) { setLinkedDocDetails([]); return; }
    Promise.all(
      docIds.map(id => documentsAPI.qualityChain(id).then(r => r.data).catch(() => ({ documentId: id })))
    ).then(setLinkedDocDetails);
  }, [capa.linkedDocuments]);

  // Show revision banner when CAPA is closed and docs were revised
  useEffect(() => {
    if (capa.status === 'closed' && linkedDocDetails.length > 0) {
      const revised = linkedDocDetails.filter(d => d.sourceCapa?.id === capa.id || d.lifecycleState === 'under_change');
      if (revised.length > 0) {
        setRevisionsBanner({ count: revised.length, docs: revised });
      }
    }
  }, [capa.status, linkedDocDetails]);

  const loadNcr = async () => {
    if (!capa.ncrId || ncrDetail || loadingNcr) return;
    setLoadingNcr(true);
    try {
      const { data } = await ncrsAPI.get(capa.ncrId);
      setNcrDetail(data);
    } catch { addToast('Could not load NCR details', 'error'); }
    setLoadingNcr(false);
  };

  const phases = PHASES;
  const phaseIdx = phases.indexOf(capa.phase);
  const actionsDone = (capa.actionItems||[]).filter(a=>a.status==='COMPLETED').length;
  const actionsTotal = (capa.actionItems||[]).length;

  const updatePhase = async (newPhase) => {
    try {
      const { data } = await capaAPI.update(capa.id, { phase: newPhase });
      onUpdated(data);
      addToast('Phase updated', 'success');
    } catch { addToast('Update failed', 'error'); }
  };

  const advancePhase = async () => {
    try {
      const { data } = await capaAPI.advancePhase(capa.id);
      onUpdated(data);
      addToast(`Advanced to: ${data.phase}`, 'success');
    } catch (err) { addToast(err.response?.data?.error || 'Advance failed', 'error'); }
  };

  const addAction = async () => {
    if (!actionForm.description.trim()) { addToast('Description required', 'error'); return; }
    try {
      const { data } = await capaAPI.addAction(capa.id, actionForm);
      onUpdated(data);
      setActionForm({ actionType:'CORRECTIVE', description:'', assignedTo:'', dueDate:'' });
      setShowActionForm(false);
      addToast('Action item added', 'success');
    } catch { addToast('Failed to add action', 'error'); }
  };

  const updateAction = async (actionId, updates) => {
    try {
      const { data } = await capaAPI.updateAction(capa.id, actionId, updates);
      onUpdated(data);
      addToast('Action updated', 'success');
    } catch { addToast('Update failed', 'error'); }
  };

  return (
    <div className="modal-overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal modal-xl">
        <div className="modal-header">
          <div className="modal-title">&#9762; {capa.capaNumber||capa.id}</div>
          <div style={{display:'flex',gap:8,alignItems:'center'}}>
            <button className="btn btn-sm" style={{background:'rgba(255,255,255,0.1)',color:'white',border:'1px solid rgba(255,255,255,0.3)'}} onClick={onEdit}>&#9998; Edit</button>
            <button className="modal-close" onClick={onClose}>&#215;</button>
          </div>
        </div>
        <div className="modal-body">
          <div style={{fontWeight:700,fontSize:15,marginBottom:6}}>{capa.title}</div>
          <div style={{display:'flex',gap:8,marginBottom:12,flexWrap:'wrap'}}>
            <span className={`badge ${capa.type==='Corrective'?'badge-in-review':'badge-approved'}`}>{capa.type}</span>
            <span className={`badge ${SEV_BADGE[capa.severity]||'badge-medium'}`}>{capa.severity}</span>
            <span className={`badge ${STATUS_BADGE[capa.status]||'badge-draft'}`}>{capa.status?.replace(/_/g,' ')}</span>
            {capa.due && <span style={{fontSize:12,color:new Date(capa.due)<new Date()&&capa.status!=='closed'?'var(--danger)':'var(--text-muted)'}}>Due: {capa.due}</span>}
          </div>

          {/* Phase progress bar */}
          <div style={{marginBottom:16}}>
            <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:1,marginBottom:6}}>
              7-Phase CAPA Progress (ISO 9001 / 8D)
            </div>
            <div style={{display:'flex',overflowX:'auto',gap:0,marginBottom:8}}>
              {phases.map((p,i)=>(
                <React.Fragment key={p}>
                  <div onClick={()=>updatePhase(p)} style={{
                    padding:'5px 10px',
                    background:p===capa.phase?PHASE_COLORS[i]:i<phaseIdx?'#f0fff4':'var(--bg)',
                    color:p===capa.phase?'white':i<phaseIdx?'var(--success)':'var(--text-muted)',
                    border:'1px solid',
                    borderColor:p===capa.phase?PHASE_COLORS[i]:i<phaseIdx?'var(--success)':'var(--border)',
                    fontSize:10,fontWeight:600,textTransform:'uppercase',letterSpacing:0.3,cursor:'pointer',whiteSpace:'nowrap',
                  }}>
                    {i<phaseIdx?'✓ ':''}{p}
                  </div>
                  {i<phases.length-1&&<span style={{fontSize:12,color:'var(--border)',alignSelf:'center',padding:'0 1px'}}>›</span>}
                </React.Fragment>
              ))}
            </div>
            {phaseIdx < phases.length - 1 && (
              <button className="btn btn-primary btn-sm" onClick={advancePhase}>
                &#8594; Advance to: {phases[phaseIdx+1]}
              </button>
            )}
          </div>

          {/* Revision banner — shown when CAPA closed and docs revised */}
          {revisionsBanner && (
            <div style={{ margin:'0 0 12px', padding:'10px 14px', background:'#f0fff4', border:'1px solid #9ae6b4', borderRadius:6, fontSize:13 }}>
              ✅ <strong>CAPA Closed — {revisionsBanner.count} Document Revision{revisionsBanner.count > 1 ? 's' : ''} Created</strong>
              <div style={{ marginTop:6, display:'flex', flexWrap:'wrap', gap:6 }}>
                {revisionsBanner.docs.map(d => (
                  <span key={d.documentId || d.id} style={{ fontFamily:'var(--font-mono)', fontSize:11, background:'#c6f6d5', border:'1px solid #9ae6b4', borderRadius:3, padding:'2px 8px', color:'#276749' }}>
                    📋 {d.documentNumber || d.documentId} → under_change
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="tabs" style={{marginBottom:12}}>
            {[
              ['overview','Overview'],
              ['chain',`Chain (${(Array.isArray(capa.linkedDocuments)?capa.linkedDocuments:[]).length} docs)`],
              ['actions',`Actions (${actionsDone}/${actionsTotal})`],
              ['rca',`RCA (${(capa.rcaRecords||[]).length})`],
            ].map(([t,l])=>(
              <button key={t} className={`tab${activeTab===t?' active':''}`} onClick={()=>setActiveTab(t)}>{l}</button>
            ))}
          </div>

          {activeTab === 'overview' && (
            <div className="detail-panel">
              <div>
                <div className="detail-section">
                  <div className="detail-section-title">Issue Description</div>
                  <div style={{fontSize:13,color:'var(--text-secondary)',lineHeight:1.6}}>{capa.description||'—'}</div>
                </div>
                <div className="detail-section">
                  <div className="detail-section-title">Root Cause</div>
                  <div style={{fontSize:13,lineHeight:1.6,color:capa.rootCause?'var(--text)':'var(--text-muted)',fontStyle:capa.rootCause?'normal':'italic'}}>{capa.rootCause||'Not yet identified — use RCA Tools tab'}</div>
                </div>
                <div className="detail-section">
                  <div className="detail-section-title">Containment Action (D3)</div>
                  <div style={{fontSize:13}}>{capa.containmentAction||capa.d3||'—'}</div>
                </div>
                <div className="detail-section">
                  <div className="detail-section-title">Corrective Action</div>
                  <div style={{fontSize:13}}>{capa.correctiveAction||'—'}</div>
                </div>
              </div>
              <div>
                <div className="detail-section">
                  <div className="detail-section-title">CAPA Details</div>
                  <div className="form-row"><span className="form-row-label">Source</span><span className="form-row-value">{capa.source}</span></div>
                  <div className="form-row"><span className="form-row-label">Owner</span><span className="form-row-value">{capa.owner}</span></div>
                  <div className="form-row">
                    <span className="form-row-label">NCR Link</span>
                    <span className="form-row-value">
                      {capa.ncrId ? (
                        <span style={{display:'flex',alignItems:'center',gap:8}}>
                          <span style={{fontFamily:'var(--font-mono)',fontSize:12,background:'#fffbeb',border:'1px solid #d69e2e',borderRadius:3,padding:'2px 8px',color:'#d69e2e',fontWeight:600,cursor:'pointer'}} onClick={loadNcr}>
                            ⚠ {capa.ncrId} {ncrDetail?'▲':'↗'}
                          </span>
                          {loadingNcr && <span style={{fontSize:11,color:'var(--text-muted)'}}>Loading…</span>}
                        </span>
                      ) : '—'}
                    </span>
                  </div>
                  {ncrDetail && (
                    <div style={{marginTop:4,marginBottom:8,padding:'10px 14px',background:'#fffbeb',border:'1px solid #d69e2e',borderRadius:4,fontSize:12}}>
                      <div style={{fontWeight:700,marginBottom:4}}>NCR: {ncrDetail.id} — {ncrDetail.title}</div>
                      <div><strong>Severity:</strong> {ncrDetail.severity} &nbsp;|&nbsp; <strong>Status:</strong> {ncrDetail.status?.replace('_',' ')} &nbsp;|&nbsp; <strong>Disposition:</strong> {ncrDetail.disposition}</div>
                      {ncrDetail.description && <div style={{marginTop:4,color:'var(--text-secondary)'}}>{ncrDetail.description}</div>}
                      <button style={{marginTop:6,fontSize:11,padding:'2px 8px',border:'1px solid var(--border)',borderRadius:2,background:'var(--bg)',cursor:'pointer'}} onClick={()=>setNcrDetail(null)}>Hide</button>
                    </div>
                  )}
                  <div className="form-row"><span className="form-row-label">Created</span><span className="form-row-value" style={{fontSize:12}}>{capa.createdAt?new Date(capa.createdAt).toLocaleDateString():'—'}</span></div>
                  <div className="form-row"><span className="form-row-label">Target Close</span><span className="form-row-value" style={{fontSize:12,color:capa.dueDate&&new Date(capa.dueDate)<new Date()&&capa.status!=='closed'?'var(--danger)':'inherit'}}>{capa.dueDate||'—'}</span></div>
                  <div className="form-row"><span className="form-row-label">Actual Close</span><span className="form-row-value" style={{fontSize:12}}>{capa.actualCloseDate||'—'}</span></div>
                </div>
                <div className="detail-section">
                  <div className="detail-section-title">Effectiveness Verification</div>
                  <div style={{fontSize:13,color:capa.effectivenessCheck?'var(--text)':'var(--text-muted)',fontStyle:capa.effectivenessCheck?'normal':'italic'}}>
                    {capa.effectivenessCheck||'Not yet verified'}
                  </div>
                </div>
                <div className="detail-section">
                  <div className="detail-section-title">Linked Documents</div>
                  {(() => {
                    const docIds = Array.isArray(capa.linkedDocuments) ? capa.linkedDocuments : (capa.linkedDocuments ? [capa.linkedDocuments] : []);
                    if (docIds.length === 0) {
                      return <div style={{fontSize:13,color:'var(--text-muted)',fontStyle:'italic'}}>No documents linked — edit CAPA to add</div>;
                    }
                    return (
                      <div style={{display:'flex',flexDirection:'column',gap:6}}>
                        {docIds.map(docId => {
                          const detail = linkedDocDetails.find(d => d.documentId === docId || d.documentNumber === docId);
                          const lcState = detail?.lifecycleState;
                          const lcColor = {released:'#276749',under_change:'#e53e3e',draft:'#718096',in_review:'#3182ce',approved:'#38a169'}[lcState]||'#718096';
                          return (
                            <div key={docId} style={{display:'flex',alignItems:'center',gap:8}}>
                              <span style={{fontFamily:'var(--font-mono)',fontSize:12,background:'#ebf8ff',border:'1px solid #3182ce',borderRadius:3,padding:'2px 8px',color:'#3182ce',fontWeight:600}}>
                                📄 {detail?.documentNumber || docId}
                              </span>
                              {detail?.documentTitle && <span style={{fontSize:12,color:'#4a5568'}}>{detail.documentTitle}</span>}
                              {lcState && (
                                <span style={{fontSize:10,fontWeight:700,padding:'1px 6px',borderRadius:99,background:`${lcColor}22`,color:lcColor,border:`1px solid ${lcColor}55`}}>
                                  {lcState.replace(/_/g,' ')}
                                </span>
                              )}
                              {lcState === 'under_change' && (
                                <span style={{fontSize:10,color:'#e53e3e',fontWeight:700}}>🔄 Revision pending</span>
                              )}
                            </div>
                          );
                        })}
                        {capa.status !== 'closed' && (
                          <div style={{fontSize:11,color:'var(--text-muted)',marginTop:4,fontStyle:'italic'}}>
                            💡 When this CAPA reaches Closure, these documents will automatically move to "under change" with a new revision created.
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* ── QUALITY CHAIN TAB ── */}
          {activeTab === 'chain' && (
            <div>
              <div style={{fontSize:12,color:'var(--text-muted)',marginBottom:16}}>
                Full Document → NCR → CAPA → Revised Document chain. Revisions are auto-created when this CAPA reaches Closure phase.
              </div>

              {/* Step-by-step chain */}
              <div style={{display:'flex',alignItems:'stretch',gap:0,flexWrap:'wrap',marginBottom:20}}>

                {/* Linked Documents */}
                <div style={{flex:'1 1 160px',minWidth:140,border:'2px solid #3182ce33',borderRadius:8,padding:'10px 12px',background:'#3182ce08'}}>
                  <div style={{fontWeight:700,fontSize:11,color:'#3182ce',textTransform:'uppercase',letterSpacing:0.8,marginBottom:8}}>📄 Documents Used</div>
                  {(Array.isArray(capa.linkedDocuments) ? capa.linkedDocuments : []).length === 0
                    ? <div style={{fontSize:11,color:'var(--text-muted)',fontStyle:'italic'}}>No documents linked — edit CAPA to add</div>
                    : linkedDocDetails.map((d, i) => (
                        <div key={d.documentId || i} style={{padding:'6px 8px',background:'#ebf8ff',border:'1px solid #bee3f8',borderRadius:4,marginBottom:4}}>
                          <div style={{fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,color:'#3182ce'}}>{d.documentNumber || d.documentId}</div>
                          {d.documentTitle && <div style={{fontSize:11,color:'#4a5568'}}>{d.documentTitle}</div>}
                          <span style={{fontSize:10,fontWeight:700,color:{released:'#276749',under_change:'#e53e3e',draft:'#718096'}[d.lifecycleState]||'#718096'}}>
                            {(d.lifecycleState||'').replace(/_/g,' ')}
                          </span>
                        </div>
                    ))
                  }
                </div>

                <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:'0 8px',minWidth:60}}>
                  <div style={{fontSize:10,color:'var(--text-muted)',marginBottom:4,textAlign:'center'}}>Defect found</div>
                  <div style={{fontSize:18,color:'#cbd5e0'}}>→</div>
                </div>

                {/* NCR */}
                <div style={{flex:'1 1 160px',minWidth:140,border:'2px solid #d69e2e33',borderRadius:8,padding:'10px 12px',background:'#d69e2e08'}}>
                  <div style={{fontWeight:700,fontSize:11,color:'#d69e2e',textTransform:'uppercase',letterSpacing:0.8,marginBottom:8}}>⚠ NCR Raised</div>
                  {capa.ncrId ? (
                    <div style={{padding:'6px 8px',background:'#fffbeb',border:'1px solid #f6e05e',borderRadius:4}}>
                      <div style={{fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,color:'#d69e2e',cursor:'pointer'}} onClick={loadNcr}>
                        {capa.ncrId} {ncrDetail ? '▲' : '↗'}
                      </div>
                      {ncrDetail && (
                        <div style={{marginTop:4}}>
                          <div style={{fontSize:11,color:'#4a5568'}}>{ncrDetail.title}</div>
                          <div style={{fontSize:10,marginTop:2}}>
                            <strong>{ncrDetail.severity}</strong> · <strong>{ncrDetail.status?.replace('_',' ')}</strong>
                          </div>
                        </div>
                      )}
                      {loadingNcr && <div style={{fontSize:10,color:'var(--text-muted)'}}>Loading…</div>}
                    </div>
                  ) : (
                    <div style={{fontSize:11,color:'var(--text-muted)',fontStyle:'italic'}}>No NCR linked</div>
                  )}
                </div>

                <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:'0 8px',minWidth:60}}>
                  <div style={{fontSize:10,color:'var(--text-muted)',marginBottom:4,textAlign:'center'}}>Repeated issue</div>
                  <div style={{fontSize:18,color:'#cbd5e0'}}>→</div>
                </div>

                {/* This CAPA */}
                <div style={{flex:'1 1 160px',minWidth:140,border:`2px solid ${capa.status==='closed'?'#276749':'#805ad5'}33`,borderRadius:8,padding:'10px 12px',background:`${capa.status==='closed'?'#276749':'#805ad5'}08`}}>
                  <div style={{fontWeight:700,fontSize:11,color:capa.status==='closed'?'#276749':'#805ad5',textTransform:'uppercase',letterSpacing:0.8,marginBottom:8}}>⚡ CAPA</div>
                  <div style={{padding:'6px 8px',background:capa.status==='closed'?'#f0fff4':'#faf5ff',border:`1px solid ${capa.status==='closed'?'#c6f6d5':'#d6bcfa'}`,borderRadius:4}}>
                    <div style={{fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,color:capa.status==='closed'?'#276749':'#805ad5'}}>{capa.capaNumber||capa.id}</div>
                    <div style={{fontSize:10,marginTop:2}}>{capa.phase}</div>
                    <div style={{fontSize:10,fontWeight:700,color:capa.status==='closed'?'#276749':'#805ad5'}}>{capa.status}</div>
                    {capa.actualCloseDate && <div style={{fontSize:10,color:'var(--text-muted)'}}>Closed: {capa.actualCloseDate}</div>}
                  </div>
                </div>

                <div style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',padding:'0 8px',minWidth:60}}>
                  <div style={{fontSize:10,color:'var(--text-muted)',marginBottom:4,textAlign:'center'}}>CAPA closed</div>
                  <div style={{fontSize:18,color:'#cbd5e0'}}>→</div>
                </div>

                {/* Revised Documents */}
                <div style={{flex:'1 1 160px',minWidth:140,border:`2px solid ${capa.status==='closed'?'#276749':'#a0aec0'}33`,borderRadius:8,padding:'10px 12px',background:`${capa.status==='closed'?'#276749':'#a0aec0'}08`}}>
                  <div style={{fontWeight:700,fontSize:11,color:capa.status==='closed'?'#276749':'#a0aec0',textTransform:'uppercase',letterSpacing:0.8,marginBottom:8}}>📋 Revised Docs</div>
                  {capa.status !== 'closed'
                    ? <div style={{fontSize:11,color:'var(--text-muted)',fontStyle:'italic'}}>Created automatically when this CAPA is closed</div>
                    : linkedDocDetails.length === 0
                      ? <div style={{fontSize:11,color:'var(--text-muted)',fontStyle:'italic'}}>No linked documents</div>
                      : linkedDocDetails.map((d, i) => (
                          <div key={d.documentId||i} style={{padding:'6px 8px',background:'#f0fff4',border:'1px solid #c6f6d5',borderRadius:4,marginBottom:4}}>
                            <div style={{fontFamily:'var(--font-mono)',fontSize:11,fontWeight:700,color:'#276749'}}>{d.documentNumber||d.documentId}</div>
                            <div style={{fontSize:10,color:'#276749',fontWeight:600}}>{(d.lifecycleState||'').replace(/_/g,' ')} — revision required</div>
                          </div>
                        ))
                  }
                </div>
              </div>

              {/* Summary table */}
              {capa.status === 'closed' && linkedDocDetails.length > 0 && (
                <div style={{background:'var(--bg)',border:'1px solid var(--border)',borderRadius:6,padding:14}}>
                  <div style={{fontWeight:700,fontSize:12,marginBottom:10}}>Revision Summary</div>
                  <table className="data-table">
                    <thead><tr><th>Document</th><th>Prev State</th><th>New State</th><th>New Revision</th><th>Source CAPA</th></tr></thead>
                    <tbody>
                      {linkedDocDetails.map((d,i) => (
                        <tr key={i}>
                          <td style={{fontFamily:'var(--font-mono)',fontSize:11}}>{d.documentNumber||d.documentId}</td>
                          <td><span style={{fontSize:11}}>released</span></td>
                          <td><span style={{fontSize:11,color:'#e53e3e',fontWeight:700}}>under_change</span></td>
                          <td style={{fontFamily:'var(--font-mono)',fontSize:11}}>{d.sourceCapa?.id===capa.id ? 'New Rev' : '—'}</td>
                          <td style={{fontFamily:'var(--font-mono)',fontSize:11,color:'#276749'}}>{capa.capaNumber}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {activeTab === 'actions' && (
            <div>
              <div style={{display:'flex',justifyContent:'flex-end',marginBottom:10}}>
                <button className="btn btn-primary btn-sm" onClick={()=>setShowActionForm(!showActionForm)}>
                  {showActionForm?'Cancel':'+  Add Action Item'}
                </button>
              </div>
              {showActionForm && (
                <div style={{padding:'12px 16px',background:'var(--bg)',border:'1px solid var(--border)',borderRadius:4,marginBottom:12}}>
                  <div style={{fontWeight:700,fontSize:12,marginBottom:10}}>New Action Item</div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:8}}>
                    <div>
                      <label className="form-label">Action Type</label>
                      <select className="form-select" value={actionForm.actionType} onChange={e=>setActionForm(f=>({...f,actionType:e.target.value}))}>
                        <option value="CORRECTIVE">Corrective</option>
                        <option value="PREVENTIVE">Preventive</option>
                        <option value="CONTAINMENT">Containment</option>
                        <option value="VERIFICATION">Verification</option>
                      </select>
                    </div>
                    <div>
                      <label className="form-label">Assigned To</label>
                      <UserSuggest value={actionForm.assignedTo} onChange={name=>setActionForm(f=>({...f,assignedTo:name}))} placeholder="Type a name to search users…" />
                    </div>
                    <div className="full-width" style={{gridColumn:'1/-1'}}>
                      <label className="form-label">Description <span className="required">*</span></label>
                      <input className="form-input" value={actionForm.description} onChange={e=>setActionForm(f=>({...f,description:e.target.value}))} placeholder="Describe the action to be taken..." />
                    </div>
                    <div>
                      <label className="form-label">Due Date</label>
                      <input className="form-input" type="date" value={actionForm.dueDate} onChange={e=>setActionForm(f=>({...f,dueDate:e.target.value}))} />
                    </div>
                  </div>
                  <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
                    <button className="btn btn-secondary btn-sm" onClick={()=>setShowActionForm(false)}>Cancel</button>
                    <button className="btn btn-primary btn-sm" onClick={addAction}>Add Action</button>
                  </div>
                </div>
              )}
              {(capa.actionItems||[]).length === 0 ? (
                <div className="empty-state"><span className="empty-state-icon">&#9776;</span><div className="empty-state-title">No action items defined</div></div>
              ) : (
                <table className="data-table">
                  <thead><tr><th>Type</th><th>Description</th><th>Assigned To</th><th>Due Date</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody>
                    {(capa.actionItems||[]).map((a,i)=>(
                      <tr key={a.actionId||i}>
                        <td><span className="badge badge-draft">{a.actionType}</span></td>
                        <td className="truncate" style={{maxWidth:250}}>{a.description}</td>
                        <td style={{fontSize:12}}>{a.assignedTo||'—'}</td>
                        <td style={{fontSize:12}}>{a.dueDate||'—'}</td>
                        <td>
                          <select style={{fontSize:11,padding:'2px 6px',border:'1px solid var(--border)',borderRadius:2,background:'var(--bg)'}}
                            value={a.status} onChange={e=>updateAction(a.actionId,{status:e.target.value})}>
                            <option value="OPEN">OPEN</option>
                            <option value="IN_PROGRESS">IN PROGRESS</option>
                            <option value="COMPLETED">COMPLETED</option>
                            <option value="CANCELLED">CANCELLED</option>
                          </select>
                        </td>
                        <td>
                          <span className={`badge ${a.status==='COMPLETED'?'badge-approved':a.status==='IN_PROGRESS'?'badge-in-review':'badge-draft'}`}>{a.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {activeTab === 'rca' && (
            <div>
              {(capa.rcaRecords||[]).length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">&#128270;</span>
                  <div className="empty-state-title">No RCA records attached</div>
                  <div className="empty-state-sub">Use the RCA Tools tab to create and save an analysis to this CAPA</div>
                </div>
              ) : (
                (capa.rcaRecords||[]).map((rca,i)=>(
                  <div key={i} className="card" style={{marginBottom:12}}>
                    <div className="card-header">
                      {rca.method==='5whys'?'5 Whys Analysis':rca.method==='fishbone'?'Fishbone (Ishikawa) Diagram':'Pareto Analysis'} — by {rca.createdBy}
                      {rca.createdAt && <span style={{fontSize:11,fontWeight:400,marginLeft:8,opacity:0.7}}>{new Date(rca.createdAt).toLocaleDateString()}</span>}
                    </div>
                    <div className="card-body">
                      {rca.method==='5whys'&&rca.data?.whys&&(
                        <div>
                          {rca.data.problem && <div style={{fontSize:13,fontWeight:600,marginBottom:10,padding:'6px 10px',background:'var(--bg)',border:'1px solid var(--border)',borderRadius:3}}><strong>Problem:</strong> {rca.data.problem}</div>}
                          {rca.data.whys.map((w,j)=>(
                            <div key={j} style={{marginBottom:8,paddingLeft:j*12}}>
                              <div style={{fontSize:11,fontWeight:700,color:'var(--primary)',marginBottom:2}}>Why #{j+1}</div>
                              <div style={{fontSize:13,marginBottom:2}}><strong>Q:</strong> {w.q}</div>
                              <div style={{fontSize:13,color:'var(--text-secondary)'}}><strong>A:</strong> {w.a}</div>
                            </div>
                          ))}
                          {rca.data.rootCause&&<div style={{padding:'8px 12px',background:'#f0fff4',border:'1px solid var(--success)',borderRadius:3,marginTop:8,fontSize:13}}><strong>&#10003; Root Cause:</strong> {rca.data.rootCause}</div>}
                        </div>
                      )}
                      {rca.method==='fishbone'&&rca.data?.categories&&(
                        <div>
                          {rca.data.problem && <div style={{fontSize:13,fontWeight:600,marginBottom:10}}>Effect: {rca.data.problem}</div>}
                          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
                            {rca.data.categories.filter(cat=>cat.causes?.length>0).map(cat=>(
                              <div key={cat.name} style={{padding:'8px',background:'var(--bg)',border:'1px solid var(--border)',borderRadius:3}}>
                                <div style={{fontWeight:700,fontSize:12,color:'var(--primary)',marginBottom:4}}>{cat.name}</div>
                                {cat.causes.map((c,k)=><div key={k} style={{fontSize:12,color:'var(--text-secondary)',paddingLeft:8}}>&#8226; {c}</div>)}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {rca.method==='pareto'&&rca.data?.items&&(
                        <div>
                          <div style={{fontSize:12,marginBottom:8}}>Total incidents: <strong>{rca.data.total}</strong></div>
                          {rca.data.items.map((d,j)=>(
                            <div key={j} className="pareto-row">
                              <span className="pareto-label">{d.category}</span>
                              <span className="pareto-count">{d.count}</span>
                              <div className="pareto-bar-bg"><div className="pareto-bar" style={{width:`${d.pct}%`,background:d.cumPct<=80?'var(--primary)':'#a0aec0'}} /></div>
                              <span className="pareto-pct">{d.cumPct}%</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* ── CAPA Form Modal ── */
function CAPAFormModal({ capa, onClose, onSaved }) {
  const [form, setForm] = useState({
    title: capa?.title||'', type: capa?.type||'Corrective', source: capa?.source||'NCR',
    severity: capa?.severity||'Major', owner: capa?.owner||'', phase: capa?.phase||'Problem Definition',
    due: capa?.dueDate||'', description: capa?.description||'', rootCause: capa?.rootCause||'',
    correctiveAction: capa?.correctiveAction||'', containmentAction: capa?.containmentAction||capa?.d3||'',
    preventiveAction: capa?.preventiveAction||'', effectivenessCheck: capa?.effectivenessCheck||'',
    ncrId: capa?.ncrId||'', status: capa?.status||'open',
    linkedDocuments: Array.isArray(capa?.linkedDocuments) ? capa.linkedDocuments : (capa?.linkedDocuments ? [capa.linkedDocuments] : []),
  });
  const [saving, setSaving] = useState(false);
  const set = (k,v) => setForm(f=>({...f,[k]:v}));

  const handleSave = async () => {
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      const saveData = { ...form };
      if (capa) await capaAPI.update(capa.id, saveData);
      else await capaAPI.create(saveData);
      onSaved();
    } catch { alert('Save failed'); }
    setSaving(false);
  };

  return (
    <div className="modal-overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal modal-lg">
        <div className="modal-header">
          <div className="modal-title">&#9762; {capa?'Edit CAPA':'New CAPA'}</div>
          <button className="modal-close" onClick={onClose}>&#215;</button>
        </div>
        <div className="modal-body">
          {!capa && (
            <div className="alert alert-info" style={{marginBottom:16}}>
              &#8505; CAPA number auto-generated: CAPA-YYYYMM-NNNN. Starts in Problem Definition phase.
            </div>
          )}
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Title <span className="required">*</span></label>
              <input className="form-input" value={form.title} onChange={e=>set('title',e.target.value)} placeholder="Brief description of the nonconformance or risk" />
            </div>
            <div className="form-group">
              <label className="form-label">CAPA Type</label>
              <select className="form-select" value={form.type} onChange={e=>set('type',e.target.value)}>
                {TYPES.map(t=><option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Severity</label>
              <select className="form-select" value={form.severity} onChange={e=>set('severity',e.target.value)}>
                {SEVERITIES.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Source</label>
              <select className="form-select" value={form.source} onChange={e=>set('source',e.target.value)}>
                {SOURCES.map(s=><option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Current Phase</label>
              <select className="form-select" value={form.phase} onChange={e=>set('phase',e.target.value)}>
                {PHASES.map(p=><option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Owner / Responsible</label>
              <UserSuggest
                value={form.owner}
                onChange={(name) => set('owner', name)}
                placeholder="Type a name to search users…"
              />
            </div>
            <div className="form-group">
              <label className="form-label">Target Closure Date</label>
              <input className="form-input" type="date" value={form.due} onChange={e=>set('due',e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Status</label>
              <select className="form-select" value={form.status} onChange={e=>set('status',e.target.value)}>
                {STATUSES.map(s=><option key={s} value={s}>{s.replace(/_/g,' ')}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Linked NCR</label>
              <NCRSuggest value={form.ncrId} onChange={v=>set('ncrId',v)} placeholder="Search NCR number or title…" />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Issue Description <span className="required">*</span></label>
              <textarea className="form-textarea" value={form.description} onChange={e=>set('description',e.target.value)} placeholder="Detailed description of the quality issue, its impact and observed evidence..." />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Containment Action (D3 — Immediate Response)</label>
              <textarea className="form-textarea" style={{minHeight:60}} value={form.containmentAction} onChange={e=>set('containmentAction',e.target.value)} placeholder="Immediate actions taken to prevent further impact while root cause is investigated..." />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Root Cause (D4)</label>
              <textarea className="form-textarea" style={{minHeight:60}} value={form.rootCause} onChange={e=>set('rootCause',e.target.value)} placeholder="Identified root cause (may be filled after RCA analysis)" />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Corrective Action (D5/D6)</label>
              <textarea className="form-textarea" style={{minHeight:60}} value={form.correctiveAction} onChange={e=>set('correctiveAction',e.target.value)} placeholder="Actions taken to eliminate the root cause and prevent recurrence..." />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Preventive Action (D7)</label>
              <textarea className="form-textarea" style={{minHeight:60}} value={form.preventiveAction} onChange={e=>set('preventiveAction',e.target.value)} placeholder="Systemic measures to prevent similar issues in other processes or products..." />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Linked Documents <span className="form-hint">(type to search and pick — documents updated or referenced by this CAPA)</span></label>
              <MultiDocSuggest value={form.linkedDocuments} onChange={v=>set('linkedDocuments',v)} />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Effectiveness Verification</label>
              <textarea className="form-textarea" style={{minHeight:60}} value={form.effectivenessCheck} onChange={e=>set('effectivenessCheck',e.target.value)} placeholder="Evidence that implemented actions were effective and the problem did not recur..." />
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={saving||!form.title.trim()}>
            {saving?'Saving...':capa?'Save Changes':'Create CAPA'}
          </button>
        </div>
      </div>
    </div>
  );
}
