// ============================================================
// DSS PLM — Projects Module
// Configurable: edit src/config/modules/projects.config.js to change
//   lifecycle states, phases, project types, task states, or constraint types.
// ============================================================
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { projectsAPI, projectTasksAPI, projectMembersAPI, usersAPI } from '../../../services/api';
import { useSocket } from '../../../hooks/useSocket';
import { useToast } from '../../../context/ToastContext';
import ProjectTemplates from './ProjectTemplates';
import projectNameConfig from '../../../config/projectNameConfig.json';
import taskNameConfig from '../../../config/taskNameConfig.json';
import PROJ_CONFIG from '../../../config/modules/projects.config';

// ── All configurable constants come from projects.config.js ───
const {
  STATUS_COLOR, STATUS_BG, PHASES,
  PROJ_LC_STATES, TASK_STATES, TASK_STATE_COLOR, PROJ_LC_COLOR,
  CONSTRAINT_TYPES, CONSTRAINT_NEEDS_DATE, CONSTRAINT_LABELS,
} = PROJ_CONFIG;

function fmtDate(d){ if(!d)return '—'; try{ return new Date(d).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'}); }catch{ return d; } }
function daysLeft(end){ if(!end)return null; return Math.ceil((new Date(end)-new Date())/(1000*60*60*24)); }
function statusIcon(task){
  if(task.state==='Completed') return { icon:'✅', color:'#10b981' };
  if(!task.endDate) return { icon:'', color:'' };
  const d=daysLeft(task.endDate);
  if(d<0)  return { icon:'🔴', color:'#ef4444' };
  if(d<=5) return { icon:'⚠️', color:'#f59e0b' };
  return { icon:'', color:'#10b981' };
}

// ── Modal ──────────────────────────────────────────────────────
function Modal({ title, onClose, children, maxWidth=1200 }){
  useEffect(()=>{
    const h=e=>e.key==='Escape'&&onClose();
    document.addEventListener('keydown',h);
    return()=>document.removeEventListener('keydown',h);
  },[onClose]);
  return(
    <div className="modal-overlay" onClick={onClose} style={{alignItems:'flex-start',overflowY:'auto',paddingTop:16,paddingBottom:16}}>
      <div className="modal" onClick={e=>e.stopPropagation()} style={{maxWidth,width:'99vw',borderRadius:6,overflow:'visible',maxHeight:'none',flex:'none',marginTop:'auto',marginBottom:'auto'}}>
        <div className="modal-header" style={{background:'var(--primary)',padding:'14px 20px',display:'flex',justifyContent:'space-between',alignItems:'center',borderRadius:'6px 6px 0 0'}}>
          <h3 style={{color:'#fff',fontSize:15,fontWeight:700,margin:0}}>{title}</h3>
          <button onClick={onClose} style={{color:'#fff',background:'rgba(255,255,255,0.15)',border:'none',borderRadius:4,width:28,height:28,cursor:'pointer',fontSize:16,display:'flex',alignItems:'center',justifyContent:'center'}}>✕</button>
        </div>
        <div className="modal-body" style={{overflowY:'visible',padding:'16px 20px'}}>{children}</div>
      </div>
    </div>
  );
}

// ── 2-Step Delete Confirm Modal ────────────────────────────────
// Step 1: "Are you sure?" warning
// Step 2: "Click Confirm to permanently delete"
function DeleteConfirmModal({ title, description, onClose, onConfirm, busy }) {
  const [step, setStep] = useState(1);
  useEffect(() => {
    const h = e => e.key === 'Escape' && !busy && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [busy, onClose]);
  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && !busy && onClose()}
      style={{ alignItems: 'center' }}>
      <div className="modal" onClick={e => e.stopPropagation()}
        style={{ maxWidth: 420, width: '94vw', borderRadius: 8 }}>
        {/* Header */}
        <div className="modal-header" style={{ background: '#c53030', padding: '13px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '8px 8px 0 0' }}>
          <span style={{ color: '#fff', fontSize: 14, fontWeight: 700 }}>
            {step === 1 ? '⚠️ Confirm Delete' : '🗑 Final Confirmation'}
          </span>
          <button onClick={onClose} disabled={busy}
            style={{ color: '#fff', background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 4, width: 26, height: 26, cursor: 'pointer', fontSize: 15 }}>✕</button>
        </div>

        {/* Step 1 */}
        {step === 1 && (
          <>
            <div className="modal-body" style={{ padding: '20px 20px 14px' }}>
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 40, lineHeight: 1, marginBottom: 10 }}>🗑️</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#c53030', marginBottom: 6 }}>
                  Delete {title}?
                </div>
                {description && (
                  <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
                    {description}
                  </div>
                )}
              </div>
              <div style={{ background: '#fff5f5', border: '1px solid #fed7d7', borderRadius: 6, padding: '10px 14px', fontSize: 12, color: '#742a2a' }}>
                ⚠️ This action <strong>cannot be undone</strong>. All associated data will be permanently removed.
              </div>
            </div>
            <div className="modal-footer" style={{ padding: '12px 18px', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button className="btn btn-danger" onClick={() => setStep(2)}
                style={{ background: '#c53030', color: '#fff', border: 'none' }}>
                Yes, proceed →
              </button>
            </div>
          </>
        )}

        {/* Step 2 */}
        {step === 2 && (
          <>
            <div className="modal-body" style={{ padding: '20px 20px 14px' }}>
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#c53030', marginBottom: 4 }}>
                  Are you absolutely sure?
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Click <strong>Confirm Delete</strong> below to permanently delete{title ? ` "${title}"` : ' this item'}.
                </div>
              </div>
              <div style={{ background: '#f8f9fa', border: '1px solid var(--border)', borderRadius: 6, padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
                ℹ️ After deletion, data <strong>cannot be recovered</strong> by any means.
              </div>
            </div>
            <div className="modal-footer" style={{ padding: '12px 18px', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={() => setStep(1)} disabled={busy}>← Back</button>
              <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn btn-danger" onClick={onConfirm} disabled={busy}
                style={{ background: '#c53030', color: '#fff', border: 'none', fontWeight: 700 }}>
                {busy ? '⏳ Deleting…' : '🗑 Confirm Delete'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ── Lifecycle State Badge ──────────────────────────────────────
function LCBadge({ state, small }){
  return(
    <span style={{
      fontSize:small?10:13,fontWeight:700,
      color:PROJ_LC_COLOR[state]||'#64748b',
    }}>{state||'Draft'}</span>
  );
}

// ── Project Lifecycle Stepper (FR-PRJ-009..012) ────────────────
function LifecycleStepper({ project, onTransition }){
  const states = ['Draft','To Do','In Work','In Approval','Completed'];
  const curIdx = states.indexOf(project.lifecycleState||'Draft');
  const nextState = curIdx<states.length-1?states[curIdx+1]:null;
  const prevState = curIdx>0?states[curIdx-1]:null;

  return(
    <div style={{marginBottom:16}}>
      <div style={{fontSize:12,fontWeight:700,color:'var(--text-muted)',textTransform:'uppercase',marginBottom:8}}>Project Lifecycle State</div>
      {/* State pills */}
      <div style={{display:'flex',borderRadius:6,overflow:'hidden',border:'1px solid var(--border)',marginBottom:10}}>
        {states.map((s,i)=>{
          const done=i<curIdx, active=i===curIdx;
          return(
            <div key={s} style={{flex:1,padding:'7px 4px',textAlign:'center',fontSize:11,fontWeight:active?700:400,
              background:done?'#d1fae5':active?PROJ_LC_COLOR[s]+'22':'#f8fafc',
              color:done?'#059669':active?PROJ_LC_COLOR[s]:'var(--text-muted)',
              borderRight:i<states.length-1?'1px solid var(--border)':'none'}}>
              <span style={{display:'block',fontSize:13}}>{done?'✓':active?'●':'○'}</span>
              {s}
            </div>
          );
        })}
      </div>
      {/* Transition buttons */}
      <div style={{display:'flex',gap:8,alignItems:'center'}}>
        {prevState&&project.lifecycleState!=='Completed'&&(
          <button onClick={()=>onTransition(prevState)}
            style={{background:'#fff',color:'#64748b',border:'1px solid var(--border)',borderRadius:5,padding:'6px 12px',fontSize:12,cursor:'pointer'}}>
            ◀ Demote to {prevState}
          </button>
        )}
        {nextState&&project.lifecycleState!=='Completed'&&(
          <button onClick={()=>onTransition(nextState)}
            style={{background:PROJ_LC_COLOR[nextState]||'#2563eb',color:'#fff',border:'none',borderRadius:5,padding:'6px 14px',fontSize:12,fontWeight:700,cursor:'pointer'}}>
            ▶ Advance to {nextState}
          </button>
        )}

      </div>
    </div>
  );
}

// ── FR-PRJ-017: Client-side weekend helpers ───────────────────
function isWeekend(dateStr){ if(!dateStr)return false; const d=new Date(dateStr); return d.getDay()===0||d.getDay()===6; }
function nextWorkingDay(dateStr){ const d=new Date(dateStr); while(d.getDay()===0||d.getDay()===6)d.setDate(d.getDate()+1); return d.toISOString().split('T')[0]; }

// ── Task Type Descriptions (from spec) ───────────────────────
const TASK_TYPE_INFO = {
  Task:      'A standard activity to be completed within a defined period. Has a duration, assignee, and lifecycle state.',
  Phase:     'A project phase grouping (e.g., Define, Implement, Industrialization). Can contain sub-tasks, gates, and milestones.',
  Gate:      'A decision checkpoint between phases. Requires meeting/checklist to determine if project advances. Zero-duration. Cannot be demoted once Completed.',
  Milestone: 'A zero-duration event marking a significant point within a phase. Can appear anywhere in the task structure.',
};

// ── Constraint Type Descriptions (from spec) ─────────────────
const CONSTRAINT_INFO = {
  ASAP:  'As Soon As Possible — default for start-date-scheduled projects. Schedules task to begin as early as possible.',
  ALAP:  'As Late As Possible — default for finish-date-scheduled projects. Schedules task as late as possible without delaying subsequent tasks.',
  SNET:  'Start No Earlier Than — task must start on or after the constraint date.',
  FNET:  'Finish No Earlier Than — task must finish on or after the constraint date.',
  SNLT:  'Start No Later Than — task must start on or before the constraint date.',
  FNLT:  'Finish No Later Than — task must finish on or before the constraint date.',
  MFO:   'Must Finish On — task must finish exactly on the constraint date. Inflexible, not affected by dependencies.',
  MSO:   'Must Start On — task must start exactly on the constraint date. Inflexible, not affected by dependencies.',
};

// ── Task Form ─────────────────────────────────────────────────
const EMPTY_TASK = { name:'',title:'',type:'Task',state:'Draft',assignee:'',progress:0,duration:'',startDate:'',endDate:'',actualStart:'',actualEnd:'',description:'',constraintType:'ASAP',constraintDate:'',needsApproval:false,isOptional:false,predecessors:[] };
// ── Task name autoname helper (reads from taskNameConfig.json) ──
function buildTaskAutoName(seqNum){
  const cfg = taskNameConfig;
  const now  = new Date();
  const yyyy = String(now.getFullYear());
  const yy   = yyyy.slice(2);
  const nnn  = String(seqNum).padStart(cfg.sequenceDigits || 3, '0');
  const sep  = cfg.separator || '-';
  return (cfg.pattern || '{PREFIX}{SEP}{NNN}')
    .replace(/{PREFIX}/g, cfg.prefix || 'TD')
    .replace(/{SEP}/g,    sep)
    .replace(/{YYYY}/g,   yyyy)
    .replace(/{YY}/g,     yy)
    .replace(/{NNN}/g,    nnn);
}
const today = () => new Date().toISOString().split('T')[0];

function addWorkingDaysClient(dateStr, days) {
  const d = new Date(dateStr);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) added++;
  }
  return d.toISOString().split('T')[0];
}

// Dependency types per spec
const DEP_TYPES = [
  { value:'FS', label:'Finish-to-Start (FS)' },
  { value:'SS', label:'Start-to-Start (SS)' },
  { value:'FF', label:'Finish-to-Finish (FF)' },
  { value:'SF', label:'Start-to-Finish (SF)' },
];

function flattenTasks(list, depth=0){
  const out=[];
  (list||[]).forEach(t=>{ out.push({...t,depth}); flattenTasks(t.subtasks||[],depth+1).forEach(x=>out.push(x)); });
  return out;
}

function TaskForm({ initial, parentName, autoName='', onSave, onCancel, saving, users=[], insertAboveLabel=null, allTasks=[], parentStartDate=null }){
  const [f,setF]=useState(()=>({...EMPTY_TASK,...(initial||{}),name:initial?initial.name:autoName,predecessors:initial?.predecessors||[]}));
  const [useAutoName,setUseAutoName]=useState(!initial && !!autoName);

  // Lock Task Name and Type when task is In Work or beyond (spec: cannot change once work has started)
  const LOCKED_STATES = ['In Work','In Approval','Completed'];
  const isNameTypeLocked = !!initial && LOCKED_STATES.includes(initial.state);
  const [suggestions,setSuggestions]=useState([]);
  const [showSug,setShowSug]=useState(false);
  const set = k => v => setF(p=>({...p,[k]:v.target?v.target.type==='checkbox'?v.target.checked:v.target.value:v}));

  // minDate for subtask: parent's start date if present, else today
  const minDate = parentStartDate || today();

  const setDate = k => e => {
    let val = e.target.value;
    if(val && val < minDate) val = minDate;
    if(val && isWeekend(val)) val = nextWorkingDay(val);
    setF(p=>({...p,[k]:val}));
  };

  const setStartWithAutoEnd = e => {
    let val = e.target.value;
    if(val && val < minDate) val = minDate;
    if(val && isWeekend(val)) val = nextWorkingDay(val);
    setF(p => {
      const dur = parseInt(p.duration);
      const autoEnd = (val && dur > 0 && !['Gate','Milestone'].includes(p.type))
        ? addWorkingDaysClient(val, dur - 1) : p.endDate;
      return {...p, startDate: val, endDate: autoEnd};
    });
  };

  const setDurationWithAutoEnd = e => {
    const dur = parseInt(e.target.value) || 0;
    setF(p => {
      const autoEnd = (p.startDate && dur > 0 && !['Gate','Milestone'].includes(p.type))
        ? addWorkingDaysClient(p.startDate, dur - 1) : p.endDate;
      return {...p, duration: e.target.value, endDate: autoEnd};
    });
  };

  const setConstraintWithAutoFill = e => {
    const cType = e.target.value;
    setF(p => {
      let {startDate, endDate} = p;
      const dur = parseInt(p.duration) || 1;
      if(p.constraintDate && !['Gate','Milestone'].includes(p.type)) {
        if(['MFO','FNLT','FNET'].includes(cType)) {
          endDate   = nextWorkingDay(p.constraintDate);
          startDate = addWorkingDaysClient(endDate, -(dur - 1));
        } else if(['MSO','SNET','SNLT'].includes(cType)) {
          startDate = nextWorkingDay(p.constraintDate);
          endDate   = addWorkingDaysClient(startDate, dur - 1);
        }
      }
      return {...p, constraintType: cType, startDate, endDate};
    });
  };

  const handleAutoNameToggle = e => {
    const checked = e.target.checked;
    setUseAutoName(checked);
    if(checked) setF(p=>({...p, name: autoName}));
    else setF(p=>({...p, name: ''}));
  };

  const isGateOrMilestone = ['Gate','Milestone'].includes(f.type);
  useEffect(()=>{
    if(['Gate','Milestone'].includes(f.type)){
      setF(p=>({...p,duration:'0',endDate:p.startDate||p.endDate}));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[f.type]);
  const needsConstraintDate = CONSTRAINT_NEEDS_DATE.includes(f.constraintType);

  // Dependency helpers — exclude self and own subtasks from picker
  const selfId = initial?.id;
  const availablePreds = flattenTasks(allTasks).filter(t => t.id !== selfId);

  const addPredecessor = () => {
    setF(p=>({...p, predecessors:[...(p.predecessors||[]),{taskId:'',depType:'FS',lag:0}]}));
  };
  const removePredecessor = idx => {
    setF(p=>({...p, predecessors:(p.predecessors||[]).filter((_,i)=>i!==idx)}));
  };
  const updatePredecessor = (idx, key, val) => {
    setF(p=>{
      const preds=[...(p.predecessors||[])];
      preds[idx]={...preds[idx],[key]:val};
      // When a predecessor task is selected and we have its end date, auto-set start date for FS
      if(key==='taskId' && preds[idx].depType==='FS'){
        const predTask=availablePreds.find(t=>String(t.id)===String(val));
        if(predTask?.endDate){
          const nextDay=addWorkingDaysClient(predTask.endDate,1);
          setF(pp=>({...pp,startDate:nextDay,endDate:pp.duration?addWorkingDaysClient(nextDay,parseInt(pp.duration)-1):pp.endDate,predecessors:preds}));
          return pp=>pp;
        }
      }
      return {...p, predecessors:preds};
    });
  };

  const sectionStyle = {background:'#fff',border:'1px solid #e2e8f0',borderRadius:6,padding:'10px 12px',marginBottom:10};
  const sectionTitle = {fontSize:11,fontWeight:700,color:'#475569',marginBottom:8,textTransform:'uppercase',letterSpacing:'0.04em'};

  return(
    <div style={{background:'#fff',border:'1px solid #e2e8f0',borderRadius:8,padding:'14px 16px',marginBottom:12,boxShadow:'0 1px 4px rgba(0,0,0,0.06)'}}>
      {/* Header label */}
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:12}}>
        {insertAboveLabel&&(
          <span style={{background:'#f1f5f9',borderRadius:4,padding:'2px 10px',fontSize:11,color:'#475569',fontWeight:600}}>
            ↑ Above: "{insertAboveLabel}"
          </span>
        )}
        <span style={{fontSize:13,fontWeight:700,color:initial?'#c2410c':'var(--primary)'}}>
          {initial?`Editing: "${initial.name}"`:insertAboveLabel?'New Task (Insert Above)':parentName?`Add Subtask under "${parentName}"` : 'New Task'}
        </span>
        {parentStartDate&&(
          <span style={{fontSize:11,color:'#2563eb',background:'#dbeafe',borderRadius:4,padding:'2px 9px',marginLeft:4}}>
            📅 Subtask start date must be on or after {fmtDate(parentStartDate)}
          </span>
        )}
      </div>

      {/* Completed task info banner */}
      {initial?.state==='Completed'&&(
        <div style={{background:'#f0fdf4',border:'1px solid #bbf7d0',borderRadius:6,padding:'8px 12px',marginBottom:10,fontSize:12,color:'#166534',display:'flex',alignItems:'center',gap:8}}>
          <span style={{fontSize:15}}>ℹ️</span>
          <span>This task is <strong>Completed</strong> — you can still edit Title, Assignee, Dates, Description and other fields.</span>
        </div>
      )}

      {/* Row 1: Name | Type | Assignee */}
      <div style={{display:'grid',gridTemplateColumns:'2fr 1fr 1.5fr',gap:10,marginBottom:10,alignItems:'end'}}>
        <div>
          <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Task Name <span style={{color:'#dc2626'}}>*</span></label>
          <div style={{display:'flex',alignItems:'center',gap:6}}>
            <input className="form-input" style={{flex:1,padding:'6px 9px',fontSize:12,...(isNameTypeLocked?{background:'#f1f5f9',color:'#64748b',cursor:'not-allowed',border:'1px solid #e2e8f0'}:{})}} maxLength={127} value={f.name}
              onChange={e=>{if(isNameTypeLocked)return;setUseAutoName(false);set('name')(e);}}
              readOnly={isNameTypeLocked}
              title={isNameTypeLocked?`Task Name is locked — cannot be changed once task is "${initial.state}"`:''}
              placeholder="Enter task name"/>
            {!initial&&(
              <label style={{display:'flex',alignItems:'center',gap:5,cursor:'pointer',fontSize:11,fontWeight:600,color:'#475569',whiteSpace:'nowrap',background:useAutoName?'#f1f5f9':'#f8fafc',border:'1px solid #e2e8f0',borderRadius:5,padding:'5px 9px',userSelect:'none'}}>
                <input type="checkbox" checked={useAutoName} onChange={handleAutoNameToggle}
                  style={{accentColor:'#2563eb',width:13,height:13,cursor:'pointer',margin:0}}/>
                ↺ Auto
              </label>
            )}
          </div>

        </div>
        <div>
          <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Type <span style={{color:'#dc2626'}}>*</span></label>
          <select className="form-input" style={{padding:'6px 9px',fontSize:12,width:'100%',...(isNameTypeLocked?{background:'#f1f5f9',color:'#64748b',cursor:'not-allowed',border:'1px solid #e2e8f0'}:{})}} value={f.type} onChange={isNameTypeLocked?undefined:set('type')}
            disabled={isNameTypeLocked}
            title={isNameTypeLocked?`Task Type is locked — cannot be changed once task is "${initial.state}"`:''}
            aria-label="Task Type">
            {['Task','Phase','Gate','Milestone'].map(o=><option key={o} title={TASK_TYPE_INFO[o]}>{o}</option>)}
          </select>
        </div>
        <div style={{position:'relative'}}>
          <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Assignee <span style={{color:'#dc2626'}}>*</span></label>
          <input className="form-input" style={{padding:'6px 9px',fontSize:12,width:'100%'}} value={f.assignee} placeholder="Type to search..."
            onChange={e=>{
              set('assignee')(e);
              const v=e.target.value.trim();
              const assignableUsers = users.filter(u => {
                const role = (u.role||'').toLowerCase();
                if(role === 'viewer') return false;
                if(Array.isArray(u.permissions) && !u.permissions.includes('all') && !u.permissions.includes('projects')) return false;
                if(typeof u.permissions === 'string'){
                  try{ const p=JSON.parse(u.permissions); if(Array.isArray(p)&&!p.includes('all')&&!p.includes('projects'))return false; }catch(e){}
                }
                return true;
              });
              setSuggestions(v?assignableUsers.filter(u=>(u.name||u.email||'').toLowerCase().includes(v.toLowerCase())):[]);
              setShowSug(true);
            }}
            onBlur={()=>setTimeout(()=>setShowSug(false),150)}
          />
          {showSug&&suggestions.length>0&&(
            <div style={{position:'absolute',top:'100%',left:0,right:0,background:'#fff',border:'1px solid var(--border)',borderRadius:4,boxShadow:'0 4px 12px rgba(0,0,0,0.12)',zIndex:999,maxHeight:130,overflowY:'auto'}}>
              {suggestions.map(u=>(
                <div key={u.id} onMouseDown={()=>{setF(p=>({...p,assignee:u.name||u.email}));setShowSug(false);}}
                  style={{padding:'5px 10px',cursor:'pointer',fontSize:12}}
                  onMouseEnter={e=>e.currentTarget.style.background='#f8fafc'}
                  onMouseLeave={e=>e.currentTarget.style.background='#fff'}>
                  {u.name}{u.email&&<span style={{color:'var(--text-muted)',fontSize:10}}> ({u.email})</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Title field */}
      <div style={{marginBottom:10}}>
        <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Title <span style={{color:'#dc2626'}}>*</span></label>
        <input className="form-input" style={{width:'100%',padding:'6px 9px',fontSize:12}} maxLength={255} value={f.title||''}
          onChange={set('title')} placeholder="Enter a short descriptive title for this task"/>
      </div>

      {/* Row 2: Duration | Start | End */}
      <div style={{display:'grid',gridTemplateColumns:'1fr 1.3fr 1.3fr',gap:10,marginBottom:10,alignItems:'end'}}>
        <div>
          <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Duration (d)</label>
          <input className="form-input" type="number" min={1} max={9999}
            value={f.duration} onChange={setDurationWithAutoEnd}
            disabled={isGateOrMilestone}
            style={{padding:'6px 9px',fontSize:12,width:'100%',...(isGateOrMilestone?{background:'#f8fafc',color:'#94a3b8',cursor:'not-allowed'}:{})}}
            placeholder={isGateOrMilestone?'N/A':'e.g. 5'}/>
        </div>
        <div>
          <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>
            Start Date {!isGateOrMilestone && <span style={{color:'#ef4444'}}>*</span>}
          </label>
          <input className="form-input" style={{padding:'6px 9px',fontSize:12,width:'100%',...(isGateOrMilestone?{background:'#f8fafc',color:'#94a3b8',cursor:'not-allowed'}:{})}} type="date" value={f.startDate||''} min={minDate}
            disabled={isGateOrMilestone}
            onChange={setStartWithAutoEnd}/>
        </div>
        <div>
          <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>
            End Date {!isGateOrMilestone && <span style={{color:'#ef4444'}}>*</span>}
          </label>
          <input className="form-input" style={{padding:'6px 9px',fontSize:12,width:'100%',...(isGateOrMilestone?{background:'#f8fafc',color:'#94a3b8',cursor:'not-allowed'}:{})}} type="date" value={f.endDate||''} min={minDate}
            disabled={isGateOrMilestone}
            onChange={setDate('endDate')}/>
        </div>
      </div>

      {/* Row 3: Dependencies */}
      <div style={sectionStyle}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
          <span style={sectionTitle}>Dependencies (Predecessors)</span>
          <button type="button" onClick={addPredecessor}
            style={{fontSize:11,padding:'3px 10px',background:'#f1f5f9',border:'1px solid #e2e8f0',borderRadius:4,cursor:'pointer',color:'#475569',fontWeight:600}}>
            + Add Predecessor
          </button>
        </div>
        {(!f.predecessors||f.predecessors.length===0)?(
          <div style={{fontSize:12,color:'#94a3b8',fontStyle:'italic'}}>No predecessors — task runs independently.</div>
        ):(
          <div style={{display:'flex',flexDirection:'column',gap:6}}>
            {(f.predecessors||[]).map((pred,idx)=>(
              <div key={idx} style={{display:'grid',gridTemplateColumns:'2fr 1.4fr 0.7fr auto',gap:8,alignItems:'center'}}>
                <div>
                  {idx===0&&<label style={{fontSize:10,fontWeight:600,color:'#94a3b8',display:'block',marginBottom:2,textTransform:'uppercase'}}>Predecessor Task</label>}
                  <select className="form-input" style={{padding:'5px 8px',fontSize:12,width:'100%'}}
                    value={pred.taskId||''} onChange={e=>updatePredecessor(idx,'taskId',e.target.value)}>
                    <option value="">— Select task —</option>
                    {availablePreds.map(t=>(
                      <option key={t.id} value={t.id}>
                        {'  '.repeat(t.depth)}{t.name} {t.endDate?`(ends ${fmtDate(t.endDate)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  {idx===0&&<label style={{fontSize:10,fontWeight:600,color:'#94a3b8',display:'block',marginBottom:2,textTransform:'uppercase'}}>Dependency Type</label>}
                  <select className="form-input" style={{padding:'5px 8px',fontSize:12,width:'100%'}}
                    value={pred.depType||'FS'} onChange={e=>updatePredecessor(idx,'depType',e.target.value)}>
                    {DEP_TYPES.map(d=><option key={d.value} value={d.value}>{d.label}</option>)}
                  </select>
                </div>
                <div>
                  {idx===0&&<label style={{fontSize:10,fontWeight:600,color:'#94a3b8',display:'block',marginBottom:2,textTransform:'uppercase'}}>Lag (d)</label>}
                  <input className="form-input" type="number" min={-999} max={999}
                    style={{padding:'5px 8px',fontSize:12,width:'100%'}}
                    value={pred.lag||0} onChange={e=>updatePredecessor(idx,'lag',parseInt(e.target.value)||0)}
                    title="Lag: positive = delay after predecessor, negative = overlap"/>
                </div>
                <div style={{paddingTop:idx===0?16:0}}>
                  <button type="button" onClick={()=>removePredecessor(idx)}
                    style={{background:'none',border:'1px solid #fee2e2',borderRadius:3,padding:'4px 7px',cursor:'pointer',color:'#ef4444',fontSize:12}}>✕</button>
                </div>
              </div>
            ))}
            <div style={{fontSize:10,color:'#94a3b8',marginTop:2}}>
              Lag: positive = delay after predecessor · negative = overlap
            </div>
          </div>
        )}
      </div>

      {/* Row 4: Scheduling Constraint */}
      <div style={sectionStyle}>
        <div style={sectionTitle}>Scheduling Constraint</div>
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:10,alignItems:'end'}}>
          <div>
            <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Constraint Type</label>
            <select className="form-input" style={{padding:'6px 9px',fontSize:12,width:'100%'}} value={f.constraintType} onChange={setConstraintWithAutoFill}>
              {CONSTRAINT_TYPES.map(c=>(
                <option key={c} value={c}>{CONSTRAINT_LABELS[c]||c}</option>
              ))}
            </select>
          </div>
          <div>
            {needsConstraintDate?(
              <>
                <label style={{fontSize:11,fontWeight:600,display:'block',marginBottom:3,color:'var(--text)'}}>Constraint Date <span style={{color:'#dc2626'}}>*</span></label>
                <input className="form-input" style={{padding:'6px 9px',fontSize:12,width:'100%'}} type="date" value={f.constraintDate||''} min={minDate}
                  onChange={set('constraintDate')}/>
              </>
            ):(
              <div style={{paddingTop:18,fontSize:12,color:'#94a3b8',fontStyle:'italic'}}>No constraint date required</div>
            )}
          </div>
        </div>
      </div>

      {/* Row 5: Action buttons */}
      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',paddingTop:10,borderTop:'1px solid #e2e8f0',marginTop:2}}>
        <div style={{display:'flex',gap:8}}>
          <button className="btn btn-secondary" style={{padding:'6px 20px',fontSize:13}} onClick={onCancel} disabled={saving}>Cancel</button>
          <button className="btn btn-primary" style={{padding:'6px 20px',fontSize:13,opacity:saving?0.7:1}} onClick={()=>onSave(f)} disabled={saving}>
            {saving?(initial?'Saving…':'Adding…'):(initial?'Save Changes':'Add Task')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Task Detail Modal ─────────────────────────────────────────
function TaskDetailModal({ task: initialTask, project, allTasks=[], onClose, onAdvance, onDemote, onEdit, onDelete }){
  const [tab,setTab]=useState('details');
  const [task,setTask]=useState(initialTask);
  const [transitioning,setTransitioning]=useState(false);
  const [subLifecycleTask,setSubLifecycleTask]=useState(null); // subtask whose lifecycle is shown
  const {addToast}=useToast();
  const hasCh=(task.subtasks||[]).length>0;

  // Keep task in sync if parent refreshes
  useEffect(()=>{ setTask(initialTask); },[initialTask]);

  const handleAdvance=async()=>{
    const stateIdx=TASK_STATES.indexOf(task.state||'Draft');
    const next=stateIdx<TASK_STATES.length-1?TASK_STATES[stateIdx+1]:null;
    if(!next)return;
    // Rule: Cannot promote to In Approval unless all subtasks are at least In Approval
    if(next==='In Approval'&&(task.subtasks||[]).length>0){
      const allOk=(task.subtasks||[]).every(s=>TASK_STATES.indexOf(s.state||'Draft')>=TASK_STATES.indexOf('In Approval'));
      if(!allOk){ addToast('Cannot advance: all subtasks must be at least In Approval first','error'); return; }
    }
    // Rule: Cannot promote to Completed unless all subtasks are Completed
    if(next==='Completed'&&(task.subtasks||[]).length>0){
      const allDone=(task.subtasks||[]).every(s=>s.state==='Completed');
      if(!allDone){ addToast('Cannot complete: all subtasks must be Completed first','error'); return; }
    }
    // Rule: Dependency enforcement — check predecessors before advancing
    {
      const goingToWork   =['In Work','In Approval','Completed'].includes(next);
      const goingToFinish =['In Approval','Completed'].includes(next);
      // Flatten allTasks tree to find predecessor task states
      const flatAll=[];
      const walkAll=list=>list.forEach(t=>{flatAll.push(t);walkAll(t.subtasks||[]);});
      walkAll(allTasks);
      for(const pred of (task.predecessors||[])){
        if(!pred.taskId) continue;
        const dtype=pred.depType||'FS';
        const predTask=flatAll.find(t=>t.id===pred.taskId);
        if(!predTask) continue;
        const predState=predTask.state||'Draft';
        const predName=predTask.name;
        if(dtype==='FS'&&goingToWork&&predState!=='Completed'){
          addToast(`Dependency violation (Finish-to-Start): "${predName}" must be Completed before this task can advance to "${next}". Currently: "${predState}".`,'error');
          return;
        }
        if(dtype==='SS'&&goingToWork&&!['In Work','In Approval','Completed'].includes(predState)){
          addToast(`Dependency violation (Start-to-Start): "${predName}" must be In Work or beyond before this task can advance to "${next}". Currently: "${predState}".`,'error');
          return;
        }
        if(dtype==='FF'&&goingToFinish&&predState!=='Completed'){
          addToast(`Dependency violation (Finish-to-Finish): "${predName}" must be Completed before this task can advance to "${next}". Currently: "${predState}".`,'error');
          return;
        }
        if(dtype==='SF'&&goingToFinish&&!['In Work','In Approval','Completed'].includes(predState)){
          addToast(`Dependency violation (Start-to-Finish): "${predName}" must be In Work or beyond before this task can advance to "${next}". Currently: "${predState}".`,'error');
          return;
        }
      }
    }
    setTransitioning(true);
    try{
      await onAdvance(task, next);
      setTask(t=>({...t, state:next, progress:next==='Completed'?100:t.progress}));
    }catch(e){ addToast(e?.response?.data?.error||'Transition failed','error'); }
    setTransitioning(false);
  };

  const handleDemote=async()=>{
    // Rule: Completed Gate cannot be demoted
    if(task.type==='Gate'&&task.state==='Completed'){ addToast('Completed Gates cannot be demoted','error'); return; }
    // Rule: Completed tasks cannot be demoted
    if(task.state==='Completed'){ addToast('Cannot demote a Completed task. Completed tasks are locked.','error'); return; }
    // Rule: Cannot demote from In Work if any subtask is In Work or beyond
    if(task.state==='In Work'&&(task.subtasks||[]).some(s=>TASK_STATES.indexOf(s.state||'Draft')>=TASK_STATES.indexOf('In Work'))){
      addToast('Cannot demote: a subtask is In Work or beyond','error'); return;
    }
    // Rule: Cannot demote from In Approval if any subtask is In Approval or beyond
    if(task.state==='In Approval'&&(task.subtasks||[]).some(s=>TASK_STATES.indexOf(s.state||'Draft')>=TASK_STATES.indexOf('In Approval'))){
      addToast('Cannot demote: a subtask is In Approval or beyond — demote subtasks first','error'); return;
    }
    const curIdx=TASK_STATES.indexOf(task.state||'Draft');
    const prev=curIdx>0?TASK_STATES[curIdx-1]:null;
    if(!prev)return;
    // Warn if this task has successors that will be cascade-demoted
    {
      const flatAll=[];
      const walkAll=list=>list.forEach(t=>{flatAll.push(t);walkAll(t.subtasks||[]);});
      walkAll(allTasks);
      const stateRank=s=>['Draft','To Do','In Work','In Approval','Completed'].indexOf(s||'Draft');
      const affectedSuccessors=flatAll.filter(t=>{
        const deps=(t.predecessors||[]).filter(p=>p.taskId===task.id);
        return deps.some(dep=>{
          const dtype=dep.depType||'FS';
          if(dtype==='FS'&&prev!=='Completed'&&stateRank(t.state)>=stateRank('In Work')) return true;
          if(dtype==='SS'&&!['In Work','In Approval','Completed'].includes(prev)&&stateRank(t.state)>=stateRank('In Work')) return true;
          if(dtype==='FF'&&prev!=='Completed'&&['In Approval','Completed'].includes(t.state)) return true;
          if(dtype==='SF'&&!['In Work','In Approval','Completed'].includes(prev)&&['In Approval','Completed'].includes(t.state)) return true;
          return false;
        });
      });
      if(affectedSuccessors.length>0){
        const names=affectedSuccessors.map(t=>t.name).join(', ');
        addToast(`Note: The following dependent task(s) will also be demoted due to dependency rules: ${names}`,'warning');
      }
    }
    setTransitioning(true);
    try{
      await onDemote(task);
      setTask(t=>({...t, state:prev, progress:0}));
    }catch(e){ addToast(e?.response?.data?.error||'Demote failed','error'); }
    setTransitioning(false);
  };

  const handleSubAdvance=async(sub,next)=>{
    try{
      await onAdvance(sub,next);
      setTask(t=>({...t, subtasks:(t.subtasks||[]).map(s=>s.id===sub.id?{...s,state:next,progress:next==='Completed'?100:s.progress}:s)}));
      setSubLifecycleTask(s=>s&&s.id===sub.id?{...s,state:next,progress:next==='Completed'?100:s.progress}:s);
    }catch(e){ addToast(e?.response?.data?.error||'Transition failed','error'); }
  };

  const handleSubDemote=async(sub)=>{
    // Rule: Cannot demote from In Work to To Do when subtask is In Work
    // Rule: Demoting a Completed task returns it to In Approval
    const curIdx=TASK_STATES.indexOf(sub.state||'Draft');
    const prev=sub.state==='Completed'?'In Approval':(curIdx>0?TASK_STATES[curIdx-1]:null);
    if(!prev)return;
    try{
      await onDemote(sub);
      setTask(t=>({...t, subtasks:(t.subtasks||[]).map(s=>s.id===sub.id?{...s,state:prev}:s)}));
      setSubLifecycleTask(s=>s&&s.id===sub.id?{...s,state:prev}:s);
      // Rule: When subtask demoted and parent is at higher state, parent also demoted
      const parentIdx=TASK_STATES.indexOf(task.state||'Draft');
      const prevIdx=TASK_STATES.indexOf(prev);
      if(parentIdx>prevIdx&&!(task.type==='Gate'&&task.state==='Completed')){
        setTask(t=>({...t,state:prev}));
        addToast('Parent task also demoted to '+prev);
      }
    }catch(e){ addToast('Demote failed','error'); }
  };

  const detailRows=[
    {label:'Task ID / Name',value:task.name},
    task.title&&{label:'Title',value:task.title},
    {label:'Type',value:task.type||'Task'},
    {label:'State',value:<span style={{padding:'2px 10px',borderRadius:12,fontSize:12,fontWeight:700,background:(TASK_STATE_COLOR[task.state]||'#94a3b8')+'22',color:TASK_STATE_COLOR[task.state]||'#64748b'}}>{task.state||'Draft'}</span>},
    {label:'Assignee',value:task.assignee||'—'},
    {label:'Progress',value:`${task.progress||0}%`},
    {label:'Start Date',value:fmtDate(task.startDate)||'—'},
    {label:'End Date',value:fmtDate(task.endDate)||'—'},
    {label:'Duration',value:(task.type==='Gate'||task.type==='Milestone')?'0d (zero-duration)':task.duration?`${task.duration}d`:'—'},
    {label:'Constraint',value:`${task.constraintType||'ASAP'}${task.constraintDate?` (${fmtDate(task.constraintDate)})`  :''}`},
    task.needsApproval&&{label:'Approval',value:'Required'},
    task.isOptional&&{label:'Optional',value:'Yes'},
    task.description&&{label:'Description',value:task.description},
  ].filter(Boolean);

  // Compute lifecycle state info
  const curIdx=TASK_STATES.indexOf(task.state||'Draft');
  const nextState=curIdx<TASK_STATES.length-1?TASK_STATES[curIdx+1]:null;
  const prevState=curIdx>0?TASK_STATES[curIdx-1]:null;
  const isTerminal=task.state==='Completed'||(task.type==='Gate'&&task.state==='Completed');

  return(
    <>
    <Modal title={`Task: ${task.name}${task.title?' — '+task.title:''}`} onClose={onClose} maxWidth={720}>
      {/* Tabs */}
      <div style={{display:'flex',gap:2,borderBottom:'1px solid var(--border)',marginBottom:10,marginTop:-4}}>
        {[
          {id:'details',label:'📋 Details'},
          {id:'lifecycle',label:'🔄 Lifecycle'},
          {id:'subtasks',label:`⊕ Subtasks (${(task.subtasks||[]).length})`},
          {id:'predecessors',label:'🔗 Dependencies'},
        ].map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)}
            style={{padding:'7px 14px',background:'none',border:'none',cursor:'pointer',fontSize:12,fontWeight:tab===t.id?700:400,
              color:tab===t.id?'var(--primary)':'var(--text-muted)',
              borderBottom:`2px solid ${tab===t.id?'var(--primary)':'transparent'}`,marginBottom:-1}}>
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Details tab ── */}
      {tab==='details'&&(
        <div>
          <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:2,border:'1px solid var(--border)',borderRadius:6,overflow:'hidden',marginBottom:12}}>
            {detailRows.map((r,i)=>(
              <div key={i} style={{display:'flex',gap:12,padding:'9px 14px',background:i%2===0?'#fff':'#f8fafc',borderBottom:'1px solid #f1f5f9',gridColumn:typeof r.value==='string'&&r.value.length>60?'span 2':'auto',alignItems:'flex-start'}}>
                <span style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',minWidth:100,textTransform:'uppercase',letterSpacing:'0.03em'}}>{r.label}</span>
                <span style={{fontSize:13,color:'var(--text)',flex:1}}>{r.value}</span>
              </div>
            ))}
          </div>
          <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
            <button onClick={()=>{ onEdit(task); onClose(); }} style={{background:'#2563eb',color:'#fff',border:'none',borderRadius:5,padding:'6px 16px',fontSize:12,fontWeight:600,cursor:'pointer'}}>✏ Edit Task</button>
            <button onClick={()=>{ onDelete(task); onClose(); }} style={{background:'#fff',color:'#ef4444',border:'1px solid #fecaca',borderRadius:5,padding:'6px 14px',fontSize:12,cursor:'pointer'}}>🗑 Delete</button>
          </div>
        </div>
      )}

      {/* ── Lifecycle tab ── */}
      {tab==='lifecycle'&&(
        <div>
          {/* State progress bar */}
          <div style={{fontSize:12,fontWeight:700,color:'var(--text-muted)',textTransform:'uppercase',marginBottom:8}}>Task Lifecycle State</div>
          <div style={{display:'flex',borderRadius:6,overflow:'hidden',border:'1px solid var(--border)',marginBottom:14}}>
            {TASK_STATES.map((s,i)=>{
              const done=i<curIdx, active=i===curIdx;
              return(
                <div key={s} style={{flex:1,padding:'9px 4px',textAlign:'center',fontSize:11,fontWeight:active?700:400,
                  background:done?'#d1fae5':active?(TASK_STATE_COLOR[s]||'#2563eb')+'22':'#f8fafc',
                  color:done?'#059669':active?TASK_STATE_COLOR[s]||'#2563eb':'var(--text-muted)',
                  borderRight:i<TASK_STATES.length-1?'1px solid var(--border)':'none',transition:'all .2s'}}>
                  <span style={{display:'block',fontSize:14,marginBottom:2}}>{done?'✓':active?'●':'○'}</span>
                  {s}
                </div>
              );
            })}
          </div>

          {/* Transition buttons */}
          {(
            <div style={{display:'flex',gap:10,marginBottom:14,alignItems:'center'}}>
              {task.state!=='Draft'&&task.state!=='Completed'&&task.state!=='In Approval'&&!(task.type==='Gate'&&task.state==='Completed')&&(
                <button onClick={handleDemote} disabled={transitioning}
                  style={{background:'#fff',color:'#64748b',border:'1px solid var(--border)',borderRadius:6,padding:'8px 18px',fontSize:13,cursor:'pointer',fontWeight:500,opacity:transitioning?0.6:1}}>
                  {transitioning?'…':`◀ Demote to ${prevState}`}
                </button>
              )}
              {nextState&&task.state!=='Completed'&&(
                <button onClick={handleAdvance} disabled={transitioning}
                  style={{background:TASK_STATE_COLOR[nextState]||'#2563eb',color:'#fff',border:'none',borderRadius:6,padding:'8px 20px',fontSize:13,fontWeight:700,cursor:'pointer',opacity:transitioning?0.6:1}}>
                  {transitioning?'Saving…':`▶ Advance to ${nextState}`}
                </button>
              )}
              {(task.state==='Completed'||task.state==='In Approval')&&task.type!=='Gate'&&(
                <span style={{fontSize:12,color:'#059669',fontWeight:600}}>🔒 {task.state} — task is locked and cannot be demoted.</span>
              )}
              {task.type==='Gate'&&task.state==='Completed'&&(
                <span style={{fontSize:12,color:'#059669',fontWeight:600}}>🔒 Completed Gate — terminal state, cannot be demoted.</span>
              )}
            </div>
          )}


        </div>
      )}

      {/* ── Subtasks tab ── */}
      {tab==='subtasks'&&(
        <div>
          {!(task.subtasks||[]).length
            ?<div style={{textAlign:'center',padding:30,color:'var(--text-muted)',fontSize:13}}>No subtasks for this task.</div>
            :<div style={{border:'1px solid var(--border)',borderRadius:6,overflow:'hidden'}}>
              <table style={{width:'100%',borderCollapse:'collapse'}}>
                <thead><tr style={{background:'var(--primary)'}}>
                  {['Name','Type','State','Assignee','Start','End','Dur.'].map(h=>(
                    <th key={h} style={{textAlign:'left',padding:'8px 12px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase'}}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {(task.subtasks||[]).map((s,i)=>(
                    <tr key={s.id} style={{borderBottom:'1px solid var(--border-light)',background:i%2===0?'#fff':'#f8fafc'}}>
                      <td style={{padding:'8px 12px',fontSize:13,fontWeight:500,color:'#2563eb',cursor:'pointer',textDecoration:'underline',textDecorationStyle:'dotted'}}
                        onClick={()=>setSubLifecycleTask(s)}>{s.name}</td>
                      <td style={{padding:'8px 12px',fontSize:12,color:'var(--text-muted)'}}>{s.type}</td>
                      <td style={{padding:'8px 12px'}}><span style={{padding:'2px 8px',borderRadius:10,fontSize:11,fontWeight:600,background:(TASK_STATE_COLOR[s.state]||'#94a3b8')+'22',color:TASK_STATE_COLOR[s.state]||'#64748b'}}>{s.state}</span></td>
                      <td style={{padding:'8px 12px',fontSize:12}}>{s.assignee||'—'}</td>
                      <td style={{padding:'8px 12px',fontSize:12}}>{fmtDate(s.startDate)||'—'}</td>
                      <td style={{padding:'8px 12px',fontSize:12}}>{fmtDate(s.endDate)||'—'}</td>
                      <td style={{padding:'8px 12px',fontSize:12}}>{s.duration?`${s.duration}d`:'—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        </div>
      )}

      {/* ── Dependencies tab ── */}
      {tab==='predecessors'&&(
        <div>
          {!(task.predecessors||[]).filter(p=>p.taskId).length
            ?<div style={{textAlign:'center',padding:30,color:'var(--text-muted)',fontSize:13}}>No dependencies defined.</div>
            :<div style={{border:'1px solid var(--border)',borderRadius:6,overflow:'hidden'}}>
              <table style={{width:'100%',borderCollapse:'collapse'}}>
                <thead><tr style={{background:'var(--primary)'}}>
                  {['Predecessor Task ID','Dep. Type','Lag'].map(h=>(
                    <th key={h} style={{textAlign:'left',padding:'8px 12px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase'}}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {(task.predecessors||[]).filter(p=>p.taskId).map((p,i)=>(
                    <tr key={i} style={{borderBottom:'1px solid var(--border-light)',background:i%2===0?'#fff':'#f8fafc'}}>
                      <td style={{padding:'8px 12px',fontSize:13}}>#{p.taskId}</td>
                      <td style={{padding:'8px 12px'}}><span style={{fontSize:11,background:'#f1f5f9',border:'1px solid #e2e8f0',borderRadius:3,padding:'2px 8px',fontWeight:600,color:'#475569'}}>{p.depType||'FS'}</span></td>
                      <td style={{padding:'8px 12px',fontSize:12,color:p.lag>0?'#f59e0b':p.lag<0?'#10b981':'var(--text-muted)'}}>{p.lag>0?`+${p.lag}d`:p.lag<0?`${p.lag}d`:'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          }
        </div>
      )}
    </Modal>

    {/* Subtask lifecycle modal */}
    {subLifecycleTask&&(
      <SubtaskLifecycleModal
        subtask={subLifecycleTask}
        onClose={()=>setSubLifecycleTask(null)}
        onAdvance={handleSubAdvance}
        onDemote={handleSubDemote}
      />
    )}
    </>
  );
}

// ── Subtask Lifecycle Modal ────────────────────────────────────
function SubtaskLifecycleModal({ subtask: initialSub, onClose, onAdvance, onDemote }){
  const [sub,setSub]=useState(initialSub);
  const [transitioning,setTransitioning]=useState(false);
  const {addToast}=useToast();
  const hasCh=(sub.subtasks||[]).length>0;

  const curIdx=TASK_STATES.indexOf(sub.state||'Draft');
  const nextState=curIdx<TASK_STATES.length-1?TASK_STATES[curIdx+1]:null;
  const prevState=curIdx>0?TASK_STATES[curIdx-1]:null;
  const isTerminalGate=sub.type==='Gate'&&sub.state==='Completed';

  const handleAdvance=async()=>{
    if(!nextState)return;
    setTransitioning(true);
    try{
      await onAdvance(sub, nextState);
      setSub(s=>({...s,state:nextState,progress:nextState==='Completed'?100:s.progress}));
    }catch(e){ addToast('Advance failed','error'); }
    setTransitioning(false);
  };

  const handleDemote=async()=>{
    // Rule: Cannot demote Completed tasks
    if(sub.state==='Completed'){ addToast('Cannot demote a Completed task. Completed tasks are locked.','error'); return; }
    if(!prevState)return;
    setTransitioning(true);
    try{
      await onDemote(sub);
      setSub(s=>({...s,state:prevState,progress:0}));
    }catch(e){ addToast('Demote failed','error'); }
    setTransitioning(false);
  };

  return(
    <div className="modal-overlay" onClick={onClose} style={{alignItems:'center',zIndex:1100}}>
      <div className="modal" onClick={e=>e.stopPropagation()} style={{maxWidth:560,width:'94vw',borderRadius:8}}>
        <div className="modal-header" style={{background:'var(--primary)',padding:'13px 18px',display:'flex',justifyContent:'space-between',alignItems:'center',borderRadius:'8px 8px 0 0'}}>
          <span style={{color:'#fff',fontSize:14,fontWeight:700}}>🔄 Lifecycle — {sub.name}</span>
          <button onClick={onClose} style={{color:'#fff',background:'rgba(255,255,255,0.15)',border:'none',borderRadius:4,width:28,height:28,cursor:'pointer',fontSize:15}}>✕</button>
        </div>
        <div className="modal-body" style={{padding:20}}>
          {/* State bar */}
          <div style={{fontSize:11,fontWeight:700,color:'var(--text-muted)',textTransform:'uppercase',marginBottom:8}}>Current State</div>
          <div style={{display:'flex',borderRadius:6,overflow:'hidden',border:'1px solid var(--border)',marginBottom:14}}>
            {TASK_STATES.map((s,i)=>{
              const done=i<curIdx, active=i===curIdx;
              return(
                <div key={s} style={{flex:1,padding:'8px 4px',textAlign:'center',fontSize:11,fontWeight:active?700:400,
                  background:done?'#d1fae5':active?(TASK_STATE_COLOR[s]||'#2563eb')+'22':'#f8fafc',
                  color:done?'#059669':active?TASK_STATE_COLOR[s]||'#2563eb':'var(--text-muted)',
                  borderRight:i<TASK_STATES.length-1?'1px solid var(--border)':'none'}}>
                  <span style={{display:'block',fontSize:13,marginBottom:2}}>{done?'✓':active?'●':'○'}</span>
                  {s}
                </div>
              );
            })}
          </div>

          {/* Transition buttons */}
          {hasCh?(
            <div style={{fontSize:12,color:'#94a3b8',fontStyle:'italic',padding:'10px 14px',background:'#f8fafc',borderRadius:6,border:'1px solid var(--border)',marginBottom:12}}>
              ⊕ Summary task — state is automatically calculated from child tasks.
            </div>
          ):(
            <div style={{display:'flex',gap:10,marginBottom:12,flexWrap:'wrap',alignItems:'center'}}>
              {!isTerminalGate&&sub.state!=='Draft'&&sub.state!=='Completed'&&sub.state!=='In Approval'&&(
                <button onClick={handleDemote} disabled={transitioning}
                  style={{background:'#fff',color:'#64748b',border:'1px solid var(--border)',borderRadius:6,padding:'7px 16px',fontSize:13,cursor:'pointer',fontWeight:500,opacity:transitioning?0.6:1}}>
                  {transitioning?'…':`◀ Demote to ${prevState}`}
                </button>
              )}
              {nextState&&sub.state!=='Completed'&&(
                <button onClick={handleAdvance} disabled={transitioning}
                  style={{background:TASK_STATE_COLOR[nextState]||'#2563eb',color:'#fff',border:'none',borderRadius:6,padding:'7px 18px',fontSize:13,fontWeight:700,cursor:'pointer',opacity:transitioning?0.6:1}}>
                  {transitioning?'Saving…':`▶ Advance to ${nextState}`}
                </button>
              )}
              {(sub.state==='Completed'||sub.state==='In Approval')&&!isTerminalGate&&(
                <span style={{fontSize:12,color:'#059669',fontWeight:600}}>🔒 {sub.state} — task is locked and cannot be demoted.</span>
              )}
              {isTerminalGate&&<span style={{fontSize:12,color:'#059669',fontWeight:600}}>🔒 Completed Gate — terminal state.</span>}
            </div>
          )}

          <div style={{background:'#fefce8',border:'1px solid #fde68a',borderRadius:6,padding:10,fontSize:12,color:'#92400e',lineHeight:1.6}}>
            <strong>Type:</strong> {sub.type||'Task'} &nbsp;|&nbsp; <strong>Assignee:</strong> {sub.assignee||'—'} &nbsp;|&nbsp; <strong>Progress:</strong> {sub.progress||0}%
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Task Row (recursive, FR-TSK) ────────────────────────────────
function TaskRow({ task, depth=0, onEdit, onDelete, onAddSub, onAdvance, onDemote, onInsertAbove, onOpenDetail, criticalIds=[] }){
  const [expanded,setExpanded]=useState(true);
  const hasCh=task.subtasks&&task.subtasks.length>0;
  const stateIdx=TASK_STATES.indexOf(task.state||'Draft');
  const nextState=stateIdx<TASK_STATES.length-1?TASK_STATES[stateIdx+1]:null;
  const isCritical=criticalIds.includes(task.id);
  const si=statusIcon(task);

  return(
    <>
      <tr style={{background:isCritical?'#fff1f1':'#fff',borderLeft:isCritical?'4px solid #ef4444':'4px solid transparent',borderBottom:'1px solid #e2e8f0',minHeight:40}}>
        <td style={{paddingLeft:4+depth*18,width:30,verticalAlign:'middle'}}>
          {hasCh
            ?<button onClick={()=>setExpanded(v=>!v)} style={{background:'none',border:'none',cursor:'pointer',fontSize:11,color:'var(--text-muted)',padding:'0 4px'}}>{expanded?'▼':'▶'}</button>
            :<span style={{display:'inline-block',width:20}}/>}
        </td>
        {/* FR-TSK-006: Display sequential task number */}
        <td style={{fontSize:12,color:'var(--text-muted)',textAlign:'center',minWidth:28,fontWeight:600,padding:'10px 6px'}}>{task.seqOrder||''}</td>
        <td>
          <div style={{display:'flex',alignItems:'center',gap:6}}>
            {si.icon&&<span title={si.icon==='🔴'?'Overdue':si.icon==='⚠️'?'Due soon':''}>{si.icon}</span>}

            <span style={{fontSize:13,fontWeight:depth===0?700:500,color:depth===0?'#2563eb':'#3b82f6',cursor:'pointer',textDecoration:'underline',textDecorationStyle:'dotted'}} onClick={()=>onOpenDetail&&onOpenDetail(task)}>{task.name}</span>
            {isCritical&&<span style={{fontSize:9,background:'#ef4444',color:'#fff',borderRadius:3,padding:'1px 4px',fontWeight:700}}>CRITICAL</span>}
            {task.needsApproval&&<span style={{fontSize:9,background:'#8b5cf6',color:'#fff',borderRadius:3,padding:'1px 4px'}}>APPROVAL</span>}
            {task.isOptional&&<span style={{fontSize:9,background:'#cbd5e1',color:'#475569',borderRadius:3,padding:'1px 4px'}}>OPT</span>}
          </div>
        </td>
        <td style={{fontSize:12,color:'#475569',padding:'10px 8px',maxWidth:160,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}} title={task.title||''}>{task.title||<span style={{color:'#cbd5e1'}}>—</span>}</td>
        <td style={{padding:'10px 8px'}}><span style={{fontSize:12,color:'var(--text-muted)',fontWeight:500}}>{task.type||'Task'}</span></td>
        <td>
          <div style={{display:'flex',alignItems:'center',gap:4,flexWrap:'wrap'}}>
            <span style={{display:'inline-block',padding:'2px 8px',borderRadius:12,fontSize:11,fontWeight:600,background:'#f1f5f9',color:TASK_STATE_COLOR[task.state]||'#64748b'}}>
              {task.state||'Draft'}
            </span>
            {/* Summary tasks auto-computed state indicator */}
            {hasCh&&(
              <span title="Summary task — state is automatically calculated from child tasks and cannot be edited directly." style={{fontSize:10,color:'#94a3b8',background:'#f1f5f9',padding:'1px 5px',borderRadius:3,border:'1px solid #e2e8f0'}}>⊕ auto</span>
            )}
            {task.type==='Gate'&&task.state==='Completed'&&(
              <span title="A Completed Gate cannot be demoted — terminal state." style={{fontSize:10,color:'#059669'}}>🔒</span>
            )}
          </div>
        </td>
        <td style={{fontSize:12}}>{task.assignee||'—'}</td>
        <td>
          <div style={{display:'flex',alignItems:'center',gap:6}}>
            <div style={{flex:1,height:8,background:'#e2e8f0',borderRadius:4,overflow:'hidden',minWidth:70}}>
              <div style={{height:'100%',width:`${task.progress||0}%`,background:(task.progress||0)>75?'#10b981':(task.progress||0)>40?'#3182ce':'#d69e2e',borderRadius:4}}/>
            </div>
            <span style={{fontSize:12,minWidth:32,color:'var(--text-muted)',fontWeight:500}} title="Progress: Σ(% × duration) ÷ Σ(duration) for summary tasks; rounded DOWN to nearest bracket (10,20,25,30…) for project">{task.progress||0}%</span>
          </div>
        </td>
        {/* Estimated dates */}
        <td style={{fontSize:12,color:'var(--text-muted)',background:'rgba(59,130,246,0.06)',padding:'10px 8px'}}>{fmtDate(task.startDate)||'—'}</td>
        <td style={{fontSize:12,color:'var(--text-muted)',background:'rgba(59,130,246,0.06)',padding:'10px 8px'}}>{fmtDate(task.endDate)||'—'}</td>
        <td style={{fontSize:12,fontWeight:500,padding:'10px 8px'}} title={task.type==='Gate'?'Gates are zero-duration decision checkpoints':task.type==='Milestone'?'Milestones are zero-duration events':''}>
          {task.type==='Gate'||task.type==='Milestone'?<span style={{color:'#94a3b8',fontSize:10}}>0d</span>:task.duration?`${task.duration}d`:'—'}
        </td>
        <td style={{fontSize:11,color:'var(--text-muted)',padding:'10px 8px'}}>
          {(task.predecessors||[]).filter(p=>p.taskId).length===0
            ? <span style={{color:'#cbd5e1'}}>—</span>
            : (task.predecessors||[]).filter(p=>p.taskId).map((p,i)=>(
                <div key={i} style={{display:'flex',alignItems:'center',gap:3,marginBottom:2}}>
                  <span style={{fontSize:9,background:'#f1f5f9',border:'1px solid #e2e8f0',borderRadius:3,padding:'1px 4px',color:'#475569',fontWeight:600}}>{p.depType||'FS'}</span>
                  <span style={{fontSize:11,color:'#64748b'}}>#{p.taskId}</span>
                  {p.lag!==0&&<span style={{fontSize:9,color:p.lag>0?'#f59e0b':'#10b981'}}>{p.lag>0?`+${p.lag}d`:`${p.lag}d`}</span>}
                </div>
              ))
          }
        </td>
        <td style={{fontSize:11,color:'var(--text-muted)',padding:'10px 8px'}} title={CONSTRAINT_INFO[task.constraintType||'ASAP']||''}>{task.constraintType||'ASAP'}{task.constraintDate&&<div style={{fontSize:9,color:'#94a3b8'}}>{task.constraintDate}</div>}</td>
        <td>
          <div style={{display:'flex',gap:3}}>
            {(task.state!=='In Approval'&&task.state!=='Completed')&&(
              <button title="Add subtask" onClick={()=>onAddSub(task)} style={{background:'none',border:'1px solid var(--border)',borderRadius:3,padding:'2px 5px',cursor:'pointer',fontSize:10,color:'var(--text-muted)'}}>+Sub</button>
            )}
            {/* FR-TSK-007/009: Insert Task Above */}
            {(task.state==='Draft'||task.state==='To Do')&&(
              <button title="Insert task above (FR-TSK-007/009)" onClick={()=>onInsertAbove&&onInsertAbove(task)}
                style={{background:'none',border:'1px solid #bfdbfe',borderRadius:3,padding:'2px 5px',cursor:'pointer',fontSize:10,color:'#2563eb'}}>↑Ins</button>
            )}
            <button title="Edit" onClick={()=>onEdit(task)} style={{background:'none',border:'1px solid var(--border)',borderRadius:3,padding:'2px 5px',cursor:'pointer',fontSize:11,color:'#3182ce'}}>✏</button>
            <button title="Delete" onClick={()=>onDelete(task)} style={{background:'none',border:'1px solid #fee2e2',borderRadius:3,padding:'2px 5px',cursor:'pointer',fontSize:11,color:'#ef4444'}}>🗑</button>
          </div>
        </td>
      </tr>
      {expanded&&hasCh&&task.subtasks.map(sub=>(
        <TaskRow key={sub.id} task={sub} depth={depth+1}
          onEdit={onEdit} onDelete={onDelete} onAddSub={onAddSub}
          onAdvance={onAdvance} onDemote={onDemote} onInsertAbove={onInsertAbove} onOpenDetail={onOpenDetail} criticalIds={criticalIds}/>
      ))}
    </>
  );
}

// ── Gantt Bar Chart ────────────────────────────────────────────
function GanttView({ project, tasks, criticalIds=[] }){
  const allTasks = [];
  function walk(list, depth=0){ list.forEach(t=>{ allTasks.push({...t,depth}); walk(t.subtasks||[],depth+1); }); }
  walk(tasks);

  if(!allTasks.length) return <div style={{textAlign:'center',padding:40,color:'var(--text-muted)'}}>No tasks to display.</div>;

  const start = allTasks.reduce((m,t)=>t.startDate&&new Date(t.startDate)<m?new Date(t.startDate):m, new Date());
  const end   = allTasks.reduce((m,t)=>t.endDate&&new Date(t.endDate)>m?new Date(t.endDate):m, new Date(start.getTime()+30*86400000));
  const totalDays = Math.max(1,Math.ceil((end-start)/86400000));

  const getPct = d => d?Math.max(0,Math.min(100,Math.ceil((new Date(d)-start)/86400000/totalDays*100))):0;

  return(
    <div style={{overflowX:'auto'}}>
      <div style={{display:'flex',borderBottom:'2px solid var(--border)',background:'#f8fafc',padding:'6px 0',minWidth:700}}>
        <div style={{width:240,flexShrink:0,padding:'0 12px',fontSize:11,fontWeight:700,color:'var(--text-muted)',textTransform:'uppercase'}}>Task</div>
        <div style={{flex:1,display:'flex'}}>
          {[0,25,50,75,100].map(p=>(
            <div key={p} style={{flex:1,borderRight:'1px dashed var(--border-light)',textAlign:'center',fontSize:10,color:'var(--text-muted)',padding:'4px 0'}}>
              {new Date(start.getTime()+p/100*totalDays*86400000).toLocaleDateString('en-IN',{day:'2-digit',month:'short'})}
            </div>
          ))}
        </div>
      </div>
      {allTasks.map(row=>{
        const sp=getPct(row.startDate), ep=getPct(row.endDate);
        const isCrit=criticalIds.includes(row.id);
        return(
          <div key={row.id} style={{display:'flex',borderBottom:'1px solid var(--border-light)',minHeight:30,alignItems:'center',background:isCrit?'#fff1f1':row.depth===0?'#f8fafc':'#fff',minWidth:700}}>
            <div style={{width:240,flexShrink:0,padding:'0 12px',fontSize:row.depth===0?12:11,fontWeight:row.depth===0?700:400,paddingLeft:12+row.depth*14,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'flex',alignItems:'center',gap:4}}>
              {isCrit&&<span style={{fontSize:8,background:'#ef4444',color:'#fff',borderRadius:2,padding:'1px 3px'}}>CP</span>}
              {row.type==='Gate'?'◇':row.type==='Milestone'?'◆':row.type==='Phase'?'▬':'▷'} {row.name}
            </div>
            <div style={{flex:1,position:'relative',height:30}}>
              {row.type==='Milestone'
                ?<div style={{position:'absolute',left:`${sp}%`,top:'50%',transform:'translate(-50%,-50%) rotate(45deg)',width:10,height:10,background:'#f59e0b',boxShadow:'0 0 0 2px #fff'}}/>
                :<>
                  <div style={{position:'absolute',left:`${sp}%`,top:'50%',transform:'translateY(-50%)',height:row.depth===0?10:14,width:`${Math.max(1,ep-sp)}%`,background:isCrit?'#ef4444':row.depth===0?'#bfdbfe':'#3182ce',borderRadius:3,overflow:'hidden'}}>
                    {row.progress>0&&<div style={{height:'100%',width:`${row.progress}%`,background:isCrit?'#b91c1c':'#1a56db',borderRadius:3}}/>}
                  </div>
                  {row.progress>0&&<span style={{position:'absolute',left:`${ep+0.5}%`,top:'50%',transform:'translateY(-50%)',fontSize:9,color:'var(--text-muted)',whiteSpace:'nowrap'}}>{row.progress}%</span>}
                </>
              }
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Dashboard Stats View (FR-DSH-001..010) ─────────────────────
function DashboardView({ project, tasks }){
  const [stats,setStats]=useState(null);
  const {addToast}=useToast();

  useEffect(()=>{
    projectsAPI.dashboard(project.id).then(r=>setStats(r.data)).catch(()=>addToast('Failed to load dashboard','error'));
  },[project.id]);

  if(!stats) return <div style={{textAlign:'center',padding:40}}><div className="spinner"/></div>;

  const tiles=[
    {label:'Progress',value:`${stats.progress}%`,color:stats.progress>75?'#10b981':'#3182ce',bg:'#f0fdf4'},
    {label:'Slip Days',value:`${stats.slipDays}d`,color:stats.slipDays>5?'#ef4444':stats.slipDays>0?'#f59e0b':'#10b981',bg:'#fff'},
    {label:'Late Tasks',value:`${stats.lateTasksPct}%`,color:stats.lateTasksPct>20?'#ef4444':'#10b981',bg:'#fff'},
    {label:'Total Tasks',value:stats.totalTasks,color:'#2563eb',bg:'#eff6ff'},
    {label:'Milestones',value:`${stats.milestonesPct}%`,color:'#8b5cf6',bg:'#faf5ff'},
  ];

  return(
    <div>
      {/* FR-DSH-001..002: Status tiles */}
      <div style={{display:'flex',gap:10,flexWrap:'wrap',marginBottom:20}}>
        {tiles.map(t=>(
          <div key={t.label} style={{flex:'1 1 120px',background:t.bg,border:'1px solid var(--border)',borderRadius:8,padding:'12px 16px',minWidth:100}}>
            <div style={{fontSize:11,color:'var(--text-muted)',fontWeight:600,textTransform:'uppercase',marginBottom:4}}>{t.label}</div>
            <div style={{fontSize:22,fontWeight:800,color:t.color}}>{t.value}</div>
          </div>
        ))}
      </div>

      {/* FR-DSH-003: Top Level Tasks bar */}
      <div style={{background:'#f8fafc',border:'1px solid var(--border)',borderRadius:8,padding:14,marginBottom:14}}>
        <div style={{fontSize:13,fontWeight:700,marginBottom:10}}>Top Level Tasks</div>
        {stats.topLevelTasks.map(t=>(
          <div key={t.id} style={{display:'flex',alignItems:'center',gap:10,marginBottom:6}}>
            <div style={{width:160,fontSize:12,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{t.name}</div>
            <div style={{flex:1,height:14,background:'#e2e8f0',borderRadius:7,overflow:'hidden'}}>
              <div style={{height:'100%',width:`${t.progress||0}%`,background:TASK_STATE_COLOR[t.state]||'#94a3b8',borderRadius:7}}/>
            </div>
            <LCBadge state={t.state} small/>
            <span style={{fontSize:11,color:'var(--text-muted)',minWidth:32}}>{t.progress||0}%</span>
          </div>
        ))}
        {!stats.topLevelTasks.length&&<div style={{color:'var(--text-muted)',fontSize:12}}>No top-level tasks.</div>}
      </div>

      {/* FR-DSH-004: All Tasks pie (simplified as bar) */}
      <div style={{background:'#f8fafc',border:'1px solid var(--border)',borderRadius:8,padding:14}}>
        <div style={{fontSize:13,fontWeight:700,marginBottom:10}}>All Tasks by State</div>
        <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
          {stats.allTasksByState.filter(s=>s.count>0).map(s=>(
            <div key={s.state} style={{display:'flex',alignItems:'center',gap:6,background:'#fff',border:'1px solid var(--border)',borderRadius:8,padding:'8px 12px'}}>
              <div style={{width:10,height:10,borderRadius:'50%',background:TASK_STATE_COLOR[s.state]||'#94a3b8'}}/>
              <span style={{fontSize:12,fontWeight:600}}>{s.count}</span>
              <span style={{fontSize:11,color:'var(--text-muted)'}}>{s.state}</span>
            </div>
          ))}
          {stats.allTasksByState.every(s=>s.count===0)&&<div style={{color:'var(--text-muted)',fontSize:12}}>No tasks yet.</div>}
        </div>
      </div>
    </div>
  );
}

// ── Members Tab (FR-MBR-001..012) ─────────────────────────────
// Derive accessLevel from user's system role
function deriveAccessLevel(userRole){
  const r=(userRole||'').toLowerCase();
  if(r.includes('leader')||r.includes('system administrator')||r.includes('admin')||r.includes('manager')||r.includes('project_admin')) return 'Leader';
  return 'Reader';
}
// Map role name to a colour badge
function RoleBadge({role}){
  const r=(role||'').toLowerCase();
  const isLeaderRole=r.includes('leader')||r.includes('admin')||r.includes('manager');
  return(
    <span style={{
      fontSize:11,fontWeight:600,padding:'2px 8px',borderRadius:10,display:'inline-block',
      background: isLeaderRole?'#dbeafe':'#f0fdf4',
      color:       isLeaderRole?'#1e40af':'#15803d'
    }}>{role||'—'}</span>
  );
}

function AddMemberModal({ project, users, members, onClose, onAdded }){
  const [selectedUserId,setSelectedUserId]=useState('');
  const [adding,setAdding]=useState(false);
  const {addToast}=useToast();

  const availableUsers=users.filter(u=>!members.find(m=>m.user_id===u.id));
  const previewUser=selectedUserId?users.find(u=>u.id===selectedUserId):null;

  const handleAdd=async()=>{
    if(!selectedUserId){addToast('Please select a user first','error');return;}
    const u=users.find(x=>x.id===selectedUserId);
    if(!u) return;
    setAdding(true);
    const accessLevel=deriveAccessLevel(u.role);
    const role=u.role||'';
    try{
      await projectMembersAPI.add(project.id,{userId:u.id,userName:u.name,accessLevel,role});
      addToast('Member added','success');
      onAdded();
      onClose();
    }catch(e){ addToast(e?.response?.data?.error||'Failed to add member','error'); }
    setAdding(false);
  };

  return(
    <Modal title="Add Member" onClose={onClose} maxWidth={460}>
      <div style={{display:'flex',flexDirection:'column',gap:16,padding:'4px 0'}}>
        {availableUsers.length===0?(
          <div style={{textAlign:'center',padding:'24px 0',color:'var(--text-muted)',fontSize:13}}>
            All available users are already members of this project.
          </div>
        ):(
          <>
            <div>
              <label style={{fontSize:12,fontWeight:600,color:'#64748b',display:'block',marginBottom:6}}>SELECT USER <span style={{color:'#dc2626'}}>*</span></label>
              <select className="form-input" style={{fontSize:13,width:'100%'}}
                value={selectedUserId} onChange={e=>setSelectedUserId(e.target.value)}>
                <option value="">— Select user —</option>
                {availableUsers.map(u=>(
                  <option key={u.id} value={u.id}>{u.name} — {u.role||'No role'}</option>
                ))}
              </select>
            </div>
            {previewUser&&(
              <div style={{background:'#f0f9ff',border:'1px solid #bfdbfe',borderRadius:6,padding:'10px 14px',display:'flex',gap:12,alignItems:'center'}}>
                <div style={{width:36,height:36,borderRadius:'50%',background:'var(--primary)',color:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontSize:14,fontWeight:700,flexShrink:0}}>
                  {(previewUser.name||'?').charAt(0).toUpperCase()}
                </div>
                <div>
                  <div style={{fontSize:13,fontWeight:600,color:'#0f172a'}}>{previewUser.name}</div>
                  <div style={{fontSize:12,color:'#2563eb',marginTop:2}}>Role: <strong>{previewUser.role||'—'}</strong></div>
                </div>
              </div>
            )}
          </>
        )}
        <div style={{display:'flex',gap:8,justifyContent:'flex-end',borderTop:'1px solid var(--border)',paddingTop:12}}>
          <button className="btn btn-secondary" style={{fontSize:13}} onClick={onClose} disabled={adding}>Cancel</button>
          {availableUsers.length>0&&(
            <button className="btn btn-primary" style={{fontSize:13,opacity:(!selectedUserId||adding)?0.5:1}}
              onClick={handleAdd} disabled={!selectedUserId||adding}>
              {adding?'Adding…':'Add Member'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function MembersTab({ project, openAddModal, onAddModalClose }){
  const [members,setMembers]=useState([]);
  const [users,setUsers]=useState([]);
  const [loading,setLoading]=useState(true);
  const [showAdd,setShowAdd]=useState(false);
  const [removeMember,setRemoveMember]=useState(null);
  const [removeBusy,setRemoveBusy]=useState(false);
  const [editMember,setEditMember]=useState(null);
  const [editRole,setEditRole]=useState('');
  const [editSaving,setEditSaving]=useState(false);
  const {addToast}=useToast();

  const load=async()=>{
    setLoading(true);
    try{
      const [mr,ur]=await Promise.all([projectMembersAPI.list(project.id), usersAPI.list()]);
      setMembers(mr.data); setUsers(ur.data||[]);
    }catch{ addToast('Failed to load members','error'); }
    setLoading(false);
  };
  useEffect(()=>{load();},[project.id]);

  // Must be before any early returns — opens popup when tab-bar button clicked
  useEffect(()=>{
    if(openAddModal){ setShowAdd(true); onAddModalClose&&onAddModalClose(); }
  },[openAddModal]);

  const handleRemove=async uid=>{
    setRemoveBusy(true);
    try{ await projectMembersAPI.remove(project.id,uid); load(); addToast('Member removed','success'); }
    catch{ addToast('Failed','error'); }
    setRemoveBusy(false);
    setRemoveMember(null);
  };

  const openEdit=m=>{
    setEditMember(m);
    setEditRole(m.role||'');
  };

  const handleEditSave=async()=>{
    if(!editMember) return;
    setEditSaving(true);
    try{
      const newAccess=deriveAccessLevel(editRole);
      await projectMembersAPI.update(project.id,editMember.user_id,{accessLevel:newAccess,role:editRole});
      load(); setEditMember(null);
      addToast('Member updated','success');
    }catch(e){ addToast(e?.response?.data?.error||'Failed to update','error'); }
    setEditSaving(false);
  };

  const isProtected=m=>{
    const role=(m.role||'').toLowerCase();
    const isOwner=project.pmId && m.user_id===project.pmId;
    const isLeadRole=role.includes('project_leader')||role.includes('project manager')||role.includes('project lead');
    return isOwner||isLeadRole;
  };

  if(loading) return <div style={{textAlign:'center',padding:40}}><div className="spinner"/></div>;

  return(
    <div style={{display:'flex',flexDirection:'column',gap:8,height:'100%'}}>
      {/* Add Member Popup Modal (triggered from tab bar button) */}
      {showAdd&&(
        <AddMemberModal project={project} users={users} members={members}
          onClose={()=>setShowAdd(false)} onAdded={load}/>
      )}

      {/* Members table — fixed area, scrollable inside */}
      <div style={{flex:1,border:'1px solid var(--border)',borderRadius:6,overflow:'hidden',minHeight:280}}>
        {members.length===0
          ?<div style={{display:'flex',alignItems:'center',justifyContent:'center',height:'100%',minHeight:200,color:'var(--text-muted)',fontSize:13}}>No members yet. Click "+ Add Member" to add one.</div>
          :<div style={{height:'100%',overflowY:'auto'}}>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead><tr style={{background:'var(--primary)',position:'sticky',top:0,zIndex:1}}>
                {['Member','Role','Actions'].map(h=>(
                  <th key={h} style={{textAlign:'left',padding:'9px 14px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',letterSpacing:'0.04em'}}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {members.map((m,i)=>{
                  const isLeader=m.access_level==='Leader';
                  const protected_=isProtected(m);
                  return(
                    <tr key={m.id} style={{borderBottom:'1px solid var(--border-light)',background:i%2===0?'#fff':'#f8fafc'}}>
                      {/* Member name + avatar */}
                      <td style={{padding:'10px 14px'}}>
                        <div style={{display:'flex',alignItems:'center',gap:10}}>
                          <div style={{width:32,height:32,borderRadius:'50%',background:isLeader?'#1e40af':'var(--primary)',color:'#fff',display:'flex',alignItems:'center',justifyContent:'center',fontSize:12,fontWeight:700,flexShrink:0}}>
                            {(m.user_name||'?').charAt(0).toUpperCase()}
                          </div>
                          <div>
                            <div style={{fontSize:13,fontWeight:600,color:'#0f172a'}}>{m.user_name}</div>
                            {protected_&&<div style={{fontSize:10,color:'#94a3b8',marginTop:1}}>Non-removable</div>}
                          </div>
                        </div>
                      </td>
                      {/* Role */}
                      <td style={{padding:'10px 14px'}}>
                        <RoleBadge role={m.role}/>
                      </td>
                      {/* Actions */}
                      <td style={{padding:'10px 14px'}}>
                        {protected_
                          ? <span style={{fontSize:11,color:'#94a3b8',fontStyle:'italic',userSelect:'none'}}>—</span>
                          : <div style={{display:'flex',gap:6,alignItems:'center'}}>
                              {/* Edit button */}
                              <button
                                title="Edit member role"
                                onClick={()=>openEdit(m)}
                                style={{background:'none',border:'1px solid #e2e8f0',borderRadius:4,padding:'4px 7px',cursor:'pointer',color:'#2563eb',fontSize:13,lineHeight:1,display:'flex',alignItems:'center',justifyContent:'center'}}
                              >✏️</button>
                              {/* Delete button */}
                              <button
                                title="Remove member"
                                onClick={()=>setRemoveMember({uid:m.user_id,name:m.user_name})}
                                style={{background:'none',border:'1px solid #fee2e2',borderRadius:4,padding:'4px 7px',cursor:'pointer',color:'#ef4444',fontSize:13,lineHeight:1,display:'flex',alignItems:'center',justifyContent:'center'}}
                              >🗑</button>
                            </div>
                        }
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        }
      </div>

      {/* Edit Member Modal */}
      {editMember&&(
        <Modal title={`Edit Member: ${editMember.user_name}`} onClose={()=>setEditMember(null)} maxWidth={420}>
          <div style={{display:'flex',flexDirection:'column',gap:14,padding:'4px 0'}}>
            <div>
              <label style={{fontSize:12,fontWeight:600,color:'#64748b',display:'block',marginBottom:4}}>ROLE</label>
              <input className="form-input" value={editRole} onChange={e=>setEditRole(e.target.value)}
                placeholder="e.g. Project_Leader, Task_Assignee" style={{fontSize:13}}/>
              <div style={{fontSize:11,color:'#94a3b8',marginTop:4}}>Access level is derived automatically from the role.</div>
            </div>
            <div style={{display:'flex',gap:8,justifyContent:'flex-end'}}>
              <button className="btn-secondary" style={{fontSize:12}} onClick={()=>setEditMember(null)}>Cancel</button>
              <button className="btn-primary" style={{fontSize:12}} onClick={handleEditSave} disabled={editSaving}>
                {editSaving?'Saving…':'Save Changes'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Remove confirm */}
      {removeMember && (
        <DeleteConfirmModal
          title={`member "${removeMember.name}"`}
          description="This person will lose all access to this project immediately."
          onClose={() => setRemoveMember(null)}
          onConfirm={() => handleRemove(removeMember.uid)}
          busy={removeBusy}
        />
      )}
    </div>
  );
}

// ── Project Detail Modal ──────────────────────────────────────
function ProjectDetailModal({ project: initialProject, onClose, onUpdate }){
  const [project,setProject]=useState(initialProject);
  const [tab,setTab]=useState('overview');
  const [tasks,setTasks]=useState([]);
  const [loading,setLoading]=useState(false);

  // Sync internal project state when parent updates it (e.g. via socket project:updated)
  useEffect(()=>{ setProject(prev=>({...prev,...initialProject})); },[initialProject.id,initialProject.progress,initialProject.lifecycleState,initialProject.actualStart,initialProject.actualEnd]);
  const [showAdd,setShowAdd]=useState(false);
  const [parentTask,setParentTask]=useState(null);
  const [editingTask,setEditingTask]=useState(null);
  const [insertAboveTask,setInsertAboveTask]=useState(null); // task to insert above
  const [saving,setSaving]=useState(false);
  const [users,setUsers]=useState([]);
  const [criticalIds,setCriticalIds]=useState([]);
  const [criticalCalced,setCriticalCalced]=useState(false);
  const [showMsForm,setShowMsForm]=useState(false);
  const [msForm,setMsForm]=useState({name:'',type:'bar',startPct:0,endPct:40});
  const [showAddMemberFromTab,setShowAddMemberFromTab]=useState(false);
  const [deleteTaskConfirm,setDeleteTaskConfirm]=useState(null); // task object
  const [deleteTaskBusy,setDeleteTaskBusy]=useState(false);
  const [detailTask,setDetailTask]=useState(null); // task detail modal
  const {addToast}=useToast();

  // Recursively update end dates from a task upward through all ancestors
  const rollupAncestorEndDates = useCallback(async(taskList, startTaskId) => {
    // Build a parent map from the current task tree
    const parentOf = {};
    const walkParents = (list, parentId=null) => {
      for(const t of list){
        parentOf[t.id] = parentId;
        walkParents(t.subtasks||[], t.id);
      }
    };
    walkParents(taskList);

    // Collect ancestors chain starting from startTaskId
    const ancestors = [];
    let cur = startTaskId;
    while(parentOf[cur] !== undefined && parentOf[cur] !== null){
      cur = parentOf[cur];
      ancestors.push(cur);
    }

    let currentData = taskList;
    for(const ancestorId of ancestors){
      const ancestor = findTaskById(currentData, ancestorId);
      if(!ancestor) continue;
      // Max end across all direct and nested subtasks of this ancestor
      const getMaxEnd = (t) => {
        let m = t.endDate || '';
        for(const s of (t.subtasks||[])){
          const sm = getMaxEnd(s);
          if(sm > m) m = sm;
        }
        return m;
      };
      const maxEnd = getMaxEnd(ancestor);
      if(maxEnd && maxEnd !== ancestor.endDate){
        await projectTasksAPI.update(project.id, ancestorId, {...ancestor, endDate: maxEnd}).catch(()=>{});
      }
    }

    // Refresh task list once after all updates
    const {data:refreshed} = await projectTasksAPI.list(project.id);
    setTasks(refreshed);
    return refreshed;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[project.id]);

  const loadTasks=useCallback(async()=>{
    setLoading(true);
    try{ const {data}=await projectTasksAPI.list(project.id); setTasks(data); }
    catch{ addToast('Failed to load tasks','error'); }
    setLoading(false);
  },[project.id,addToast]);

  useEffect(()=>{ loadTasks(); usersAPI.list().then(r=>setUsers(r.data||[])).catch(()=>{}); },[loadTasks]);

  const flatCount = list => list.reduce((a,t)=>a+1+flatCount(t.subtasks||[]),0);
  const totalTasks=flatCount(tasks);

  // Compute project % complete from leaf tasks using weighted formula:
  // Σ(progress * duration) / Σ(duration), rounded DOWN to nearest bracket
  const PROGRESS_BRACKETS = [0,10,20,25,30,40,50,60,70,75,80,90,100];
  const computeProjectProgress = useCallback((taskList) => {
    const collectLeaves = (list) => {
      let leaves = [];
      for(const t of list){
        const subs = t.subtasks||[];
        if(subs.length===0){
          if(t.type!=='Gate'&&t.type!=='Milestone') leaves.push(t);
        } else {
          leaves = leaves.concat(collectLeaves(subs));
        }
      }
      return leaves;
    };
    const leaves = collectLeaves(taskList);
    const totalDur = leaves.reduce((s,t)=>s+(parseInt(t.duration)||1),0);
    if(totalDur===0) return 0;
    const weighted = leaves.reduce((s,t)=>s+((t.progress||0)*(parseInt(t.duration)||1)),0);
    const raw = weighted / totalDur;
    let result = 0;
    for(const b of PROGRESS_BRACKETS){ if(b<=raw) result=b; else break; }
    return result;
  },[]);

  // Compute latest end date across ALL tasks (including subtasks) recursively
  const computeMaxEndDate = useCallback((taskList) => {
    let max = '';
    const walk = (list) => {
      for(const t of list){
        if(t.endDate && t.endDate > max) max = t.endDate;
        walk(t.subtasks||[]);
      }
    };
    walk(taskList);
    return max;
  },[]);

  // Refresh project from server and merge computed progress + estimated end date
  const refreshProject = useCallback(async(freshTasks)=>{
    try{
      const {data:p}=await projectsAPI.get(project.id);
      const computedProgress = freshTasks!=null ? computeProjectProgress(freshTasks) : project.progress;
      const computedEnd = freshTasks!=null ? computeMaxEndDate(freshTasks) : p.end;
      const updates = {progress: computedProgress};
      if(computedEnd && computedEnd > (p.end||'')) updates.end = computedEnd;
      const merged = {...p, ...updates};
      await projectsAPI.update(project.id, updates).catch(()=>{});
      setProject(merged);
      onUpdate(merged);
    }catch(_){}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[project.id, computeProjectProgress, computeMaxEndDate]);

  const calcCriticalPath=async()=>{
    try{
      const {data}=await projectsAPI.criticalPath(project.id);
      setCriticalIds(data.criticalPath||[]);
      setCriticalCalced(true);
      addToast(`Critical path: ${(data.criticalPath||[]).length} task(s), duration: ${data.projectDuration}d`,'success');
    }catch(e){ addToast(e?.response?.data?.error||'Failed to calc critical path','error'); }
  };

  // Project lifecycle transition
  const handleTransition=async to=>{
    try{
      const {data}=await projectsAPI.transition(project.id,to);
      setProject(data); onUpdate(data);
      addToast(`Project → ${to}`,'success');
    }catch(e){ addToast(e?.response?.data?.error||'Transition failed','error'); }
  };

  // FR-TSK-007/009: Insert task above — opens inline TaskForm instead of prompt
  const handleInsertAbove = task => {
    setInsertAboveTask(task);
    setShowAdd(false);
    setEditingTask(null);
  };

  const handleInsertAboveSave = async form => {
    if (!form.name) { addToast('Task name required', 'error'); return; }
    if (!form.assignee?.trim()) { addToast('Assignee is required', 'error'); return; }
    if (!form.title?.trim()) { addToast('Title is required', 'error'); return; }
    if (!['Gate','Milestone'].includes(form.type)) {
      if (!form.startDate) { addToast('Start Date is required for Task/Phase', 'error'); return; }
      if (!form.endDate) { addToast('End Date is required for Task/Phase', 'error'); return; }
    }
    setSaving(true);
    try {
      const {data:insertedTask}=await projectTasksAPI.insertAbove(project.id, insertAboveTask.id, {
        ...form, progress: parseInt(form.progress) || 0
      });
      const validPreds=(form.predecessors||[]).filter(p=>p.taskId);
      if(validPreds.length>0 && insertedTask?.id){
        try{ await projectTasksAPI.syncDeps(project.id,insertedTask.id,validPreds); }catch(_){}
      }
      const { data } = await projectTasksAPI.list(project.id); setTasks(data);
      await refreshProject(data);
      setInsertAboveTask(null);
      addToast('Task inserted above', 'success');
    } catch(e) { addToast(e?.response?.data?.error || 'Insert failed', 'error'); }
    setSaving(false);
  };

  // Add task
  const handleAddTask=async form=>{
    if(!form.name){addToast('Task name required','error');return;}
    if(!form.assignee?.trim()){addToast('Assignee is required','error');return;}
    if(!form.title?.trim()){addToast('Title is required','error');return;}
    if(!['Gate','Milestone'].includes(form.type)){
      if(!form.startDate){addToast('Start Date is required for Task/Phase','error');return;}
      if(!form.endDate){addToast('End Date is required for Task/Phase','error');return;}
    }
    // Subtask date validation
    if(parentTask){
      if(parentTask.startDate && form.startDate && form.startDate < parentTask.startDate){
        addToast(`Subtask start date (${fmtDate(form.startDate)}) cannot be before parent task start date (${fmtDate(parentTask.startDate)})`, 'error');
        return;
      }
    }
    setSaving(true);
    try{
      const {data:createdTask}=await projectTasksAPI.create(project.id,{...form,progress:parseInt(form.progress)||0,parentId:parentTask?.id||null});
      // Sync predecessors/dependencies for the newly created task
      const validPreds=(form.predecessors||[]).filter(p=>p.taskId);
      if(validPreds.length>0 && createdTask?.id){
        try{ await projectTasksAPI.syncDeps(project.id,createdTask.id,validPreds); }catch(_){}
      }
      const {data}=await projectTasksAPI.list(project.id);
      // Auto-update all ancestor end dates recursively so project.end also rolls up
      let finalTasks = data;
      if(parentTask){
        finalTasks = await rollupAncestorEndDates(data, parentTask.id);
      } else {
        setTasks(data);
      }
      await refreshProject(finalTasks);
      setShowAdd(false); setParentTask(null);
      addToast('Task added','success');
    }catch(e){ addToast(e?.response?.data?.error||'Failed to add task','error'); }
    setSaving(false);
  };

  // Helper: find task by id recursively
  const findTaskById = (list, id) => {
    for(const t of list){
      if(t.id===id) return t;
      const found = findTaskById(t.subtasks||[], id);
      if(found) return found;
    }
    return null;
  };

  // Edit task
  const handleEditTask=async form=>{
    if(!form.name){addToast('Task name required','error');return;}
    if(!form.assignee?.trim()){addToast('Assignee is required','error');return;}
    if(!form.title?.trim()){addToast('Title is required','error');return;}
    if(!['Gate','Milestone'].includes(form.type)){
      if(!form.startDate){addToast('Start Date is required for Task/Phase','error');return;}
      if(!form.endDate){addToast('End Date is required for Task/Phase','error');return;}
    }
    // Find parent of this task for date validation
    const findParent=(list, childId)=>{
      for(const t of list){
        if((t.subtasks||[]).find(s=>s.id===childId)) return t;
        const found=findParent(t.subtasks||[],childId);
        if(found) return found;
      }
      return null;
    };
    const parent=findParent(tasks, editingTask.id);
    if(parent){
      if(parent.startDate && form.startDate && form.startDate < parent.startDate){
        addToast(`Subtask start date (${fmtDate(form.startDate)}) cannot be before parent task start date (${fmtDate(parent.startDate)})`, 'error');
        return;
      }
    }
    setSaving(true);
    try{
      await projectTasksAPI.update(project.id,editingTask.id,{...form,progress:parseInt(form.progress)||0});
      // Sync predecessors/dependencies for the edited task
      const validPreds=(form.predecessors||[]).filter(p=>p.taskId);
      try{ await projectTasksAPI.syncDeps(project.id,editingTask.id,validPreds); }catch(_){}
      const {data}=await projectTasksAPI.list(project.id);
      // Auto-update all ancestor end dates recursively so project.end also rolls up
      let finalEditTasks = data;
      if(parent){
        finalEditTasks = await rollupAncestorEndDates(data, parent.id);
      } else {
        setTasks(data);
      }
      await refreshProject(finalEditTasks);
      setEditingTask(null);
      addToast('Task updated','success');
    }catch(e){ addToast(e?.response?.data?.error||'Failed to update','error'); }
    setSaving(false);
  };

  // Delete task
  const handleDeleteTask=async task=>{
    setDeleteTaskConfirm(task);
  };
  const doDeleteTask=async()=>{
    const task=deleteTaskConfirm;
    setDeleteTaskBusy(true);
    try{
      await projectTasksAPI.delete(project.id,task.id);
      const {data}=await projectTasksAPI.list(project.id); setTasks(data);
      await refreshProject(data);
      addToast('Task deleted','success');
    }catch(e){ addToast(e?.response?.data?.error||'Delete failed','error'); }
    setDeleteTaskBusy(false);
    setDeleteTaskConfirm(null);
  };

  // Advance task state
  const handleAdvance=async(task,nextState)=>{
    try{
      await projectTasksAPI.update(project.id,task.id,{...task,state:nextState,progress:nextState==='Completed'?100:task.progress});
      const {data}=await projectTasksAPI.list(project.id); setTasks(data);
      await refreshProject(data);
      addToast(`Task → "${nextState}"`,'success');
    }catch(e){ addToast(e?.response?.data?.error||'Failed','error'); }
  };

  // Demote task state (FR-TSK-029)
  const handleDemote=async task=>{
    try{
      await projectTasksAPI.demote(project.id,task.id);
      const {data}=await projectTasksAPI.list(project.id); setTasks(data);
      await refreshProject(data);
      addToast('Task demoted','success');
    }catch(e){ addToast(e?.response?.data?.error||'Demote failed','error'); }
  };

  const handleAddSub=parent=>{
    setParentTask(parent); setEditingTask(null); setShowAdd(true);
  };

  // Phase advance
  const handleAdvancePhase=async()=>{
    const phaseIdx=PHASES.indexOf(project.phase||'Planning');
    if(phaseIdx>=PHASES.length-1)return;
    const nextPhase=PHASES[phaseIdx+1];
    try{
      const updates={phase:nextPhase,...(nextPhase==='Closed'?{status:'complete',progress:100}:{})};
      await projectsAPI.update(project.id,updates);
      const updated={...project,...updates};
      setProject(updated); onUpdate(updated);
      addToast(`Phase → "${nextPhase}"`,'success');
    }catch{ addToast('Failed','error'); }
  };

  // Milestones
  const handleAddMs=()=>{
    if(!msForm.name){addToast('Milestone name required','error');return;}
    const updated={...project,milestones:[...(project.milestones||[]),{id:Date.now(),...msForm}]};
    setProject(updated); onUpdate(updated);
    setShowMsForm(false); setMsForm({name:'',type:'bar',startPct:0,endPct:40});
    addToast('Milestone added','success');
  };

  const days=daysLeft(project.end);
  const budgetPct=project.budget>0?Math.min(100,Math.round(((project.spent||0)/project.budget)*100)):0;
  const team=Array.isArray(project.team)?project.team:[];

  const tabs=[
    {id:'overview',   label:'📊 Overview'},
    {id:'lifecycle',  label:'🔄 Lifecycle'},
    {id:'tasks',      label:`📋 Tasks (${totalTasks})`},
    {id:'gantt',      label:'📅 Gantt'},
    {id:'dashboard',  label:'📈 Dashboard'},
    {id:'members',    label:'👥 Members'},
    {id:'milestones', label:`◆ Milestones (${(project.milestones||[]).length})`},
  ];

  return(
    <>
    <Modal title={project.name} onClose={onClose} maxWidth={1100}>
      {/* Tabs + inline tab-specific actions */}
      <div style={{display:'flex',gap:2,borderBottom:'1px solid var(--border)',marginBottom:8,flexWrap:'wrap',marginTop:-8,alignItems:'center'}}>
        {tabs.map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)}
            style={{padding:'8px 12px',background:'none',border:'none',cursor:'pointer',fontSize:12,fontWeight:tab===t.id?700:400,
              color:tab===t.id?'var(--primary)':'var(--text-muted)',
              borderBottom:`2px solid ${tab===t.id?'var(--primary)':'transparent'}`,marginBottom:-1}}>
            {t.label}
          </button>
        ))}
        {tab==='tasks'&&(
          <div style={{marginLeft:'auto',display:'flex',gap:6,alignItems:'center',paddingBottom:4}}>
            <button onClick={calcCriticalPath}
              style={{background:criticalCalced?'#fef3c7':'#f1f5f9',color:'#92400e',border:'1px solid #fde68a',borderRadius:5,padding:'4px 10px',fontSize:11,cursor:'pointer',whiteSpace:'nowrap'}}>
              📍 {criticalCalced?`CP (${criticalIds.length})`:'Calc Critical Path'}
            </button>
            {criticalCalced&&<button onClick={()=>{setCriticalIds([]);setCriticalCalced(false);}} style={{background:'none',border:'1px solid var(--border)',borderRadius:5,padding:'4px 8px',fontSize:11,cursor:'pointer',color:'var(--text-muted)'}}>✕</button>}
            <button className="btn-primary" style={{fontSize:11,padding:'4px 12px'}}
              onClick={()=>{ setParentTask(null); setEditingTask(null); setInsertAboveTask(null); setShowAdd(true); }}>
              ＋ Add Task
            </button>
          </div>
        )}
        {tab==='members'&&(
          <div style={{marginLeft:'auto',display:'flex',gap:6,alignItems:'center',paddingBottom:4}}>
            <button className="btn-primary" style={{fontSize:11,padding:'4px 12px'}}
              onClick={()=>setShowAddMemberFromTab(true)}>
              ＋ Add Member
            </button>
          </div>
        )}
        {tab==='milestones'&&(
          <div style={{marginLeft:'auto',display:'flex',gap:6,alignItems:'center',paddingBottom:4}}>
            <button className="btn-primary" style={{fontSize:11,padding:'4px 12px'}}
              onClick={()=>setShowMsForm(v=>!v)}>
              ＋ Add Milestone
            </button>
          </div>
        )}
      </div>

      {/* ── OVERVIEW ── */}
      {tab==='overview'&&(()=>{
        /* ── Health scoring (same logic as Programs health view) ── */
        const dl=days;
        const bNum=project.budget||0; const sNum=project.spent||0;
        const bPct=bNum>0?Math.round((sNum/bNum)*100):0;
        const risks=[];
        if(project.status==='delayed')risks.push({level:'high',msg:'Project is delayed'});
        if(project.status==='at-risk')risks.push({level:'medium',msg:'Project is at risk'});
        if(dl!==null&&dl<0)risks.push({level:'high',msg:Math.abs(dl)+' days overdue'});
        if(dl!==null&&dl<7&&dl>=0)risks.push({level:'medium',msg:'Only '+dl+' days remaining until deadline'});
        if(bPct>90)risks.push({level:'high',msg:'Budget '+bPct+'% utilized'});
        else if(bPct>75)risks.push({level:'medium',msg:'Budget '+bPct+'% utilized'});
        if(risks.length===0)risks.push({level:'good',msg:'No issues detected'});
        const health=risks.some(r=>r.level==='high')?'critical':risks.some(r=>r.level==='medium')?'warning':'healthy';
        const healthColor={critical:'#ef4444',warning:'#f59e0b',healthy:'#10b981'}[health];
        const healthLabel={critical:'Critical',warning:'Warning',healthy:'Healthy'}[health];
        const projDuration=project.start&&project.end?(()=>{const ms=new Date(project.end)-new Date(project.start);const d=Math.ceil(ms/(1000*60*60*24))+1;return d>0?`${d}d`:'—';})():'—';

        /* ── Project Health color: green if Completed, red if Not Started, else from health score ── */
        const lcState = project.lifecycleState||'Draft';
        const phColor = lcState==='Completed'?'#10b981':lcState==='Draft'?'#ef4444':healthColor;
        const phLabel = lcState==='Completed'?'Completed':lcState==='Draft'?'Not Started':healthLabel;

        /* ── Field rows: label + value, document-style ── */
        const fields=[
          {label:'Lifecycle State', value:<LCBadge state={lcState}/>},
          {label:'Owner',           value:project.pm||'Unassigned'},
          ...(project.desc?[{label:'Description', value:<span style={{whiteSpace:'pre-wrap',lineHeight:1.6}}>{project.desc}</span>}]:[]),
          {label:'Duration',        value:projDuration},
          {label:'Est. Start',      value:fmtDate(project.start)||'—', accent:'#2563eb'},
          {label:'Est. End',        value:fmtDate(project.end)||'—',   accent:'#2563eb'},
          {label:'Actual Start',    value:project.actualStart?fmtDate(project.actualStart):'—', accent:project.actualStart?'#059669':undefined},
          {label:'Actual End',      value:project.actualEnd?fmtDate(project.actualEnd):'—',     accent:project.actualEnd?'#059669':undefined},
          ...(project.budget>0?[{label:'Budget',value:(
            <span style={{fontWeight:700,color:'#0f172a'}}>${project.budget.toLocaleString()}</span>
          )}]:[]),
          {label:'Overall Progress', value:(
            <span style={{display:'flex',alignItems:'center',gap:10,width:'100%'}}>
              <div style={{flex:1,height:8,background:project.progress===0?'#fecaca':'#e2e8f0',borderRadius:4,overflow:'hidden',maxWidth:160}}>
                <div style={{height:'100%',width:`${project.progress}%`,background:project.progress===100?'#10b981':project.progress>0?'#f59e0b':'transparent',borderRadius:4,transition:'width .4s'}}/>
              </div>
              <span style={{fontSize:13,fontWeight:700,color:project.progress===100?'#10b981':project.progress>0?'#f59e0b':'#ef4444'}}>{project.progress}%</span>
            </span>
          )},
        ];

        return(
          <div style={{display:'flex',flexDirection:'column',gap:12}}>

            {/* ── Info grid: document-style single-column labeled fields ── */}
            <div style={{border:'1px solid var(--border)',borderRadius:8,overflow:'hidden'}}>
              {fields.map((f,i)=>(
                <div key={f.label} style={{
                  display:'grid',gridTemplateColumns:'180px 1fr',
                  borderBottom:i<fields.length-1?'1px solid var(--border)':'none',
                  background:i%2===0?'#f8fafc':'#ffffff',
                }}>
                  <div style={{padding:'9px 14px',fontSize:11,fontWeight:700,color:'#64748b',textTransform:'uppercase',letterSpacing:'0.05em',borderRight:'1px solid var(--border)',display:'flex',alignItems:'center'}}>
                    {f.label}
                  </div>
                  <div style={{padding:'9px 14px',fontSize:13,fontWeight:600,color:f.accent||'var(--text-primary)',display:'flex',alignItems:'center'}}>
                    {f.value}
                  </div>
                </div>
              ))}
            </div>

          </div>
        );
      })()}

      {/* ── LIFECYCLE (FR-PRJ-009..012) ── */}
      {tab==='lifecycle'&&(
        <div>
          <LifecycleStepper project={project} onTransition={handleTransition}/>
        </div>
      )}

      {/* ── TASKS (FR-TSK) ── */}
      {tab==='tasks'&&(
        <div style={{display:'flex',flexDirection:'column'}}>

          {showAdd&&!editingTask&&!insertAboveTask&&(
            <div style={{flexShrink:0}}>
            <TaskForm parentName={parentTask?.name} autoName={buildTaskAutoName(totalTasks+1)} onSave={handleAddTask}
              onCancel={()=>{setShowAdd(false);setParentTask(null);}} saving={saving} users={users} allTasks={tasks}
              parentStartDate={parentTask?.startDate||null}/>
            </div>
          )}
          {editingTask&&(
            <div style={{flexShrink:0}}>
            <TaskForm initial={editingTask} onSave={handleEditTask}
              onCancel={()=>setEditingTask(null)} saving={saving} users={users} allTasks={tasks}
              parentStartDate={(()=>{
                const findParent=(list,childId)=>{for(const t of list){if((t.subtasks||[]).find(s=>s.id===childId))return t;const f=findParent(t.subtasks||[],childId);if(f)return f;}return null;};
                const p=findParent(tasks,editingTask.id);
                return p?.startDate||null;
              })()}
            />
            </div>
          )}
          {insertAboveTask&&(
            <div style={{flexShrink:0}}>
            <TaskForm
              autoName={buildTaskAutoName(totalTasks+1)}
              onSave={handleInsertAboveSave}
              onCancel={()=>setInsertAboveTask(null)}
              saving={saving}
              users={users}
              allTasks={tasks}
              insertAboveLabel={insertAboveTask.name}
            />
            </div>
          )}

          <div style={{border:'1px solid var(--border)',borderRadius:6}}>
          {loading
            ?<div style={{textAlign:'center',padding:40}}><div className="spinner"/></div>
            :tasks.length===0
              ?<div style={{textAlign:'center',padding:40,color:'var(--text-muted)',fontSize:13}}>No tasks yet. Click "＋ Add Task" to create one.</div>
              :<table style={{width:'100%',borderCollapse:'collapse'}}>
                  <thead>
                    <tr style={{background:'var(--primary)',borderBottom:'2px solid rgba(255,255,255,0.2)'}}>
                      <th style={{width:28,padding:'8px 4px',background:'var(--primary)',position:'sticky',top:0,zIndex:1}}/>
                      {['#','Task Name','Title','Type','State','Assignee','Progress','Start','End','Dur.','Predecessors','Constraint','Actions'].map(h=>(
                        <th key={h} style={{textAlign:'left',padding:'10px 12px',fontSize:12,fontWeight:700,color:'#fff',textTransform:'uppercase',whiteSpace:'nowrap',letterSpacing:'0.04em',background:'var(--primary)',position:'sticky',top:0,zIndex:1}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {tasks.map(t=>(
                      <TaskRow key={t.id} task={t} depth={0}
                        onEdit={task=>{setShowAdd(false);setEditingTask(task);}}
                        onDelete={handleDeleteTask}
                        onAddSub={handleAddSub}
                        onAdvance={handleAdvance}
                        onDemote={handleDemote}
                        onInsertAbove={handleInsertAbove}
                        onOpenDetail={task=>setDetailTask(task)}
                        criticalIds={criticalIds}
                      />
                    ))}
                  </tbody>
                </table>
          }
          </div>
        </div>
      )}

      {/* ── GANTT ── */}
      {tab==='gantt'&&(
        <div>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:12}}>
            <div style={{fontSize:13,color:'var(--text-muted)'}}>Visual timeline · red bars = critical path</div>
            <button onClick={calcCriticalPath}
              style={{background:'#fef3c7',color:'#92400e',border:'1px solid #fde68a',borderRadius:5,padding:'5px 10px',fontSize:12,cursor:'pointer'}}>
              📍 {criticalCalced?'Recalc CP':'Show Critical Path'}
            </button>
          </div>
          <GanttView project={project} tasks={tasks} criticalIds={criticalIds}/>
        </div>
      )}

      {/* ── DASHBOARD ── */}
      {tab==='dashboard'&&<DashboardView project={project} tasks={tasks}/>}

      {/* ── MEMBERS ── */}
      {tab==='members'&&(
        <div style={{display:'flex',flexDirection:'column'}}>
          <MembersTab project={project}
            openAddModal={showAddMemberFromTab}
            onAddModalClose={()=>setShowAddMemberFromTab(false)}/>
        </div>
      )}

      {/* ── MILESTONES ── */}
      {tab==='milestones'&&(
        <div style={{display:'flex',flexDirection:'column'}}>
          {/* Add Milestone Popup Modal — triggered from tab bar */}
          {showMsForm&&(
            <div className="modal-overlay" onClick={()=>setShowMsForm(false)} style={{alignItems:'center',zIndex:1050}}>
              <div className="modal" onClick={e=>e.stopPropagation()} style={{maxWidth:540,width:'94vw',borderRadius:8}}>
                <div className="modal-header" style={{background:'var(--primary)',padding:'13px 18px',display:'flex',justifyContent:'space-between',alignItems:'center',borderRadius:'8px 8px 0 0'}}>
                  <span style={{color:'#fff',fontSize:14,fontWeight:700}}>◆ Add Milestone</span>
                  <button onClick={()=>setShowMsForm(false)} style={{color:'#fff',background:'rgba(255,255,255,0.15)',border:'none',borderRadius:4,width:28,height:28,cursor:'pointer',fontSize:15}}>✕</button>
                </div>
                <div className="modal-body" style={{padding:20}}>
                  <div style={{display:'flex',flexDirection:'column',gap:14}}>
                    <div>
                      <label style={{fontSize:12,fontWeight:600,color:'#64748b',display:'block',marginBottom:4}}>NAME <span style={{color:'#dc2626'}}>*</span></label>
                      <input className="form-input" style={{fontSize:13,width:'100%'}} value={msForm.name} placeholder="Enter milestone name" onChange={e=>setMsForm(f=>({...f,name:e.target.value}))}/>
                    </div>
                    <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:12}}>
                      <div>
                        <label style={{fontSize:12,fontWeight:600,color:'#64748b',display:'block',marginBottom:4}}>TYPE</label>
                        <select className="form-input" style={{fontSize:13}} value={msForm.type} onChange={e=>setMsForm(f=>({...f,type:e.target.value}))}>
                          <option value="bar">Bar</option>
                          <option value="milestone">Point</option>
                        </select>
                      </div>
                      <div>
                        <label style={{fontSize:12,fontWeight:600,color:'#64748b',display:'block',marginBottom:4}}>START %</label>
                        <input className="form-input" style={{fontSize:13}} type="number" min={0} max={100} value={msForm.startPct} onChange={e=>setMsForm(f=>({...f,startPct:parseInt(e.target.value)||0}))}/>
                      </div>
                      <div>
                        <label style={{fontSize:12,fontWeight:600,color:'#64748b',display:'block',marginBottom:4}}>END %</label>
                        <input className="form-input" style={{fontSize:13}} type="number" min={0} max={100} value={msForm.endPct} onChange={e=>setMsForm(f=>({...f,endPct:parseInt(e.target.value)||0}))}/>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="modal-footer" style={{padding:'12px 18px',display:'flex',gap:8,justifyContent:'flex-end'}}>
                  <button className="btn btn-secondary" style={{fontSize:13}} onClick={()=>setShowMsForm(false)}>Cancel</button>
                  <button className="btn btn-primary" style={{fontSize:13}} onClick={()=>{handleAddMs();setShowMsForm(false);}}>Add Milestone</button>
                </div>
              </div>
            </div>
          )}
          <div style={{flex:1,overflowY:'auto',border:'1px solid var(--border)',borderRadius:6,minHeight:0}}>
            {!(project.milestones||[]).length
              ?<div style={{display:'flex',alignItems:'center',justifyContent:'center',height:'100%',minHeight:200,color:'var(--text-muted)',fontSize:13}}>No milestones defined. Click "+ Add Milestone" to create one.</div>
              :<table style={{width:'100%',borderCollapse:'collapse'}}>
                <thead><tr style={{background:'var(--primary)',position:'sticky',top:0,zIndex:1}}>
                  {['Milestone','Type','Start %','End %'].map(h=><th key={h} style={{textAlign:'left',padding:'9px 14px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',letterSpacing:'0.04em'}}>{h}</th>)}
                </tr></thead>
                <tbody>{(project.milestones||[]).map((ms,i)=>(
                  <tr key={ms.id||i} style={{borderBottom:'1px solid var(--border-light)',background:i%2===0?'#fff':'#f8fafc'}}>
                    <td style={{padding:'9px 14px',fontSize:13}}><span style={{marginRight:6,color:'#f59e0b'}}>◆</span>{ms.name}</td>
                    <td style={{padding:'9px 14px',fontSize:12,color:'var(--text-muted)'}}>{ms.type}</td>
                    <td style={{padding:'9px 14px',fontSize:12}}>{ms.startPct}%</td>
                    <td style={{padding:'9px 14px',fontSize:12}}>{ms.endPct}%</td>
                  </tr>
                ))}</tbody>
              </table>
            }
          </div>
        </div>
      )}

    </Modal>
    {deleteTaskConfirm && (
      <DeleteConfirmModal
        title={deleteTaskConfirm.name}
        description={(deleteTaskConfirm.subtasks||[]).length
          ? `This will also delete ${deleteTaskConfirm.subtasks.length} subtask(s) permanently.`
          : 'This task and all its data will be permanently removed.'}
        onClose={() => setDeleteTaskConfirm(null)}
        onConfirm={doDeleteTask}
        busy={deleteTaskBusy}
      />
    )}
    {detailTask&&(
      <TaskDetailModal
        task={detailTask}
        project={project}
        allTasks={tasks}
        onClose={()=>setDetailTask(null)}
        onAdvance={async(task,next)=>{ await handleAdvance(task,next); }}
        onDemote={async(task)=>{ await handleDemote(task); }}
        onEdit={task=>{setDetailTask(null);setShowAdd(false);setEditingTask(task);}}
        onDelete={task=>{setDetailTask(null);handleDeleteTask(task);}}
      />
    )}
    </>
  );
}
// ── Project name autoname helper (reads from projectNameConfig.json) ──
function buildAutoName(seqNum){
  const cfg = projectNameConfig;
  const now  = new Date();
  const yyyy = String(now.getFullYear());
  const yy   = yyyy.slice(2);
  const nnn  = String(seqNum).padStart(cfg.sequenceDigits || 3, '0');
  const sep  = cfg.separator || '-';
  return (cfg.pattern || '{PREFIX}{SEP}{YYYY}{SEP}{NNN}')
    .replace(/{PREFIX}/g, cfg.prefix || 'PRJ')
    .replace(/{SEP}/g,    sep)
    .replace(/{YYYY}/g,   yyyy)
    .replace(/{YY}/g,     yy)
    .replace(/{NNN}/g,    nnn);
}

// FR-PRJ-002: Autoname — project name pre-filled using projectNameConfig.json
// FR-PRJ-001: Required fields for project creation (budget is optional)
function ProjectFormModal({ initial, onSave, onClose }){
  const isEdit = !!initial;
  const startLocked = isEdit && (initial.hasInWorkTask || initial._startLocked);
  const {addToast}=useToast();

  // Lock Project Name when lifecycle is In Work or beyond (spec: cannot rename once work has started)
  const PROJ_LOCKED_STATES = ['In Work','In Approval','Completed'];
  const isNameLocked = isEdit && PROJ_LOCKED_STATES.includes(initial.lifecycleState);

  // Start Date & End Date: NOT directly editable in edit mode — must use Task Schedule
  const datesLocked = isEdit;

  // FR-PRJ-002: Generate autoname from config; random sequence for placeholder
  const [autoId] = useState(()=>{
    const rnd = Math.floor(Math.random()*900)+100; // 3-digit placeholder seq
    return buildAutoName(rnd);
  });

  const EMPTY = {
    name: '',           // blank by default — Autoname button fills it on demand
    code: '',
    title: '',
    type:'New Product Development',
    start:'',
    end:'',
    desc:'',
    budget:'',
    phase:'Planning',
    status:'on-track',
    scheduleFrom:'start',
    baseCurrency:'USD',
    pm:'',
  };

  const [form,setForm]=useState(initial||EMPTY);
  const [errors,setErrors]=useState({});

  // Name change keeps code in sync (code = name, hidden from user)
  const handleNameChange = e => {
    const val = e.target.value;
    setForm(f=>({...f, name: val, code: val}));
    if(errors.name) setErrors(p=>({...p,name:null}));
  };

  // Reset name/code back to autoId
  const handleAutoname = () => {
    setForm(f=>({...f, name: autoId, code: autoId}));
    setErrors(p=>({...p, name:null}));
  };

  // Validate — budget & baseCurrency optional; all other fields required
  const validate = () => {
    const e = {};
    if(!form.name?.trim()) e.name  = 'Project Name is required';
    if(!form.type)         e.type  = 'Project Type is required';
    // Start/End dates are locked in edit mode (managed via Task Schedule)
    if(!isEdit && !form.start) e.start = 'Start Date is required';
    if(!isEdit && !form.end)   e.end   = 'End Date is required';
    if(!form.desc?.trim()) e.desc  = 'Description is required';
    const today = new Date().toISOString().split('T')[0];
    if(!isEdit && form.start && form.start < today) e.start = 'Start Date cannot be in the past';
    if(!isEdit && form.end   && form.end   < today) e.end   = 'End Date cannot be in the past';
    if(form.start && form.end && form.end < form.start) e.end = 'End Date must be on or after Start Date';
    return e;
  };

  const handleSubmit = () => {
    const e = validate();
    if(Object.keys(e).length){ setErrors(e); addToast('Please fill in all required fields','error'); return; }
    onSave({...form, code: form.name, budget: parseFloat(form.budget)||0});
  };

  // Required field wrapper
  const R = (key, label, children) => (
    <div className="form-group">
      <label style={{fontSize:12,fontWeight:600,display:'block',marginBottom:4,color:errors[key]?'#dc2626':'var(--text)'}}>
        {label} <span style={{color:'#dc2626'}}>*</span>
      </label>
      {children}
      {errors[key] && <span style={{fontSize:10,color:'#dc2626',marginTop:2,display:'block'}}>{errors[key]}</span>}
    </div>
  );

  // Optional field wrapper (no asterisk, no hint text)
  const O = (key, label, children) => (
    <div className="form-group">
      <label style={{fontSize:12,fontWeight:600,display:'block',marginBottom:4,color:'var(--text)'}}>
        {label}
      </label>
      {children}
    </div>
  );

  const inp = key => errors[key]?{border:'1.5px solid #dc2626',background:'#fff5f5'}:{};

  return(
    <Modal title={initial?`Edit — ${initial.name}`:'Create New Project'} onClose={onClose} maxWidth={680}>

      <div style={{display:'flex',flexDirection:'column',gap:14}}>

        {/* ── Row 1: Project Name + Autoname toggle ── */}
        <div style={{display:'grid',gridTemplateColumns:'1fr auto',gap:10,alignItems:'end'}}>

          {/* Project Name */}
          <div className="form-group" style={{margin:0}}>
            <label style={{fontSize:12,fontWeight:600,display:'block',marginBottom:4,color:errors.name?'#dc2626':'var(--text)'}}>
              Project Name <span style={{color:'#dc2626'}}>*</span>
            </label>
            <input className="form-input" value={form.name} style={{...inp('name'),...(isNameLocked?{background:'#f1f5f9',color:'#64748b',cursor:'not-allowed',border:'1px solid #e2e8f0'}:{})}}
              onChange={isNameLocked?undefined:handleNameChange}
              readOnly={isNameLocked}
              title={isNameLocked?`Project Name is locked — cannot be changed once project is "${initial.lifecycleState}"`:''}
              placeholder="Enter project name"/>
            {errors.name && <span style={{fontSize:10,color:'#dc2626',marginTop:2,display:'block'}}>{errors.name}</span>}
          </div>

          {/* Autoname toggle — checkbox style */}
          {!isEdit && !isNameLocked && (
            <label style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer',
                           background:'#f8faff',border:'1px solid #bfdbfe',borderRadius:6,
                           padding:'6px 12px',whiteSpace:'nowrap',marginBottom:errors.name?18:0,
                           fontSize:12,fontWeight:600,color:'#2563eb',userSelect:'none'}}>
              <input type="checkbox" checked={form.name===autoId}
                onChange={e=>e.target.checked?handleAutoname():setForm(f=>({...f,name:'',code:''}))}
                style={{accentColor:'#2563eb',width:14,height:14,cursor:'pointer'}}/>
              ↺ Autoname
            </label>
          )}

        </div>

        {/* ── Title field ── */}
        <div className="form-group" style={{margin:0}}>
          <label style={{fontSize:12,fontWeight:600,display:'block',marginBottom:4,color:'var(--text)'}}>
            Title
          </label>
          <input className="form-input" value={form.title||''} maxLength={255}
            onChange={e=>setForm(f=>({...f,title:e.target.value}))} placeholder="Enter a short descriptive title for this project"/>
        </div>

        {/* ── Row 2: Project Type | Schedule From ── */}
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:14}}>
          {R('type','Project Type',
            <select className="form-input" value={form.type} style={inp('type')}
              onChange={e=>{setForm(f=>({...f,type:e.target.value}));if(errors.type)setErrors(p=>({...p,type:null}));}}>
              {['New Product Development','Product Improvement','Cost Reduction','Compliance','Research'].map(o=><option key={o}>{o}</option>)}
            </select>
          )}
          <div className="form-group" style={{margin:0}}>
            <label style={{fontSize:12,fontWeight:600,display:'block',marginBottom:4,color:'var(--text)'}}>
              Schedule From
            </label>
            <select className="form-input" value={form.scheduleFrom}
              onChange={e=>setForm(f=>({...f,scheduleFrom:e.target.value}))}>
              <option value="start">ASAP - As Soon As Possible (Start Date)</option>
              <option value="finish">ALAP - As Late As Possible (Finish Date)</option>
            </select>
          </div>
        </div>

        {/* ── Row 3: Budget | Base Currency ── */}
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:14}}>
          {O('budget','Budget',
            <input className="form-input" type="number" min="0" placeholder="e.g. 50000"
              value={form.budget} onChange={e=>setForm(f=>({...f,budget:e.target.value}))}/>
          )}
          {O('baseCurrency','Base Currency',
            <select className="form-input" value={form.baseCurrency}
              onChange={e=>setForm(f=>({...f,baseCurrency:e.target.value}))}>
              {['USD','EUR','GBP','INR','JPY','AUD','CAD'].map(c=><option key={c}>{c}</option>)}
            </select>
          )}
        </div>

        {/* ── Row 4: Start Date | End Date ── */}
        <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:14}}>
          <div className="form-group" style={{margin:0}}>
            <label style={{fontSize:12,fontWeight:600,display:'flex',alignItems:'center',gap:6,marginBottom:4,color:errors.start?'#dc2626':'var(--text)'}}>
              Start Date <span style={{color:'#dc2626'}}>*</span>
              {startLocked && <span style={{fontSize:10,color:'#ef4444',background:'#fee2e2',padding:'1px 6px',borderRadius:4,fontWeight:600}}>🔒 Locked</span>}
            </label>
            <input className="form-input" type="date"
              min={!isEdit?new Date().toISOString().split('T')[0]:undefined}
              value={form.start||''} disabled={datesLocked}
              style={{...(datesLocked?{background:'#f8fafc',cursor:'not-allowed',opacity:0.7}:{}), ...inp('start')}}
              onChange={e=>{
                let v=e.target.value;
                if(v){const d=new Date(v);if(d.getDay()===0)v=new Date(d.setDate(d.getDate()+1)).toISOString().split('T')[0];else if(d.getDay()===6)v=new Date(d.setDate(d.getDate()+2)).toISOString().split('T')[0];}
                setForm(f=>({...f,start:v,end:f.end&&v&&f.end<v?'':f.end}));if(errors.start)setErrors(p=>({...p,start:null}));}}/>
            {errors.start && <span style={{fontSize:10,color:'#dc2626',marginTop:2,display:'block'}}>{errors.start}</span>}
          </div>
          <div className="form-group" style={{margin:0}}>
            <label style={{fontSize:12,fontWeight:600,display:'flex',alignItems:'center',gap:6,marginBottom:4,color:errors.end?'#dc2626':'var(--text)'}}>
              End Date <span style={{color:'#dc2626'}}>*</span>
            </label>
            <input className="form-input" type="date"
              min={form.start||(!isEdit?new Date().toISOString().split('T')[0]:undefined)}
              value={form.end||''} disabled={datesLocked}
              style={{...(datesLocked?{background:'#f8fafc',cursor:'not-allowed',opacity:0.7}:{}), ...inp('end')}}
              onChange={e=>{
                let v=e.target.value;
                if(v){const d=new Date(v);if(d.getDay()===0)v=new Date(d.setDate(d.getDate()+1)).toISOString().split('T')[0];else if(d.getDay()===6)v=new Date(d.setDate(d.getDate()+2)).toISOString().split('T')[0];}
                setForm(f=>({...f,end:v}));if(errors.end)setErrors(p=>({...p,end:null}));}}/>
            {errors.end && <span style={{fontSize:10,color:'#dc2626',marginTop:2,display:'block'}}>{errors.end}</span>}
          </div>
        </div>

        {/* ── Row 5: Description ── */}
        <div className="form-group" style={{margin:0}}>
          <label style={{fontSize:12,fontWeight:600,display:'block',marginBottom:4,color:errors.desc?'#dc2626':'var(--text)'}}>
            Description <span style={{color:'#dc2626'}}>*</span>
          </label>
          <textarea className="form-input" rows={3}
            placeholder="Describe the project objectives, scope, and key deliverables..."
            value={form.desc||''} style={inp('desc')}
            onChange={e=>{setForm(f=>({...f,desc:e.target.value}));if(errors.desc)setErrors(p=>({...p,desc:null}));}}/>
          {errors.desc && <span style={{fontSize:10,color:'#dc2626',marginTop:2,display:'block'}}>{errors.desc}</span>}
        </div>

      </div>

      <div className="modal-footer" style={{borderTop:'1px solid var(--border)',paddingTop:12,display:'flex',justifyContent:'flex-end',gap:8,marginTop:8,background:'#fff'}}>
        <button className="btn btn-secondary" style={{padding:'6px 16px',fontSize:13}} onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" style={{padding:'6px 18px',fontSize:13}} onClick={handleSubmit}>{initial?'Save Changes':'Create Project'}</button>
      </div>
    </Modal>
  );
}

// ── Main Projects Page ─────────────────────────────────────────
export default function Projects(){
  const [projects,setProjects]=useState([]);
  const [loading,setLoading]=useState(true);
  const [search,setSearch]=useState('');
  const [filterStatus,setFilterStatus]=useState('all');
  const [showCreate,setShowCreate]=useState(false);
  const [editProject,setEditProject]=useState(null);
  const [detailProject,setDetailProject]=useState(null);
  const [viewMode,setViewMode]=useState('table');
  const [deleteProjectConfirm,setDeleteProjectConfirm]=useState(null); // project object
  const [deleteProjectBusy,setDeleteProjectBusy]=useState(false);
  const {addToast}=useToast();

  const fetchProjects=useCallback(async()=>{
    setLoading(true);
    try{
      const params={};
      if(search)params.q=search;
      if(filterStatus!=='all')params.status=filterStatus;
      const{data}=await projectsAPI.list(params);
      setProjects(data);
    }catch{ addToast('Failed to load projects','error'); }
    setLoading(false);
  },[search,filterStatus,addToast]);

  useEffect(()=>{ fetchProjects(); },[fetchProjects]);
  useSocket('project:created',useCallback(p=>setProjects(prev=>[p,...prev]),[]) );
  useSocket('project:updated',useCallback(p=>{
    setProjects(prev=>prev.map(x=>x.id===p.id?p:x));
    setDetailProject(prev=>prev&&prev.id===p.id?{...prev,...p}:prev);
  },[]) );
  useSocket('project:deleted',useCallback(({id})=>setProjects(prev=>prev.filter(p=>p.id!==id)),[]));

  const filtered=projects;

  const handleCreate=async form=>{ try{ await projectsAPI.create(form); setShowCreate(false); addToast('Project created','success'); }catch(e){ addToast(e?.response?.data?.error||'Create failed','error'); } };
  const handleEdit  =async form=>{ try{ await projectsAPI.update(editProject.id,form); setEditProject(null); addToast('Project updated','success'); }catch(e){ addToast(e?.response?.data?.error||'Update failed','error'); } };
  const handleDelete=project=>{ setDeleteProjectConfirm(project); };
  const doDeleteProject=async()=>{
    setDeleteProjectBusy(true);
    try{ await projectsAPI.delete(deleteProjectConfirm.id); addToast('Project deleted','success'); }catch{}
    setDeleteProjectBusy(false);
    setDeleteProjectConfirm(null);
  };

  // FR-PRJ-015: detect In Work tasks before opening edit modal
  const openEditProject=async p=>{
    try{
      const{data:tasks}=await projectTasksAPI.list(p.id);
      const flat=tasks.flat?tasks:tasks;
      const hasInWork=Array.isArray(flat)&&flat.some(t=>['In Work','In Approval','Completed'].includes(t.state));
      setEditProject({...p,_startLocked:hasInWork});
    }catch{ setEditProject(p); }
  };

  const handleUpdateFromDetail=async updated=>{
    try{ await projectsAPI.update(updated.id,{milestones:updated.milestones,lifecycleState:updated.lifecycleState,phase:updated.phase,status:updated.status,progress:updated.progress}); setDetailProject(updated); setProjects(prev=>prev.map(p=>p.id===updated.id?updated:p)); }catch{}
  };

  const stats={
    total:   filtered.length,
    onTrack: filtered.filter(p=>p.status==='on-track').length,
    atRisk:  filtered.filter(p=>p.status==='at-risk').length,
    delayed: filtered.filter(p=>p.status==='delayed').length,
    avgProg: filtered.length?Math.round(filtered.reduce((a,p)=>a+p.progress,0)/filtered.length):0,
  };

  return(
    <div className="module-page" style={{overflow:'visible',height:'auto'}}>
      <div className="module-header">
        <div>
          <div className="module-title">Projects</div>
          <div className="module-subtitle">Product lifecycle projects · task scheduling · Gantt · critical path · lifecycle governance</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot"/>Live</span>
          <button className="btn btn-secondary btn-sm" onClick={()=>setViewMode(viewMode==='cards'?'table':'cards')}>
            {viewMode==='cards'?'☰ Table':'⊞ Cards'}
          </button>
          <button className="btn btn-primary btn-sm" onClick={()=>setShowCreate(true)}>+ New Project</button>
        </div>
      </div>

      {/* Projects list */}
      {true&&<>

      {/* KPIs — stat-card style matching Change Management */}
      <div style={{display:'grid',gridTemplateColumns:'repeat(5,1fr)',gap:8,marginBottom:16}}>
        {[
          {label:'TOTAL',    value:stats.total,         color:'#2563eb'},
          {label:'ON TRACK', value:stats.onTrack,       color:'#16a34a'},
          {label:'AT RISK',  value:stats.atRisk,        color:'#d97706'},
          {label:'DELAYED',  value:stats.delayed,       color:'#dc2626'},
          {label:'AVG PROG.',value:`${stats.avgProg}%`, color:'#2563eb'},
        ].map(k=>(
          <div key={k.label} className="stat-card" style={{borderTopColor:k.color,cursor:'default'}}>
            <div className="stat-label">{k.label}</div>
            <div className="stat-value" style={{color:k.color}}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <div className="search-input-wrap" style={{flex:1,maxWidth:340}}>
          <span className="search-icon-glyph" style={{position:'absolute',left:10,color:'var(--text-muted)',fontSize:14,pointerEvents:'none'}}>🔍</span>
          <input placeholder="Search projects..." value={search} onChange={e=>setSearch(e.target.value)}
            style={{paddingLeft:34,height:34,fontSize:13,border:'1px solid var(--border)',borderRadius:5,outline:'none',fontFamily:'var(--font)',width:'100%'}}/>
        </div>
        <select style={{height:34,padding:'0 10px',fontSize:13,border:'1px solid var(--border)',borderRadius:5,outline:'none',fontFamily:'var(--font)',cursor:'pointer',background:'white',color:'var(--text)'}} value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}>
          <option value="all">All Status</option><option value="on-track">On Track</option><option value="at-risk">At Risk</option><option value="delayed">Delayed</option><option value="complete">Complete</option>
        </select>
        <button className="btn btn-secondary" style={{height:34,padding:'0 14px',fontSize:13}} onClick={fetchProjects}>↻ Refresh</button>
      </div>

      {loading?<div className="page-loading"><div className="spinner"/></div>:(
        <>
          {viewMode==='cards'&&(
            <div className="project-card-grid">
              {filtered.length===0
                ?<div className="empty-state"><div className="empty-state-icon">📊</div><div>No projects found</div></div>
                :filtered.map(p=>{
                  const days=daysLeft(p.end);
                  return(
                    <div key={p.id} className="project-card" onClick={()=>setDetailProject(p)}>
                      <div className="project-card-header">
                        <div style={{flex:1,minWidth:0}}>
                          <span className="project-code">{p.code}</span>
                          <h3 className="project-name" style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.name}</h3>
                        </div>
                        <div style={{display:'flex',flexDirection:'column',alignItems:'flex-end',gap:4,flexShrink:0}}>
                          <span style={{display:'inline-block',padding:'3px 10px',borderRadius:20,fontSize:11,fontWeight:700,background:STATUS_BG[p.status]||'#f1f5f9',color:STATUS_COLOR[p.status]||'var(--text-muted)',textTransform:'capitalize'}}>{p.status?.replace(/-/g,' ')}</span>
                          <LCBadge state={p.lifecycleState||'Draft'} small/>
                        </div>
                      </div>
                      <div className="project-card-body">
                        <div style={{display:'flex',alignItems:'center',gap:6,fontSize:12,color:'var(--text-muted)',marginBottom:10}}>
                          <span style={{width:22,height:22,borderRadius:'50%',background:'#e0e7ff',display:'inline-flex',alignItems:'center',justifyContent:'center',fontSize:11,fontWeight:700,color:'#4f46e5',flexShrink:0}}>{(p.pm||'?')[0].toUpperCase()}</span>
                          <span style={{fontWeight:500,color:'var(--text)'}}>{p.pm||'Unassigned'}</span>
                        </div>
                        <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:8}}>
                          <div className="progress-bar-wrap" style={{flex:1,height:7,borderRadius:4,background:'#e2e8f0',overflow:'hidden',border:'none'}}>
                            <div style={{height:'100%',width:`${p.progress}%`,background:p.progress>75?'#16a34a':p.progress>40?'#2563eb':'#d97706',borderRadius:4,transition:'width .4s'}}/>
                          </div>
                          <span style={{fontSize:12,fontWeight:700,minWidth:36,color:p.progress>75?'#16a34a':p.progress>40?'#2563eb':'#d97706'}}>{p.progress}%</span>
                        </div>
                        {p.start&&<div style={{fontSize:11,color:'var(--text-muted)',display:'flex',alignItems:'center',gap:6}}>
                          <span>📅 {fmtDate(p.start)} · {fmtDate(p.end)}</span>
                          {days!=null&&<span style={{marginLeft:4,fontWeight:700,fontSize:11,color:days<0?'#ef4444':days<7?'#d97706':'#16a34a'}}>{days<0?`${Math.abs(days)}d overdue`:`${days}d left`}</span>}
                        </div>}
                      </div>
                      <div className="project-card-footer" onClick={e=>e.stopPropagation()}>
                        <button className="btn-xs btn-primary-outline" style={{flex:1}} onClick={()=>setDetailProject(p)}>📋 Details</button>
                        <button className="btn-xs btn-secondary-outline" onClick={()=>openEditProject(p)}>✏️ Edit</button>
                        <button className="btn-xs btn-danger-outline" style={{padding:'5px 9px'}} onClick={()=>handleDelete(p)}>🗑</button>
                      </div>
                    </div>
                  );
                })
              }
            </div>
          )}

          {viewMode==='table'&&(
            <div style={{border:'1px solid var(--border)',borderRadius:6,overflow:'hidden',background:'white'}}>
              <table className="data-table" style={{width:'100%'}}>
                <thead>
                  <tr style={{background:'var(--primary)'}}>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Name</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Title</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Type</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Owner</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Lifecycle</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Progress</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Status</th>
                    <th colSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',textAlign:'center',borderBottom:'1px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',background:'rgba(255,255,255,0.12)'}}>Estimated</th>
                    <th colSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',textAlign:'center',borderBottom:'1px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',background:'rgba(255,255,255,0.08)'}}>Actual</th>
                    <th rowSpan={2} style={{padding:'6px 10px',fontSize:11,fontWeight:700,color:'#fff',textTransform:'uppercase',borderBottom:'2px solid rgba(255,255,255,0.2)',verticalAlign:'middle'}}>Actions</th>
                  </tr>
                  <tr style={{background:'var(--primary)'}}>
                    <th style={{padding:'5px 10px',fontSize:11,fontWeight:600,color:'#fff',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',background:'rgba(255,255,255,0.1)'}}>Start</th>
                    <th style={{padding:'5px 10px',fontSize:11,fontWeight:600,color:'#fff',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',background:'rgba(255,255,255,0.1)'}}>End</th>
                    <th style={{padding:'5px 10px',fontSize:11,fontWeight:600,color:'#fff',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',background:'rgba(255,255,255,0.06)'}}>Start</th>
                    <th style={{padding:'5px 10px',fontSize:11,fontWeight:600,color:'#fff',borderBottom:'2px solid rgba(255,255,255,0.2)',borderRight:'1px solid rgba(255,255,255,0.2)',background:'rgba(255,255,255,0.06)'}}>End</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(p=>(
                    <tr key={p.id} className="table-row-hover" onClick={()=>setDetailProject(p)} style={{cursor:'pointer'}}>
                      <td><strong>{p.name}</strong></td>
                      <td style={{fontSize:12,color:'var(--text-muted)'}}>{p.title||'—'}</td>
                      <td style={{fontSize:12}}>{p.type}</td>
                      <td style={{fontSize:12}}>{p.pm}</td>
                      <td><LCBadge state={p.lifecycleState||'Draft'} small/></td>
                      <td><div style={{display:'flex',alignItems:'center',gap:6}}><div style={{width:80,height:6,background:'#e2e8f0',borderRadius:3,overflow:'hidden'}}><div style={{height:'100%',width:`${p.progress}%`,background:STATUS_COLOR[p.status]}}/></div><span style={{fontSize:12}}>{p.progress}%</span></div></td>
                      <td><span style={{padding:'2px 9px',borderRadius:12,fontSize:11,fontWeight:700,background:STATUS_BG[p.status],color:STATUS_COLOR[p.status]}}>{p.status?.replace(/-/g,' ')}</span></td>
                      <td style={{fontSize:12,color:'#2563eb'}}>{fmtDate(p.start)||'—'}</td>
                      <td style={{fontSize:12,color:'#2563eb'}}>{fmtDate(p.end)||'—'}</td>
                      <td style={{fontSize:12,color:p.actualStart?'#059669':'var(--text-muted)',fontWeight:p.actualStart?600:400,background:'rgba(5,150,105,0.03)'}}>{p.actualStart?fmtDate(p.actualStart):'—'}</td>
                      <td style={{fontSize:12,color:p.actualEnd?'#059669':'var(--text-muted)',fontWeight:p.actualEnd?600:400,background:'rgba(5,150,105,0.03)'}}>{p.actualEnd?fmtDate(p.actualEnd):'—'}</td>
                      <td onClick={e=>e.stopPropagation()}>
                        <div style={{display:'flex',gap:4}}>
                          <button className="btn-xs btn-secondary-outline" onClick={()=>openEditProject(p)}>✏️</button>
                          <button className="btn-xs btn-danger-outline" onClick={()=>handleDelete(p)}>🗑</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length===0&&<div style={{textAlign:'center',padding:40,color:'var(--text-muted)',fontSize:13}}>No projects found</div>}
            </div>
          )}
        </>
      )}
      </>}

      {showCreate&&<ProjectFormModal onSave={handleCreate} onClose={()=>setShowCreate(false)}/>}
      {editProject&&<ProjectFormModal initial={editProject} onSave={handleEdit} onClose={()=>setEditProject(null)}/>}
      {detailProject&&(
        <ProjectDetailModal
          project={detailProject}
          onClose={()=>setDetailProject(null)}
          onUpdate={p=>handleUpdateFromDetail(p)}
        />
      )}
      {deleteProjectConfirm&&(
        <DeleteConfirmModal
          title={deleteProjectConfirm.name}
          description="All tasks, members, milestones and project data will be permanently deleted."
          onClose={()=>setDeleteProjectConfirm(null)}
          onConfirm={doDeleteProject}
          busy={deleteProjectBusy}
        />
      )}
    </div>
  );
}
