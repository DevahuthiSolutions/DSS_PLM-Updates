// ============================================================
// FILE    : quality.config.js
// PATH    : backend/src/config/modules/quality.config.js
// USED BY : backend/src/routes/ncrs.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Quality / NCR (Non-Conformance Report) module.
//   Future developers who need to add a disposition option,
//   change severity levels, or update NCR status values should
//   ONLY edit this file — routes/ncrs.js must not hardcode these.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid NCR status strings.  Adding a status here
//                          allows it to be saved.  Must match STATUSES in
//                          frontend quality.config.js.
//
//  allowedSeverities     → Valid severity strings (Critical, Major, Minor).
//                          Must match SEVERITIES in the frontend config.
//
//  allowedDispositions   → Valid disposition strings shown in the "Disposition"
//                          field (Hold, Rework, Scrap, etc.).
//                          Add a new disposition option here.
//                          Must match DISPOSITIONS in the frontend config.
//
//  defaults.status       → Default NCR status on creation.
//  defaults.severity     → Default severity if not provided.
//  defaults.disposition  → Default disposition if not provided.
//  defaults.qty          → Default non-conforming quantity.
//
//  notification.category → Category tag for notifications from this module.
//  notification.linkPrefix → Navigation link prefix (e.g. 'quality/NCR-001').
//
// EXAMPLE CHANGE
//   To add a new disposition "Repair and Use":
//     1. Add 'Repair and Use' to allowedDispositions in this file.
//     2. Add 'Repair and Use' to DISPOSITIONS in frontend quality.config.js.
//   No route or component code needs to change.
// ============================================================
'use strict';

module.exports = {
  allowedStatuses: ['open', 'investigating', 'pending_disposition', 'closed'],

  allowedSeverities: ['Critical', 'Major', 'Minor'],

  allowedDispositions: [
    'Hold',
    'Use As-Is',
    'Rework',
    'Scrap',
    'Return to Supplier',
    'Under Review',
  ],

  // Default field values
  defaults: {
    status:      'open',
    severity:    'Major',
    disposition: 'Hold',
    qty:         1,
  },

  // Notification settings
  notification: {
    category:   'quality',
    linkPrefix: 'quality',
  },
};
