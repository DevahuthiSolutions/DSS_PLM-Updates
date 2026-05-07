// ============================================================
// DSS PLM — Programs Module (Portfolio View)
// Configurable: edit src/config/modules/programs.config.js to change
//   status colors, chart colors, phase labels, or month abbreviations.
// ============================================================
import React, { useState, useEffect, useCallback } from 'react';
import { projectsAPI, searchAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, CartesianGrid, Legend } from 'recharts';
import PROG_CONFIG from '../../../config/modules/programs.config';

// ── All configurable constants come from programs.config.js ───
const { STATUS_COLOR, STATUS_BG, TYPE_COLORS, PHASES, MONTHS } = PROG_CONFIG;

function fmtDate(d){ if(!d)return '—'; return new Date(d).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}); }
function daysLeft(end){ if(!end)return null; return Math.ceil((new Date(end)-new Date())/(1000*60*60*24)); }
function safeNum(v){ const n=parseFloat(v); return isNaN(n)?0:n; }
function fmtK(v){ const n=safeNum(v); if(n===0)return '$0'; return '$'+(n/1000).toFixed(0)+'K'; }

const TT_STYLE = { background:'var(--bg-surface2,#fff)', border:'1px solid var(--border,#e2e8f0)', borderRadius:6, fontSize:12 };

export default function Programs(){
  const [projects,setProjects]=useState([]);
  const [loading,setLoading]=useState(true);
  const [view,setView]=useState('portfolio');
  const [search,setSearch]=useState('');
  const [filterStatus,setFilterStatus]=useState('all');
  const [filterPhase,setFilterPhase]=useState('all');
  const [selectedProject,setSelectedProject]=useState(null);
  const {addToast}=useToast();

  const fetchProjects=useCallback(async()=>{
    setLoading(true);
    try{
      const sQuery = search && search.trim();
      if(sQuery){
        const{data}=await searchAPI.search(sQuery,{module:'projects'},'page');
        const hits=Array.isArray(data?.data)?data.data:Array.isArray(data)?data:[];
        setProjects(hits.map(h=>({
          ...(h._raw||{}),
          id:h.rawId||h.id,
          name:h.title||h.name||'',
          code:h.code||'',
          type:h.type||'',
          pm:h.pm||h.owner||'',
          phase:h.phase||'',
          progress:safeNum(h.progress),
          status:h.status||'',
          description:h.description||'',
          budget:safeNum(h.budget),
          spent:safeNum(h.spent),
          ...(h._raw||{})
        })));
      } else {
        const{data}=await projectsAPI.list();
        setProjects((data||[]).map(p=>({
          ...p,
          budget:safeNum(p.budget),
          spent:safeNum(p.spent),
          progress:safeNum(p.progress),
        })));
      }
    } catch{ addToast('Failed to load program data','error'); }
    setLoading(false);
  },[addToast]);

  useEffect(()=>{fetchProjects();},[fetchProjects]);

  const filtered=projects.filter(p=>{
    if(search&&!p.name.toLowerCase().includes(search.toLowerCase())&&!(p.code||'').toLowerCase().includes(search.toLowerCase()))return false;
    if(filterStatus!=='all'&&p.status!==filterStatus)return false;
    if(filterPhase!=='all'&&p.phase!==filterPhase)return false;
    return true;
  });

  const totalBudget  = filtered.reduce((a,p)=>a+safeNum(p.budget),0);
  const totalSpent   = filtered.reduce((a,p)=>a+safeNum(p.spent),0);
  const avgProgress  = filtered.length ? Math.round(filtered.reduce((a,p)=>a+safeNum(p.progress),0)/filtered.length) : 0;
  const onTrackCount = filtered.filter(p=>p.status==='on-track').length;
  const atRiskCount  = filtered.filter(p=>p.status==='at-risk').length;
  const delayedCount = filtered.filter(p=>p.status==='delayed').length;

  const progressData=filtered.map(p=>({name:p.code,progress:safeNum(p.progress),budget:Math.round(safeNum(p.budget)/1000),status:p.status}));
  const byType=Object.entries(filtered.reduce((acc,p)=>{acc[p.type||'Other']=(acc[p.type||'Other']||0)+1;return acc;},{})).map(([name,value])=>({name,value}));
  const byPhase=PHASES.map(ph=>({name:ph,count:filtered.filter(p=>p.phase===ph).length})).filter(p=>p.count>0);
  const trendData=MONTHS.map((m,i)=>({
    month:m,
    onTrack:filtered.filter(p=>{const sm=p.start?new Date(p.start).getMonth():12;return sm<=i&&p.status==='on-track';}).length,
    atRisk:filtered.filter(p=>{const sm=p.start?new Date(p.start).getMonth():12;return sm<=i&&p.status==='at-risk';}).length,
  }));

  if(loading)return<div className="page-loading"><div className="spinner"/></div>;

  const VIEWS=[
    {id:'portfolio',label:'Portfolio'},
    {id:'roadmap',  label:'Roadmap'},
    {id:'health',   label:'Health'},
    {id:'budget',   label:'Budget'},
  ];

  return(
    <div className="module-page" style={{overflow:'visible',height:'auto'}}>
      <div className="module-header">
        <div>
          <div className="module-title">Programs</div>
          <div className="module-subtitle">Portfolio-level program management — budget, resource, roadmap and health overview</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot"/>Live</span>
          <div style={{display:'flex',border:'1px solid var(--border)',borderRadius:4,overflow:'hidden'}}>
            {VIEWS.map(v=>(
              <button key={v.id} onClick={()=>setView(v.id)}
                style={{padding:'6px 12px',background:view===v.id?'var(--primary)':'white',color:view===v.id?'white':'var(--text-muted)',border:'none',cursor:'pointer',fontSize:12,fontWeight:view===v.id?600:400,whiteSpace:'nowrap'}}>
                {v.label}
              </button>
            ))}
          </div>
          <button className="btn btn-secondary btn-sm" onClick={fetchProjects}>↻ Refresh</button>
        </div>
      </div>

      {/* KPIs matching Change Management stat-card style */}
      <div style={{display:'grid',gridTemplateColumns:'repeat(6,1fr)',gap:8,marginBottom:16}}>
        {[
          {label:'ACTIVE PROGRAMS', value:filtered.length,     color:'#2563eb'},
          {label:'ON TRACK',        value:onTrackCount,        color:'#16a34a'},
          {label:'AT RISK',         value:atRiskCount,         color:'#d97706'},
          {label:'DELAYED',         value:delayedCount,        color:'#dc2626'},
          {label:'TOTAL BUDGET',    value:fmtK(totalBudget),   color:'#0891b2'},
          {label:'AVG PROGRESS',    value:avgProgress+'%',     color:'#7c3aed'},
        ].map(k=>(
          <div key={k.label} className="stat-card" style={{borderTopColor:k.color,cursor:'default'}}>
            <div className="stat-label">{k.label}</div>
            <div className="stat-value" style={{color:k.color}}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap" style={{flex:1,maxWidth:380}}>
          <span className="search-icon-glyph" style={{position:'absolute',left:10,color:'var(--text-muted)',fontSize:14,pointerEvents:'none'}}>🔍</span>
          <input placeholder="Search programs by name, ID, PM..." value={search} onChange={e=>setSearch(e.target.value)}
            style={{paddingLeft:34,height:34,fontSize:13,border:'1px solid var(--border)',borderRadius:5,outline:'none',fontFamily:'var(--font)',width:'100%'}}/>
        </div>
        <select style={{height:34,padding:'0 10px',fontSize:13,border:'1px solid var(--border)',borderRadius:5,outline:'none',fontFamily:'var(--font)',cursor:'pointer',background:'white',color:'var(--text)'}} value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}>
          <option value="all">All Status</option>
          <option value="on-track">On Track</option>
          <option value="at-risk">At Risk</option>
          <option value="delayed">Delayed</option>
          <option value="complete">Complete</option>
        </select>
        <select style={{height:34,padding:'0 10px',fontSize:13,border:'1px solid var(--border)',borderRadius:5,outline:'none',fontFamily:'var(--font)',cursor:'pointer',background:'white',color:'var(--text)'}} value={filterPhase} onChange={e=>setFilterPhase(e.target.value)}>
          <option value="all">All Phases</option>
          {PHASES.map(ph=><option key={ph}>{ph}</option>)}
        </select>
      </div>

      {/* PORTFOLIO VIEW */}
      {view==='portfolio'&&(
        <div className="programs-grid">
          <div className="chart-card" style={{gridColumn:'1/-1'}}>
            <div className="chart-card-title">Project Progress Overview</div>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={progressData} margin={{top:10,right:20,bottom:10,left:0}}>
                <XAxis dataKey="name" stroke="var(--text-muted)" tick={{fontSize:12}}/>
                <YAxis domain={[0,100]} stroke="var(--text-muted)" tick={{fontSize:12}}/>
                <Tooltip contentStyle={TT_STYLE} formatter={(v,n)=>[v+(n==='progress'?'%':'K')]}/>
                <Bar dataKey="progress" name="Progress (%)" radius={[4,4,0,0]}>
                  {progressData.map((e,i)=><Cell key={i} fill={STATUS_COLOR[e.status]||'var(--accent)'}/>)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="chart-card">
            <div className="chart-card-title">Projects by Type</div>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={byType} cx="50%" cy="50%" outerRadius={80} dataKey="value" label={({name,percent})=>name.split(' ')[0]+' '+(percent*100).toFixed(0)+'%'} labelLine={{stroke:'var(--text-muted)'}}>
                  {byType.map((_,i)=><Cell key={i} fill={TYPE_COLORS[i%TYPE_COLORS.length]}/>)}
                </Pie>
                <Tooltip contentStyle={TT_STYLE}/>
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="chart-card">
            <div className="chart-card-title">Projects by Phase</div>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={byPhase} cx="50%" cy="50%" outerRadius={80} dataKey="count" nameKey="name" label={({name,percent})=>name+' '+(percent*100).toFixed(0)+'%'} labelLine={{stroke:'var(--text-muted)'}}>
                  {byPhase.map((_,i)=><Cell key={i} fill={TYPE_COLORS[i%TYPE_COLORS.length]}/>)}
                </Pie>
                <Tooltip contentStyle={TT_STYLE}/>
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="chart-card" style={{gridColumn:'1/-1'}}>
            <div className="chart-card-title">Portfolio Health Trend (by month)</div>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={trendData} margin={{top:10,right:20,bottom:10,left:0}}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light,#e2e8f0)"/>
                <XAxis dataKey="month" stroke="var(--text-muted)" tick={{fontSize:11}}/>
                <YAxis stroke="var(--text-muted)" tick={{fontSize:11}}/>
                <Tooltip contentStyle={TT_STYLE}/>
                <Legend wrapperStyle={{fontSize:12}}/>
                <Line type="monotone" dataKey="onTrack" stroke="#10b981" strokeWidth={2} name="On Track" dot={false}/>
                <Line type="monotone" dataKey="atRisk"  stroke="#f59e0b" strokeWidth={2} name="At Risk"  dot={false}/>
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="data-table-wrap" style={{gridColumn:'1/-1'}}>
            <div className="data-table-title">Program Portfolio</div>
            <table className="data-table">
              <thead><tr><th>Code</th><th>Program Name</th><th>Type</th><th>PM</th><th>Phase</th><th>Progress</th><th>Status</th><th>Start</th><th>End</th><th>Days Left</th><th>Budget</th><th>Spent</th></tr></thead>
              <tbody>
                {filtered.map(p=>{
                  const dl=daysLeft(p.end);
                  const bNum=safeNum(p.budget); const sNum=safeNum(p.spent);
                  return(
                    <tr key={p.id} className="table-row-hover" style={{cursor:'pointer'}} onClick={()=>setSelectedProject(selectedProject?.id===p.id?null:p)}>
                      <td><span className="mono-id">{p.code}</span></td>
                      <td><strong>{p.name}</strong></td>
                      <td style={{fontSize:12}}>{p.type}</td>
                      <td style={{fontSize:12}}>{p.pm}</td>
                      <td><span style={{background:'#eff6ff',color:'#2563eb',padding:'2px 8px',borderRadius:10,fontSize:11,fontWeight:600}}>{p.phase||'—'}</span></td>
                      <td>
                        <div className="progress-inline">
                          <div className="progress-bar-wrap" style={{width:80}}><div className="progress-bar" style={{width:safeNum(p.progress)+'%',background:STATUS_COLOR[p.status]}}/></div>
                          <span style={{fontSize:12}}>{safeNum(p.progress)}%</span>
                        </div>
                      </td>
                      <td><span style={{padding:'2px 9px',borderRadius:12,fontSize:11,fontWeight:700,background:STATUS_BG[p.status],color:STATUS_COLOR[p.status]}}>{p.status?.replace(/-/g,' ')}</span></td>
                      <td style={{fontSize:12}}>{fmtDate(p.start)}</td>
                      <td style={{fontSize:12}}>{fmtDate(p.end)}</td>
                      <td style={{fontSize:12,fontWeight:600,color:dl===null?'var(--text-muted)':dl<0?'#ef4444':dl<7?'#f59e0b':'#10b981'}}>
                        {dl===null?'—':dl<0?Math.abs(dl)+'d over':dl+'d'}
                      </td>
                      <td style={{fontSize:12}}>{bNum>0?fmtK(bNum):'—'}</td>
                      <td style={{fontSize:12,color:bNum>0&&(sNum/bNum)>0.9?'#ef4444':'inherit'}}>{sNum>0?fmtK(sNum):'—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length===0&&<div style={{textAlign:'center',padding:40,color:'var(--text-muted)',fontSize:13}}>No programs found</div>}
          </div>

          {selectedProject&&(
            <div style={{gridColumn:'1/-1',background:'#f0f9ff',border:'1px solid #bfdbfe',borderRadius:8,padding:20}}>
              <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:14}}>
                <div style={{fontSize:15,fontWeight:700,color:'#1e40af'}}>{selectedProject.code} · {selectedProject.name}</div>
                <button onClick={()=>setSelectedProject(null)} style={{background:'none',border:'none',cursor:'pointer',fontSize:18,color:'var(--text-muted)'}}>✕</button>
              </div>
              <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(200px,1fr))',gap:12}}>
                {[
                  ['Project Manager', selectedProject.pm||'Unassigned'],
                  ['Type',            selectedProject.type||'—'],
                  ['Phase',           selectedProject.phase||'Planning'],
                  ['Status',          selectedProject.status?.replace(/-/g,' ')||'—'],
                  ['Start Date',      fmtDate(selectedProject.start)],
                  ['End Date',        fmtDate(selectedProject.end)],
                  ['Budget',          safeNum(selectedProject.budget)>0?'$'+safeNum(selectedProject.budget).toLocaleString():'—'],
                  ['Spent',           safeNum(selectedProject.spent)>0?'$'+safeNum(selectedProject.spent).toLocaleString():'—'],
                ].map(([label,value])=>(
                  <div key={label} style={{background:'white',border:'1px solid var(--border)',borderRadius:6,padding:'10px 14px'}}>
                    <div style={{fontSize:11,color:'var(--text-muted)',marginBottom:3,textTransform:'uppercase',fontWeight:600}}>{label}</div>
                    <div style={{fontSize:14,fontWeight:600}}>{value}</div>
                  </div>
                ))}
              </div>
              {selectedProject.desc&&<div style={{marginTop:12,fontSize:13,color:'var(--text-secondary)',padding:'10px 14px',background:'white',border:'1px solid var(--border)',borderRadius:6}}>{selectedProject.desc}</div>}
              <div style={{marginTop:14}}>
                <div style={{fontSize:12,fontWeight:700,marginBottom:8,color:'var(--text-primary)'}}>Phase Progress</div>
                <div style={{display:'flex',borderRadius:6,overflow:'hidden',border:'1px solid var(--border)'}}>
                  {PHASES.map((ph,i)=>{
                    const done=PHASES.indexOf(selectedProject.phase)>i; const active=selectedProject.phase===ph;
                    return(
                      <div key={ph} style={{flex:1,padding:'6px 4px',textAlign:'center',fontSize:10,fontWeight:active?700:400,background:done?'#d1fae5':active?'#dbeafe':'#f8fafc',color:done?'#059669':active?'#2563eb':'var(--text-muted)',borderRight:i<PHASES.length-1?'1px solid var(--border)':'none'}}>
                        <span style={{display:'block',fontSize:12}}>{done?'✓':active?'▶':'○'}</span>{ph}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ROADMAP VIEW */}
      {view==='roadmap'&&(
        <div>
          <div style={{marginBottom:14,fontSize:13,color:'var(--text-muted)'}}>Program timeline — hover bars to see details</div>
          <div style={{background:'white',border:'1px solid var(--border)',borderRadius:6,overflow:'hidden'}}>
            <div style={{display:'flex',borderBottom:'2px solid var(--border)',background:'#f0f4f8'}}>
              <div style={{width:220,flexShrink:0,padding:'8px 14px',fontSize:11,fontWeight:700,color:'var(--text-muted)',textTransform:'uppercase',borderRight:'1px solid var(--border)'}}>Program</div>
              <div style={{flex:1,display:'flex'}}>
                {MONTHS.map(m=>(
                  <div key={m} style={{flex:1,padding:'8px 0',textAlign:'center',fontSize:11,fontWeight:600,color:'var(--text-muted)',borderRight:'1px solid var(--border-light)'}}>
                    {m}
                    {m===MONTHS[new Date().getMonth()]&&<div style={{height:2,background:'#3b82f6',marginTop:2,borderRadius:1}}/>}
                  </div>
                ))}
              </div>
            </div>
            {filtered.length>0&&(
              <div style={{position:'relative'}}>
                {filtered.map((p,idx)=>{
                  const startM=p.start?new Date(p.start).getMonth():0;
                  const endM=p.end?new Date(p.end).getMonth():11;
                  const startPct=(startM/12)*100;
                  const widthPct=((endM-startM+1)/12)*100;
                  return(
                    <div key={p.id} style={{display:'flex',borderBottom:'1px solid var(--border-light)',minHeight:40,alignItems:'center',background:idx%2===0?'#fff':'#fafafa'}}>
                      <div style={{width:220,flexShrink:0,padding:'8px 14px',borderRight:'1px solid var(--border)',overflow:'hidden'}}>
                        <div style={{display:'flex',alignItems:'center',gap:8}}>
                          <span style={{width:8,height:8,borderRadius:'50%',background:STATUS_COLOR[p.status],flexShrink:0}}/>
                          <div>
                            <div style={{fontSize:12,fontWeight:700,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.code}</div>
                            <div style={{fontSize:11,color:'var(--text-muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.name}</div>
                          </div>
                        </div>
                      </div>
                      <div style={{flex:1,position:'relative',height:40,display:'flex',alignItems:'center'}}>
                        {p.start&&p.end&&(
                          <div style={{position:'absolute',left:startPct+'%',width:Math.max(2,widthPct)+'%',height:20,background:STATUS_COLOR[p.status]||'#3182ce',borderRadius:3,overflow:'hidden',cursor:'pointer',transition:'opacity .2s',boxShadow:'0 1px 3px rgba(0,0,0,0.12)'}}
                            title={p.name+': '+fmtDate(p.start)+' → '+fmtDate(p.end)+' ('+safeNum(p.progress)+'%)'}>
                            <div style={{height:'100%',width:safeNum(p.progress)+'%',background:'rgba(255,255,255,0.35)',borderRadius:3}}/>
                            <span style={{position:'absolute',left:6,top:'50%',transform:'translateY(-50%)',fontSize:10,color:'#fff',fontWeight:700,whiteSpace:'nowrap',overflow:'hidden',maxWidth:'90%'}}>{safeNum(p.progress)}%</span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div style={{position:'absolute',top:0,bottom:0,left:(new Date().getMonth()/12)*100+'%',width:2,background:'#ef4444',opacity:0.6,pointerEvents:'none',zIndex:10}}>
                  <div style={{position:'absolute',top:0,left:2,background:'#ef4444',color:'#fff',fontSize:10,padding:'1px 4px',borderRadius:2,whiteSpace:'nowrap'}}>Today</div>
                </div>
              </div>
            )}
            {filtered.length===0&&<div style={{textAlign:'center',padding:40,color:'var(--text-muted)',fontSize:13}}>No programs found</div>}
          </div>
          <div style={{display:'flex',gap:16,marginTop:12,fontSize:12,color:'var(--text-muted)',flexWrap:'wrap'}}>
            {Object.entries(STATUS_COLOR).map(([s,c])=>(
              <div key={s} style={{display:'flex',alignItems:'center',gap:6}}>
                <div style={{width:12,height:12,borderRadius:2,background:c}}/>
                <span>{s.replace(/-/g,' ')}</span>
              </div>
            ))}
            <div style={{display:'flex',alignItems:'center',gap:6}}><div style={{width:2,height:12,background:'#ef4444',opacity:0.6}}/><span>Today</span></div>
          </div>
        </div>
      )}

      {/* HEALTH VIEW */}
      {view==='health'&&(
        <div>
          <div style={{marginBottom:14,fontSize:13,color:'var(--text-muted)'}}>Health scorecard for each program</div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(320px,1fr))',gap:14}}>
            {filtered.map(p=>{
              const dl=daysLeft(p.end);
              const bNum=safeNum(p.budget); const sNum=safeNum(p.spent);
              const budgetPct=bNum>0?Math.round((sNum/bNum)*100):0;
              const risks=[];
              if(p.status==='delayed')risks.push({level:'high',msg:'Project is delayed'});
              if(p.status==='at-risk')risks.push({level:'medium',msg:'Project at risk'});
              if(dl!==null&&dl<0)risks.push({level:'high',msg:Math.abs(dl)+' days overdue'});
              if(dl!==null&&dl<7&&dl>=0)risks.push({level:'medium',msg:'Only '+dl+' days remaining'});
              if(budgetPct>90)risks.push({level:'high',msg:'Budget '+budgetPct+'% utilized'});
              else if(budgetPct>75)risks.push({level:'medium',msg:'Budget '+budgetPct+'% utilized'});
              if(risks.length===0)risks.push({level:'good',msg:'No issues detected'});
              const health=risks.some(r=>r.level==='high')?'critical':risks.some(r=>r.level==='medium')?'warning':'healthy';
              const healthColor={critical:'#ef4444',warning:'#f59e0b',healthy:'#10b981'}[health];
              return(
                <div key={p.id} style={{background:'white',border:'1px solid '+healthColor,borderRadius:8,overflow:'hidden',boxShadow:'0 1px 4px rgba(0,0,0,0.06)'}}>
                  <div style={{height:4,background:healthColor}}/>
                  <div style={{padding:'14px 16px'}}>
                    <div style={{display:'flex',justifyContent:'space-between',alignItems:'flex-start',marginBottom:10}}>
                      <div>
                        <div style={{fontSize:12,fontWeight:700,color:'var(--text-muted)'}}>{p.code}</div>
                        <div style={{fontSize:14,fontWeight:700,color:'var(--text-primary)'}}>{p.name}</div>
                      </div>
                      <span style={{background:healthColor+'20',color:healthColor,padding:'2px 10px',borderRadius:12,fontSize:11,fontWeight:700,textTransform:'uppercase'}}>{health}</span>
                    </div>
                    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:12}}>
                      <div>
                        <div style={{fontSize:11,color:'var(--text-muted)',marginBottom:2}}>Progress</div>
                        <div style={{height:6,background:'#e2e8f0',borderRadius:3,overflow:'hidden'}}>
                          <div style={{height:'100%',width:safeNum(p.progress)+'%',background:STATUS_COLOR[p.status],borderRadius:3}}/>
                        </div>
                        <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{safeNum(p.progress)}%</div>
                      </div>
                      <div>
                        <div style={{fontSize:11,color:'var(--text-muted)',marginBottom:2}}>Budget used</div>
                        <div style={{height:6,background:'#e2e8f0',borderRadius:3,overflow:'hidden'}}>
                          <div style={{height:'100%',width:Math.min(100,budgetPct)+'%',background:budgetPct>90?'#ef4444':budgetPct>75?'#f59e0b':'#10b981',borderRadius:3}}/>
                        </div>
                        <div style={{fontSize:11,color:'var(--text-muted)',marginTop:2}}>{bNum>0?budgetPct+'%':'N/A'}</div>
                      </div>
                    </div>
                    <div style={{display:'flex',flexDirection:'column',gap:4}}>
                      {risks.map((r,i)=>(
                        <div key={i} style={{display:'flex',alignItems:'center',gap:8,fontSize:12,padding:'4px 8px',background:{high:'#fee2e2',medium:'#fef3c7',good:'#d1fae5'}[r.level],borderRadius:4,color:{high:'#991b1b',medium:'#92400e',good:'#065f46'}[r.level]}}>
                          <span>{r.level==='high'?'🔴':r.level==='medium'?'🟡':'🟢'}</span>{r.msg}
                        </div>
                      ))}
                    </div>
                    <div style={{display:'flex',gap:8,marginTop:10,fontSize:11,color:'var(--text-muted)'}}>
                      <span>PM: {p.pm||'—'}</span>
                      <span style={{marginLeft:'auto'}}>Phase: {p.phase||'—'}</span>
                      <span>{dl!==null?(dl<0?Math.abs(dl)+'d over':dl+'d left'):'—'}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {filtered.length===0&&<div style={{textAlign:'center',padding:40,color:'var(--text-muted)',fontSize:13}}>No programs found</div>}
        </div>
      )}

      {/* BUDGET VIEW */}
      {view==='budget'&&(
        <div>
          <div style={{marginBottom:14,fontSize:13,color:'var(--text-muted)'}}>Budget allocation and utilization across all programs</div>
          <div style={{display:'grid',gridTemplateColumns:'repeat(4,1fr)',gap:10,marginBottom:20}}>
            {[
              {label:'TOTAL ALLOCATED', value:fmtK(totalBudget),                                             color:'#2563eb'},
              {label:'TOTAL SPENT',     value:fmtK(totalSpent),                                              color:'#d97706'},
              {label:'REMAINING',       value:fmtK(totalBudget-totalSpent),                                  color:'#16a34a'},
              {label:'UTILIZATION',     value:(totalBudget>0?Math.round((totalSpent/totalBudget)*100):0)+'%',color:'#7c3aed'},
            ].map(s=>(
              <div key={s.label} className="stat-card" style={{borderTopColor:s.color,cursor:'default'}}>
                <div className="stat-label">{s.label}</div>
                <div className="stat-value" style={{color:s.color,fontSize:24}}>{s.value}</div>
              </div>
            ))}
          </div>

          <div style={{background:'white',border:'1px solid var(--border)',borderRadius:6,overflow:'hidden',marginBottom:18}}>
            <div style={{padding:'12px 16px',borderBottom:'1px solid var(--border)',fontSize:13,fontWeight:700,color:'var(--text-primary)'}}>Budget Utilization per Program</div>
            {filtered.filter(p=>safeNum(p.budget)>0).map((p,i)=>{
              const bNum=safeNum(p.budget); const sNum=safeNum(p.spent);
              const pct=Math.min(100,Math.round((sNum/bNum)*100));
              const color=pct>90?'#ef4444':pct>75?'#f59e0b':'#10b981';
              return(
                <div key={p.id} style={{display:'flex',alignItems:'center',gap:14,padding:'10px 16px',borderBottom:'1px solid var(--border-light)',background:i%2===0?'#fff':'#f9fafb'}}>
                  <div style={{width:80,flexShrink:0}}>
                    <div style={{fontSize:12,fontWeight:700}}>{p.code}</div>
                    <div style={{fontSize:11,color:'var(--text-muted)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.name}</div>
                  </div>
                  <div style={{flex:1}}>
                    <div style={{display:'flex',justifyContent:'space-between',fontSize:11,color:'var(--text-muted)',marginBottom:4}}>
                      <span>$0</span><span>{fmtK(bNum)}</span>
                    </div>
                    <div style={{height:14,background:'#e2e8f0',borderRadius:4,overflow:'hidden',position:'relative'}}>
                      <div style={{height:'100%',width:pct+'%',background:color,borderRadius:4,transition:'width .4s'}}/>
                      <span style={{position:'absolute',left:Math.min(pct,95)+1+'%',top:'50%',transform:'translateY(-50%)',fontSize:10,fontWeight:700,color:pct>50?color:'var(--text-muted)',whiteSpace:'nowrap'}}>{pct}%</span>
                    </div>
                  </div>
                  <div style={{width:130,flexShrink:0,textAlign:'right',fontSize:12}}>
                    <div style={{fontWeight:600,color}}>${sNum.toLocaleString()}</div>
                    <div style={{color:'var(--text-muted)'}}>of ${bNum.toLocaleString()}</div>
                  </div>
                  <div style={{width:70,flexShrink:0,fontSize:11,textAlign:'right',color:'var(--text-muted)'}}>
                    Remaining:<br/><span style={{fontWeight:700,color:'#10b981'}}>${(bNum-sNum).toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
            {filtered.filter(p=>safeNum(p.budget)>0).length===0&&<div style={{textAlign:'center',padding:30,color:'var(--text-muted)',fontSize:13}}>No budget data</div>}
          </div>

          <div className="chart-card">
            <div className="chart-card-title">Budget vs Spent ($K)</div>
            <ResponsiveContainer width="100%" height={250}>
              <BarChart data={filtered.filter(p=>safeNum(p.budget)>0).map(p=>({name:p.code,budget:Math.round(safeNum(p.budget)/1000),spent:Math.round(safeNum(p.spent)/1000)}))} margin={{top:10,right:20,bottom:10,left:0}}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light,#e2e8f0)"/>
                <XAxis dataKey="name" stroke="var(--text-muted)" tick={{fontSize:12}}/>
                <YAxis stroke="var(--text-muted)" tick={{fontSize:12}}/>
                <Tooltip contentStyle={TT_STYLE} formatter={v=>['$'+v+'K']}/>
                <Legend wrapperStyle={{fontSize:12}}/>
                <Bar dataKey="budget" name="Budget ($K)" fill="#93c5fd" radius={[3,3,0,0]}/>
                <Bar dataKey="spent"  name="Spent ($K)"  fill="#3182ce" radius={[3,3,0,0]}/>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}
