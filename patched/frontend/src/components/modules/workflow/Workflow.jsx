// ============================================================
// DSS PLM — Workflow Engine
// Approval routing templates + active workflow instances
// ============================================================
import React, { useState, useCallback, useEffect } from 'react';
import { workflowAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useSocket } from '../../../hooks/useSocket';
import { MultiUserSuggest } from '../../common/UserSuggest';

const STEP_TYPES          = ['SEQUENTIAL', 'PARALLEL'];
const REJECTION_BEHAVIORS = ['RETURN_TO_DRAFT', 'RETURN_TO_PREVIOUS_STEP', 'CANCEL_WORKFLOW'];
const DOC_TYPES           = ['SOP', 'WI', 'Specification', 'Drawing', 'Report', 'CAPA', 'ECO', 'Manual', 'All'];

const STATUS_COLOR = {
  ACTIVE:    '#3182ce',
  APPROVED:  '#38a169',
  REJECTED:  '#e53e3e',
  PENDING:   '#a0aec0',
  COMPLETED: '#276749',
  CANCELLED: '#a0aec0',
};

export default function Workflow() {
  const { addToast } = useToast();
  const [workflows, setWorkflows]               = useState([]);
  const [instances, setInstances]               = useState([]);
  const [loading, setLoading]                   = useState(true);
  const [activeTab, setActiveTab]               = useState('instances');
  const [viewInst, setViewInst]                 = useState(null);
  const [showTemplateModal, setShowTemplateModal] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [wRes, iRes] = await Promise.all([workflowAPI.list(), workflowAPI.instances()]);
      setWorkflows(wRes.data || []);
      setInstances(iRes.data || []);
    } catch { addToast('Failed to load workflow data', 'error'); }
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Real-time: refresh when any workflow is updated
  useSocket('workflow:updated', useCallback(updated => {
    setInstances(p => p.map(x => x.id === updated.id ? updated : x));
    setViewInst(prev => prev?.id === updated.id ? updated : prev);
  }, []));

  const activeInstances    = instances.filter(i => i.status === 'ACTIVE');
  const completedInstances = instances.filter(i => i.status === 'COMPLETED');
  const rejectedInstances  = instances.filter(i => i.status === 'REJECTED');

  return (
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">Workflow Engine</div>
          <div className="module-subtitle">Approval routing — {activeInstances.length} active, {completedInstances.length} completed</div>
        </div>
        <div className="header-actions">
          <button className="btn btn-secondary btn-sm" onClick={fetchData}>↺ Refresh</button>
          <button className="btn btn-primary btn-sm" onClick={() => setShowTemplateModal(true)}>+ New Template</button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
        <div className="stat-card blue">
          <div className="stat-label">Active Workflows</div>
          <div className="stat-value">{activeInstances.length}</div>
          <div className="stat-sub">Awaiting decisions</div>
        </div>
        <div className="stat-card green">
          <div className="stat-label">Completed</div>
          <div className="stat-value">{completedInstances.length}</div>
          <div className="stat-sub">Successfully approved</div>
        </div>
        <div className="stat-card red">
          <div className="stat-label">Rejected</div>
          <div className="stat-value">{rejectedInstances.length}</div>
          <div className="stat-sub">Returned to draft</div>
        </div>
        <div className="stat-card orange">
          <div className="stat-label">Templates</div>
          <div className="stat-value">{workflows.length}</div>
          <div className="stat-sub">{workflows.filter(w => w.isDefault).length} default</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs">
        {[
          ['instances', 'Active Workflows'],
          ['templates', 'Templates'],
          ['history',   'History'],
        ].map(([t, l]) => (
          <button key={t} className={`tab${activeTab === t ? ' active' : ''}`} onClick={() => setActiveTab(t)}>
            {l}
            {t === 'instances' && activeInstances.length > 0 && (
              <span className="tab-count">{activeInstances.length}</span>
            )}
          </button>
        ))}
      </div>

      {loading ? <div className="page-loading"><div className="spinner" /></div> : (
        <>
          {/* Active Workflows */}
          {activeTab === 'instances' && (
            <div>
              {activeInstances.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">▶</span>
                  <div className="empty-state-title">No active workflow instances</div>
                  <div className="empty-state-sub">Submit a document for review from Document Management → Start Workflow tab</div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {activeInstances.map(inst => (
                    <WorkflowInstanceCard
                      key={inst.id}
                      inst={inst}
                      onView={() => setViewInst(inst)}
                      onRefresh={fetchData}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Templates */}
          {activeTab === 'templates' && (
            <div className="card">
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Template Name</th><th>Document Types</th><th>Steps</th>
                      <th>Default</th><th>Active</th><th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workflows.map(wf => (
                      <tr key={wf.id}>
                        <td style={{ fontWeight: 600 }}>{wf.name}</td>
                        <td style={{ fontSize: 12 }}>{(wf.documentTypes || []).join(', ') || 'All'}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {(wf.steps || []).map((s, i) => (
                              <span key={i} style={{ fontSize: 11, background: 'var(--active-bg)', color: 'var(--primary)', padding: '1px 6px', borderRadius: 2, border: '1px solid var(--border)' }}>
                                {i + 1}. {typeof s === 'string' ? s : s.stepName}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td>{wf.isDefault ? <span className="badge badge-approved">Default</span> : <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>—</span>}</td>
                        <td>{wf.active ? <span className="badge badge-released">Active</span> : <span className="badge badge-obsolete">Inactive</span>}</td>
                        <td><button className="btn-icon" title="Edit">✏</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* History */}
          {activeTab === 'history' && (
            <div className="card">
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Instance</th><th>Document</th><th>Template</th>
                      <th>Status</th><th>Initiated By</th><th>Started</th><th>Completed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {instances.map(inst => (
                      <tr key={inst.id} style={{ cursor: 'pointer' }} onClick={() => setViewInst(inst)}>
                        <td className="id-cell">{inst.id}</td>
                        <td style={{ fontSize: 12 }}>
                          <div style={{ fontWeight: 500 }}>{inst.documentNumber}</div>
                          <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>{inst.documentTitle}</div>
                        </td>
                        <td style={{ fontSize: 12 }}>{inst.templateName}</td>
                        <td>
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: `${STATUS_COLOR[inst.status] || '#a0aec0'}22`, color: STATUS_COLOR[inst.status] || '#a0aec0', border: `1px solid ${STATUS_COLOR[inst.status] || '#a0aec0'}55` }}>
                            {inst.status}
                          </span>
                        </td>
                        <td style={{ fontSize: 12 }}>{inst.initiatedBy}</td>
                        <td style={{ fontSize: 12 }}>{inst.initiatedAt ? new Date(inst.initiatedAt).toLocaleDateString() : '—'}</td>
                        <td style={{ fontSize: 12 }}>{inst.completedAt ? new Date(inst.completedAt).toLocaleDateString() : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {viewInst && (
        <WorkflowDetailModal
          inst={viewInst}
          onClose={() => setViewInst(null)}
          onRefresh={() => { fetchData(); setViewInst(null); }}
          onUpdated={updated => {
            setInstances(p => p.map(x => x.id === updated.id ? updated : x));
            setViewInst(updated);
          }}
        />
      )}
      {showTemplateModal && (
        <WorkflowTemplateModal
          onClose={() => setShowTemplateModal(false)}
          onSaved={() => { setShowTemplateModal(false); fetchData(); addToast('Template saved', 'success'); }}
        />
      )}
    </div>
  );
}

// ── Workflow Instance Card (list view) ────────────────────────
function WorkflowInstanceCard({ inst, onView, onRefresh }) {
  const { addToast } = useToast();
  const [decisionModal, setDecisionModal] = useState(null); // { decision }
  const activeStep = inst.steps?.[inst.currentStepIndex];
  const isOverdue  = activeStep?.dueAt && new Date(activeStep.dueAt) < new Date();

  const submitDecision = async (decision, comment) => {
    try {
      await workflowAPI.decide(inst.id, inst.currentStepIndex, { decision, comment });
      addToast(
        decision === 'APPROVED'
          ? `✅ Step "${activeStep?.stepName}" approved`
          : decision === 'REJECTED'
          ? `❌ Step rejected — document returned to draft`
          : `↩ Abstained from step "${activeStep?.stepName}"`,
        decision === 'REJECTED' ? 'warning' : 'success'
      );
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to record decision', 'error');
    }
  };

  return (
    <div className="card">
      <div className="card-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--primary)' }}>{inst.documentNumber}</span>
          <span style={{ fontWeight: 600, fontSize: 13 }}>{inst.documentTitle}</span>
          {isOverdue && <span className="badge badge-critical">OVERDUE</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Template: {inst.templateName}</span>
          <button className="btn btn-secondary btn-sm" onClick={onView}>Details</button>
        </div>
      </div>

      <div className="card-body">
        {/* Step progress bar */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, marginBottom: 16, overflowX: 'auto' }}>
          {(inst.steps || []).map((step, i) => {
            const isCurrent = i === inst.currentStepIndex;
            const isDone    = step.status === 'APPROVED';
            const isRejected = step.status === 'REJECTED';
            return (
              <React.Fragment key={i}>
                <div style={{
                  minWidth: 100, padding: '8px 10px', textAlign: 'center', fontSize: 11,
                  background: isCurrent ? '#ebf8ff' : isDone ? '#f0fff4' : isRejected ? '#fff5f5' : 'white',
                  border: `1px solid ${isCurrent ? '#3182ce' : isDone ? '#38a169' : isRejected ? '#fc8181' : 'var(--border)'}`,
                  flex: 1,
                }}>
                  <div style={{ fontWeight: 700, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.3, marginBottom: 2, color: isCurrent ? '#3182ce' : isDone ? '#38a169' : isRejected ? '#e53e3e' : 'var(--text-muted)' }}>
                    {isDone ? '✓ ' : isRejected ? '✗ ' : ''}{isCurrent ? '▶ ' : ''}Step {i + 1}
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 2 }}>{step.stepName}</div>
                  <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{(step.assigneeNames || []).join(', ') || '—'}</div>
                  {isCurrent && step.dueAt && (
                    <div style={{ fontSize: 10, marginTop: 2, color: isOverdue ? 'var(--danger)' : 'var(--text-muted)' }}>
                      Due: {new Date(step.dueAt).toLocaleDateString()}
                    </div>
                  )}
                </div>
                {i < (inst.steps || []).length - 1 && (
                  <div style={{ width: 20, height: 2, background: isDone ? '#38a169' : 'var(--border)', flexShrink: 0 }} />
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Action buttons for active step */}
        {activeStep && inst.status === 'ACTIVE' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid var(--border-light)' }}>
            <div style={{ fontSize: 13 }}>
              <strong>Current step:</strong> {activeStep.stepName}
              <span style={{ color: 'var(--text-muted)', marginLeft: 8 }}>
                Assigned to: {(activeStep.assigneeNames || []).join(', ') || 'All'}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-success btn-sm"
                onClick={() => setDecisionModal({ decision: 'APPROVED' })}
              >
                ✓ Approve
              </button>
              <button
                className="btn btn-danger btn-sm"
                onClick={() => setDecisionModal({ decision: 'REJECTED' })}
              >
                ✗ Reject
              </button>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setDecisionModal({ decision: 'ABSTAINED' })}
              >
                ↩ Abstain
              </button>
            </div>
          </div>
        )}
      </div>

      {decisionModal && (
        <DecisionModal
          decision={decisionModal.decision}
          stepName={activeStep?.stepName || ''}
          documentNumber={inst.documentNumber}
          onConfirm={comment => { submitDecision(decisionModal.decision, comment); setDecisionModal(null); }}
          onCancel={() => setDecisionModal(null)}
        />
      )}
    </div>
  );
}

// ── Decision Modal (replaces browser prompt) ──────────────────
function DecisionModal({ decision, stepName, documentNumber, onConfirm, onCancel }) {
  const [comment, setComment] = useState('');
  const requiresComment = decision === 'REJECTED' || decision === 'ABSTAINED';
  const canSubmit = requiresComment ? comment.trim().length > 0 : true;

  const COLOR = { APPROVED: '#38a169', REJECTED: '#e53e3e', ABSTAINED: '#718096' };
  const ICON  = { APPROVED: '✓', REJECTED: '✗', ABSTAINED: '↩' };
  const color = COLOR[decision] || '#718096';

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && canSubmit) { e.preventDefault(); onConfirm(comment); }
    if (e.key === 'Escape') onCancel();
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onCancel()}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 460 }}>
        <div className="modal-header" style={{ background: color }}>
          <span className="modal-title">{ICON[decision]} {decision} — {stepName}</span>
          <button className="modal-close" onClick={onCancel}>✕</button>
        </div>
        <div className="modal-body">
          <div style={{ marginBottom: 14, fontSize: 13 }}>
            <strong>Document:</strong> {documentNumber}
            <br />
            <strong>Step:</strong> {stepName}
          </div>

          {decision === 'REJECTED' && (
            <div style={{ padding: '8px 12px', background: '#fff5f5', border: '1px solid #fc8181', borderRadius: 6, marginBottom: 12, fontSize: 12, color: '#c53030' }}>
              ⚠ Rejecting will return the document to <strong>Draft</strong> state and cancel this workflow.
            </div>
          )}
          {decision === 'APPROVED' && (
            <div style={{ padding: '8px 12px', background: '#f0fff4', border: '1px solid #9ae6b4', borderRadius: 6, marginBottom: 12, fontSize: 12, color: '#276749' }}>
              ✅ Approving advances to the next step (or completes the workflow if this is the final step).
            </div>
          )}

          <div className="form-group">
            <label className="form-label">
              Comment{requiresComment ? <span className="required"> *</span> : <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}> (optional)</span>}
            </label>
            <textarea
              className="form-textarea"
              style={{ minHeight: 70 }}
              value={comment}
              autoFocus
              placeholder={
                decision === 'REJECTED'   ? 'Required — explain why you are rejecting this step…'
                : decision === 'ABSTAINED' ? 'Required — explain why you are abstaining…'
                : 'Optional — add an approval note or condition…'
              }
              onChange={e => setComment(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary btn-sm" onClick={onCancel}>Cancel</button>
          <button
            className="btn btn-sm"
            style={{ background: color, color: 'white', border: 'none', opacity: canSubmit ? 1 : 0.5 }}
            disabled={!canSubmit}
            onClick={() => onConfirm(comment)}
          >
            {ICON[decision]} Confirm {decision}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Workflow Detail Modal ─────────────────────────────────────
function WorkflowDetailModal({ inst, onClose, onRefresh, onUpdated }) {
  const { addToast } = useToast();
  const [decisionModal, setDecisionModal] = useState(null);
  const activeStep = inst.steps?.[inst.currentStepIndex];

  const submitDecision = async (decision, comment) => {
    try {
      const { data: updated } = await workflowAPI.decide(inst.id, inst.currentStepIndex, { decision, comment });
      addToast(
        decision === 'APPROVED'
          ? `✅ Step "${activeStep?.stepName}" approved`
          : decision === 'REJECTED'
          ? '❌ Workflow rejected — document returned to draft'
          : `↩ Abstained`,
        decision === 'REJECTED' ? 'warning' : 'success'
      );
      onUpdated(updated);
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to record decision', 'error');
    }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-header">
          <div className="modal-title">▶ Workflow — {inst.documentNumber}</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 99, background: `${STATUS_COLOR[inst.status] || '#a0aec0'}22`, color: STATUS_COLOR[inst.status] || '#a0aec0', border: `1px solid ${STATUS_COLOR[inst.status] || '#a0aec0'}55`, alignSelf: 'center' }}>
              {inst.status}
            </span>
            <button className="modal-close" onClick={onClose}>✕</button>
          </div>
        </div>
        <div className="modal-body">
          {/* Summary */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 20, padding: '12px 14px', background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 6 }}>
            {[
              ['Document',    `${inst.documentNumber} — ${inst.documentTitle}`],
              ['Template',    inst.templateName],
              ['Initiated By', inst.initiatedBy],
              ['Started',     inst.initiatedAt ? new Date(inst.initiatedAt).toLocaleString() : '—'],
              ...(inst.completedAt ? [['Completed', new Date(inst.completedAt).toLocaleString()]] : []),
            ].map(([k, v]) => (
              <div key={k}>
                <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 2 }}>{k}</div>
                <div style={{ fontSize: 13, fontWeight: 500 }}>{v}</div>
              </div>
            ))}
          </div>

          {/* Action buttons — visible when workflow is ACTIVE */}
          {inst.status === 'ACTIVE' && activeStep && (
            <div style={{ padding: '12px 14px', background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 6, marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#2c5282', marginBottom: 8 }}>
                ▶ Current Step: {activeStep.stepName}
                <span style={{ fontWeight: 400, marginLeft: 8, fontSize: 12, color: '#4a5568' }}>
                  — Assigned to: {(activeStep.assigneeNames || []).join(', ') || 'All'}
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-success btn-sm" onClick={() => setDecisionModal({ decision: 'APPROVED' })}>✓ Approve this Step</button>
                <button className="btn btn-danger btn-sm"  onClick={() => setDecisionModal({ decision: 'REJECTED' })}>✗ Reject</button>
                <button className="btn btn-secondary btn-sm" onClick={() => setDecisionModal({ decision: 'ABSTAINED' })}>↩ Abstain</button>
              </div>
            </div>
          )}

          {/* Step details */}
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8 }}>
            Approval Steps
          </div>
          {(inst.steps || []).map((step, i) => {
            const isCurrent  = i === inst.currentStepIndex && inst.status === 'ACTIVE';
            const isDone     = step.status === 'APPROVED';
            const isRejected = step.status === 'REJECTED';
            const bg = isCurrent ? '#ebf8ff' : isDone ? '#f0fff4' : isRejected ? '#fff5f5' : '#f8f9fa';
            const bc = isCurrent ? '#bee3f8' : isDone ? '#c6f6d5' : isRejected ? '#fed7d7' : 'var(--border)';
            return (
              <div key={i} style={{ marginBottom: 10, border: `1px solid ${bc}`, borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ padding: '8px 12px', background: bg, borderBottom: `1px solid ${bc}`, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>
                    {isCurrent ? '▶ ' : isDone ? '✓ ' : isRejected ? '✗ ' : `${i + 1}. `}
                    Step {i + 1}: {step.stepName}
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{step.stepType}</span>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 99, background: `${STATUS_COLOR[step.status] || '#a0aec0'}22`, color: STATUS_COLOR[step.status] || '#a0aec0', border: `1px solid ${STATUS_COLOR[step.status] || '#a0aec0'}55` }}>
                      {step.status}
                    </span>
                  </div>
                </div>
                <div style={{ padding: '10px 12px' }}>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    Assignees: {(step.assigneeNames || []).join(', ') || '(anyone)'}
                    {step.requiredApprovals > 1 && ` · ${step.requiredApprovals} approvals required`}
                    {step.dueAt && (
                      <span style={{ marginLeft: 12, color: new Date(step.dueAt) < new Date() ? 'var(--danger)' : 'var(--text-muted)' }}>
                        Due: {new Date(step.dueAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {(step.decisions || []).length > 0 ? (
                    <div>
                      {step.decisions.map((d, j) => (
                        <div key={j} style={{ display: 'flex', gap: 10, padding: '5px 0', borderBottom: '1px solid var(--border-light)', fontSize: 12, alignItems: 'flex-start' }}>
                          <span style={{ fontWeight: 700, minWidth: 72, color: d.decision === 'APPROVED' ? '#38a169' : d.decision === 'REJECTED' ? '#e53e3e' : '#718096' }}>
                            {d.decision === 'APPROVED' ? '✓ ' : d.decision === 'REJECTED' ? '✗ ' : '↩ '}
                            {d.decision}
                          </span>
                          <span style={{ color: 'var(--text-secondary)' }}>{d.decidedBy}</span>
                          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{d.decidedAt ? new Date(d.decidedAt).toLocaleString() : '—'}</span>
                          {d.comment && (
                            <span style={{ fontStyle: 'italic', color: 'var(--text-secondary)', flex: 1 }}>"{d.comment}"</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>No decisions recorded yet</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Close</button>
          {inst.status !== 'ACTIVE' && (
            <button className="btn btn-primary btn-sm" onClick={onRefresh}>↺ Refresh</button>
          )}
        </div>
      </div>

      {decisionModal && (
        <DecisionModal
          decision={decisionModal.decision}
          stepName={activeStep?.stepName || ''}
          documentNumber={inst.documentNumber}
          onConfirm={comment => { submitDecision(decisionModal.decision, comment); setDecisionModal(null); }}
          onCancel={() => setDecisionModal(null)}
        />
      )}
    </div>
  );
}

// ── Workflow Template Modal ───────────────────────────────────
function WorkflowTemplateModal({ onClose, onSaved }) {
  const [form, setForm]     = useState({ name: '', desc: '', documentTypes: [], isDefault: false, steps: [] });
  const [newStep, setNewStep] = useState({
    stepName: '', stepType: 'SEQUENTIAL', assigneeType: 'USER',
    assigneeNames: [], requiredApprovals: 1,
    dueDateOffsetHours: 48, rejectionBehavior: 'RETURN_TO_DRAFT', requireComments: false,
  });
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const addStep = () => {
    if (!newStep.stepName.trim()) return;
    const step = {
      ...newStep,
      stepId:        `step_${String(form.steps.length + 1).padStart(2, '0')}`,
      assigneeNames: newStep.assigneeNames,
      assigneeIds:   [],
    };
    setForm(f => ({ ...f, steps: [...f.steps, step] }));
    setNewStep(s => ({ ...s, stepName: '', assigneeNames: [] }));
  };

  const handleSave = async () => {
    if (!form.name.trim() || form.steps.length === 0) {
      alert('Template name and at least one step are required');
      return;
    }
    try {
      await workflowAPI.create({
        ...form,
        steps:    form.steps.map(s => s.stepName),
        stepDefs: form.steps,
        active:   true,
      });
      onSaved();
    } catch (err) { alert(err.response?.data?.error || 'Save failed'); }
  };

  return (
    <div className="modal-overlay" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="modal modal-lg">
        <div className="modal-header">
          <div className="modal-title">▶ New Workflow Template</div>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Template Name <span className="required">*</span></label>
              <input className="form-input" value={form.name} onChange={e => set('name', e.target.value)} placeholder="e.g., Engineering Drawing Release Approval" />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Description</label>
              <textarea className="form-textarea" style={{ minHeight: 60 }} value={form.desc} onChange={e => set('desc', e.target.value)} placeholder="Purpose and applicability…" />
            </div>
            <div className="form-group">
              <label className="form-label">Applicable Document Types</label>
              <select className="form-select" multiple style={{ height: 90 }}
                onChange={e => set('documentTypes', Array.from(e.target.selectedOptions, o => o.value))}>
                {DOC_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
              <span className="form-hint">Hold Ctrl/Cmd to multi-select</span>
            </div>
            <div className="form-group">
              <label className="form-label">Options</label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, marginTop: 8 }}>
                <input type="checkbox" checked={form.isDefault} onChange={e => set('isDefault', e.target.checked)} />
                Set as default template
              </label>
            </div>
          </div>

          <div style={{ marginTop: 20, marginBottom: 8, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 1 }}>
            Approval Steps ({form.steps.length} added)
          </div>

          {form.steps.map((step, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', background: 'var(--bg)', border: '1px solid var(--border)', marginBottom: 4, borderRadius: 2 }}>
              <span style={{ background: 'var(--primary)', color: 'white', width: 22, height: 22, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>{i + 1}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{step.stepName}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {step.stepType} · {(step.assigneeNames || []).join(', ') || 'Anyone'} · SLA {step.dueDateOffsetHours}h · {step.requiredApprovals} approval(s)
                </div>
              </div>
              <button className="btn-icon" style={{ color: 'var(--danger)' }}
                onClick={() => setForm(f => ({ ...f, steps: f.steps.filter((_, j) => j !== i) }))}>
                ✕
              </button>
            </div>
          ))}

          {/* Add step form */}
          <div style={{ border: '1px dashed var(--border)', padding: 12, borderRadius: 4, marginTop: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>+ Add Approval Step</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <input className="form-input" placeholder="Step name *" value={newStep.stepName} onChange={e => setNewStep(s => ({ ...s, stepName: e.target.value }))} />
              <select className="form-select" value={newStep.stepType} onChange={e => setNewStep(s => ({ ...s, stepType: e.target.value }))}>
                {STEP_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div style={{ marginTop: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 4 }}>Assignees (who can approve this step)</div>
              <MultiUserSuggest
                values={newStep.assigneeNames}
                onChange={names => setNewStep(s => ({ ...s, assigneeNames: names }))}
                placeholder="Type a name to search users…"
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginTop: 8 }}>
              <div>
                <label className="form-label" style={{ fontSize: 11 }}>Required approvals</label>
                <input className="form-input" type="number" min={1} value={newStep.requiredApprovals} onChange={e => setNewStep(s => ({ ...s, requiredApprovals: parseInt(e.target.value) || 1 }))} />
              </div>
              <div>
                <label className="form-label" style={{ fontSize: 11 }}>SLA (hours)</label>
                <input className="form-input" type="number" min={0} value={newStep.dueDateOffsetHours} onChange={e => setNewStep(s => ({ ...s, dueDateOffsetHours: parseInt(e.target.value) || 48 }))} />
              </div>
              <div>
                <label className="form-label" style={{ fontSize: 11 }}>On rejection</label>
                <select className="form-select" value={newStep.rejectionBehavior} onChange={e => setNewStep(s => ({ ...s, rejectionBehavior: e.target.value }))}>
                  {REJECTION_BEHAVIORS.map(b => <option key={b} value={b}>{b.replace(/_/g, ' ')}</option>)}
                </select>
              </div>
            </div>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={newStep.requireComments} onChange={e => setNewStep(s => ({ ...s, requireComments: e.target.checked }))} />
                Require comment on approval
              </label>
              <button className="btn btn-secondary btn-sm" onClick={addStep} disabled={!newStep.stepName.trim()}>+ Add Step</button>
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary btn-sm" onClick={handleSave} disabled={!form.name.trim() || form.steps.length === 0}>
            Save Template
          </button>
        </div>
      </div>
    </div>
  );
}
