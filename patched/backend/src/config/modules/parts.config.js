// ============================================================
// FILE    : parts.config.js
// PATH    : backend/src/config/modules/parts.config.js
// USED BY : backend/src/routes/parts.js
// ============================================================
//
// PURPOSE
//   Single source of truth for all backend-configurable values
//   in the Parts Catalog & BOM module.  Future developers who
//   need to add a part status, a new part class category, or a
//   new unit-of-measure option should ONLY edit this file
//   — routes/parts.js must not hardcode these values.
//
// WHAT YOU CAN CHANGE HERE
// ─────────────────────────────────────────────────────────────
//  allowedStatuses       → Valid part status strings (draft, review,
//                          released, obsolete).
//                          Must match PART_STATUSES in frontend parts.config.js.
//
//  allowedClasses        → Valid part class/category strings
//                          (Mechanical, Electronic, Fastener, etc.).
//                          Must match PART_CLASSES in frontend parts.config.js
//                          AND in frontend fields.config.js.
//
//  allowedUOM            → Valid unit-of-measure strings (Each, Kg, Meter …).
//                          Must match PART_UOM_OPTIONS in frontend parts.config.js
//                          AND in frontend fields.config.js.
//
//  defaults.status       → Default status for a newly created part.
//  defaults.class        → Default class if none is provided.
//  defaults.uom          → Default unit of measure.
//  defaults.rev          → Default revision label.
//  defaults.cost         → Default cost value.
//  defaults.leadTime     → Default lead time in days.
//
//  notification.category → Category tag for part assignment notifications.
//  notification.linkPrefix → Navigation link prefix (e.g. 'parts/PN-00123').
//
// EXAMPLE CHANGE
//   To add a new part class "Pneumatic":
//     1. Add 'Pneumatic' to allowedClasses in this file.
//     2. Add 'Pneumatic' to PART_CLASSES in frontend parts.config.js.
//     3. Add 'Pneumatic' to PART_CLASSES in frontend fields.config.js.
// ============================================================
'use strict';

module.exports = {
  allowedStatuses: ['draft', 'review', 'released', 'obsolete'],

  allowedClasses: [
    'Mechanical', 'Electronic', 'Software',
    'Raw Material', 'Assembly', 'Fastener', 'Other',
  ],

  allowedUOM: [
    'Each', 'Set', 'Kg', 'g', 'Meter', 'mm',
    'Liter', 'mL', 'Box', 'Roll', 'Sheet', 'Lot',
  ],

  // Default field values
  defaults: {
    status:   'draft',
    class:    'Mechanical',
    uom:      'Each',
    rev:      'A',
    cost:     0,
    leadTime: 0,
  },

  // Notification settings
  notification: {
    category:   'parts',
    linkPrefix: 'parts',
  },
};
