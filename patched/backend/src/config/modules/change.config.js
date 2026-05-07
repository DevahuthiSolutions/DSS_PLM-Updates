// ============================================================
// FILE    : change.config.js
// PATH    : backend/src/config/modules/change.config.js
// USED BY : backend/src/routes/changeRequests.js
//           backend/src/routes/changeActions.js
//           backend/src/routes/cmIssues.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Change Management module.  This covers both Change
//   Requests (CRs) and Change Actions (CAs).  Future developers
//   who need to add a status, change priority options, or modify
//   allowed state transitions should ONLY edit this file
//   — route files must not hardcode these values.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid status strings for both CRs and CAs.
//                          Must match CR_STATUSES[].id and CA_STATUSES[].id
//                          in frontend change.config.js.
//
//  allowedPriorities     → Valid priority strings (Critical, High, Medium, Low).
//                          Must match PRIORITIES in the frontend config.
//
//  crTransitions         → Server-side state machine for Change Requests.
//                          Maps current status → array of allowed next statuses.
//                          The backend enforces these rules on every status update.
//                          NOTE: 'approved' is intentionally empty — CRs auto-
//                          complete when all their CAs are marked completed.
//                          Must match CR_TRANSITIONS in the frontend config.
//
//  caTransitions         → Server-side state machine for Change Actions.
//                          Must match CA_TRANSITIONS in the frontend config.
//
//  defaults.status       → Default status when creating a CR or CA.
//  defaults.priority     → Default priority when none is provided.
//
//  notification.category → Category tag for change-related notifications.
//  notification.linkPrefix → Navigation link prefix (e.g. 'change/CR-001').
//
// EXAMPLE CHANGE
//   To add an "On Hold" status between in_work and in_approval:
//     1. Add 'on_hold' to allowedStatuses here.
//     2. Add 'on_hold' to crTransitions.in_work and caTransitions.in_work.
//     3. Add { id:'on_hold', label:'On Hold', color:'#888' } to CR_STATUSES
//        and CA_STATUSES in frontend change.config.js.
//     4. Add 'on_hold':['in_work'] to CR_TRANSITIONS and CA_TRANSITIONS
//        in frontend change.config.js.
// ============================================================
'use strict';

module.exports = {
  allowedStatuses: ['draft', 'in_work', 'in_approval', 'approved', 'completed'],

  allowedPriorities: ['Critical', 'High', 'Medium', 'Low'],

  // CR state machine: current state → allowed next states
  // CR auto-completes when all CAs complete, so 'approved' has no manual transitions
  crTransitions: {
    draft:       ['in_work'],
    in_work:     ['in_approval', 'draft'],
    in_approval: ['approved', 'draft'],
    approved:    [],
    completed:   [],
  },

  // CA state machine
  caTransitions: {
    draft:       ['in_work'],
    in_work:     ['in_approval', 'draft'],
    in_approval: ['approved', 'draft'],
    approved:    ['completed'],
    completed:   [],
  },

  // Default field values
  defaults: {
    status:   'draft',
    priority: 'Medium',
  },

  // Notification settings
  notification: {
    category:   'change',
    linkPrefix: 'change',
  },
};
