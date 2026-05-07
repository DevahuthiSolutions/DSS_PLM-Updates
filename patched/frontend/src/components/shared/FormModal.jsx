/**
 * FILE: FormModal.jsx
 * PATH: src/components/shared/FormModal.jsx
 *
 * PURPOSE:
 *   Standard modal shell for all Create / Edit forms across every module.
 *   Provides consistent header, scrollable body, and action footer.
 *   Clicking the overlay backdrop closes the modal.
 *
 * PROPS:
 *   title      string — shown in the blue modal header
 *   icon       string — emoji / glyph before the title
 *   onClose    () => void — called when Cancel or backdrop is clicked
 *   onSave     () => void — called when Save button is clicked
 *   saving     bool — disables Save button and shows "Saving…" label
 *   saveLabel  string — Save button text (default "Save")
 *   size       'sm' | 'md' | 'lg' | 'xl' — controls max-width (default 'md')
 *   disabled   bool — disables Save button when form is invalid
 *   children   ReactNode — the form fields go here
 *   footer     ReactNode — completely override the footer (overrides onSave/Cancel)
 *
 * USAGE:
 *   <FormModal title="New Part" icon="⚙" onClose={onClose} onSave={handleSave} saving={saving}>
 *     <div className="form-grid">...</div>
 *   </FormModal>
 */

import React from 'react';

/**
 * FormModal — consistent modal shell for Create / Edit forms.
 *
 * Props:
 *   title:     string (shown in header)
 *   icon:      string emoji/glyph
 *   onClose:   () => void
 *   onSave:    () => void
 *   saving:    bool
 *   saveLabel: string (default "Save")
 *   size:      'sm' | 'md' | 'lg' | 'xl' (default 'md')
 *   disabled:  bool (disables save button when form is invalid)
 *   children:  ReactNode (form fields)
 *   footer:    ReactNode (override footer completely)
 */
export default function FormModal({
  title,
  icon,
  onClose,
  onSave,
  saving   = false,
  saveLabel = 'Save',
  size     = 'md',
  disabled = false,
  children,
  footer,
}) {
  const sizeClass = size === 'sm' ? 'modal-sm'
                  : size === 'lg' ? 'modal-lg'
                  : size === 'xl' ? 'modal-xl'
                  : '';

  const handleOverlayClick = (e) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <div className="modal-overlay" onClick={handleOverlayClick}>
      <div className={`modal ${sizeClass}`} onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">
            {icon && <span style={{ marginRight: 6 }}>{icon}</span>}
            {title}
          </span>
          <button className="modal-close" onClick={onClose} aria-label="Close">&#215;</button>
        </div>

        <div className="modal-body">
          {children}
        </div>

        <div className="modal-footer">
          {footer || (
            <>
              <button className="btn btn-secondary btn-sm" onClick={onClose} disabled={saving}>
                Cancel
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={onSave}
                disabled={saving || disabled}
              >
                {saving ? 'Saving…' : saveLabel}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
