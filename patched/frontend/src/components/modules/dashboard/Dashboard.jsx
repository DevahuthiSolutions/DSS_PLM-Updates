import React, { useEffect, useState, useCallback } from 'react';
import { dashboardAPI, activityAPI, workflowInstancesAPI, documentsAPI } from '../../../services/api';
import { useSocket } from '../../../hooks/useSocket';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../context/ToastContext';
import { PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';

const COLORS = ['#3182ce','#d69e2e','#38a169','#e53e3e','#7c3aed'];
const CAPA_STATUS_COLORS = ['#e53e3e','#3182ce','#d69e2e','#38a169','#718096'];

function timeAgo(ts) {
  const diff = Date.now() - new Date(ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function Dashboard({ onNavigate }) {
  const { user } = useAuth();
  const { addToast } = useToast();
  const [stats, setStats] = useState(null);
  const [activities, setActivities] = useState([]);
  const [releasedDocs, setReleasedDocs] = useState([]);
  const [decidingId, setDecidingId] = useState(null);
  const [decideComment, setDecideComment] = useState('');
  const [decideTarget, setDecideTarget] = useState(null); // { wfId, stepIndex, decision }
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    try {
      const [s, a, released] = await Promise.all([
        dashboardAPI.stats(),
        activityAPI.list({ limit: 10 }),
        documentsAPI.list({ status: 'released', sort: 'updated_at' }),
      ]);
      setStats(s.data);
      setActivities(a.data || []);
      setReleasedDocs((released.data || []).slice(0, 4));
    } catch {}
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const refresh = useCallback(() => fetchAll(), [fetchAll]);
  useSocket('document:created', refresh);
  useSocket('document:updated', refresh);
  useSocket('part:created',     refresh);
  useSocket('part:updated',     refresh);
  useSocket('ecr:created',      refresh);
  useSocket('ecr:updated',      refresh);
  useSocket('issue:created',    refresh);
  useSocket('issue:updated',    refresh);
  useSocket('project:created',  refresh);
  useSocket('project:updated',  refresh);
  useSocket('ncr:updated',      refresh);
  useSocket('ncr:created',      refresh);
  useSocket('capa:updated',     refresh);
  useSocket('capa:created',     refresh);
  useSocket('workflow:updated',  refresh);

  const handleDecide = async (wfId, stepIndex, decision) => {
    if (!decideComment && decision === 'REJECTED') {
      addToast('Comment required for rejection', 'warning');
      return;
    }
    try {
      // stepIndex null/undefined → backend uses current_step_index
      await workflowInstancesAPI.decide(wfId, { decision, comment: decideComment, ...(stepIndex != null ? { stepIndex } : {}) });
      addToast(`Step ${decision === 'APPROVED' ? 'approved' : 'rejected'} successfully`, decision === 'APPROVED' ? 'success' : 'error');
      setDecidingId(null);
      setDecideComment('');
      setDecideTarget(null);
      refresh();
    } catch (err) {
      addToast(err.response?.data?.error || 'Action failed', 'error');
    }
  };

  const openDecideDialog = (wfId, stepIndex, decision) => {
    setDecidingId(wfId);
    setDecideTarget({ wfId, stepIndex, decision });
    setDecideComment('');
  };

  if (loading) return <div className="page-loading"><div className="spinner" /></div>;

  const pendingApprovals = stats?.pendingApprovals || [];

  // enabledServices: [] means ALL services enabled; otherwise restrict to listed ids
  const enabledServices = user?.enabledServices || [];
  const hasService = (id) => enabledServices.length === 0 || enabledServices.includes(id);

  const kpis = stats ? [
    { label:'Total Documents', value:stats.documents?.total||0, sub:`${stats.documents?.released||0} released · ${stats.documents?.review||0} in review`, color:'blue', nav:'documents', icon:'▣', svc:'documents' },
    { label:'Open ECRs', value:stats.ecrs?.open||0, sub:`${stats.ecrs?.critical||0} critical priority`, color:'orange', nav:'change', icon:'⟲', svc:'change' },
    { label:'Open NCRs', value:stats.ncrs?.open||0, sub:`${stats.ncrs?.critical||0} critical`, color:'red', nav:'quality', icon:'⚠', svc:'quality' },
    { label:'Open CAPAs', value:(stats.capas?.open||0)+(stats.capas?.inProgress||0), sub:`${stats.capas?.overdue||0} overdue`, color:'purple', nav:'capa', icon:'⚒', svc:'capa' },
    { label:'Parts Catalog', value:stats.parts?.total||0, sub:`${stats.parts?.released||0} released`, color:'cyan', nav:'parts', icon:'⚙', svc:'parts' },
    { label:'Active Projects', value:stats.projects?.total||0, sub:`${stats.projects?.atRisk||0} at risk`, color:'green', nav:'projects', icon:'◈', svc:'projects' },
  ].filter(k => hasService(k.svc)) : [];

  const docLifecycle = stats ? [
    { name:'Draft',     value:stats.documents?.draft||0 },
    { name:'In Review', value:stats.documents?.review||0 },
    { name:'Approved',  value:stats.documents?.approved||0 },
    { name:'Released',  value:stats.documents?.released||0 },
  ].filter(d=>d.value>0) : [];

  const capaStatus = stats ? [
    { name:'Open',          value:stats.capas?.open||0 },
    { name:'In Progress',   value:stats.capas?.inProgress||0 },
    { name:'Pending Verify',value:stats.capas?.pendingVerification||0 },
    { name:'Closed',        value:stats.capas?.closed||0 },
  ].filter(d=>d.value>0) : [];

  return (
    <div style={{ overflowY: 'auto', height: '100%' }}>
      <div className="module-header">
        <div>
          <div className="module-title">Dashboard</div>
          <div className="module-subtitle">
            {new Date().toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'})}
            {' '}&mdash; Welcome back, {user?.name || 'User'}
          </div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot" />Real-time</span>
          <button className="btn btn-secondary btn-sm" onClick={fetchAll}>&#8635; Refresh</button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid">
        {kpis.map(k => (
          <div key={k.label} className={`stat-card ${k.color}`} onClick={() => onNavigate && onNavigate(k.nav)} style={{cursor:'pointer'}}>
            <div className="stat-label">{k.label}</div>
            <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between'}}>
              <div className="stat-value">{k.value}</div>
              <span style={{fontSize:24,opacity:0.15}}>{k.icon}</span>
            </div>
            <div className="stat-sub">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Main Grid */}
      <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16,marginBottom:16}}>

        {/* Pending Approvals — real data with approve/reject */}
        <div className="widget" style={{gridColumn:'1/-1'}}>
          <div className="widget-header">
            <span className="widget-title">&#9654; Pending Approvals</span>
            <span style={{fontSize:12,color:'var(--text-muted)',marginRight:'auto',marginLeft:8}}>
              {pendingApprovals.length > 0 ? `${pendingApprovals.length} awaiting action` : ''}
            </span>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate&&onNavigate('workflow')}>View All</button>
          </div>
          <div className="widget-body" style={{padding:0,overflowX:'auto'}}>
            {pendingApprovals.length === 0 ? (
              <div style={{padding:'20px',textAlign:'center',color:'var(--text-muted)',fontSize:13}}>
                &#10003; No pending approvals
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Document</th><th>Title</th><th>Step</th>
                    <th>Assignees</th><th>Due</th><th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingApprovals.map((a) => (
                    <React.Fragment key={a.wfId}>
                      <tr>
                        <td className="id-cell" style={{cursor:'pointer',color:'var(--primary)'}}
                          onClick={() => onNavigate && onNavigate('documents')}>
                          {a.documentNumber}
                        </td>
                        <td className="truncate" style={{maxWidth:220,fontWeight:500,cursor:'pointer'}}
                          onClick={() => onNavigate && onNavigate('documents')}>
                          {a.documentTitle}
                        </td>
                        <td style={{fontSize:12}}>
                          <span className="badge badge-in-review">{a.stepName}</span>
                        </td>
                        <td style={{fontSize:12}}>{(a.assignees||[]).join(', ')}</td>
                        <td style={{fontSize:12,color:a.isOverdue?'var(--danger)':'inherit',fontWeight:a.isOverdue?700:'inherit'}}>
                          {a.dueAt ? new Date(a.dueAt).toLocaleDateString() : '—'}
                          {a.isOverdue && ' ⚠'}
                        </td>
                        <td>
                          <div style={{display:'flex',gap:4}}>
                            <button className="btn btn-success btn-sm"
                              onClick={() => openDecideDialog(a.wfId, null, 'APPROVED')}>
                              &#10003; Approve
                            </button>
                            <button className="btn btn-danger btn-sm"
                              onClick={() => openDecideDialog(a.wfId, null, 'REJECTED')}>
                              &#10005; Reject
                            </button>
                            <button className="btn btn-secondary btn-sm"
                              onClick={() => onNavigate && onNavigate('documents')}>
                              Review
                            </button>
                          </div>
                        </td>
                      </tr>
                      {decidingId === a.wfId && decideTarget && (
                        <tr>
                          <td colSpan={6} style={{background:'var(--bg-secondary)',padding:'12px 16px'}}>
                            <div style={{display:'flex',gap:8,alignItems:'center'}}>
                              <span style={{fontSize:12,fontWeight:600,color:decideTarget.decision==='APPROVED'?'var(--success)':'var(--danger)'}}>
                                {decideTarget.decision === 'APPROVED' ? '✓ Approving' : '✗ Rejecting'}
                              </span>
                              <input
                                style={{flex:1,padding:'4px 8px',border:'1px solid var(--border)',borderRadius:2,fontSize:12}}
                                placeholder={decideTarget.decision==='REJECTED' ? 'Reason for rejection (required)...' : 'Comment (optional)...'}
                                value={decideComment}
                                onChange={e => setDecideComment(e.target.value)}
                                autoFocus
                              />
                              <button className={`btn btn-sm ${decideTarget.decision==='APPROVED'?'btn-success':'btn-danger'}`}
                                onClick={() => handleDecide(decideTarget.wfId, decideTarget.stepIndex, decideTarget.decision)}>
                                Confirm
                              </button>
                              <button className="btn btn-secondary btn-sm"
                                onClick={() => { setDecidingId(null); setDecideTarget(null); }}>
                                Cancel
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Document Lifecycle Chart — only if documents service is enabled */}
        {hasService('documents') && (
        <div className="widget">
          <div className="widget-header">
            <span className="widget-title">&#128196; Document Lifecycle</span>
          </div>
          <div className="widget-body" style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:16,minHeight:180}}>
            {docLifecycle.length > 0 ? (
              <>
                <PieChart width={150} height={150}>
                  <Pie data={docLifecycle} cx={75} cy={75} innerRadius={42} outerRadius={65} dataKey="value" paddingAngle={2}>
                    {docLifecycle.map((_,i)=><Cell key={i} fill={COLORS[i%COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(v,n)=>[v,n]} />
                </PieChart>
                <div className="donut-legend" style={{width:'100%',maxWidth:200}}>
                  {docLifecycle.map((d,i)=>(
                    <div key={d.name} className="donut-legend-item" style={{cursor:'pointer'}}
                      onClick={() => onNavigate && onNavigate('documents')}>
                      <div className="donut-legend-color" style={{background:COLORS[i%COLORS.length]}} />
                      <span className="donut-legend-label">{d.name}</span>
                      <span className="donut-legend-value">{d.value}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : <div style={{color:'var(--text-muted)',fontSize:13}}>No documents yet</div>}
          </div>
        </div>
        )}

        {/* CAPA Status — only if capa service is enabled */}
        {hasService('capa') && (
        <div className="widget">
          <div className="widget-header">
            <span className="widget-title">&#9762; CAPA Status</span>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate&&onNavigate('capa')}>View All</button>
          </div>
          <div className="widget-body" style={{display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center',gap:16,minHeight:180}}>
            {capaStatus.length > 0 ? (
              <>
                <PieChart width={150} height={150}>
                  <Pie data={capaStatus} cx={75} cy={75} innerRadius={42} outerRadius={65} dataKey="value" paddingAngle={2}>
                    {capaStatus.map((_,i)=><Cell key={i} fill={CAPA_STATUS_COLORS[i%CAPA_STATUS_COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(v,n)=>[v,n]} />
                </PieChart>
                <div className="donut-legend" style={{width:'100%',maxWidth:200}}>
                  {capaStatus.map((d,i)=>(
                    <div key={d.name} className="donut-legend-item">
                      <div className="donut-legend-color" style={{background:CAPA_STATUS_COLORS[i%CAPA_STATUS_COLORS.length]}} />
                      <span className="donut-legend-label">{d.name}</span>
                      <span className="donut-legend-value">{d.value}</span>
                    </div>
                  ))}
                </div>
              </>
            ) : <div style={{color:'var(--text-muted)',fontSize:13}}>No CAPA data</div>}
          </div>
        </div>
        )}

        {/* Recently Released Documents — only if documents is enabled */}
        {hasService('documents') && (
        <div className="widget">
          <div className="widget-header">
            <span className="widget-title">&#10003; Recently Released</span>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate&&onNavigate('documents')}>View All</button>
          </div>
          <div className="widget-body" style={{padding:0}}>
            {releasedDocs.length === 0 ? (
              <div style={{padding:'20px',textAlign:'center',color:'var(--text-muted)',fontSize:13}}>No released documents</div>
            ) : (
              <table className="data-table">
                <thead><tr><th>Number</th><th>Title</th><th>Rev</th><th>Released</th></tr></thead>
                <tbody>
                  {releasedDocs.map((d) => (
                    <tr key={d.id} onClick={() => onNavigate&&onNavigate('documents')} style={{cursor:'pointer'}}>
                      <td className="id-cell">{d.documentNumber}</td>
                      <td className="truncate" style={{maxWidth:200,fontSize:12}}>{d.title}</td>
                      <td style={{fontFamily:'var(--font-mono)',fontSize:11}}>{d.rev}</td>
                      <td style={{fontSize:11,color:'var(--text-muted)'}}>
                        {d.releasedAt ? new Date(d.releasedAt).toLocaleDateString() : d.modified || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
        )}

        {/* Activity Feed */}
        <div className="widget">
          <div className="widget-header">
            <span className="widget-title">&#9656; Activity Feed</span>
            <span className="live-badge"><span className="live-dot" />Live</span>
          </div>
          <div className="widget-body" style={{overflowY:'auto',maxHeight:220}}>
            {activities.slice(0,10).map((a, i) => (
              <div key={a.id||i} className="activity-item">
                <div className={`activity-dot ${a.type||'doc'}`} />
                <span className="activity-text">{a.text}</span>
                <span className="activity-time">{timeAgo(a.createdAt||a.time)}</span>
              </div>
            ))}
            {activities.length === 0 && <div style={{color:'var(--text-muted)',fontSize:13}}>No recent activity</div>}
          </div>
        </div>

        {/* System Quality Overview — dynamic, filtered by enabled services */}
        <div className="widget" style={{gridColumn:'1/-1'}}>
          <div className="widget-header">
            <span className="widget-title">&#9632; Quality Overview</span>
          </div>
          <div className="widget-body">
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={[
                hasService('documents') && { name:'Documents', total:stats?.documents?.total||0, released:stats?.documents?.released||0 },
                hasService('change')    && { name:'ECRs',      total:stats?.ecrs?.total||0,      released:stats?.ecrs?.open||0 },
                hasService('quality')   && { name:'NCRs',      total:stats?.ncrs?.total||0,      released:stats?.ncrs?.open||0 },
                hasService('issues')    && { name:'Issues',    total:stats?.issues?.total||0,    released:stats?.issues?.open||0 },
                hasService('capa')      && { name:'CAPAs',     total:stats?.capas?.total||0,     released:(stats?.capas?.open||0)+(stats?.capas?.inProgress||0) },
                hasService('projects')  && { name:'Projects',  total:stats?.projects?.total||0,  released:stats?.projects?.atRisk||0 },
              ].filter(Boolean)}>
                <XAxis dataKey="name" tick={{fontSize:11}} />
                <YAxis allowDecimals={false} tick={{fontSize:11}} />
                <Tooltip />
                <Bar dataKey="total"    fill="var(--primary)"   name="Total"    radius={[2,2,0,0]} />
                <Bar dataKey="released" fill="var(--success)"   name="Open/Risk" radius={[2,2,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
