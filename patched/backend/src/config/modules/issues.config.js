// ============================================================
// FILE    : issues.config.js
// PATH    : backend/src/config/modules/issues.config.js
// USED BY : backend/src/routes/issues.js
//           backend/src/routes/cmIssues.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Issue Tracker module.  Future developers who need to
//   add a new issue status, change severity options, adjust SLA
//   response times, or link issues to additional modules should
//   ONLY edit this file — route files must not hardcode these values.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid status strings accepted on create/update.
//                          Must match STATUSES[].id in the frontend
//                          issues.config.js.
//
//  allowedSeverities     → Valid severity strings (Critical, High, Medium, Low).
//                          Must match SEVERITIES in the frontend config.
//
//  allowedModules        → Module names an issue can be linked to.
//                          Must match MODULES in the frontend config.
//
//  defaults.status       → Status assigned to a new issue if none is provided.
//  defaults.severity     → Severity assigned if none is provided.
//  defaults.module       → Linked module assigned if none is provided.
//
//  slaHours              → Maps each severity to an SLA response window in hours.
//                          The backend sets sla_response_due = now + slaHours[severity].
//                          Change these numbers to adjust how long teams have
//                          to respond before an issue turns "at_risk" or "breached".
//
//  notification.category → Category tag for notifications from this module.
//  notification.linkPrefix → Navigation link prefix for assignment notifications.
//                            Must match the module key in AppLayout.jsx.
//
// EXAMPLE CHANGE
//   To tighten SLA for High severity from 48h to 24h:
//     Change slaHours.High from 48 to 24 in this file only.
// ============================================================
'use strict';

module.exports = {
  allowedStatuses: ['draft', 'todo', 'in_work', 'in_approval', 'completed'],

  allowedSeverities: ['Critical', 'High', 'Medium', 'Low'],

  // Modules an issue can be linked to
  allowedModules: ['General', 'Quality', 'Change', 'Documents', 'Parts'],

  // Default field values
  defaults: {
    status:   'draft',
    severity: 'Medium',
    module:   'General',
  },

  // SLA response hours by severity (used to set sla_response_due)
  slaHours: {
    Critical: 24,
    High:     48,
    Medium:   72,
    Low:      168,
  },

  // Notification settings
  notification: {
    category:   'issues',
    linkPrefix: 'issues',
  },
};
