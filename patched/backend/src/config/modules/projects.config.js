// ============================================================
// FILE    : projects.config.js
// PATH    : backend/src/config/modules/projects.config.js
// USED BY : backend/src/routes/projects.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Projects module.  This covers project health statuses,
//   project and task lifecycle states, project types, project phases,
//   and scheduling constraint types (FR-PRJ, FR-TSK, FR-SCH specs).
//   Future developers who need to change any of these should
//   ONLY edit this file — routes/projects.js must not hardcode them.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid project health status strings
//                          (on-track, at-risk, delayed, complete).
//                          Must match STATUS_COLOR keys in frontend config.
//
//  allowedLifecycleStates → Valid project lifecycle state strings
//                           (Draft, To Do, In Work, In Approval, Completed, Cancelled).
//                           Must match PROJ_LC_STATES in frontend config.
//
//  allowedTaskStates     → Valid task lifecycle state strings.
//                          Must match TASK_STATES in frontend config.
//
//  allowedPhases         → Valid project phase strings.
//                          Must match PHASES in the frontend config.
//
//  allowedTypes          → Valid project type strings.
//                          Must match PROJECT_TYPES in the frontend config.
//
//  constraintTypes       → Valid task scheduling constraint codes (FR-SCH-008).
//                          Must match CONSTRAINT_TYPES in frontend config.
//
//  constraintNeedsDate   → Constraint codes that require a date to be set.
//                          Must match CONSTRAINT_NEEDS_DATE in frontend config.
//
//  defaults.*            → Default field values applied when not provided.
//
//  notification.category → Category tag for project assignment notifications.
//  notification.linkPrefix → Navigation link prefix (e.g. 'projects/PRJ-001').
//
// EXAMPLE CHANGE
//   To add a new project type "Regulatory":
//     1. Add 'Regulatory' to allowedTypes in this file.
//     2. Add 'Regulatory' to PROJECT_TYPES in frontend projects.config.js.
// ============================================================
'use strict';

module.exports = {
  // Project health status values
  allowedStatuses: ['on-track', 'at-risk', 'delayed', 'complete'],

  // Project lifecycle states (FR-PRJ-009..012)
  allowedLifecycleStates: ['Draft', 'To Do', 'In Work', 'In Approval', 'Completed', 'Cancelled'],

  // Task lifecycle states (FR-TSK)
  allowedTaskStates: ['Draft', 'To Do', 'In Work', 'In Approval', 'Completed'],

  // Project phases
  allowedPhases: ['Planning', 'Design', 'Development', 'Testing', 'Deployment', 'Closed'],

  // Project types
  allowedTypes: [
    'New Product Development',
    'Cost Reduction',
    'Process Improvement',
    'Compliance',
    'Research',
    'Other',
  ],

  // Task scheduling constraint types (FR-SCH-008)
  constraintTypes: ['ASAP', 'ALAP', 'SNET', 'FNET', 'SNLT', 'FNLT', 'MFO', 'MSO'],

  // Constraint types that require a date to be set
  constraintNeedsDate: ['SNET', 'FNET', 'SNLT', 'FNLT', 'MFO', 'MSO'],

  // Default field values
  defaults: {
    status:         'on-track',
    lifecycleState: 'Draft',
    taskState:      'Draft',
    phase:          'Planning',
    progress:       0,
    scheduleFrom:   'start',
    baseCurrency:   'USD',
    constraintType: 'ASAP',
  },

  // Notification settings
  notification: {
    category:   'projects',
    linkPrefix: 'projects',
  },
};
