// ============================================================
// DSS PLM — Quality / NCR Module
// Real-time Document ↔ NCR ↔ CAPA chain
// Configurable: edit src/config/modules/quality.config.js to change
//   severities, dispositions, statuses, or badge classes.
// ============================================================
import React, { useState, useCallback, useEffect } from 'react';
import { ncrsAPI, usersAPI, capaAPI, documentsAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useSocket } from '../../../hooks/useSocket';
import { PartSuggest, CAPASuggest, MultiDocSuggest } from '../../common/ItemSuggest';
import QUALITY_CONFIG from '../../../config/modules/quality.config';
import DeleteConfirmModal from '../../shared/DeleteConfirmModal';

// ── All configurable constants come from quality.config.js ────
const { SEVERITIES, DISPOSITIONS, STATUSES, SEV_MAP, STAT_MAP, LC_COLOR } = QUALITY_CONFIG;

export default function Quality({ openItemId, onOpenDetail }) {
  const { addToast } = useToast();
  const [ncrs, setNcrs]               = useState([]);
  const [loading, setLoading]         = useState(true);
  const [filters, setFilters]         = useState({ q:'', status:'all', severity:'all' });
  const [showModal, setShowModal]     = useState(false);
  const [editNcr, setEditNcr]         = useState(null);
  const [viewNcr, setViewNcr]         = useState(null);
  const [users, setUsers]             = useState([]);
  const [page, setPage]               = useState(1);
  const [creatingCapa,  setCreatingCapa]  = useState(false);
  const [deleteTarget,  setDeleteTarget]  = useState(null);
  const PER_PAGE = 12;

  const fetchNcrs = useCallback(async () => {
    setLoading(true);
    try {
      const p = {};
      if (filters.q)                p.q        = filters.q;
      if (filters.status !== 'all') p.status   = filters.status;
      if (filters.severity !== 'all') p.severity = filters.severity;
      const { data } = await ncrsAPI.list(p);
      setNcrs(data); setPage(1);
    } catch { addToast('Failed to load NCRs','error'); }
    setLoading(false);
  }, [filters]);

  useEffect(() => { fetchNcrs(); }, [fetchNcrs]);
  useEffect(() => { usersAPI.list().then(r => setUsers(r.data)).catch(() => {}); }, []);

  // Real-time socket events
  useSocket('ncr:created',  useCallback(n => setNcrs(p => [n, ...p]), []));
  useSocket('ncr:updated',  useCallback(n => {
    setNcrs(p => p.map(x => x.id === n.id ? n : x));
    setViewNcr(prev => prev?.id === n.id ? n : prev);
  }, []));
  useSocket('ncr:deleted',  useCallback(({ id }) => setNcrs(p => p.filter(x => x.id !== id)), []));
  useSocket('ncr:auto-closed', useCallback(({ ncrId, capaNumber, message }) => {
    addToast(`${message}`, 'success');
    setNcrs(p => p.map(x => x.id === ncrId ? { ...x, status: 'closed' } : x));
    setViewNcr(prev => prev?.id === ncrId ? { ...prev, status: 'closed' } : prev);
  }, [addToast]));

  useEffect(() => {
    if (!openItemId || !ncrs.length) return;
    const found = ncrs.find(n => n.id === openItemId);
    if (found) setViewNcr(found);
  }, [openItemId, ncrs]);

  const createCapaFromNcr = async (ncr) => {
    setCreatingCapa(true);
    try {
      const { data: newCapa } = await capaAPI.create({
        title:       `CAPA for NCR ${ncr.id}: ${ncr.title}`,
        type:        'Corrective',
        source:      'NCR',
        severity:    ncr.severity,
        ncrId:       ncr.id,
        description: ncr.description || '',
        // Link the same documents so CAPA → docs chain is established immediately
        linkedDocuments: Array.isArray(ncr.linkedDocuments) ? ncr.linkedDocuments : [],
      });
      const capaRef = newCapa.capaNumber || newCapa.id;
      await ncrsAPI.update(ncr.id, { linkedCapa: capaRef });
      addToast(`${capaRef} created and linked to ${ncr.id}`, 'success');
      setViewNcr(null);
      fetchNcrs();
    } catch { addToast('Failed to create CAPA','error'); }
    setCreatingCapa(false);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await ncrsAPI.delete(deleteTarget.id);
      setNcrs(p => p.filter(x => x.id !== deleteTarget.id));
      if (viewNcr?.id === deleteTarget.id) setViewNcr(null);
      setDeleteTarget(null);
      addToast('NCR deleted', 'success');
    } catch { addToast('Delete failed', 'error'); }
  };

  const pagNCRs    = ncrs.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const totalPages = Math.ceil(ncrs.length / PER_PAGE);

  return (
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">Quality / Non-Conformance Reports</div>
          <div className="module-subtitle">NCR tracking — Document → NCR → CAPA real-time chain</div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot" />Live</span>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditNcr(null); setShowModal(true); }}>+ New NCR</button>
        </div>
      </div>

      {/* Stats */}
      <div className="stats-grid" style={{ gridTemplateColumns:'repeat(4,1fr)', marginBottom:16 }}>
        {[{l:'Open',s:'open',c:'red'},{l:'Investigating',s:'investigating',c:'orange'},{l:'Pending',s:'pending_disposition',c:'purple'},{l:'Closed',s:'closed',c:'green'}].map(x => (
          <div key={x.s} className={`stat-card ${x.c}`} style={{ cursor:'pointer' }}
            onClick={() => setFilters(f => ({ ...f, status: f.status === x.s ? 'all' : x.s }))}>
            <div className="stat-label">{x.l}</div>
            <div className="stat-value">{ncrs.filter(n => n.status === x.s).length}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="filters-bar">
        <div className="filter-input-wrap">
          <span style={{ fontSize:14, color:'var(--text-muted)' }}>&#128269;</span>
          <input placeholder="Search NCRs..." value={filters.q} onChange={e => setFilters(f => ({ ...f, q: e.target.value }))} />
        </div>
        <select className="filter-select" value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}>
          <option value="all">All Status</option>
          {STATUSES.map(s => <option key={s} value={s}>{s.replace('_',' ')}</option>)}
        </select>
        <select className="filter-select" value={filters.severity} onChange={e => setFilters(f => ({ ...f, severity: e.target.value }))}>
          <option value="all">All Severity</option>
          {SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <span className="filter-count">{ncrs.length} NCRs</span>
      </div>

      {/* Table */}
      <div className="card">
        <div className="table-wrap">
          {loading ? <div className="page-loading"><div className="spinner" /></div>
          : pagNCRs.length === 0 ? (
            <div className="empty-state">
              <span className="empty-state-icon">✓</span>
              <div className="empty-state-title">No NCRs found</div>
            </div>
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>NCR ID</th><th>Title</th><th>Severity</th><th>Status</th>
                  <th>Part</th><th>Qty</th><th>Disposition</th><th>Linked Docs</th>
                  <th>Linked CAPA</th><th>Assignee</th><th>Date</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagNCRs.map(ncr => (
                  <tr key={ncr.id} onClick={() => setViewNcr(ncr)}>
                    <td className="id-cell">{ncr.id}</td>
                    <td className="truncate" style={{ maxWidth:200, fontWeight:600 }}>{ncr.title}</td>
                    <td><span className={`badge ${SEV_MAP[ncr.severity] || 'badge-medium'}`}>{ncr.severity}</span></td>
                    <td><span className={`badge ${STAT_MAP[ncr.status] || 'badge-draft'}`}>{ncr.status?.replace('_',' ')}</span></td>
                    <td style={{ fontFamily:'var(--font-mono)', fontSize:11, color:'var(--primary)' }}>{ncr.partId || '—'}</td>
                    <td style={{ fontSize:13 }}>{ncr.qty}</td>
                    <td style={{ fontSize:12 }}>{ncr.disposition}</td>
                    <td>
                      {(ncr.linkedDocuments || []).length > 0
                        ? <span style={{ fontFamily:'var(--font-mono)', fontSize:11, color:'#3182ce' }}>
                            📄 {ncr.linkedDocuments.length} doc{ncr.linkedDocuments.length > 1 ? 's' : ''}
                          </span>
                        : <span style={{ color:'var(--text-muted)', fontSize:11 }}>—</span>}
                    </td>
                    <td>
                      {ncr.linkedCapa
                        ? <span style={{ fontFamily:'var(--font-mono)', fontSize:11, color:'#d69e2e', fontWeight:600 }}>⚡ {ncr.linkedCapa}</span>
                        : <span style={{ color:'var(--text-muted)', fontSize:11 }}>—</span>}
                    </td>
                    <td style={{ fontSize:12 }}>{ncr.assignee || '—'}</td>
                    <td style={{ fontSize:11, fontFamily:'var(--font-mono)', color:'var(--text-muted)' }}>{ncr.date}</td>
                    <td onClick={e => e.stopPropagation()}>
                      <div style={{ display:'flex', gap:3 }}>
                        <button className="btn-icon" title="View" onClick={() => setViewNcr(ncr)}>◉</button>
                        <button className="btn-icon" title="Open full page" onClick={() => onOpenDetail?.(ncr)}>⤢</button>
                        <button className="btn-icon" title="Edit" onClick={() => { setEditNcr(ncr); setShowModal(true); }}>✏</button>
                        <button className="btn-icon" title="Delete" style={{ color:'var(--danger)' }} onClick={() => setDeleteTarget(ncr)}>🗑</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {totalPages > 1 && (
          <div style={{ padding:'10px 14px', borderTop:'1px solid var(--border-light)' }}>
            <div className="pagination">
              <button className="page-btn" disabled={page === 1} onClick={() => setPage(1)}>«</button>
              <button className="page-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>‹</button>
              {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => i + 1).map(p => (
                <button key={p} className={`page-btn${p === page ? ' active' : ''}`} onClick={() => setPage(p)}>{p}</button>
              ))}
              <button className="page-btn" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>›</button>
            </div>
          </div>
        )}
      </div>

      {showModal && (
        <NCRModal ncr={editNcr} users={users}
          onClose={() => setShowModal(false)}
          onSaved={() => { setShowModal(false); fetchNcrs(); }} />
      )}
      {viewNcr && (
        <NCRDetailModal
          ncr={viewNcr}
          onClose={() => setViewNcr(null)}
          onEdit={() => { setEditNcr(viewNcr); setViewNcr(null); setShowModal(true); }}
          onCreateCapa={() => createCapaFromNcr(viewNcr)}
          creatingCapa={creatingCapa}
          SEV_MAP={SEV_MAP}
          STAT_MAP={STAT_MAP}
          LC_COLOR={LC_COLOR}
        />
      )}
      {deleteTarget && (
        <DeleteConfirmModal
          itemLabel={`NCR ${deleteTarget.id} — ${deleteTarget.title}`}
          onConfirm={handleDeleteConfirm}
          onClose={() => setDeleteTarget(null)}
        />
      )}
    </div>
  );
}

// ── NCR Detail Modal ──────────────────────────────────────────
function NCRDetailModal({ ncr, onClose, onEdit, onCreateCapa, creatingCapa, SEV_MAP, STAT_MAP, LC_COLOR }) {
  const { addToast } = useToast();
  const [activeTab, setActiveTab]         = useState('overview');
  const [ncrDetail, setNcrDetail]         = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [qualityChains, setQualityChains] = useState({}); // docId → chain

  // Load full NCR detail (with linked doc details + CAPA detail)
  useEffect(() => {
    if (!ncr?.id) return;
    setLoadingDetail(true);
    ncrsAPI.get(ncr.id)
      .then(r => setNcrDetail(r.data))
      .catch(() => addToast('Could not load NCR details','error'))
      .finally(() => setLoadingDetail(false));
  }, [ncr?.id]);

  // Fetch quality chain for each linked document
  useEffect(() => {
    const docs = ncrDetail?.linkedDocuments || [];
    docs.forEach(docId => {
      if (qualityChains[docId]) return;
      documentsAPI.qualityChain(docId)
        .then(r => setQualityChains(prev => ({ ...prev, [docId]: r.data })))
        .catch(() => {});
    });
  }, [ncrDetail?.linkedDocuments]);

  const detail = ncrDetail || ncr;
  const linkedDocs   = detail?.linkedDocumentDetails || [];
  const linkedDocIds = detail?.linkedDocuments || [];
  const capaDetail   = detail?.linkedCapaDetail || null;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-xl" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">✓ NCR: {detail.id}</span>
          <div style={{ display:'flex', gap:8 }}>
            <button className="btn btn-sm btn-secondary" style={{ color:'white', borderColor:'rgba(255,255,255,0.3)', background:'rgba(255,255,255,0.1)' }} onClick={onEdit}>Edit</button>
            <button className="modal-close" onClick={onClose}>✕</button>
          </div>
        </div>

        {/* Tabs */}
        <div className="tabs" style={{ padding:'0 20px', borderBottom:'1px solid var(--border-light)' }}>
          {[['overview','Overview'],['chain','Quality Chain'],['docs',`Linked Docs (${linkedDocIds.length})`]].map(([t,l]) => (
            <button key={t} className={`tab${activeTab === t ? ' active' : ''}`} onClick={() => setActiveTab(t)}>{l}</button>
          ))}
        </div>

        <div className="modal-body">

          {/* ── OVERVIEW TAB ── */}
          {activeTab === 'overview' && (
            <div>
              <div style={{ display:'flex', gap:8, marginBottom:16, flexWrap:'wrap' }}>
                <span className={`badge ${SEV_MAP[detail.severity] || 'badge-medium'}`}>{detail.severity}</span>
                <span className={`badge ${STAT_MAP[detail.status] || 'badge-draft'}`}>{detail.status?.replace('_',' ')}</span>
              </div>
              <h3 style={{ fontSize:16, fontWeight:700, marginBottom:16 }}>{detail.title}</h3>
              {[
                ['Part No.',      detail.partId || '—'],
                ['Qty Affected',  detail.qty],
                ['Disposition',   detail.disposition],
                ['Assignee',      detail.assignee || '—'],
                ['Date',          detail.date],
              ].map(([k,v]) => (
                <div key={k} className="form-row">
                  <div className="form-row-label">{k}</div>
                  <div className="form-row-value">{v}</div>
                </div>
              ))}
              <div className="form-row">
                <div className="form-row-label">Linked CAPA</div>
                <div className="form-row-value">
                  {detail.linkedCapa ? (
                    <div>
                      <span style={{ fontFamily:'var(--font-mono)', fontSize:12, background:'#fffbeb', border:'1px solid #d69e2e', borderRadius:3, padding:'2px 8px', color:'#d69e2e', fontWeight:600 }}>
                        ⚡ {detail.linkedCapa}
                      </span>
                      {capaDetail && (
                        <div style={{ marginTop:6, padding:'8px 10px', background:'#fffbeb', border:'1px solid #d69e2e', borderRadius:4, fontSize:12 }}>
                          <div><strong>{capaDetail.capaNumber}</strong> — {capaDetail.title}</div>
                          <div style={{ marginTop:3, display:'flex', gap:12 }}>
                            <span>Status: <strong>{capaDetail.status}</strong></span>
                            <span>Phase: <strong>{capaDetail.phase}</strong></span>
                            {capaDetail.actualCloseDate && <span>Closed: <strong>{capaDetail.actualCloseDate}</strong></span>}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <span style={{ color:'var(--text-muted)', fontSize:12 }}>— No CAPA linked</span>
                  )}
                </div>
              </div>
              <div className="form-row">
                <div className="form-row-label">Description</div>
                <div className="form-row-value">{detail.description || '—'}</div>
              </div>
            </div>
          )}

          {/* ── QUALITY CHAIN TAB ── */}
          {activeTab === 'chain' && (
            <div>
              <div style={{ fontSize:12, color:'var(--text-muted)', marginBottom:16 }}>
                Real-time workflow chain: Documents used → NCR raised → CAPA initiated → Documents revised
              </div>

              {/* Chain visualization */}
              <div style={{ display:'flex', alignItems:'stretch', gap:0, flexWrap:'wrap', marginBottom:24 }}>
                {/* Documents node */}
                <ChainNode
                  icon="📄"
                  label="Documents"
                  color="#3182ce"
                  items={linkedDocs.length > 0 ? linkedDocs : (linkedDocIds.length > 0 ? linkedDocIds.map(id => ({ id, title: id })) : [])}
                  renderItem={d => (
                    <div key={d.id} style={{ padding:'6px 8px', background:'#ebf8ff', border:'1px solid #bee3f8', borderRadius:4, marginBottom:4 }}>
                      <div style={{ fontFamily:'var(--font-mono)', fontSize:11, fontWeight:700, color:'#3182ce' }}>{d.documentNumber || d.id}</div>
                      {d.title && d.title !== d.id && <div style={{ fontSize:11, color:'#4a5568' }}>{d.title}</div>}
                      {d.lifecycleState && (
                        <span style={{ fontSize:10, fontWeight:700, color: LC_COLOR[d.lifecycleState] || '#718096' }}>
                          {d.lifecycleState.replace(/_/g,' ')}
                          {d.lifecycleState === 'under_change' && d.sourceCapaId ? ` ← CAPA` : ''}
                        </span>
                      )}
                    </div>
                  )}
                  emptyText="No documents linked"
                />
                <ChainArrow label="Defect found" />
                {/* NCR node */}
                <ChainNode
                  icon="⚠"
                  label="NCR"
                  color="#d69e2e"
                  items={[detail]}
                  renderItem={n => (
                    <div style={{ padding:'6px 8px', background:'#fffbeb', border:'1px solid #f6e05e', borderRadius:4 }}>
                      <div style={{ fontFamily:'var(--font-mono)', fontSize:11, fontWeight:700, color:'#d69e2e' }}>{n.id}</div>
                      <div style={{ fontSize:11, color:'#4a5568' }}>{n.title}</div>
                      <span className={`badge ${SEV_MAP[n.severity] || 'badge-medium'}`} style={{ fontSize:10 }}>{n.severity}</span>
                      <span style={{ marginLeft:6, fontSize:10, fontWeight:700 }}>{n.status?.replace('_',' ')}</span>
                    </div>
                  )}
                />
                <ChainArrow label="Repeated issue" />
                {/* CAPA node */}
                <ChainNode
                  icon="⚡"
                  label="CAPA"
                  color={capaDetail?.status === 'closed' ? '#276749' : '#805ad5'}
                  items={detail.linkedCapa ? [capaDetail || { id: detail.linkedCapa, capaNumber: detail.linkedCapa }] : []}
                  renderItem={c => (
                    <div style={{ padding:'6px 8px', background: c?.status === 'closed' ? '#f0fff4' : '#faf5ff', border:`1px solid ${c?.status === 'closed' ? '#c6f6d5' : '#d6bcfa'}`, borderRadius:4 }}>
                      <div style={{ fontFamily:'var(--font-mono)', fontSize:11, fontWeight:700, color: c?.status === 'closed' ? '#276749' : '#805ad5' }}>{c?.capaNumber || c?.id}</div>
                      {c?.title && <div style={{ fontSize:11, color:'#4a5568' }}>{c.title}</div>}
                      {c?.status && <span style={{ fontSize:10, fontWeight:700, color: c.status === 'closed' ? '#276749' : '#805ad5' }}>{c.status} — {c.phase || ''}</span>}
                    </div>
                  )}
                  emptyText="No CAPA linked yet"
                />
                <ChainArrow label="CAPA closed" />
                {/* Revised document node */}
                <ChainNode
                  icon="📋"
                  label="Revised Docs"
                  color={capaDetail?.status === 'closed' ? '#276749' : '#a0aec0'}
                  items={linkedDocs.filter(d => d.sourceCapaId || d.lifecycleState === 'under_change')}
                  renderItem={d => (
                    <div key={d.id} style={{ padding:'6px 8px', background:'#f0fff4', border:'1px solid #c6f6d5', borderRadius:4, marginBottom:4 }}>
                      <div style={{ fontFamily:'var(--font-mono)', fontSize:11, fontWeight:700, color:'#276749' }}>{d.documentNumber || d.id}</div>
                      <div style={{ fontSize:10, color:'#276749', fontWeight:600 }}>
                        {d.rev || ''} — {d.lifecycleState?.replace(/_/g,' ')}
                      </div>
                    </div>
                  )}
                  emptyText={capaDetail?.status === 'closed' ? 'Revision created' : 'Pending CAPA closure'}
                />
              </div>

              {/* Auto-closed banner */}
              {detail.status === 'closed' && detail.linkedCapa && (
                <div style={{ padding:'10px 14px', background:'#f0fff4', border:'1px solid #c6f6d5', borderRadius:6, fontSize:13 }}>
                  ✅ <strong>NCR Closed</strong> — Auto-closed when CAPA <strong>{detail.linkedCapa}</strong> was resolved.
                </div>
              )}
            </div>
          )}

          {/* ── LINKED DOCS TAB ── */}
          {activeTab === 'docs' && (
            <div>
              {loadingDetail && <div style={{ fontSize:13, color:'var(--text-muted)', padding:16 }}>Loading document details…</div>}
              {linkedDocIds.length === 0 ? (
                <div className="empty-state">
                  <span className="empty-state-icon">📄</span>
                  <div className="empty-state-title">No documents linked</div>
                  <div className="empty-state-sub">Edit this NCR to link documents that were in use when this defect occurred.</div>
                </div>
              ) : (
                <div>
                  {linkedDocs.length > 0 ? linkedDocs.map(doc => (
                    <div key={doc.id} style={{ padding:'12px 14px', background:'var(--bg)', border:'1px solid var(--border)', borderRadius:6, marginBottom:8 }}>
                      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                        <div>
                          <span style={{ fontFamily:'var(--font-mono)', fontSize:12, fontWeight:700, color:'#3182ce' }}>{doc.documentNumber || doc.id}</span>
                          <span style={{ marginLeft:10, fontSize:13, fontWeight:500 }}>{doc.title}</span>
                        </div>
                        <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                          <span style={{ fontSize:11, color:'#718096' }}>{doc.type}</span>
                          <span style={{ fontSize:10, fontWeight:700, padding:'2px 8px', borderRadius:99, background:`${LC_COLOR[doc.lifecycleState] || '#718096'}22`, color: LC_COLOR[doc.lifecycleState] || '#718096' }}>
                            {doc.lifecycleState?.replace(/_/g,' ')}
                          </span>
                        </div>
                      </div>
                      {doc.lifecycleState === 'under_change' && (
                        <div style={{ marginTop:6, padding:'4px 8px', background:'#fff5f5', border:'1px solid #fc8181', borderRadius:3, fontSize:11, color:'#c53030', fontWeight:600 }}>
                          🔄 Under Change — Revision required{doc.sourceCapaId ? ` by CAPA ${doc.sourceCapaId}` : ''}
                        </div>
                      )}
                      {qualityChains[doc.id] && (
                        <div style={{ marginTop:8, paddingTop:8, borderTop:'1px solid var(--border-light)', fontSize:12 }}>
                          {qualityChains[doc.id].ncrs?.length > 0 && (
                            <span style={{ color:'#d69e2e', marginRight:12 }}>
                              ⚠ {qualityChains[doc.id].ncrs.length} NCR(s)
                            </span>
                          )}
                          {qualityChains[doc.id].capas?.length > 0 && (
                            <span style={{ color:'#805ad5' }}>
                              ⚡ {qualityChains[doc.id].capas.length} CAPA(s)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )) : linkedDocIds.map(id => (
                    <div key={id} style={{ padding:'10px 14px', background:'var(--bg)', border:'1px solid var(--border)', borderRadius:6, marginBottom:6 }}>
                      <span style={{ fontFamily:'var(--font-mono)', fontSize:12, color:'#3182ce' }}>📄 {id}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
        <div className="modal-footer">
          {!detail.linkedCapa && (
            <button className="btn btn-sm" style={{ background:'#d69e2e', color:'white', border:'none' }}
              onClick={onCreateCapa} disabled={creatingCapa}>
              {creatingCapa ? 'Creating...' : '⚡ Create CAPA from NCR'}
            </button>
          )}
          <button className="btn btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

// ── Chain visualization helpers ───────────────────────────────
function ChainNode({ icon, label, color, items, renderItem, emptyText }) {
  return (
    <div style={{ flex:'1 1 160px', minWidth:140, border:`2px solid ${color}33`, borderRadius:8, padding:'10px 12px', background:`${color}08` }}>
      <div style={{ fontWeight:700, fontSize:11, color, textTransform:'uppercase', letterSpacing:0.8, marginBottom:8, display:'flex', alignItems:'center', gap:6 }}>
        <span>{icon}</span>{label}
      </div>
      {items.length > 0
        ? items.filter(Boolean).map((item, i) => <div key={item?.id || i}>{renderItem(item)}</div>)
        : <div style={{ fontSize:11, color:'var(--text-muted)', fontStyle:'italic' }}>{emptyText || 'None'}</div>
      }
    </div>
  );
}

function ChainArrow({ label }) {
  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', padding:'0 8px', minWidth:60 }}>
      <div style={{ fontSize:10, color:'var(--text-muted)', marginBottom:4, textAlign:'center', lineHeight:1.2 }}>{label}</div>
      <div style={{ fontSize:18, color:'#cbd5e0' }}>→</div>
    </div>
  );
}

// ── NCR Create / Edit Modal ───────────────────────────────────
function NCRModal({ ncr, users, onClose, onSaved }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({
    title:          ncr?.title          || '',
    severity:       ncr?.severity       || 'Major',
    status:         ncr?.status         || 'open',
    partId:         ncr?.partId         || '',
    qty:            ncr?.qty            || 1,
    disposition:    ncr?.disposition    || 'Hold',
    assignee:       ncr?.assignee       || '',
    assigneeId:     ncr?.assigneeId     || '',
    description:    ncr?.description    || '',
    date:           ncr?.date           || new Date().toISOString().slice(0, 10),
    linkedCapa:     ncr?.linkedCapa     || '',
    linkedDocuments: Array.isArray(ncr?.linkedDocuments)
      ? ncr.linkedDocuments
      : (ncr?.linkedDocuments ? [ncr.linkedDocuments] : []),
  });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.title) return;
    setSaving(true);
    try {
      if (ncr) await ncrsAPI.update(ncr.id, form);
      else     await ncrsAPI.create(form);
      addToast(ncr ? 'NCR updated' : 'NCR created', 'success');
      onSaved();
    } catch { addToast('Save failed','error'); }
    setSaving(false);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">✓ {ncr ? 'Edit NCR' : 'New NCR'}</span>
          <button className="modal-close" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Title <span className="required">*</span></label>
              <input className="form-input" value={form.title} onChange={e => set('title', e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label">Severity</label>
              <select className="form-select" value={form.severity} onChange={e => set('severity', e.target.value)}>
                {SEVERITIES.map(s => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Status</label>
              <select className="form-select" value={form.status} onChange={e => set('status', e.target.value)}>
                {STATUSES.map(s => <option key={s} value={s}>{s.replace('_',' ')}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Part Number</label>
              <PartSuggest value={form.partId} onChange={v => set('partId', v)} placeholder="Search part…" />
            </div>
            <div className="form-group">
              <label className="form-label">Quantity Affected</label>
              <input className="form-input" type="number" min={1} value={form.qty} onChange={e => set('qty', parseInt(e.target.value) || 1)} />
            </div>
            <div className="form-group">
              <label className="form-label">Disposition</label>
              <select className="form-select" value={form.disposition} onChange={e => set('disposition', e.target.value)}>
                {DISPOSITIONS.map(d => <option key={d}>{d}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Assignee</label>
              <select className="form-select" value={form.assigneeId}
                onChange={e => { const u = users.find(x => x.id === e.target.value); set('assigneeId', e.target.value); if (u) set('assignee', u.name); }}>
                <option value="">—</option>
                {users.filter(u => u.status === 'active').map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Date</label>
              <input className="form-input" type="date" value={form.date} onChange={e => set('date', e.target.value)} />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Description</label>
              <textarea className="form-textarea" rows={3} value={form.description} onChange={e => set('description', e.target.value)} />
            </div>
            <div className="form-group full-width">
              <label className="form-label">
                Linked Documents
                <span className="form-hint"> — Documents in use when this defect occurred (creates the Doc → NCR link)</span>
              </label>
              <MultiDocSuggest value={form.linkedDocuments} onChange={v => set('linkedDocuments', v)} />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Linked CAPA <span className="form-hint">(type to search)</span></label>
              <CAPASuggest value={form.linkedCapa} onChange={v => set('linkedCapa', v)} />
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={save} disabled={saving || !form.title}>
            {saving ? 'Saving...' : 'Save NCR'}
          </button>
        </div>
      </div>
    </div>
  );
}
