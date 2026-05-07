// ============================================================
// DSS PLM — Document Management Module
// Features: file upload, SHA-256 verify, version timeline,
//           inline preview, version comparison, check-in/out
// Configurable: edit src/config/modules/documents.config.js to change
//   statuses, doc types, lifecycle transitions, or form fields.
// ============================================================
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { documentsAPI, workflowAPI, ncrsAPI, capaAPI } from '../../../services/api';
import { useToast } from '../../../context/ToastContext';
import { useSocket } from '../../../hooks/useSocket';
import { useAuth } from '../../../context/AuthContext';
import DOCS_CONFIG from '../../../config/modules/documents.config';
import DeleteConfirmModal from '../../shared/DeleteConfirmModal';
import { openInGoogleWorkspace, googleAppLabel, isWorkspaceSupported, hasGoogleClientId } from '../../../services/googleWorkspace';

// ── All configurable constants come from documents.config.js ──
const { LIFECYCLE_STATES, DOC_TYPES, CONFIDENTIALITY, STATE_TRANSITIONS, STATE_COLOR, perPage: PER_PAGE } = DOCS_CONFIG;

function stateBadge(s) {
  const label = s?.replace(/_/g, ' ') || 'draft';
  return (
    <span style={{
      display:'inline-block', padding:'2px 10px', borderRadius:99,
      fontSize:11, fontWeight:700, textTransform:'capitalize',
      background: `${STATE_COLOR[s] || '#718096'}22`,
      color: STATE_COLOR[s] || '#718096',
      border: `1px solid ${STATE_COLOR[s] || '#718096'}55`,
    }}>{label}</span>
  );
}

function fileIcon(mime = '') {
  if (mime.startsWith('image/'))                 return '🖼️';
  if (mime.includes('pdf'))                      return '📄';
  if (mime.includes('word') || mime.includes('document')) return '📝';
  if (mime.includes('sheet') || mime.includes('excel'))   return '📊';
  if (mime.includes('presentation'))             return '📊';
  if (mime.includes('zip'))                      return '🗜️';
  if (mime === '')                               return '📎';
  return '📎';
}

function isPreviewable(mime = '') {
  return mime.includes('pdf') || mime.startsWith('image/') || mime === 'text/plain';
}

// ── File Upload Drop Zone ─────────────────────────────────────
function FileUploadZone({ onFile, uploading, progress }) {
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef();

  const handleDrop = (e) => {
    e.preventDefault(); setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) onFile(file);
  };

  return (
    <div
      onDragEnter={() => setDragging(true)}
      onDragLeave={() => setDragging(false)}
      onDragOver={e => e.preventDefault()}
      onDrop={handleDrop}
      onClick={() => !uploading && inputRef.current?.click()}
      style={{
        border: `2px dashed ${dragging ? 'var(--primary,#3182ce)' : '#cbd5e0'}`,
        borderRadius: 8, padding: '28px 20px', textAlign: 'center',
        cursor: uploading ? 'not-allowed' : 'pointer',
        background: dragging ? '#ebf8ff' : '#f7fafc',
        transition: 'all 0.2s',
      }}
    >
      <input
        ref={inputRef}
        type="file"
        style={{ display: 'none' }}
        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.gif,.webp,.zip,.txt,.csv,.dwg,.step,.stp,.iges,.igs"
        onChange={e => { const f = e.target.files[0]; if (f) onFile(f); e.target.value = ''; }}
      />
      {uploading ? (
        <div>
          <div style={{ fontSize: 13, marginBottom: 8, color: '#3182ce' }}>Uploading… {progress}%</div>
          <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${progress}%`, background: '#3182ce', transition: 'width 0.3s' }} />
          </div>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 32, marginBottom: 8 }}>📁</div>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#4a5568' }}>
            Drop file here or click to browse
          </div>
          <div style={{ fontSize: 12, color: '#a0aec0', marginTop: 4 }}>
            PDF, DOCX, XLSX, PPTX, DWG, STEP, PNG, JPG, ZIP — max 500 MB
          </div>
        </>
      )}
    </div>
  );
}

// ── Inline File Preview Modal ─────────────────────────────────
function PreviewModal({ doc, version, onClose }) {
  const url = documentsAPI.previewUrl(doc.id, version.versionNumber);
  const mime = version.fileMimeType || '';

  useEffect(() => {
    const h = e => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', h);
    return () => document.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal modal-xl"
        onClick={e => e.stopPropagation()}
        style={{ width: '92vw', maxWidth: 1100, height: '90vh', display: 'flex', flexDirection: 'column' }}
      >
        <div className="modal-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontWeight: 700 }}>
            {fileIcon(mime)} Preview — {doc.documentNumber || doc.id} v{version.majorVersion}.{version.minorVersion || 0}
            {version.originalFilename && <span style={{ fontSize: 12, color: '#718096', marginLeft: 8 }}>({version.originalFilename})</span>}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-secondary btn-sm" onClick={() => window.open(url, '_blank')}>
              ↗ Open in tab
            </button>
            <a
              className="btn btn-primary btn-sm"
              href={`/api/documents/${doc.id}/versions/${version.versionNumber}/download`}
              download
            >
              ⬇ Download
            </a>
            <button className="btn btn-secondary btn-sm" onClick={onClose}>✕ Close</button>
          </div>
        </div>
        <div style={{ flex: 1, overflow: 'hidden', background: '#f7fafc' }}>
          {mime.includes('pdf') ? (
            <iframe src={url} title="Preview" style={{ width: '100%', height: '100%', border: 'none' }} />
          ) : mime.startsWith('image/') ? (
            <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'auto' }}>
              <img src={url} alt="Preview" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
            </div>
          ) : mime === 'text/plain' ? (
            <iframe src={url} title="Preview" style={{ width: '100%', height: '100%', border: 'none', background: 'white' }} />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 16 }}>
              <div style={{ fontSize: 64 }}>{fileIcon(mime)}</div>
              <p style={{ color: '#718096' }}>This file type cannot be previewed inline.</p>
              <a
                className="btn btn-primary"
                href={`/api/documents/${doc.id}/versions/${version.versionNumber}/download`}
                download
              >
                ⬇ Download to view
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Version Comparison Panel ──────────────────────────────────
function VersionComparison({ doc, versions, onClose }) {
  const [v1, setV1] = useState(versions.length >= 2 ? versions[versions.length - 2].versionNumber : '');
  const [v2, setV2] = useState(versions.length >= 1 ? versions[versions.length - 1].versionNumber : '');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const { addToast } = useToast();

  const compare = async () => {
    if (!v1 || !v2 || v1 === v2) { addToast('Select two different versions', 'error'); return; }
    setLoading(true);
    try {
      const { data } = await documentsAPI.compareVersions(doc.id, v1, v2);
      setResult(data);
    } catch { addToast('Comparison failed', 'error'); }
    setLoading(false);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 780 }}>
        <div className="modal-header">
          <span style={{ fontWeight: 700 }}>Version Comparison — {doc.documentNumber || doc.id}</span>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#718096', display: 'block', marginBottom: 4 }}>Version A (older)</label>
              <select className="form-select" value={v1} onChange={e => setV1(e.target.value)}>
                <option value="">Select version…</option>
                {versions.map(v => (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    v{v.majorVersion}.{v.minorVersion || 0} — {v.revisionLabel} ({v.createdBy}, {new Date(v.createdAt).toLocaleDateString()})
                  </option>
                ))}
              </select>
            </div>
            <div style={{ fontSize: 20, paddingBottom: 4, color: '#a0aec0' }}>⇄</div>
            <div style={{ flex: 1 }}>
              <label style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: '#718096', display: 'block', marginBottom: 4 }}>Version B (newer)</label>
              <select className="form-select" value={v2} onChange={e => setV2(e.target.value)}>
                <option value="">Select version…</option>
                {versions.map(v => (
                  <option key={v.versionNumber} value={v.versionNumber}>
                    v{v.majorVersion}.{v.minorVersion || 0} — {v.revisionLabel} ({v.createdBy}, {new Date(v.createdAt).toLocaleDateString()})
                  </option>
                ))}
              </select>
            </div>
            <button className="btn btn-primary" onClick={compare} disabled={loading || !v1 || !v2}>
              {loading ? '…' : '⇄ Compare'}
            </button>
          </div>

          {result && (
            <div>
              {/* Side-by-side version cards */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
                {[result.version1, result.version2].map((v, i) => (
                  <div key={i} style={{
                    background: i === 0 ? '#fff5f5' : '#f0fff4',
                    border: `1px solid ${i === 0 ? '#fed7d7' : '#c6f6d5'}`,
                    borderRadius: 8, padding: 14,
                  }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: i === 0 ? '#c53030' : '#276749', marginBottom: 8 }}>
                      {i === 0 ? '← Version A' : 'Version B →'}
                    </div>
                    {[
                      ['Version', `v${v.majorVersion}.${v.minorVersion || 0}`],
                      ['Revision Label', v.revisionLabel],
                      ['Change Description', v.changeDescription],
                      ['Created By', v.createdBy],
                      ['Date', v.createdAt ? new Date(v.createdAt).toLocaleString() : '—'],
                      ['File', v.originalFilename || (v.fileUrl ? '(file attached)' : '(no file)')],
                      ['File Size', v.fileSize || '—'],
                      ['SHA-256', v.checksum ? `${v.checksum.slice(0, 16)}…` : '—'],
                    ].map(([label, val]) => (
                      <div key={label} style={{ marginBottom: 6 }}>
                        <span style={{ fontSize: 11, color: '#718096' }}>{label}: </span>
                        <span style={{ fontSize: 12, fontWeight: 500, wordBreak: 'break-word' }}>{val || '—'}</span>
                      </div>
                    ))}
                    {v.fileUrl && isPreviewable(v.fileMimeType || '') && (
                      <a
                        href={documentsAPI.previewUrl(doc.id, v.versionNumber)}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-secondary btn-xs"
                        style={{ marginTop: 6, display: 'inline-block' }}
                      >
                        👁 Preview
                      </a>
                    )}
                  </div>
                ))}
              </div>

              {/* Diff summary */}
              <div style={{ background: '#fffbeb', border: '1px solid #f6e05e', borderRadius: 8, padding: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 10 }}>Differences Found</div>
                {Object.entries(result.differences).length === 0 || Object.values(result.differences).every(v => !v) ? (
                  <div style={{ color: '#38a169', fontSize: 13 }}>✅ No differences found between versions</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {result.differences.hasFileChange && (
                      <span style={{ background: '#fc8181', color: '#742a2a', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                        📎 Different file
                      </span>
                    )}
                    {result.differences.revisionLabel && (
                      <span style={{ background: '#fbd38d', color: '#744210', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                        🏷 Revision label changed
                      </span>
                    )}
                    {result.differences.changeDescription && (
                      <span style={{ background: '#9ae6b4', color: '#276749', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                        📝 Change description differs
                      </span>
                    )}
                    {result.differences.fileSize && (
                      <span style={{ background: '#bee3f8', color: '#2c5282', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                        📦 File size changed
                      </span>
                    )}
                    {result.differences.checksum && (
                      <span style={{ background: '#e9d8fd', color: '#553c9a', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600 }}>
                        🔐 SHA-256 checksum differs
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Version History Timeline ──────────────────────────────────
function VersionTimeline({ doc, onPreview, onCompare }) {
  const versions = [...(doc.versions || [])].reverse(); // newest first
  if (!versions.length) return <div className="empty-state"><div className="empty-state-title">No version history</div></div>;

  return (
    <div style={{ position: 'relative', paddingLeft: 24 }}>
      {/* Vertical spine */}
      <div style={{ position: 'absolute', left: 9, top: 0, bottom: 0, width: 2, background: '#e2e8f0' }} />

      {versions.map((v, i) => (
        <div key={v.versionId || i} style={{ position: 'relative', marginBottom: 20, paddingLeft: 24 }}>
          {/* Dot */}
          <div style={{
            position: 'absolute', left: -7, top: 14,
            width: 14, height: 14, borderRadius: '50%',
            background: i === 0 ? '#3182ce' : '#e2e8f0',
            border: `2px solid ${i === 0 ? '#3182ce' : '#cbd5e0'}`,
          }} />

          <div style={{
            background: i === 0 ? '#ebf8ff' : '#f7fafc',
            border: `1px solid ${i === 0 ? '#bee3f8' : '#e2e8f0'}`,
            borderRadius: 8, padding: 14,
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{
                  fontFamily: 'monospace', fontWeight: 700, fontSize: 14,
                  color: i === 0 ? '#3182ce' : '#4a5568',
                }}>
                  v{v.majorVersion}.{v.minorVersion || 0}
                </span>
                {i === 0 && (
                  <span style={{
                    background: '#3182ce', color: 'white', fontSize: 10,
                    fontWeight: 700, padding: '1px 7px', borderRadius: 99,
                  }}>LATEST</span>
                )}
                <span style={{ fontSize: 12, fontWeight: 600, color: '#718096' }}>{v.revisionLabel}</span>
                {v.originalFilename && (
                  <span style={{ fontSize: 11, color: '#a0aec0' }}>
                    {fileIcon(v.fileMimeType)} {v.originalFilename}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                {v.fileUrl && isPreviewable(v.fileMimeType || '') && (
                  <button className="btn btn-secondary btn-xs" onClick={() => onPreview(v)}>
                    👁 Preview
                  </button>
                )}
                {v.fileUrl && (
                  <a
                    href={`/api/documents/${doc.id}/versions/${v.versionNumber}/download`}
                    className="btn btn-secondary btn-xs"
                    download
                  >
                    ⬇ Download
                  </a>
                )}
              </div>
            </div>

            <div style={{ marginTop: 8, fontSize: 13, color: '#4a5568' }}>
              {v.changeDescription}
            </div>

            <div style={{ marginTop: 8, display: 'flex', gap: 16, fontSize: 11, color: '#a0aec0' }}>
              <span>👤 {v.createdBy}</span>
              <span>📅 {v.createdAt ? new Date(v.createdAt).toLocaleString() : '—'}</span>
              {v.fileSize && <span>📦 {v.fileSize}</span>}
              {v.checksum && (
                <span style={{ fontFamily: 'monospace' }} title={`SHA-256: ${v.checksum}`}>
                  🔐 {v.checksum.slice(0, 12)}…
                </span>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Google Workspace Action Panel ────────────────────────────
// Appears as a floating panel after checkout. Lets the user open
// the checked-out file in Google Docs / Sheets / Slides via a
// direct button click — which is required so the browser does NOT
// block the window.open() call as a popup.
function GoogleWorkspacePanel({ blob, filename, mimeType, onClose, addToast }) {
  const [opening, setOpening] = React.useState(false);
  const appLabel = googleAppLabel(mimeType);
  const hasClientId = hasGoogleClientId();

  const handleOpen = async () => {
    setOpening(true);
    try {
      // window.open() inside this onClick is browser-allowed (user gesture)
      await openInGoogleWorkspace(blob, filename, mimeType);
      addToast(`Opened in ${appLabel}`, 'success');
      onClose();
    } catch (err) {
      const msg = err.message || 'Could not open in Google Workspace';
      if (msg.includes('VITE_GOOGLE_CLIENT_ID')) {
        addToast('Set VITE_GOOGLE_CLIENT_ID in .env.local to enable Google Workspace', 'warning');
      } else if (msg.includes('popup') || msg.includes('blocked')) {
        addToast('Popup blocked — allow popups for this site then try again', 'warning');
      } else if (msg.includes('sign-in') || msg.includes('auth') || msg.includes('cancelled')) {
        addToast('Google sign-in cancelled', 'info');
      } else {
        addToast(msg, 'error');
      }
    }
    setOpening(false);
  };

  // Google Workspace app icon map
  const appIcon = { 'Google Docs': '📝', 'Google Sheets': '📊', 'Google Slides': '📑' };
  const icon = appIcon[appLabel] || '🌐';

  return (
    <div style={{
      position: 'fixed', bottom: 24, right: 24, zIndex: 1200,
      background: '#fff', border: '1px solid #e2e8f0',
      borderRadius: 10, boxShadow: '0 8px 30px rgba(0,0,0,0.15)',
      padding: '16px 18px', minWidth: 320, maxWidth: 380,
      animation: 'slideUp 0.25s ease',
    }}>
      <style>{`@keyframes slideUp { from { transform:translateY(20px); opacity:0; } to { transform:translateY(0); opacity:1; } }`}</style>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
          <span style={{ fontSize: 20 }}>{icon}</span>
          Open in {appLabel}
        </div>
        <button
          onClick={onClose}
          style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: '#a0aec0', lineHeight: 1 }}
          title="Dismiss"
        >✕</button>
      </div>

      {/* File name */}
      <div style={{ fontSize: 12, color: '#718096', marginBottom: 12, fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>
        {filename}
      </div>

      {/* Info / warning */}
      {!hasClientId ? (
        <div style={{ fontSize: 11, color: '#c05621', background: '#fffbeb', border: '1px solid #f6e05e', borderRadius: 6, padding: '8px 10px', marginBottom: 12 }}>
          ⚠️ <strong>VITE_GOOGLE_CLIENT_ID</strong> not set. Add it to <code>frontend/.env.local</code> to enable Google sign-in.
          See <code>.env.example</code> for setup instructions.
        </div>
      ) : (
        <div style={{ fontSize: 11, color: '#2b6cb0', background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 6, padding: '8px 10px', marginBottom: 12 }}>
          ℹ️ Click the button below. You may be asked to sign in to Google once.
          The file will be uploaded to your Google Drive and opened for editing.
        </div>
      )}

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          className="btn btn-primary"
          style={{ flex: 1, fontSize: 13 }}
          onClick={handleOpen}
          disabled={opening}
        >
          {opening ? '⏳ Opening…' : `${icon} Open in ${appLabel}`}
        </button>
        <button
          className="btn btn-secondary"
          style={{ fontSize: 13 }}
          onClick={onClose}
        >
          Later
        </button>
      </div>
    </div>
  );
}

// ── Document Detail Modal ─────────────────────────────────────
function DocDetailModal({ doc, currentUser, onClose, onTransition, onCheckout, onCheckin, onRefresh }) {
  const { addToast } = useToast();

  // Must be computed before useState so it can be used as initial value
  const nextRevLabel = (() => {
    const m = (doc.rev || '').match(/^Rev\s+([A-Z]+)$/i);
    if (!m) return doc.rev || 'Rev B';
    const letters = m[1].toUpperCase();
    const last = letters.charCodeAt(letters.length - 1);
    return last < 90
      ? `Rev ${letters.slice(0, -1)}${String.fromCharCode(last + 1)}`
      : `Rev ${letters}A`;
  })();

  const [activeTab, setActiveTab] = useState('info');
  const [checkinForm, setCheckinForm] = useState({ changeDescription: '', revisionLabel: nextRevLabel });
  const [showCheckinForm, setShowCheckinForm] = useState(false);
  const [showUploadZone, setShowUploadZone] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [previewVer, setPreviewVer] = useState(null);
  const [showCompare, setShowCompare] = useState(false);
  const [transitionComment, setTransitionComment] = useState('');
  const [workflows, setWorkflows] = useState([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [startingWf, setStartingWf] = useState(false);
  const [qualityChain, setQualityChain] = useState(null);
  const [loadingChain, setLoadingChain] = useState(false);

  // Fetch quality chain whenever the modal opens or the quality tab is activated
  const isQualityTab = activeTab === 'quality';
  useEffect(() => {
    setLoadingChain(true);
    documentsAPI.qualityChain(doc.id)
      .then(r => setQualityChain(r.data))
      .catch(() => {})
      .finally(() => setLoadingChain(false));
  }, [doc.id, isQualityTab]);

  const chainCount = (qualityChain?.ncrs?.length || 0) + (qualityChain?.capas?.length || 0);

  const state = doc.lifecycleState || doc.status || 'draft';
  const transitions = STATE_TRANSITIONS[state] || [];
  const isCheckedOut = !!doc.checkedOutBy;
  const isMyCheckout = doc.checkedOutById === currentUser?.id;
  const hasActiveWorkflow = !!doc.currentWorkflowId;

  // The filename the user MUST check in — latest version that has an actual file
  const expectedFilename = [...(doc.versions || [])].reverse().find(v => v.hasFile)?.originalFilename || null;

  useEffect(() => {
    workflowAPI.list().then(r => {
      setWorkflows(r.data || []);
      // isActive (camelized from is_active) — not w.active
      const def = (r.data || []).find(w => w.isDefault && w.isActive);
      if (def) setSelectedTemplate(def.id);
    }).catch(() => {});
  }, []);

  const handleStartWorkflow = async () => {
    if (!selectedTemplate) { addToast('Select a workflow template', 'error'); return; }
    setStartingWf(true);
    try {
      await documentsAPI.startWorkflow(doc.id, { templateId: selectedTemplate });
      addToast('Workflow started — document is now in review', 'success');
      onRefresh(); onClose();
    } catch (err) { addToast(err.response?.data?.error || 'Failed to start workflow', 'error'); }
    setStartingWf(false);
  };

  const handleFileUpload = async (file) => {
    setUploading(true); setUploadProgress(0);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('changeDescription', `File uploaded: ${file.name}`);
      await documentsAPI.uploadFile(doc.id, fd, p => setUploadProgress(p));
      addToast(`✅ ${file.name} uploaded — new version created`, 'success');
      setShowUploadZone(false);
      onRefresh();
    } catch (err) {
      addToast(err.response?.data?.error || 'Upload failed', 'error');
    }
    setUploading(false);
  };

  const handleCheckinWithFile = async (file) => {
    if (!checkinForm.changeDescription.trim()) {
      addToast('Change description required for check-in', 'error');
      return;
    }
    // Client-side filename guard — base name only (extension/format can differ)
    if (file && expectedFilename) {
      const base = f => f.toLowerCase().replace(/\.[^.]+$/, '');
      if (base(file.name) !== base(expectedFilename)) {
        addToast(
          `Wrong file — expected base name "${base(expectedFilename)}", got "${base(file.name)}". Format can differ but the filename must match.`,
          'error'
        );
        return;
      }
    }
    setUploading(true); setUploadProgress(0);
    try {
      const fd = new FormData();
      fd.append('changeDescription', checkinForm.changeDescription);
      fd.append('revisionLabel', checkinForm.revisionLabel);
      if (file) fd.append('file', file);
      await documentsAPI.checkin(doc.id, fd);
      addToast('Checked in — new version created', 'success');
      setShowCheckinForm(false);
      onClose();
      onRefresh();
    } catch (err) {
      const errData = err.response?.data;
      const msg = errData?.detail
        ? `${errData.error} ${errData.detail}`
        : errData?.error || 'Check-in failed';
      addToast(msg, 'error');
    }
    setUploading(false);
  };

  return (
    <>
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal modal-xl" onClick={e => e.stopPropagation()} style={{ maxWidth: 900 }}>
          <div className="modal-header">
            <div>
              <span style={{ fontWeight: 700, fontSize: 15 }}>{doc.documentNumber || doc.id}</span>
              <span style={{ marginLeft: 12, color: '#718096', fontSize: 13 }}>{doc.title}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {stateBadge(state)}
              {isCheckedOut && (
                <span style={{
                  background: isMyCheckout ? '#fefcbf' : '#fff5f5',
                  color: isMyCheckout ? '#744210' : '#c53030',
                  border: `1px solid ${isMyCheckout ? '#f6e05e' : '#fc8181'}`,
                  padding: '2px 8px', borderRadius: 4, fontSize: 11, fontWeight: 700,
                }}>
                  {isMyCheckout ? '🔒 Checked out by you' : `🔒 Checked out by ${doc.checkedOutBy}`}
                </span>
              )}
              <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
            </div>
          </div>

          {/* Revision-required banner */}
          {(doc.lifecycleState === 'under_change' || doc.sourceCapaId) && qualityChain?.sourceCapa && (
            <div style={{ margin: '0 20px 0', padding: '10px 14px', background: '#fff5f5', border: '1px solid #fc8181', borderRadius: '0 0 0 0', fontSize: 13 }}>
              🔄 <strong>Revision Required</strong> — CAPA <strong>{qualityChain.sourceCapa.capaNumber}</strong> closed on {qualityChain.sourceCapa.actualCloseDate || 'recently'}.
              {qualityChain.sourceCapa.correctiveAction && (
                <span style={{ color: '#718096', marginLeft: 8 }}>Action: {qualityChain.sourceCapa.correctiveAction.slice(0, 100)}{qualityChain.sourceCapa.correctiveAction.length > 100 ? '…' : ''}</span>
              )}
            </div>
          )}

          {/* Tabs */}
          <div className="tabs" style={{ padding: '0 20px', borderBottom: '1px solid #e2e8f0' }}>
            {[
              ['info',       '📋 Info'],
              ['lifecycle',  '🔄 Lifecycle'],
              ['versions',   `📂 Versions (${doc.versions?.length || 0})`],
              ['history',    '📜 History'],
              ['quality',    `🔗 Quality Chain${chainCount > 0 ? ` (${chainCount})` : ''}`],
              ['checkinout', '🔒 Check-In/Out'],
              ['upload',     '📤 Upload File'],
              ['workflow',   hasActiveWorkflow ? '⚙ Workflow (Active)' : '⚙ Start Workflow'],
            ].map(([t, l]) => (
              <button key={t} className={`tab ${activeTab === t ? 'active' : ''}`} onClick={() => setActiveTab(t)}>{l}</button>
            ))}
          </div>

          <div className="modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>

            {/* INFO TAB */}
            {activeTab === 'info' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                {[
                  ['Document Number', doc.documentNumber],
                  ['Title', doc.title],
                  ['Type', doc.type],
                  ['Current Revision', doc.rev],
                  ['Owner', doc.owner],
                  ['Lifecycle State', stateBadge(state)],
                  ['Confidentiality', doc.confidentiality],
                  ['Controlled', doc.isControlled ? '✅ Yes' : '❌ No'],
                  ['Retention', `${doc.retentionYears || 7} years`],
                  ['Last Modified', doc.modified],
                  ['File Size', doc.size || '—'],
                  ['Version Count', doc.versions?.length || 1],
                ].map(([label, val]) => (
                  <div key={label} style={{ background: '#f7fafc', padding: 10, borderRadius: 6 }}>
                    <div style={{ fontSize: 11, color: '#a0aec0', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 3 }}>{label}</div>
                    <div style={{ fontSize: 13, fontWeight: 500 }}>{val || '—'}</div>
                  </div>
                ))}
                {doc.description && (
                  <div style={{ gridColumn: '1/-1', background: '#f7fafc', padding: 10, borderRadius: 6 }}>
                    <div style={{ fontSize: 11, color: '#a0aec0', textTransform: 'uppercase', marginBottom: 3 }}>Description</div>
                    <div style={{ fontSize: 13 }}>{doc.description}</div>
                  </div>
                )}
                {/* Lifecycle shortcut hint */}
                {transitions.length > 0 && (
                  <div style={{ gridColumn: '1/-1', borderTop: '1px solid #e2e8f0', paddingTop: 10, marginTop: 4 }}>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => setActiveTab('lifecycle')}
                    >
                      🔄 Go to Lifecycle tab to advance state
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* LIFECYCLE TAB */}
            {activeTab === 'lifecycle' && (
              <div>
                {/* State flow progress bar */}
                <div style={{ marginBottom: 24 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 14 }}>
                    Document Lifecycle Flow
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
                    {LIFECYCLE_STATES.map((s, i) => {
                      const isCurrent = s === state;
                      const isPast    = LIFECYCLE_STATES.indexOf(state) > i && state !== 'cancelled' && state !== 'obsolete';
                      const color     = STATE_COLOR[s] || '#a0aec0';
                      return (
                        <React.Fragment key={s}>
                          <div style={{
                            padding: '6px 12px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                            background: isCurrent ? color : isPast ? color + '22' : '#f0f0f0',
                            color:      isCurrent ? '#fff'  : isPast ? color      : '#a0aec0',
                            border: `2px solid ${isCurrent ? color : isPast ? color + '55' : '#e2e8f0'}`,
                            textTransform: 'capitalize',
                            boxShadow: isCurrent ? `0 2px 8px ${color}55` : 'none',
                            transform: isCurrent ? 'scale(1.08)' : 'none',
                            transition: 'all 0.2s',
                          }}>
                            {s.replace(/_/g, ' ')}
                          </div>
                          {i < LIFECYCLE_STATES.length - 1 && (
                            <div style={{ color: '#cbd5e0', fontSize: 16, fontWeight: 300 }}>›</div>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </div>
                </div>

                {/* Current state info */}
                <div style={{ background: `${STATE_COLOR[state] || '#718096'}11`, border: `1px solid ${STATE_COLOR[state] || '#718096'}33`, borderRadius: 8, padding: '14px 16px', marginBottom: 20 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 6 }}>Current State</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {stateBadge(state)}
                    {isCheckedOut && (
                      <span style={{ fontSize: 12, color: '#c53030', fontWeight: 600 }}>
                        🔒 Checked out by {doc.checkedOutBy}
                      </span>
                    )}
                    {hasActiveWorkflow && (
                      <span style={{ fontSize: 12, color: '#2b6cb0', fontWeight: 600 }}>
                        ⚙ Active workflow: {doc.currentWorkflowId}
                      </span>
                    )}
                  </div>
                </div>

                {/* Transition actions */}
                {transitions.length > 0 ? (
                  <div>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 }}>
                      Available Transitions
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
                      {transitions.map(t => (
                        <button
                          key={t.to}
                          className={`btn ${t.cls} btn-sm`}
                          onClick={() => onTransition(doc, t.to, transitionComment)}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <div className="form-group">
                      <label className="form-label" style={{ fontSize: 12 }}>Comment (optional)</label>
                      <input
                        className="form-input"
                        placeholder="Add a comment for this lifecycle change…"
                        value={transitionComment}
                        onChange={e => setTransitionComment(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div style={{ background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '14px 16px', fontSize: 13, color: 'var(--text-muted)' }}>
                    {state === 'released'
                      ? '✅ Document is Released. Use "Under Change" to reopen for editing, or "Make Obsolete" to retire it.'
                      : state === 'obsolete' || state === 'cancelled'
                        ? '🔒 This document is in a terminal state and cannot be transitioned further.'
                        : 'No transitions available for the current state.'}
                  </div>
                )}
              </div>
            )}

            {/* VERSIONS TAB */}
            {activeTab === 'versions' && (
              <div>
                {(doc.versions?.length || 0) >= 2 && (
                  <div style={{ marginBottom: 16 }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => setShowCompare(true)}>
                      ⇄ Compare Versions
                    </button>
                  </div>
                )}
                <VersionTimeline
                  doc={doc}
                  onPreview={v => setPreviewVer(v)}
                  onCompare={() => setShowCompare(true)}
                />
              </div>
            )}

            {/* HISTORY TAB */}
            {activeTab === 'history' && (
              <div>
                {(doc.lifecycleHistory || []).length === 0 ? (
                  <div className="empty-state"><div className="empty-state-title">No history</div></div>
                ) : [...(doc.lifecycleHistory || [])].reverse().map((h, i) => (
                  <div key={i} style={{
                    display: 'flex', gap: 12, padding: '10px 0',
                    borderBottom: '1px solid #f0f0f0', alignItems: 'flex-start',
                  }}>
                    <div style={{
                      minWidth: 32, height: 32, borderRadius: '50%',
                      background: STATE_COLOR[h.to] || '#718096',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 12, color: 'white', fontWeight: 700, flexShrink: 0,
                    }}>
                      {h.to?.[0]?.toUpperCase()}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {h.from ? `${h.from?.replace(/_/g,' ')} → ` : ''}{h.to?.replace(/_/g,' ')}
                      </div>
                      {h.comment && <div style={{ fontSize: 12, color: '#718096', marginTop: 2 }}>{h.comment}</div>}
                      <div style={{ fontSize: 11, color: '#a0aec0', marginTop: 3 }}>
                        {h.by} · {h.at ? new Date(h.at).toLocaleString() : '—'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* QUALITY CHAIN TAB */}
            {activeTab === 'quality' && (
              <div>
                {loadingChain ? (
                  <div className="page-loading"><div className="spinner" /></div>
                ) : !qualityChain ? (
                  <div className="empty-state"><div className="empty-state-title">Could not load quality chain</div></div>
                ) : (
                  <div>
                    {/* Revision banner */}
                    {qualityChain.sourceCapa && (
                      <div style={{ padding: '12px 14px', background: '#fff5f5', border: '1px solid #fc8181', borderRadius: 6, marginBottom: 16, fontSize: 13 }}>
                        <div style={{ fontWeight: 700, color: '#c53030', marginBottom: 6 }}>
                          🔄 Revision Required — Triggered by CAPA Closure
                        </div>
                        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                          <span>CAPA: <strong style={{ fontFamily: 'monospace' }}>{qualityChain.sourceCapa.capaNumber}</strong></span>
                          <span>Status: <strong>{qualityChain.sourceCapa.status}</strong></span>
                          {qualityChain.sourceCapa.actualCloseDate && <span>Closed: <strong>{qualityChain.sourceCapa.actualCloseDate}</strong></span>}
                        </div>
                        {qualityChain.sourceCapa.correctiveAction && (
                          <div style={{ marginTop: 6, color: '#718096', fontSize: 12 }}>
                            <strong>Corrective Action:</strong> {qualityChain.sourceCapa.correctiveAction}
                          </div>
                        )}
                        {qualityChain.sourceCapa.preventiveAction && (
                          <div style={{ marginTop: 4, color: '#718096', fontSize: 12 }}>
                            <strong>Preventive Action:</strong> {qualityChain.sourceCapa.preventiveAction}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Chain flow visualization */}
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#718096', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 12 }}>
                      Document Quality Chain
                    </div>
                    <div style={{ display: 'flex', alignItems: 'stretch', gap: 0, flexWrap: 'wrap', marginBottom: 20 }}>

                      {/* This document */}
                      <div style={{ flex: '1 1 140px', minWidth: 130, border: '2px solid #3182ce33', borderRadius: 8, padding: '10px 12px', background: '#3182ce08' }}>
                        <div style={{ fontWeight: 700, fontSize: 11, color: '#3182ce', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>📄 This Document</div>
                        <div style={{ padding: '6px 8px', background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 4 }}>
                          <div style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 700, color: '#3182ce' }}>{qualityChain.documentNumber}</div>
                          <div style={{ fontSize: 11, color: '#4a5568', marginTop: 2 }}>{qualityChain.documentTitle}</div>
                          <span style={{ fontSize: 10, fontWeight: 700, color: { released: '#276749', under_change: '#e53e3e', draft: '#718096' }[qualityChain.lifecycleState] || '#718096' }}>
                            {qualityChain.lifecycleState?.replace(/_/g, ' ')}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 8px', minWidth: 56 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4, textAlign: 'center' }}>Defect found</div>
                        <div style={{ fontSize: 18, color: '#cbd5e0' }}>→</div>
                      </div>

                      {/* NCRs */}
                      <div style={{ flex: '1 1 140px', minWidth: 130, border: '2px solid #d69e2e33', borderRadius: 8, padding: '10px 12px', background: '#d69e2e08' }}>
                        <div style={{ fontWeight: 700, fontSize: 11, color: '#d69e2e', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>⚠ NCRs ({qualityChain.ncrs.length})</div>
                        {qualityChain.ncrs.length === 0
                          ? <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>No NCRs linked</div>
                          : qualityChain.ncrs.map(n => (
                              <div key={n.id} style={{ padding: '5px 8px', background: '#fffbeb', border: '1px solid #f6e05e', borderRadius: 4, marginBottom: 4 }}>
                                <div style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 700, color: '#d69e2e' }}>{n.id}</div>
                                <div style={{ fontSize: 10, color: '#4a5568' }}>{n.title?.slice(0, 40)}</div>
                                <div style={{ fontSize: 10 }}>{n.severity} · <strong>{n.status?.replace('_', ' ')}</strong></div>
                              </div>
                            ))
                        }
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 8px', minWidth: 56 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4, textAlign: 'center' }}>Escalated</div>
                        <div style={{ fontSize: 18, color: '#cbd5e0' }}>→</div>
                      </div>

                      {/* CAPAs */}
                      <div style={{ flex: '1 1 140px', minWidth: 130, border: '2px solid #805ad533', borderRadius: 8, padding: '10px 12px', background: '#805ad508' }}>
                        <div style={{ fontWeight: 700, fontSize: 11, color: '#805ad5', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>⚡ CAPAs ({qualityChain.capas.length})</div>
                        {qualityChain.capas.length === 0
                          ? <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>No CAPAs linked</div>
                          : qualityChain.capas.map(c => (
                              <div key={c.id} style={{ padding: '5px 8px', background: c.status === 'closed' ? '#f0fff4' : '#faf5ff', border: `1px solid ${c.status === 'closed' ? '#c6f6d5' : '#d6bcfa'}`, borderRadius: 4, marginBottom: 4 }}>
                                <div style={{ fontFamily: 'monospace', fontSize: 11, fontWeight: 700, color: c.status === 'closed' ? '#276749' : '#805ad5' }}>{c.capaNumber}</div>
                                <div style={{ fontSize: 10, color: '#4a5568' }}>{c.title?.slice(0, 40)}</div>
                                <div style={{ fontSize: 10, fontWeight: 700, color: c.status === 'closed' ? '#276749' : '#805ad5' }}>{c.status} — {c.phase}</div>
                                {c.actualCloseDate && <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Closed: {c.actualCloseDate}</div>}
                              </div>
                            ))
                        }
                      </div>

                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '0 8px', minWidth: 56 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginBottom: 4, textAlign: 'center' }}>Doc revised</div>
                        <div style={{ fontSize: 18, color: '#cbd5e0' }}>→</div>
                      </div>

                      {/* New revision outcome */}
                      {(() => {
                        const anyCapaClosed = qualityChain.capas.some(c => c.status === 'closed');
                        const isUnderChange = qualityChain.lifecycleState === 'under_change';
                        const borderColor   = isUnderChange ? '#e53e3e' : anyCapaClosed ? '#276749' : '#a0aec0';
                        return (
                          <div style={{ flex: '1 1 140px', minWidth: 130, border: `2px solid ${borderColor}33`, borderRadius: 8, padding: '10px 12px', background: `${borderColor}08` }}>
                            <div style={{ fontWeight: 700, fontSize: 11, color: borderColor, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 }}>📋 Revision Status</div>
                            {isUnderChange ? (
                              <div style={{ padding: '6px 8px', background: '#fff5f5', border: '1px solid #fc8181', borderRadius: 4 }}>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#c53030' }}>🔄 Revision Created</div>
                                {qualityChain.sourceCapa && (
                                  <div style={{ fontSize: 10, color: '#4a5568', marginTop: 2 }}>
                                    By CAPA <strong>{qualityChain.sourceCapa.capaNumber}</strong> — upload revised file to complete
                                  </div>
                                )}
                              </div>
                            ) : anyCapaClosed ? (
                              <div style={{ padding: '6px 8px', background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: 4 }}>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#276749' }}>✅ CAPA Closed</div>
                                <div style={{ fontSize: 10, color: '#4a5568', marginTop: 2 }}>Revision was processed</div>
                              </div>
                            ) : (
                              <div style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic' }}>Pending CAPA closure</div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* Detailed NCR table */}
                    {qualityChain.ncrs.length > 0 && (
                      <div style={{ marginBottom: 16 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: '#4a5568' }}>NCR Details</div>
                        <table className="data-table">
                          <thead>
                            <tr><th>NCR ID</th><th>Title</th><th>Severity</th><th>Status</th><th>Disposition</th><th>Linked CAPA</th><th>Date</th></tr>
                          </thead>
                          <tbody>
                            {qualityChain.ncrs.map(n => (
                              <tr key={n.id}>
                                <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{n.id}</td>
                                <td style={{ fontSize: 12 }}>{n.title}</td>
                                <td><span className={`badge badge-${n.severity === 'Critical' ? 'critical' : n.severity === 'Major' ? 'high' : 'low'}`}>{n.severity}</span></td>
                                <td><span className="badge badge-draft" style={{ fontSize: 11 }}>{n.status?.replace('_', ' ')}</span></td>
                                <td style={{ fontSize: 11 }}>{n.disposition}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 11, color: '#d69e2e' }}>{n.linkedCapa || '—'}</td>
                                <td style={{ fontSize: 11 }}>{n.date}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Detailed CAPA table */}
                    {qualityChain.capas.length > 0 && (
                      <div>
                        <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8, color: '#4a5568' }}>CAPA Details</div>
                        <table className="data-table">
                          <thead>
                            <tr><th>CAPA #</th><th>Title</th><th>Status</th><th>Phase</th><th>Linked NCR</th><th>Closed</th></tr>
                          </thead>
                          <tbody>
                            {qualityChain.capas.map(c => (
                              <tr key={c.id}>
                                <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{c.capaNumber}</td>
                                <td style={{ fontSize: 12 }}>{c.title}</td>
                                <td><span className={`badge ${c.status === 'closed' ? 'badge-closed' : 'badge-in-review'}`}>{c.status}</span></td>
                                <td style={{ fontSize: 11 }}>{c.phase}</td>
                                <td style={{ fontFamily: 'monospace', fontSize: 11, color: '#d69e2e' }}>{c.ncrId || '—'}</td>
                                <td style={{ fontSize: 11 }}>{c.actualCloseDate || '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {qualityChain.ncrs.length === 0 && qualityChain.capas.length === 0 && !qualityChain.sourceCapa && (
                      <div className="empty-state">
                        <span className="empty-state-icon">🔗</span>
                        <div className="empty-state-title">No quality events linked to this document</div>
                        <div className="empty-state-sub">Link documents to NCRs to start tracking the quality chain</div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* CHECK-IN/OUT TAB */}
            {activeTab === 'checkinout' && (
              <div>
                <div style={{
                  background: '#ebf8ff', border: '1px solid #bee3f8',
                  borderRadius: 8, padding: 14, marginBottom: 12, fontSize: 13,
                }}>
                  ℹ️ <strong>Check-out</strong> locks the document for exclusive editing — other users remain read-only.
                  <strong> Check-in</strong> unlocks the document and creates a new version with a mandatory change description.
                </div>
                <div style={{
                  background: '#f0fff4', border: '1px solid #c6f6d5',
                  borderRadius: 8, padding: 12, marginBottom: 16, fontSize: 12,
                  display: 'flex', alignItems: 'flex-start', gap: 8,
                }}>
                  <span style={{ fontSize: 18 }}>🌐</span>
                  <div>
                    <strong>Google Workspace</strong> — After checkout a panel appears where you can
                    click <em>"Open in Google Docs / Sheets / Slides"</em> to edit the file online.
                    The PDF is downloaded automatically; the Google Workspace button is separate
                    so the browser does not block it as a popup.
                    {!import.meta.env.VITE_GOOGLE_CLIENT_ID && (
                      <span style={{ color: '#c05621' }}>
                        {' '}<strong>Set VITE_GOOGLE_CLIENT_ID in .env.local</strong> to enable Google sign-in.
                      </span>
                    )}
                  </div>
                </div>

                {!isCheckedOut ? (
                  <button className="btn btn-primary" onClick={() => { onCheckout(doc); onClose(); }}>
                    🔓 Check Out for Editing
                  </button>
                ) : isMyCheckout ? (
                  <>
                    {!showCheckinForm ? (
                      <button className="btn btn-success" onClick={() => setShowCheckinForm(true)}>
                        ✅ Check In &amp; Create New Version
                      </button>
                    ) : (
                      <CheckinFormWithUpload
                        form={checkinForm}
                        setForm={setCheckinForm}
                        uploading={uploading}
                        progress={uploadProgress}
                        onSubmit={handleCheckinWithFile}
                        onCancel={() => setShowCheckinForm(false)}
                        expectedFilename={expectedFilename}
                      />
                    )}
                  </>
                ) : (
                  <div style={{ color: '#c53030', fontWeight: 600 }}>
                    🔒 Document is checked out by <strong>{doc.checkedOutBy}</strong>.
                    Check-in is only allowed by that user or an Admin.
                  </div>
                )}
              </div>
            )}

            {/* UPLOAD FILE TAB */}
            {activeTab === 'upload' && (
              <div>
                <div style={{
                  background: '#fffbeb', border: '1px solid #f6e05e',
                  borderRadius: 8, padding: 14, marginBottom: 16, fontSize: 13,
                }}>
                  ⚠️ Uploading a file here creates a new version <strong>without</strong> requiring check-out.
                  Use <strong>Check-In/Out</strong> for formal controlled changes.
                </div>
                <FileUploadZone
                  onFile={handleFileUpload}
                  uploading={uploading}
                  progress={uploadProgress}
                />
              </div>
            )}

            {/* WORKFLOW TAB */}
            {activeTab === 'workflow' && (
              <div>
                {hasActiveWorkflow ? (
                  <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 8, padding: 16 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: '#2c5282', marginBottom: 6 }}>
                      ⚙ Active Workflow Running
                    </div>
                    <div style={{ fontSize: 13, color: '#4a5568' }}>
                      This document has an active approval workflow (<code>{doc.currentWorkflowId}</code>).
                      Go to <strong>Workflow Engine</strong> in the sidebar to view and act on pending steps.
                    </div>
                  </div>
                ) : (
                  <>
                    <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: 8, padding: 14, marginBottom: 16, fontSize: 13 }}>
                      ℹ️ Starting a workflow submits this document for formal approval. The document will move to <strong>In Review</strong> and each step's assignees will be notified.
                    </div>
                    {state !== 'draft' && state !== 'under_change' && (
                      <div style={{ background: '#fff5f5', border: '1px solid #fc8181', borderRadius: 8, padding: 12, marginBottom: 14, fontSize: 13, color: '#c53030' }}>
                        ⚠️ Workflows can only be started on documents in <strong>Draft</strong> or <strong>Under Change</strong> state. Current state: <strong>{state.replace(/_/g,' ')}</strong>
                      </div>
                    )}
                    <div className="form-group" style={{ marginBottom: 16 }}>
                      <label className="form-label">Select Workflow Template <span className="required">*</span></label>
                      <select
                        className="form-select"
                        value={selectedTemplate}
                        onChange={e => setSelectedTemplate(e.target.value)}
                      >
                        <option value="">— Choose template —</option>
                        {workflows.filter(w => w.isActive).map(w => (
                          <option key={w.id} value={w.id}>
                            {w.name}{w.isDefault ? ' (Default)' : ''} — {(w.steps || []).length} steps
                          </option>
                        ))}
                      </select>
                    </div>
                    {selectedTemplate && (() => {
                      const tmpl = workflows.find(w => w.id === selectedTemplate);
                      if (!tmpl) return null;
                      return (
                        <div style={{ background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: 12, marginBottom: 16 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, color: '#718096', textTransform: 'uppercase', marginBottom: 8 }}>Steps in this workflow</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {(tmpl.steps || []).map((s, i) => (
                              <span key={i} style={{ background: 'var(--active-bg)', color: 'var(--primary)', padding: '3px 10px', borderRadius: 4, fontSize: 12, fontWeight: 600, border: '1px solid var(--border)' }}>
                                {i + 1}. {s}
                              </span>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                    <button
                      className="btn btn-primary"
                      onClick={handleStartWorkflow}
                      disabled={startingWf || !selectedTemplate || (state !== 'draft' && state !== 'under_change')}
                    >
                      {startingWf ? 'Starting…' : '▶ Start Workflow'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Preview overlay */}
      {previewVer && (
        <PreviewModal doc={doc} version={previewVer} onClose={() => setPreviewVer(null)} />
      )}

      {/* Version comparison overlay */}
      {showCompare && (
        <VersionComparison
          doc={doc}
          versions={doc.versions || []}
          onClose={() => setShowCompare(false)}
        />
      )}
    </>
  );
}

// ── Check-in Form with filename enforcement ───────────────────
function CheckinFormWithUpload({ form, setForm, uploading, progress, onSubmit, onCancel, expectedFilename }) {
  const [file, setFile]           = useState(null);
  const [filenameError, setFilenameError] = useState(null);
  const [filenameOk, setFilenameOk]       = useState(false);

  const base = f => (f || '').toLowerCase().replace(/\.[^.]+$/, '');

  const handleFileSelect = (f) => {
    setFile(f);
    if (!f) { setFilenameError(null); setFilenameOk(false); return; }

    if (expectedFilename) {
      const matches = base(f.name) === base(expectedFilename);
      setFilenameOk(matches);
      setFilenameError(
        matches ? null
          : `Expected base name: "${base(expectedFilename)}"\nGot: "${base(f.name)}"`
      );
    } else {
      setFilenameOk(true);
      setFilenameError(null);
    }
  };

  const canSubmit = !uploading && form.changeDescription.trim() && (!file || !filenameError);

  return (
    <div style={{ background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: 8, padding: 16 }}>
      <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 14 }}>
        ✅ Check In — New Version Details
      </div>

      {/* Required filename banner */}
      {expectedFilename && (
        <div style={{
          padding: '10px 14px', borderRadius: 6, marginBottom: 14, fontSize: 13,
          background: '#ebf8ff', border: '1px solid #bee3f8',
        }}>
          <div style={{ fontWeight: 700, color: '#2c5282', marginBottom: 4 }}>
            📋 Required file to check in:
          </div>
          <code style={{
            display: 'inline-block', padding: '3px 10px', borderRadius: 4,
            background: '#2d3748', color: '#68d391', fontFamily: 'monospace', fontSize: 13,
            letterSpacing: 0.3,
          }}>
            {base(expectedFilename)}
          </code>
          <span style={{ marginLeft: 8, fontSize: 11, color: '#718096' }}>(any format — .pdf, .dwg, .docx, etc.)</span>
          <div style={{ marginTop: 6, fontSize: 11, color: '#4a5568' }}>
            Real PLM rule — the base filename must match. Format/extension can be different.
          </div>
        </div>
      )}

      <div style={{ marginBottom: 12 }}>
        <label className="form-label">Revision Label</label>
        <input
          className="form-input"
          value={form.revisionLabel}
          onChange={e => setForm(f => ({ ...f, revisionLabel: e.target.value }))}
          placeholder="e.g. Rev B"
        />
      </div>

      <div style={{ marginBottom: 12 }}>
        <label className="form-label">Change Description <span className="required">*</span></label>
        <textarea
          className="form-textarea"
          style={{ minHeight: 64 }}
          value={form.changeDescription}
          onChange={e => setForm(f => ({ ...f, changeDescription: e.target.value }))}
          placeholder="Describe what changed in this version…"
        />
      </div>

      <div style={{ marginBottom: 14 }}>
        <label className="form-label">
          Attach Updated File
          {expectedFilename && (
            <span style={{ color: '#718096', fontWeight: 400 }}>
              {' '}— base name must be <code style={{ fontSize: 11 }}>{base(expectedFilename)}</code> (any format ok)
            </span>
          )}
        </label>

        {/* Drop zone */}
        <FileUploadZone
          onFile={handleFileSelect}
          uploading={uploading}
          progress={progress}
        />

        {/* Filename validation feedback */}
        {file && !uploading && (
          filenameError ? (
            <div style={{
              marginTop: 10, padding: '10px 14px',
              background: '#fff5f5', border: '2px solid #fc8181', borderRadius: 6,
            }}>
              <div style={{ fontWeight: 700, color: '#c53030', fontSize: 13, marginBottom: 4 }}>
                ❌ Wrong file — check-in blocked
              </div>
              <div style={{ fontSize: 12, color: '#c53030', fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
                {filenameError}
              </div>
              <div style={{ marginTop: 6, fontSize: 11, color: '#718096' }}>
                Tip: Format can differ (.pdf, .dwg, .docx, …) — only the base name must match.
              </div>
              <button
                style={{ marginTop: 8, fontSize: 11, padding: '3px 10px', border: '1px solid #fc8181', borderRadius: 3, background: 'white', cursor: 'pointer', color: '#c53030' }}
                onClick={() => { setFile(null); setFilenameError(null); setFilenameOk(false); }}
              >
                ✕ Remove file
              </button>
            </div>
          ) : (
            <div style={{
              marginTop: 10, padding: '8px 12px',
              background: '#f0fff4', border: '1px solid #9ae6b4', borderRadius: 6,
              fontSize: 12, color: '#276749', display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <span style={{ fontSize: 16 }}>✅</span>
              <div>
                <strong>{file.name}</strong> — filename matches
                <span style={{ marginLeft: 8, color: '#718096' }}>({(file.size / 1024).toFixed(1)} KB)</span>
              </div>
            </div>
          )
        )}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        <button
          className="btn btn-success"
          disabled={!canSubmit}
          title={filenameError ? 'Fix the filename error before checking in' : ''}
          onClick={() => onSubmit(file)}
        >
          {uploading ? `Uploading ${progress}%…` : '✅ Check In'}
        </button>
      </div>
    </div>
  );
}

// ── Create/Edit Modal ─────────────────────────────────────────
function DocFormModal({ doc, onClose, onSaved }) {
  const { addToast } = useToast();
  const [form, setForm] = useState({
    title: doc?.title || '',
    type: doc?.type || 'SOP',
    description: doc?.description || '',
    tags: doc?.tags?.join(', ') || '',
    confidentiality: doc?.confidentiality || 'Internal',
    isControlled: doc?.isControlled !== false,
    retentionYears: doc?.retentionYears || 7,
  });
  const [saving, setSaving] = useState(false);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const handleSubmit = async () => {
    if (!form.title.trim()) { addToast('Title is required', 'error'); return; }
    setSaving(true);
    try {
      const payload = { ...form, tags: form.tags.split(',').map(t => t.trim()).filter(Boolean) };
      if (doc) {
        await documentsAPI.update(doc.id, payload);
        addToast('Document updated', 'success');
      } else {
        const { data: created } = await documentsAPI.create(payload);
        addToast('Document created', 'success');
        if (file) {
          setUploading(true);
          const fd = new FormData();
          fd.append('file', file);
          fd.append('changeDescription', `Initial upload: ${file.name}`);
          fd.append('revisionLabel', 'Rev A');
          await documentsAPI.uploadFile(created.id, fd, p => setUploadProgress(p));
          addToast(`File attached — Rev A created`, 'success');
        }
      }
      onSaved(); onClose();
    } catch (err) { addToast(err.response?.data?.error || 'Save failed', 'error'); }
    setSaving(false);
    setUploading(false);
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ maxWidth: 600 }}>
        <div className="modal-header">
          <span style={{ fontWeight: 700 }}>{doc ? 'Edit Document' : 'New Document'}</span>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body">
          <div className="form-grid">
            <div className="form-group full-width">
              <label className="form-label">Title <span className="required">*</span></label>
              <input className="form-input" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="Document title…" autoFocus />
            </div>
            <div className="form-group">
              <label className="form-label">Type</label>
              <select className="form-select" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
                {DOC_TYPES.map(t => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Confidentiality</label>
              <select className="form-select" value={form.confidentiality} onChange={e => setForm(f => ({ ...f, confidentiality: e.target.value }))}>
                {CONFIDENTIALITY.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label">Retention (years)</label>
              <input className="form-input" type="number" min={1} max={99} value={form.retentionYears} onChange={e => setForm(f => ({ ...f, retentionYears: parseInt(e.target.value) || 7 }))} />
            </div>
            <div className="form-group" style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 22 }}>
              <input type="checkbox" id="controlled" checked={form.isControlled} onChange={e => setForm(f => ({ ...f, isControlled: e.target.checked }))} style={{ width: 16, height: 16, accentColor: 'var(--primary)', cursor: 'pointer' }} />
              <label htmlFor="controlled" className="form-label" style={{ margin: 0, cursor: 'pointer' }}>Controlled Document</label>
            </div>
            <div className="form-group full-width">
              <label className="form-label">Description</label>
              <textarea className="form-textarea" style={{ minHeight: 72 }} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="Document purpose and scope…" />
            </div>
            <div className="form-group full-width">
              <label className="form-label">Tags <span className="form-hint">(comma separated)</span></label>
              <input className="form-input" value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))} placeholder="quality, sop, production…" />
            </div>
            {!doc && (
              <div className="form-group full-width">
                <label className="form-label">Attach File <span className="form-hint">(optional — creates Rev A on save)</span></label>
                <FileUploadZone onFile={setFile} uploading={uploading} progress={uploadProgress} />
                {file && !uploading && (
                  <div style={{ marginTop: 8, fontSize: 12, color: '#38a169', fontWeight: 500 }}>
                    ✅ Ready: {file.name} ({(file.size / 1024).toFixed(1)} KB) — will upload as Rev A
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={saving || uploading}>
            {uploading ? `Uploading ${uploadProgress}%…` : saving ? 'Saving…' : doc ? 'Update Document' : 'Create Document'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Version History Full View ─────────────────────────────────
function VersionHistoryView({ docs }) {
  const [selected, setSelected] = useState(null);
  const [previewVer, setPreviewVer] = useState(null);
  const [showCompare, setShowCompare] = useState(false);
  const { addToast } = useToast();

  const docsWithVersions = docs.filter(d => (d.versionCount || 0) > 0 || (d.versions?.length || 0) > 0);

  const loadDoc = async (doc) => {
    try {
      const { data } = await documentsAPI.get(doc.id);
      setSelected(data);
    } catch { addToast('Failed to load document details', 'error'); }
  };

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16, minHeight: 500 }}>
      {/* Document list */}
      <div style={{ background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
        <div style={{ padding: '10px 14px', fontWeight: 700, fontSize: 12, color: '#718096', textTransform: 'uppercase', borderBottom: '1px solid #e2e8f0', background: '#fff' }}>
          Select Document
        </div>
        <div style={{ overflowY: 'auto', maxHeight: 460 }}>
          {docsWithVersions.map(doc => (
            <div
              key={doc.id}
              onClick={() => loadDoc(doc)}
              style={{
                padding: '10px 14px', cursor: 'pointer',
                background: selected?.id === doc.id ? '#ebf8ff' : 'transparent',
                borderLeft: selected?.id === doc.id ? '3px solid #3182ce' : '3px solid transparent',
                borderBottom: '1px solid #f0f0f0',
              }}
            >
              <div style={{ fontSize: 12, fontFamily: 'monospace', color: '#3182ce' }}>{doc.documentNumber || doc.id}</div>
              <div style={{ fontSize: 13, fontWeight: 500, color: '#2d3748', marginTop: 2 }}>{doc.title}</div>
              <div style={{ fontSize: 11, color: '#a0aec0', marginTop: 2 }}>
                {doc.versionCount || 1} version{(doc.versionCount || 1) !== 1 ? 's' : ''} · {stateBadge(doc.lifecycleState || doc.status)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Version timeline */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, overflow: 'hidden' }}>
        {!selected ? (
          <div className="empty-state" style={{ height: '100%' }}>
            <div style={{ fontSize: 48 }}>📂</div>
            <div className="empty-state-title">Select a document to view version history</div>
          </div>
        ) : (
          <>
            <div style={{ padding: '12px 18px', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#3182ce' }}>{selected.documentNumber || selected.id}</span>
                <span style={{ marginLeft: 8, fontWeight: 700 }}>{selected.title}</span>
              </div>
              {(selected.versions?.length || 0) >= 2 && (
                <button className="btn btn-secondary btn-sm" onClick={() => setShowCompare(true)}>⇄ Compare Versions</button>
              )}
            </div>
            <div style={{ padding: 18, overflowY: 'auto', maxHeight: 440 }}>
              <VersionTimeline
                doc={selected}
                onPreview={v => setPreviewVer(v)}
                onCompare={() => setShowCompare(true)}
              />
            </div>
          </>
        )}
      </div>

      {previewVer && selected && (
        <PreviewModal doc={selected} version={previewVer} onClose={() => setPreviewVer(null)} />
      )}
      {showCompare && selected && (
        <VersionComparison doc={selected} versions={selected.versions || []} onClose={() => setShowCompare(false)} />
      )}
    </div>
  );
}

// ── Main Documents Component ──────────────────────────────────
export default function Documents({ openItemId, onOpenDetail }) {
  const { addToast } = useToast();
  const { user: currentUser } = useAuth();
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ q: '', status: 'all', type: 'all', sort: 'modified' });
  const [showModal, setShowModal] = useState(false);
  const [editDoc, setEditDoc] = useState(null);
  const [viewDoc, setViewDoc] = useState(null);
  const [page,         setPage]         = useState(1);
  const [activeTab,    setActiveTab]    = useState('list');
  const [deleteTarget, setDeleteTarget] = useState(null);
  // gwPending: set after checkout to show Google Workspace action panel
  // Shape: { blob, filename, mimeType } or null
  const [gwPending, setGwPending] = useState(null);
  const searchTimer = useRef();

  const fetchDocs = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filters.q)             params.q      = filters.q;
      if (filters.status !== 'all') params.status = filters.status;
      if (filters.type   !== 'all') params.type   = filters.type;
      params.sort = filters.sort;
      const { data } = await documentsAPI.list(params);
      setDocs(data);
      setPage(1);
    } catch { addToast('Failed to load documents', 'error'); }
    setLoading(false);
  }, [filters, addToast]);

  useEffect(() => { fetchDocs(); }, [fetchDocs]);

  useSocket('doc:created',  useCallback(d => { setDocs(p => [d, ...p]); }, []));
  useSocket('doc:updated',  useCallback(d => {
    setDocs(p => p.map(x => x.id === d.id ? d : x));
    setViewDoc(prev => prev?.id === d.id ? d : prev);
  }, []));
  useSocket('doc:deleted',  useCallback(({ id }) => { setDocs(p => p.filter(x => x.id !== id)); }, []));

  // Cross-module: document revision requested by CAPA closure
  useSocket('document:updated', useCallback(d => {
    setDocs(p => p.map(x => x.id === d.id ? { ...x, ...d } : x));
    setViewDoc(prev => prev?.id === d.id ? { ...prev, ...d } : prev);
  }, []));
  useSocket('document:revision-required', useCallback(({ docId, docNumber, capaNumber, message }) => {
    addToast(`📋 ${message || `${docNumber} revision required by CAPA ${capaNumber}`}`, 'info');
    fetchDocs();
  }, [addToast, fetchDocs]));

  // Open specific document from global search (matched by document_number or id)
  useEffect(() => {
    if (!openItemId || !docs.length) return;
    const found = docs.find(d => d.documentNumber === openItemId || d.id === openItemId);
    if (found) setViewDoc(found);
  }, [openItemId, docs]);

  const handleTransition = async (doc, newState, comment) => {
    try {
      const { data: updated } = await documentsAPI.transition(doc.id, newState, comment || '');
      addToast(`${doc.documentNumber || doc.id} → ${newState.replace(/_/g, ' ')}`, 'success');
      // Update both the list and the open detail modal without closing it
      setDocs(p => p.map(x => x.id === updated.id ? updated : x));
      setViewDoc(prev => prev?.id === updated.id ? updated : prev);
    } catch (err) { addToast(err.response?.data?.error || 'Transition failed', 'error'); }
  };

  const handleCheckout = async (doc) => {
    try {
      const { data: result } = await documentsAPI.checkout(doc.id);
      addToast(`${doc.documentNumber || doc.id} checked out`, 'success');
      fetchDocs();

      if (!result?.checkoutInfo?.hasFile || !result.checkoutInfo.latestVersion) {
        addToast('No file attached — upload a file to this document first', 'info');
        return;
      }

      const { latestVersion, originalFilename, fileMimeType } = result.checkoutInfo;
      const baseName = (originalFilename || doc.documentNumber || doc.id).replace(/\.[^.]+$/, '');

      // ── Step 1: PDF download (existing behavior — unchanged) ──────
      try {
        const pdfResp = await documentsAPI.downloadVersion(doc.id, latestVersion, { asPdf: true });
        const pdfBlob = pdfResp.data instanceof Blob
          ? pdfResp.data
          : new Blob([pdfResp.data], { type: 'application/pdf' });
        const pdfUrl = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = pdfUrl;
        a.download = `${baseName}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(pdfUrl), 2000);
        addToast('PDF downloaded — ready for editing', 'success');
      } catch (dlErr) {
        let errMsg = 'PDF download failed';
        try {
          errMsg = dlErr.response?.data instanceof Blob
            ? JSON.parse(await dlErr.response.data.text()).error
            : dlErr.response?.data?.error || dlErr.message || errMsg;
        } catch { /* keep default */ }
        addToast(errMsg, 'error');
      }

      // ── Step 2: Fetch original file blob for Google Workspace ─────
      // We download it here (during the async handler) and store it in
      // state. The actual window.open() happens only when the user clicks
      // the "Open in Google Workspace" button — this is required because
      // browsers block window.open() calls that happen inside async
      // operations rather than directly from a user click event.
      if (isWorkspaceSupported(fileMimeType)) {
        try {
          const origResp = await documentsAPI.downloadVersion(
            doc.id, latestVersion, { asPdf: false }
          );
          const origBlob = origResp.data instanceof Blob
            ? origResp.data
            : new Blob([origResp.data], { type: fileMimeType || 'application/octet-stream' });

          // Store blob in state — the panel will let the user click to open
          setGwPending({
            blob:     origBlob,
            filename: originalFilename || `${baseName}`,
            mimeType: fileMimeType || 'application/octet-stream',
          });
        } catch {
          // Non-critical: original file download failed — panel just won't show
        }
      }

    } catch (err) { addToast(err.response?.data?.error || 'Checkout failed', 'error'); }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    try {
      await documentsAPI.delete(deleteTarget.id);
      setDocs(p => p.filter(x => x.id !== deleteTarget.id));
      if (viewDoc?.id === deleteTarget.id) setViewDoc(null);
      setDeleteTarget(null);
      addToast('Document deleted', 'success');
    } catch { addToast('Delete failed', 'error'); }
  };

  const openDetail = async (doc) => {
    try {
      const { data } = await documentsAPI.get(doc.id);
      setViewDoc(data);
    } catch { setViewDoc(doc); }
  };

  const totalPages = Math.ceil(docs.length / PER_PAGE);
  const pageDocs   = docs.slice((page - 1) * PER_PAGE, page * PER_PAGE);

  const stateCounts = LIFECYCLE_STATES.reduce((a, s) => ({
    ...a,
    [s]: docs.filter(d => (d.lifecycleState || d.status) === s).length,
  }), {});

  return (
    <div>
      <div className="module-header">
        <div>
          <div className="module-title">Document Management</div>
          <div className="module-subtitle">
            ISO 9001 / FDA 21 CFR Part 11 compliant — {docs.length} documents
          </div>
        </div>
        <div className="header-actions">
          <span className="live-badge"><span className="live-dot" />Live</span>
          <button className="btn btn-secondary btn-sm" onClick={fetchDocs}>↻ Refresh</button>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditDoc(null); setShowModal(true); }}>
            + New Document
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', marginBottom: 16 }}>
        <div className="stat-card blue">
          <div className="stat-label">Total</div>
          <div className="stat-value">{docs.length}</div>
          <div className="stat-sub">All documents</div>
        </div>
        <div className="stat-card green">
          <div className="stat-label">Released</div>
          <div className="stat-value">{stateCounts.released || 0}</div>
          <div className="stat-sub">Active released</div>
        </div>
        <div className="stat-card orange">
          <div className="stat-label">In Review</div>
          <div className="stat-value">{(stateCounts.in_review || 0) + (stateCounts.pending_approval || 0)}</div>
          <div className="stat-sub">Awaiting approval</div>
        </div>
        <div className="stat-card purple">
          <div className="stat-label">Checked Out</div>
          <div className="stat-value">{docs.filter(d => d.checkedOutBy).length}</div>
          <div className="stat-sub">Being edited</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Draft</div>
          <div className="stat-value">{stateCounts.draft || 0}</div>
          <div className="stat-sub">In preparation</div>
        </div>
      </div>

      {/* Tabs */}
      <div className="tabs">
        {[['list', '📋 Document Register'], ['lifecycle', '🔄 Lifecycle Board'], ['versions', '📂 Version History']].map(([t, l]) => (
          <button key={t} className={`tab ${activeTab === t ? 'active' : ''}`} onClick={() => setActiveTab(t)}>{l}</button>
        ))}
      </div>

      {activeTab === 'list' && (
        <>
          {/* State filter chips */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {LIFECYCLE_STATES.map(s => (
              <button
                key={s}
                onClick={() => setFilters(f => ({ ...f, status: f.status === s ? 'all' : s }))}
                style={{
                  padding: '3px 12px', borderRadius: 99, fontSize: 11, fontWeight: 700,
                  cursor: 'pointer', border: 'none',
                  background: filters.status === s ? STATE_COLOR[s] : `${STATE_COLOR[s]}22`,
                  color: filters.status === s ? 'white' : STATE_COLOR[s],
                  transition: 'all 0.15s',
                }}
              >
                {s.replace(/_/g, ' ')} ({stateCounts[s] || 0})
              </button>
            ))}
          </div>

          {/* Filter bar */}
          <div className="filters-bar">
            <div className="filter-input-wrap" style={{ flex: 1 }}>
              <span>🔍</span>
              <input
                placeholder="Search by title, document number, owner…"
                value={filters.q}
                onChange={e => {
                  const q = e.target.value;
                  setFilters(f => ({ ...f, q }));
                  clearTimeout(searchTimer.current);
                  searchTimer.current = setTimeout(fetchDocs, 350);
                }}
              />
            </div>
            <select className="filter-select" value={filters.type} onChange={e => setFilters(f => ({ ...f, type: e.target.value }))}>
              <option value="all">All Types</option>
              {DOC_TYPES.map(t => <option key={t}>{t}</option>)}
            </select>
            <select className="filter-select" value={filters.sort} onChange={e => setFilters(f => ({ ...f, sort: e.target.value }))}>
              <option value="modified">Sort: Modified</option>
              <option value="title">Sort: Title</option>
            </select>
            <span style={{ fontSize: 12, color: '#a0aec0', whiteSpace: 'nowrap' }}>{docs.length} documents</span>
          </div>

          {/* Table */}
          <div className="table-wrap">
            {loading ? (
              <div className="page-loading"><div className="spinner" /></div>
            ) : pageDocs.length === 0 ? (
              <div className="empty-state">
                <div style={{ fontSize: 48 }}>📄</div>
                <div className="empty-state-title">No documents found</div>
              </div>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Doc Number</th>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Rev</th>
                    <th>State</th>
                    <th>Owner</th>
                    <th>Versions</th>
                    <th>File</th>
                    <th>Modified</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageDocs.map(doc => {
                    const state = doc.lifecycleState || doc.status || 'draft';
                    const isCheckedOut = !!doc.checkedOutBy;
                    const latestVer = doc.versions?.[doc.versions.length - 1];
                    return (
                      <tr key={doc.id} onDoubleClick={() => openDetail(doc)}>
                        <td>
                          <span style={{ fontFamily: 'monospace', fontSize: 12, color: '#3182ce', cursor: 'pointer' }}
                            onClick={() => openDetail(doc)}>
                            {doc.documentNumber || doc.id}
                          </span>
                          {isCheckedOut && <span title={`Checked out by ${doc.checkedOutBy}`} style={{ marginLeft: 4 }}>🔒</span>}
                        </td>
                        <td style={{ maxWidth: 260 }}>
                          <span style={{ cursor: 'pointer', fontWeight: 500 }} onClick={() => openDetail(doc)}>
                            {doc.title}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontSize: 11, background: '#edf2f7', padding: '2px 7px', borderRadius: 4 }}>
                            {doc.type}
                          </span>
                        </td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12, color: '#718096' }}>{doc.rev}</td>
                        <td>{stateBadge(state)}</td>
                        <td style={{ fontSize: 13 }}>{doc.owner}</td>
                        <td style={{ textAlign: 'center' }}>
                          <span style={{ fontSize: 12, fontFamily: 'monospace' }}>
                            {doc.versionCount || doc.versions?.length || 1}
                          </span>
                        </td>
                        <td style={{ fontSize: 13 }}>
                          {(doc.hasFile || (doc.size && doc.size !== '0 B' && doc.size !== '0 KB')) ? (
                            <span style={{ color: '#38a169' }}>
                              {fileIcon(latestVer?.fileMimeType || doc.fileMimeType)} {doc.size || 'File'}
                            </span>
                          ) : (
                            <span style={{ color: '#a0aec0', fontSize: 12 }}>No file</span>
                          )}
                        </td>
                        <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{doc.modified}</td>
                        <td>
                          <div style={{ display: 'flex', gap: 4 }}>
                            <button className="btn-icon" onClick={() => openDetail(doc)} title="View details">◉</button>
                            <button className="btn-icon" onClick={() => onOpenDetail?.(doc)} title="Open full page">⤢</button>
                            <button className="btn-icon" onClick={() => { setEditDoc(doc); setShowModal(true); }} title="Edit metadata">✏</button>
                            <button className="btn-icon" style={{ color: 'var(--danger)' }} onClick={() => setDeleteTarget(doc)} title="Delete">🗑</button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="pagination">
              <button className="page-btn" disabled={page === 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
              {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => i + 1).map(p => (
                <button key={p} className={`page-btn ${page === p ? 'active' : ''}`} onClick={() => setPage(p)}>{p}</button>
              ))}
              <button className="page-btn" disabled={page === totalPages} onClick={() => setPage(p => p + 1)}>Next →</button>
            </div>
          )}
        </>
      )}

      {activeTab === 'lifecycle' && (
        <div style={{ display: 'flex', gap: 12, overflowX: 'auto', paddingBottom: 8 }}>
          {LIFECYCLE_STATES.filter(s => !['cancelled'].includes(s)).map(state => {
            const stateDocs = docs.filter(d => (d.lifecycleState || d.status) === state);
            return (
              <div key={state} style={{ minWidth: 210, flex: '0 0 210px' }}>
                <div style={{
                  background: `${STATE_COLOR[state]}22`,
                  border: `1px solid ${STATE_COLOR[state]}55`,
                  borderRadius: '8px 8px 0 0',
                  padding: '8px 12px',
                  display: 'flex', justifyContent: 'space-between',
                }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: STATE_COLOR[state], textTransform: 'capitalize' }}>
                    {state.replace(/_/g, ' ')}
                  </span>
                  <span style={{ fontSize: 11, background: STATE_COLOR[state], color: 'white', padding: '1px 7px', borderRadius: 99 }}>
                    {stateDocs.length}
                  </span>
                </div>
                <div style={{
                  border: `1px solid ${STATE_COLOR[state]}44`, borderTop: 'none',
                  borderRadius: '0 0 8px 8px', minHeight: 80,
                  maxHeight: 400, overflowY: 'auto',
                }}>
                  {stateDocs.map(doc => (
                    <div key={doc.id}
                      onClick={() => openDetail(doc)}
                      style={{
                        padding: '10px 12px', cursor: 'pointer',
                        borderBottom: '1px solid #f0f0f0',
                        background: '#fff',
                      }}
                    >
                      <div style={{ fontSize: 11, fontFamily: 'monospace', color: '#3182ce' }}>{doc.documentNumber || doc.id}</div>
                      <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2, color: '#2d3748' }}>{doc.title}</div>
                      <div style={{ fontSize: 11, color: '#a0aec0', marginTop: 2 }}>{doc.type} · {doc.rev}</div>
                      {doc.checkedOutBy && (
                        <div style={{ fontSize: 10, color: '#c53030', marginTop: 2 }}>🔒 {doc.checkedOutBy}</div>
                      )}
                    </div>
                  ))}
                  {stateDocs.length === 0 && (
                    <div style={{ padding: '16px 12px', fontSize: 11, color: '#a0aec0', textAlign: 'center' }}>No documents</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {activeTab === 'versions' && <VersionHistoryView docs={docs} />}

      {/* Create / Edit modal */}
      {showModal && (
        <DocFormModal doc={editDoc} onClose={() => setShowModal(false)} onSaved={fetchDocs} />
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <DeleteConfirmModal
          itemLabel={`Document ${deleteTarget.documentNumber || deleteTarget.id} — ${deleteTarget.title}`}
          detail="All version history and attachments will be permanently removed."
          onConfirm={handleDeleteConfirm}
          onClose={() => setDeleteTarget(null)}
        />
      )}

      {/* Google Workspace action panel — appears after checkout */}
      {gwPending && (
        <GoogleWorkspacePanel
          blob={gwPending.blob}
          filename={gwPending.filename}
          mimeType={gwPending.mimeType}
          onClose={() => setGwPending(null)}
          addToast={addToast}
        />
      )}

      {/* Detail / version / check-in modal */}
      {viewDoc && (
        <DocDetailModal
          doc={viewDoc}
          currentUser={currentUser}
          onClose={() => setViewDoc(null)}
          onTransition={handleTransition}
          onCheckout={handleCheckout}
          onCheckin={() => {}}
          onRefresh={() => { fetchDocs(); setViewDoc(null); }}
        />
      )}
    </div>
  );
}
