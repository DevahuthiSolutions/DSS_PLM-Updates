// ============================================================
// FILE    : programs.config.js
// PATH    : backend/src/config/modules/programs.config.js
// USED BY : backend/src/routes/projects.js  (Programs use the projects table
//           filtered by type; no separate programs route exists yet)
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Programs (Portfolio) module.  The Programs module is a
//   portfolio-level view of projects.  Future developers who need
//   to add a program type or change allowed status values should
//   ONLY edit this file.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid health status strings for programs
//                          (on-track, at-risk, delayed, complete).
//                          Must match STATUS_COLOR keys in frontend
//                          programs.config.js.
//
//  allowedTypes          → Valid program type strings shown in the
//                          create/edit form.
//                          Must match PROGRAM_TYPES in frontend config.
//
//  defaults.status       → Default program health status on creation.
//
//  notification.category → Category tag for program assignment notifications.
//  notification.linkPrefix → Navigation link prefix (e.g. 'programs/PGM-001').
//
// EXAMPLE CHANGE
//   To add a new program type "Joint Venture":
//     1. Add 'Joint Venture' to allowedTypes in this file.
//     2. Add 'Joint Venture' to PROGRAM_TYPES in frontend programs.config.js.
// ============================================================
'use strict';

module.exports = {
  allowedStatuses: ['on-track', 'at-risk', 'delayed', 'complete'],

  allowedTypes: [
    'New Product Development',
    'Cost Reduction',
    'Process Improvement',
    'Compliance',
    'Research',
    'Other',
  ],

  // Default field values
  defaults: {
    status: 'on-track',
  },

  // Notification settings
  notification: {
    category:   'programs',
    linkPrefix: 'programs',
  },
};
