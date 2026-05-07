/**
 * FILE: DeleteConfirmModal.jsx
 * PATH: src/components/shared/DeleteConfirmModal.jsx
 * USED BY: Documents, Parts, Quality, Issues, ChangeManagement, CAPA, Users modules
 *
 * PURPOSE
 *   Reusable two-step UI delete confirmation modal.
 *   Replaces browser window.confirm() with a consistent in-app dialog.
 *
 * PROPS
 *   itemLabel  {string} — what is being deleted, e.g. "Document DOC-001"
 *   detail     {string} — optional extra warning line shown in step 1
 *   onConfirm  {fn}     — async function called when user confirms delete
 *   onClose    {fn}     — called when modal is dismissed
 *
 * USAGE
 *   <DeleteConfirmModal
 *     itemLabel={`Document ${doc.documentNumber}`}
 *     detail="All version history will be permanently removed."
 *     onConfirm={() => handleDeleteConfirmed(doc)}
 *     onClose={() => setDeleteTarget(null)}
 *   />
 *
 * STEPS
 *   Step 1 — Shows item name + warning, offers "Delete" or "Cancel"
 *   Step 2 — Final confirmation, shows "Confirm Delete" (red) or "Back"
 */

import React, { useState } from 'react';

export default function DeleteConfirmModal({ itemLabel, detail, onConfirm, onClose }) {
  const [step,    setStep]    = useState(1);
  const [loading, setLoading] = useState(false);

  const handleConfirm = async () => {
    setLoading(true);
    try {
      await onConfirm();
      // onClose called by parent after successful delete (list update)
    } catch {
      setLoading(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={e => e.target === e.currentTarget && !loading && onClose()}
    >
      <div className="modal modal-sm" onClick={e => e.stopPropagation()} style={{ maxWidth: 420 }}>

        {/* Header */}
        <div className="modal-header" style={{ background: 'var(--danger, #c53030)' }}>
          <span className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            🗑 Delete Confirmation
          </span>
          <button className="modal-close" onClick={onClose} disabled={loading}>✕</button>
        </div>

        {/* ── Step 1: Warning ─────────────────────────────────── */}
        {step === 1 && (
          <>
            <div className="modal-body" style={{ textAlign: 'center', padding: '24px 20px 16px' }}>
              <div style={{ fontSize: 44, lineHeight: 1, marginBottom: 12 }}>⚠️</div>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                Delete {itemLabel}?
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: detail ? 8 : 0 }}>
                This action <strong>cannot be undone</strong>.
              </div>
              {detail && (
                <div style={{
                  fontSize: 12, color: 'var(--text-muted)',
                  background: 'var(--bg, #f8f9fa)', borderRadius: 4,
                  padding: '8px 12px', marginTop: 10,
                }}>
                  {detail}
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button className="btn btn-danger" onClick={() => setStep(2)}>
                Delete →
              </button>
            </div>
          </>
        )}

        {/* ── Step 2: Final confirm ────────────────────────────── */}
        {step === 2 && (
          <>
            <div className="modal-body" style={{ textAlign: 'center', padding: '24px 20px 16px' }}>
              <div style={{ fontSize: 44, lineHeight: 1, marginBottom: 12 }}>🗑</div>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                Are you absolutely sure?
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                You are about to permanently delete <strong>{itemLabel}</strong>.
              </div>
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setStep(1)}
                disabled={loading}
              >
                ← Back
              </button>
              <button
                className="btn btn-danger"
                onClick={handleConfirm}
                disabled={loading}
              >
                {loading ? 'Deleting…' : '🗑 Confirm Delete'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
