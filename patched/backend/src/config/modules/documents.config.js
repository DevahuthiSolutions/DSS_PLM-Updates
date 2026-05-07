// ============================================================
// FILE    : documents.config.js
// PATH    : backend/src/config/modules/documents.config.js
// USED BY : backend/src/routes/documents.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Documents module.  Future developers who need to add
//   a new document type, change an allowed lifecycle state, update
//   the default retention period, or adjust notification settings
//   should ONLY edit this file — routes/documents.js must NOT
//   contain these values as hardcoded strings or arrays.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedTypes          → Document type values the backend accepts on
//                          create/update.  Adding a value here allows that
//                          type to be saved to the database.
//                          Must match the DOC_TYPES array in:
//                          frontend/src/config/modules/documents.config.js
//
//  lifecycleStates       → All valid lifecycle state strings.  The backend
//                          validates transitions against this list.
//                          Must match LIFECYCLE_STATES in the frontend config.
//
//  allowedConfidentiality → Valid confidentiality level strings.
//                          Must match CONFIDENTIALITY in the frontend config.
//
//  defaults              → Default field values applied when a field is
//                          not provided in the create request body.
//                          Change default document type, revision label,
//                          retention years, or confidentiality level here.
//
//  notification.category → Category tag stored on notifications created
//                          by this module.  Used for icon/colour mapping
//                          in the frontend notification panel.
//
//  notification.linkPrefix → Prefix for the navigation link stored in
//                            notifications (e.g. 'documents/DOC-001').
//                            Must match the frontend module key in AppLayout.
//
// EXAMPLE CHANGE
//   To add a new document type "Work Order":
//     1. Add 'Work Order' to allowedTypes in this file.
//     2. Add 'Work Order' to DOC_TYPES in frontend documents.config.js.
//   No route or component code needs to change.
// ============================================================
'use strict';

module.exports = {
  // Allowed document type values (validated on create/update)
  allowedTypes: [
    'SOP', 'WI', 'Specification', 'Drawing', 'Report',
    'CAPA', 'ECO', 'Manual', 'Form', 'Template', 'Other',
  ],

  // Valid lifecycle states
  lifecycleStates: [
    'draft', 'in_review', 'pending_approval', 'approved',
    'released', 'under_change', 'obsolete', 'cancelled',
  ],

  // Allowed confidentiality values
  allowedConfidentiality: ['Public', 'Internal', 'Confidential', 'Restricted'],

  // Default values applied when not provided
  defaults: {
    type:           'SOP',
    lifecycleState: 'draft',
    rev:            'Rev A',
    confidentiality:'Internal',
    isControlled:   true,
    retentionYears: 7,
  },

  // Notification settings
  notification: {
    category:   'documents',
    linkPrefix: 'documents',
  },
};
