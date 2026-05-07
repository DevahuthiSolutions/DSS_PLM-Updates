// ============================================================
// FILE    : capa.config.js
// PATH    : backend/src/config/modules/capa.config.js
// USED BY : backend/src/routes/capas.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the CAPA (Corrective and Preventive Action) module.
//   Future developers who need to add a CAPA phase, introduce
//   a new CAPA type, add a root cause source, change severity
//   levels, or update status values should ONLY edit this file
//   — routes/capas.js must not hardcode these values.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid status strings for a CAPA.  Must match
//                          STATUSES in frontend capa.config.js.
//
//  allowedTypes          → Valid CAPA classification types
//                          (Corrective, Preventive, Combined).
//                          Must match TYPES in the frontend config.
//
//  allowedSources        → Valid root cause source options.
//                          Must match SOURCES in the frontend config.
//
//  allowedSeverities     → Valid severity levels.
//                          Must match SEVERITIES in the frontend config.
//
//  phases                → Ordered lifecycle phases.  The backend uses this
//                          to validate phase transitions.
//                          Must match PHASES in the frontend config.
//
//  defaults.status       → Default status when creating a CAPA.
//  defaults.type         → Default CAPA type if not provided.
//  defaults.severity     → Default severity if not provided.
//  defaults.phase        → Default starting phase.
//  defaults.source       → Default source if not provided.
//
//  notification.category → Category tag for CAPA assignment notifications.
//  notification.linkPrefix → Navigation link prefix (e.g. 'capa/CAPA-001').
//
// EXAMPLE CHANGE
//   To add a new phase "Management Review" between Implementation and Closure:
//     1. Insert 'Management Review' into the phases array here (at position 6).
//     2. Insert 'Management Review' into PHASES in frontend capa.config.js.
//     3. Add a matching colour to PHASE_COLORS in frontend capa.config.js.
// ============================================================
'use strict';

module.exports = {
  allowedStatuses: ['open', 'in_progress', 'pending_verification', 'closed', 'cancelled'],

  allowedTypes: ['Corrective', 'Preventive', 'Combined'],

  allowedSources: [
    'Customer Complaint',
    'Audit Finding',
    'NCR',
    'Internal Deviation',
    'Supplier Issue',
    'Product Recall',
    'Other',
  ],

  allowedSeverities: ['Critical', 'Major', 'Minor'],

  // CAPA lifecycle phases in order
  phases: [
    'Problem Definition',
    'Containment Action',
    'Root Cause Analysis',
    'Action Planning',
    'Implementation',
    'Effectiveness Verification',
    'Closure',
  ],

  // Default field values
  defaults: {
    status:   'open',
    type:     'Corrective',
    severity: 'Major',
    phase:    'Problem Definition',
    source:   'Internal Deviation',
  },

  // Notification settings
  notification: {
    category:   'capa',
    linkPrefix: 'capa',
  },
};
