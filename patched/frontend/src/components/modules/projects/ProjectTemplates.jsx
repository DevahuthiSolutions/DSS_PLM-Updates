// ============================================================
// DSS PLM — Project Templates Module
// FR-PRJ-003 / FR-TPL-001..012
// Accessed via "Templates" tab on the Projects page
// ============================================================
import React, { useState, useEffect, useCallback } from 'react';
import { templatesAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';

const PROJECT_TYPES = ['New Product Development','Product Improvement','Cost Reduction','Compliance','Research'];
const TASK_TYPES    = ['Task','Phase','Gate','Milestone'];
const CONSTRAINT_TYPES = ['ASAP','ALAP','SNET','FNET','SNLT','FNLT','MFO','MSO'];

// ── Modal ─────────────────────────────────────────────────────
function Modal({ title, onClose, children, maxWidth = 860 }) {
  useEffect(() => {
    const h = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}
        style={{ maxWidth, width: '96vw', borderRadius: 6, overflow: 'hidden' }}>
        <div className="modal-header"
          style={{ background: 'var(--primary)', padding: '14px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ color: '#fff', fontSize: 15, fontWeight: 700, margin: 0 }}>{title}</h3>
          <button onClick={onClose}
            style={{ color: '#fff', background: 'rgba(255,255,255,0.15)', border: 'none', borderRadius: 4, width: 28, height: 28, cursor: 'pointer', fontSize: 16, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>✕</button>
        </div>
        <div className="modal-body" style={{ maxHeight: '85vh', overflowY: 'auto', padding: 24 }}>{children}</div>
      </div>
    </div>
  );
}

// ── 2-Step Delete Confirm Modal ────────────────────────────────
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
        <div className="modal-header" style={{ background: '#c53030', padding: '13px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: '8px 8px 0 0' }}>
          <span style={{ color: '#fff', fontSize: 14, fontWeight: 700 }}>
            {step === 1 ? '⚠️ Confirm Delete' : '🗑 Final Confirmation'}
          </span>
          <button onClick={onClose} disabled={busy}
            style={{ color: '#fff', background: 'rgba(255,255,255,0.2)', border: 'none', borderRadius: 4, width: 26, height: 26, cursor: 'pointer', fontSize: 15 }}>✕</button>
        </div>
        {step === 1 && (
          <>
            <div className="modal-body" style={{ padding: '20px 20px 14px' }}>
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 40, lineHeight: 1, marginBottom: 10 }}>🗑️</div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#c53030', marginBottom: 6 }}>Delete {title}?</div>
                {description && <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>{description}</div>}
              </div>
              <div style={{ background: '#fff5f5', border: '1px solid #fed7d7', borderRadius: 6, padding: '10px 14px', fontSize: 12, color: '#742a2a' }}>
                ⚠️ This action <strong>cannot be undone</strong>.
              </div>
            </div>
            <div className="modal-footer" style={{ padding: '12px 18px', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button className="btn btn-danger" onClick={() => setStep(2)}
                style={{ background: '#c53030', color: '#fff', border: 'none' }}>Yes, proceed →</button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <div className="modal-body" style={{ padding: '20px 20px 14px' }}>
              <div style={{ textAlign: 'center', marginBottom: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#c53030', marginBottom: 4 }}>Are you absolutely sure?</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Click <strong>Confirm Delete</strong> to permanently delete{title ? ` "${title}"` : ' this item'}.
                </div>
              </div>
              <div style={{ background: '#f8f9fa', border: '1px solid var(--border)', borderRadius: 6, padding: '10px 14px', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
                ℹ️ Deleted data <strong>cannot be recovered</strong>.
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

// ── Template Form Modal (create / edit) ───────────────────────
function TemplateFormModal({ initial, onSave, onClose }) {
  const isEdit = !!initial;
  const { addToast } = useToast();

  // Auto-generate placeholder ID in TPL-YYYY-NNN format (same style as server)
  const [autoId] = useState(() => {
    const yr = new Date().getFullYear();
    const rnd = String(Math.floor(Math.random() * 900) + 100);
    return `TPL-${yr}-${rnd}`;
  });

  const [form, setForm] = useState(initial || { name: autoId, description: '', type: PROJECT_TYPES[0], scheduleFrom: 'start' });
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const handleAutoname = () => setForm(f => ({ ...f, name: autoId }));

  const handleSubmit = async () => {
    if (!form.name.trim()) { addToast('Template name is required', 'error'); return; }
    try { await onSave(form); onClose(); }
    catch (err) { addToast(err?.response?.data?.error || 'Save failed', 'error'); }
  };
  return (
    <Modal title={isEdit ? `Edit — ${initial.name}` : 'New Project Template'} onClose={onClose} maxWidth={640}>
      <div className="form-grid">
        <div className="form-group form-full">
          <label>Template Name *</label>
          <input className="form-input" value={form.name} onChange={set('name')} placeholder={autoId} />
          {!isEdit && (
            <div style={{ fontSize: 11, color: '#2563eb', marginTop: 4 }}>
              <strong>Autoname active:</strong> Pre-filled as <code style={{ background: '#dbeafe', padding: '1px 5px', borderRadius: 3, fontSize: 11 }}>{autoId}</code>.{' '}
              Edit freely or <span onClick={handleAutoname} style={{ cursor: 'pointer', textDecoration: 'underline', color: '#2563eb' }}>reset to auto</span>.
            </div>
          )}
        </div>
        <div className="form-group">
          <label>Default Project Type</label>
          <select className="form-input" value={form.type} onChange={set('type')}>
            {PROJECT_TYPES.map(o => <option key={o}>{o}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Default Scheduling</label>
          <select className="form-input" value={form.scheduleFrom} onChange={set('scheduleFrom')}>
            <option value="start">Start Date (ASAP)</option>
            <option value="finish">Finish Date (ALAP)</option>
          </select>
        </div>
        <div className="form-group form-full">
          <label>Description</label>
          <textarea className="form-input" rows={3} value={form.description} onChange={set('description')} />
        </div>
      </div>
      <div className="modal-footer" style={{ borderTop: '1px solid var(--border)', paddingTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={handleSubmit}>{initial ? 'Save Changes' : 'Create Template'}</button>
      </div>
    </Modal>
  );
}

// ── Task Form (inline row form inside template editor) ────────
function TaskForm({ initial, parentId, autoName='', onSave, onCancel }) {
  const [form, setForm] = useState(initial || {
    name: autoName, type: 'Task', duration: '1', description: '',
    constraintType: 'ASAP', needsApproval: false, isOptional: false, parentId: parentId || null,
  });
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  const handleSubmit = () => { if (!form.name.trim()) return; onSave(form); };
  const durDisabled = ['Gate', 'Milestone'].includes(form.type);
  return (
    <div style={{ background: 'var(--bg)', border: '1px solid var(--primary)', borderRadius: 6, padding: 14, marginBottom: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto auto auto', gap: 8, marginBottom: 8 }}>
        <div>
          <input className="form-input" placeholder="Task name *" value={form.name} onChange={set('name')} style={{ fontSize: 13, width: '100%' }} />
          {!initial && autoName && <div style={{ fontSize: 10, color: '#2563eb', marginTop: 2 }}>Auto-filled: <code style={{ background: '#dbeafe', padding: '1px 4px', borderRadius: 3 }}>{autoName}</code>. Edit freely.</div>}
        </div>
        <select className="form-input" value={form.type} onChange={set('type')} style={{ fontSize: 12, width: 110 }}>
          {TASK_TYPES.map(t => <option key={t}>{t}</option>)}
        </select>
        <input className="form-input" type="number" min={0} max={9999} placeholder="Days"
          value={durDisabled ? 0 : form.duration} onChange={set('duration')}
          disabled={durDisabled} style={{ width: 70, fontSize: 12 }} />
        <select className="form-input" value={form.constraintType} onChange={set('constraintType')} style={{ fontSize: 12, width: 80 }}>
          {CONSTRAINT_TYPES.map(c => <option key={c}>{c}</option>)}
        </select>
      </div>
      <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 8 }}>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.needsApproval} onChange={e => setForm(f => ({ ...f, needsApproval: e.target.checked }))} />
          Needs Approval
        </label>
        <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
          <input type="checkbox" checked={form.isOptional} onChange={e => setForm(f => ({ ...f, isOptional: e.target.checked }))} />
          Optional
        </label>
        <input className="form-input" placeholder="Description (optional)" value={form.description}
          onChange={set('description')} style={{ flex: 1, fontSize: 12 }} />
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn-secondary" onClick={onCancel} style={{ fontSize: 12, padding: '4px 12px' }}>Cancel</button>
        <button className="btn-primary" onClick={handleSubmit} style={{ fontSize: 12, padding: '4px 12px' }}>
          {initial ? 'Update' : parentId ? 'Add Subtask' : 'Add Task'}
        </button>
      </div>
    </div>
  );
}

// ── Task Tree Row ─────────────────────────────────────────────
function TaskRow({ task, depth = 0, templateId, onRefresh, addToast }) {
  const [editing, setEditing] = useState(false);
  const [addingChild, setAddingChild] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const handleDelete = () => setShowDeleteConfirm(true);
  const doDelete = async () => {
    setDeleteBusy(true);
    try { await templatesAPI.deleteTask(templateId, task.id); onRefresh(); }
    catch (err) { addToast(err?.response?.data?.error || 'Delete failed', 'error'); }
    setDeleteBusy(false);
    setShowDeleteConfirm(false);
  };

  const handleUpdate = async (form) => {
    try {
      const dur = ['Gate', 'Milestone'].includes(form.type) ? '0'
        : (form.duration || '1');
      await templatesAPI.updateTask(templateId, task.id, { ...form, duration: dur });
      setEditing(false);
      onRefresh();
    } catch (err) { addToast(err?.response?.data?.error || 'Update failed', 'error'); }
  };

  const handleAddChild = async (form) => {
    try {
      const dur = ['Gate', 'Milestone'].includes(form.type) ? '0' : (form.duration || '1');
      await templatesAPI.createTask(templateId, { ...form, parentId: task.id, duration: dur });
      setAddingChild(false);
      onRefresh();
    } catch (err) { addToast(err?.response?.data?.error || 'Add subtask failed', 'error'); }
  };

  const typeColor = { Task: '#3b82f6', Phase: '#8b5cf6', Gate: '#f59e0b', Milestone: '#10b981' };

  return (
    <div style={{ marginLeft: depth * 20 }}>
      {editing ? (
        <TaskForm initial={{ ...task, constraintType: task.constraintType || 'ASAP' }}
          onSave={handleUpdate} onCancel={() => setEditing(false)} />
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', background: depth % 2 === 0 ? 'var(--surface)' : 'var(--bg)', borderRadius: 4, marginBottom: 3, border: '1px solid var(--border)' }}>
          {depth > 0 && <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>↳</span>}
          <span style={{ background: typeColor[task.type] || '#94a3b8', color: '#fff', fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 3, minWidth: 56, textAlign: 'center' }}>{task.type}</span>
          <span style={{ flex: 1, fontSize: 13, fontWeight: 500 }}>{task.name}</span>
          {task.isOptional && <span style={{ fontSize: 10, color: '#94a3b8', border: '1px solid #cbd5e1', borderRadius: 3, padding: '1px 5px' }}>Optional</span>}
          {task.needsApproval && <span style={{ fontSize: 10, color: '#8b5cf6', border: '1px solid #c4b5fd', borderRadius: 3, padding: '1px 5px' }}>Approval</span>}
          <span style={{ fontSize: 12, color: 'var(--text-muted)', minWidth: 52 }}>{task.type !== 'Gate' && task.type !== 'Milestone' ? `${task.duration}d` : '0d'}</span>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', minWidth: 36 }}>{task.constraintType}</span>
          <button onClick={() => setAddingChild(true)} title="Add Subtask"
            style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 3, cursor: 'pointer', fontSize: 11, color: 'var(--text-muted)', padding: '2px 6px' }}>+ Sub</button>
          <button onClick={() => setEditing(true)} title="Edit"
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14 }}>✏️</button>
          <button onClick={handleDelete} title="Delete"
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14 }}>🗑️</button>
        </div>
      )}
      {addingChild && (
        <div style={{ marginLeft: 20 }}>
          <TaskForm parentId={task.id} autoName={`TT-SUB-${Date.now().toString().slice(-3)}`} onSave={handleAddChild} onCancel={() => setAddingChild(false)} />
        </div>
      )}
      {(task.subtasks || []).map(c => (
        <TaskRow key={c.id} task={c} depth={depth + 1} templateId={templateId} onRefresh={onRefresh} addToast={addToast} />
      ))}
      {showDeleteConfirm && (
        <DeleteConfirmModal
          title={task.name}
          description={(task.subtasks||[]).length ? `This will also delete all ${task.subtasks.length} subtask(s).` : 'This task will be permanently removed from the template.'}
          onClose={() => setShowDeleteConfirm(false)}
          onConfirm={doDelete}
          busy={deleteBusy}
        />
      )}
    </div>
  );
}

// ── Template Editor Modal ─────────────────────────────────────
function TemplateEditorModal({ templateId, onClose }) {
  const [tpl, setTpl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [addingRoot, setAddingRoot] = useState(false);
  const { addToast } = useToast();

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await templatesAPI.get(templateId);
      setTpl(data);
    } catch { addToast('Failed to load template', 'error'); }
    setLoading(false);
  }, [templateId, addToast]);

  useEffect(() => { refresh(); }, [refresh]);

  const handleAddRoot = async (form) => {
    try {
      const dur = ['Gate', 'Milestone'].includes(form.type) ? '0' : (form.duration || '1');
      await templatesAPI.createTask(templateId, { ...form, duration: dur });
      setAddingRoot(false);
      refresh();
    } catch (err) { addToast(err?.response?.data?.error || 'Add failed', 'error'); }
  };

  return (
    <Modal title={tpl ? `Edit Tasks — ${tpl.name}` : 'Loading…'} onClose={onClose} maxWidth={900}>
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Loading template…</div>
      ) : tpl ? (
        <>
          {/* Header info */}
          <div style={{ display: 'flex', gap: 16, marginBottom: 18, padding: '10px 14px', background: 'var(--bg)', borderRadius: 6, border: '1px solid var(--border)', flexWrap: 'wrap' }}>
            <div><span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>ID</span><strong style={{ fontSize: 13 }}>{tpl.id}</strong></div>
            <div><span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>Type</span><strong style={{ fontSize: 13 }}>{tpl.type}</strong></div>
            <div><span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>Scheduling</span><strong style={{ fontSize: 13 }}>{tpl.scheduleFrom === 'start' ? 'Start→ASAP' : 'Finish→ALAP'}</strong></div>
            <div><span style={{ fontSize: 11, color: 'var(--text-muted)', display: 'block' }}>Tasks</span><strong style={{ fontSize: 13 }}>{tpl.taskCount}</strong></div>
          </div>

          {/* Legend */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 12, fontSize: 11, color: 'var(--text-muted)', flexWrap: 'wrap' }}>
            <span>Column order: <strong>Type · Name · Optional · Approval · Duration · Constraint</strong></span>
          </div>

          {/* Task tree */}
          {tpl.tasks && tpl.tasks.length > 0
            ? tpl.tasks.map(t => (
              <TaskRow key={t.id} task={t} depth={0} templateId={templateId} onRefresh={refresh} addToast={addToast} />
            ))
            : <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)', border: '1px dashed var(--border)', borderRadius: 6 }}>
              No tasks yet — add the first task below.
            </div>
          }

          {/* Add root task */}
          <div style={{ marginTop: 14 }}>
            {addingRoot
              ? <TaskForm autoName={`TT-${String((tpl.taskCount||0)+1).padStart(3,'0')}`} onSave={handleAddRoot} onCancel={() => setAddingRoot(false)} />
              : <button className="btn-secondary" onClick={() => setAddingRoot(true)}
                style={{ width: '100%', borderStyle: 'dashed', fontSize: 13 }}>＋ Add Task</button>
            }
          </div>
        </>
      ) : null}
    </Modal>
  );
}

// ── Create Project from Template Modal ────────────────────────
function FromTemplateModal({ template, onClose, onCreated }) {
  const today = new Date().toISOString().split('T')[0];
  const { addToast } = useToast();

  // Auto-generate project ID in PRJ-YYYY-NNN format — same as Create New Project
  const [autoId] = useState(() => {
    const yr = new Date().getFullYear();
    const rnd = String(Math.floor(Math.random() * 900) + 100);
    return `PRJ-${yr}-${rnd}`;
  });

  const [form, setForm] = useState({
    name: autoId, code: autoId, start: '', end: '', budget: '',
    desc: '', phase: 'Planning', baseCurrency: 'USD',
    scheduleFrom: template.scheduleFrom || 'start',
    type: template.type || 'New Product Development',
  });

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  // Keep code in sync when name changes (as long as code still matches autoId)
  const handleNameChange = e => {
    const val = e.target.value;
    setForm(f => ({ ...f, name: val, code: f.code === f.name ? val : f.code }));
  };

  const handleAutoname = () => setForm(f => ({ ...f, name: autoId, code: autoId }));

  const handleCreate = async () => {
    if (!form.name.trim()) { addToast('Project name is required', 'error'); return; }
    if (!form.code.trim()) { addToast('Project code is required', 'error'); return; }
    try {
      const { data } = await templatesAPI.createProject({
        ...form, templateId: template.id,
        budget: parseFloat(form.budget) || 0,
      });
      addToast(`Project ${data.id} created with ${data.tasksCreated} tasks from template`, 'success');
      onCreated(data);
      onClose();
    } catch (err) { addToast(err?.response?.data?.error || 'Create failed', 'error'); }
  };

  return (
    <Modal title={`New Project from "${template.name}"`} onClose={onClose} maxWidth={720}>
      {/* Template summary */}
      <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 6, padding: '10px 14px', marginBottom: 16, fontSize: 13 }}>
        <strong style={{ color: '#1d4ed8' }}>📋 {template.name}</strong>
        <span style={{ color: '#64748b', marginLeft: 12 }}>{template.taskCount} task{template.taskCount !== 1 ? 's' : ''} · {template.type}</span>
        {template.description && <p style={{ margin: '6px 0 0', color: '#475569', fontSize: 12 }}>{template.description}</p>}
      </div>

      {/* Autoname banner — same style as Create New Project */}
      <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 6, padding: '8px 14px', marginBottom: 16, fontSize: 12, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span>🏷️</span>
        <span><strong>Autoname active:</strong> Name and Code pre-filled as{' '}
          <code style={{ background: '#dbeafe', padding: '1px 6px', borderRadius: 3, fontSize: 11 }}>{autoId}</code>.
          {' '}Edit freely or{' '}
          <span onClick={handleAutoname} style={{ cursor: 'pointer', textDecoration: 'underline', color: '#2563eb', fontWeight: 600 }}>reset to autoname</span>.
        </span>
      </div>

      <div className="form-grid">
        {/* Project Name with autoname */}
        <div className="form-group">
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            Project Name *
            <span onClick={handleAutoname}
              style={{ fontSize: 10, background: '#dbeafe', color: '#1d4ed8', border: '1px solid #93c5fd', borderRadius: 4, padding: '1px 7px', cursor: 'pointer', fontWeight: 600 }}>
              ⟳ Autoname
            </span>
          </label>
          <input className="form-input" value={form.name} onChange={handleNameChange} placeholder={autoId} />
          <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>Auto-filled with project ID format. You may customise.</div>
        </div>

        {/* Code */}
        <div className="form-group">
          <label>Code *</label>
          <input className="form-input" value={form.code} onChange={set('code')} placeholder={autoId} />
          <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>Short identifier, e.g. {autoId}</div>
        </div>

        <div className="form-group"><label>Type</label>
          <select className="form-input" value={form.type} onChange={set('type')}>
            {['New Product Development','Product Improvement','Cost Reduction','Compliance','Research'].map(o => <option key={o}>{o}</option>)}
          </select></div>
        <div className="form-group"><label>Phase</label>
          <select className="form-input" value={form.phase} onChange={set('phase')}>
            {['Planning','Design','Development','Testing','Deployment','Closed'].map(p => <option key={p}>{p}</option>)}
          </select></div>

        <div className="form-group"><label>Schedule From</label>
          <select className="form-input" value={form.scheduleFrom} onChange={set('scheduleFrom')}>
            <option value="start">Start Date (ASAP)</option>
            <option value="finish">Finish Date (ALAP)</option>
          </select></div>
        <div className="form-group"><label>Base Currency</label>
          <select className="form-input" value={form.baseCurrency} onChange={set('baseCurrency')}>
            {['USD','EUR','GBP','INR','JPY','AUD','CAD'].map(c => <option key={c}>{c}</option>)}
          </select></div>

        <div className="form-group"><label>Start Date</label>
          <input className="form-input" type="date" min={today} value={form.start} onChange={set('start')} /></div>
        <div className="form-group"><label>End Date</label>
          <input className="form-input" type="date" min={form.start || today} value={form.end} onChange={set('end')} /></div>

        <div className="form-group"><label>Budget</label>
          <input className="form-input" type="number" placeholder="0" value={form.budget} onChange={set('budget')} /></div>
        <div className="form-group form-full"><label>Description</label>
          <textarea className="form-input" rows={2} value={form.desc} onChange={set('desc')} /></div>
      </div>

      <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6, padding: '10px 14px', marginTop: 12, fontSize: 12, color: '#166534' }}>
        ℹ️ The project will be created in <strong>Draft</strong> state with all {template.taskCount} template tasks pre-loaded (no dates). Assign dates and owners after creation.
      </div>

      <div className="modal-footer" style={{ borderTop: '1px solid var(--border)', paddingTop: 16, display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <button className="btn-secondary" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={handleCreate}>Create Project</button>
      </div>
    </Modal>
  );
}

// ── Main ProjectTemplates Component ───────────────────────────
export default function ProjectTemplates({ onProjectCreated }) {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [editTpl, setEditTpl] = useState(null);
  const [editorId, setEditorId] = useState(null);     // template being edited (task tree)
  const [fromTpl, setFromTpl] = useState(null);       // template selected for "create project"
  const [deleteTemplateConfirm, setDeleteTemplateConfirm] = useState(null); // template object
  const [deleteTemplateBusy, setDeleteTemplateBusy] = useState(false);
  const { addToast } = useToast();

  const fetch = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await templatesAPI.list(search ? { q: search } : {});
      setTemplates(data);
    } catch { addToast('Failed to load templates', 'error'); }
    setLoading(false);
  }, [search, addToast]);

  useEffect(() => { fetch(); }, [fetch]);

  const handleCreate = async (form) => {
    const { data } = await templatesAPI.create(form);
    addToast(`Template ${data.id} created`, 'success');
    setShowCreate(false);
    fetch();
  };

  const handleEdit = async (form) => {
    await templatesAPI.update(editTpl.id, form);
    addToast('Template updated', 'success');
    setEditTpl(null);
    fetch();
  };

  const handleDelete = (tpl) => {
    setDeleteTemplateConfirm(tpl);
  };

  const doDeleteTemplate = async () => {
    setDeleteTemplateBusy(true);
    try {
      await templatesAPI.delete(deleteTemplateConfirm.id);
      addToast('Template deleted', 'success');
      fetch();
    } catch (err) { addToast(err?.response?.data?.error || 'Delete failed', 'error'); }
    setDeleteTemplateBusy(false);
    setDeleteTemplateConfirm(null);
  };

  const handleClone = async (tpl) => {
    try {
      await templatesAPI.clone(tpl.id);
      addToast('Template cloned', 'success');
      fetch();
    } catch (err) { addToast(err?.response?.data?.error || 'Clone failed', 'error'); }
  };

  const handleProjectCreated = (project) => {
    if (onProjectCreated) onProjectCreated(project);
  };

  const filtered = templates.filter(t =>
    !search || t.name.toLowerCase().includes(search.toLowerCase()) || t.description.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div style={{ padding: 0 }}>
      {/* Toolbar */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18, alignItems: 'center', flexWrap: 'wrap' }}>
        <input className="search-input" placeholder="🔍 Search templates…" value={search}
          onChange={e => setSearch(e.target.value)} style={{ flex: 1, minWidth: 200 }} />
        <button className="btn-primary" onClick={() => setShowCreate(true)}>＋ New Template</button>
      </div>

      {/* Empty state */}
      {!loading && filtered.length === 0 && (
        <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--text-muted)' }}>
          <div style={{ fontSize: 40, marginBottom: 12 }}>📋</div>
          <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>No templates yet</div>
          <div style={{ fontSize: 13, marginBottom: 20 }}>Create a reusable task structure to speed up project creation.</div>
          <button className="btn-primary" onClick={() => setShowCreate(true)}>Create First Template</button>
        </div>
      )}

      {/* Template cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(300px,1fr))', gap: 16 }}>
        {filtered.map(tpl => (
          <div key={tpl.id} style={{
            background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8,
            padding: 18, display: 'flex', flexDirection: 'column', gap: 10,
            boxShadow: '0 1px 3px rgba(0,0,0,0.07)',
          }}>
            {/* Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 3 }}>{tpl.name}</div>
                <div style={{ fontSize: 11, color: '#64748b' }}>{tpl.id}</div>
              </div>
              <span style={{
                background: tpl.isActive ? '#d1fae5' : '#fee2e2',
                color: tpl.isActive ? '#059669' : '#dc2626',
                fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 10,
              }}>{tpl.isActive ? 'Active' : 'Inactive'}</span>
            </div>

            {/* Meta */}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>📁 {tpl.type}</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>⏱ {tpl.scheduleFrom === 'start' ? 'ASAP' : 'ALAP'}</span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>📋 {tpl.taskCount} task{tpl.taskCount !== 1 ? 's' : ''}</span>
            </div>

            {tpl.description && (
              <div style={{ fontSize: 12, color: '#64748b', borderTop: '1px solid var(--border)', paddingTop: 8, lineHeight: 1.5 }}>
                {tpl.description}
              </div>
            )}

            {/* Footer info */}
            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
              By {tpl.createdByName || 'Unknown'}
            </div>

            {/* Actions */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <button className="btn-primary" onClick={() => setFromTpl(tpl)}
                style={{ flex: 1, fontSize: 12, padding: '6px 8px' }}>
                ＋ Create Project
              </button>
              <button className="btn-secondary" onClick={() => setEditorId(tpl.id)}
                style={{ fontSize: 12, padding: '6px 10px' }}>Tasks</button>
              <button className="btn-secondary" onClick={() => setEditTpl(tpl)}
                style={{ fontSize: 12, padding: '6px 10px' }}>Edit</button>
              <button className="btn-secondary" onClick={() => handleClone(tpl)}
                title="Clone template" style={{ fontSize: 12, padding: '6px 10px' }}>⧉</button>
              <button onClick={() => handleDelete(tpl)}
                title="Delete" style={{ background: 'none', border: '1px solid #fca5a5', color: '#ef4444', borderRadius: 4, cursor: 'pointer', fontSize: 12, padding: '6px 10px' }}>🗑️</button>
            </div>
          </div>
        ))}
      </div>

      {/* Modals */}
      {showCreate && <TemplateFormModal onSave={handleCreate} onClose={() => setShowCreate(false)} />}
      {editTpl   && <TemplateFormModal initial={editTpl} onSave={handleEdit} onClose={() => setEditTpl(null)} />}
      {editorId  && <TemplateEditorModal templateId={editorId} onClose={() => { setEditorId(null); fetch(); }} />}
      {fromTpl   && <FromTemplateModal template={fromTpl} onClose={() => setFromTpl(null)} onCreated={handleProjectCreated} />}
      {deleteTemplateConfirm && (
        <DeleteConfirmModal
          title={deleteTemplateConfirm.name}
          description="All template tasks and configuration will be permanently deleted."
          onClose={() => setDeleteTemplateConfirm(null)}
          onConfirm={doDeleteTemplate}
          busy={deleteTemplateBusy}
        />
      )}
    </div>
  );
}
