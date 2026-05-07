/**
 * FILE: StatusBadge.jsx
 * PATH: src/components/shared/StatusBadge.jsx
 *
 * PURPOSE:
 *   Renders a colour-coded status badge for any status string.
 *   Maps status values to CSS classes defined in index.css.
 *   Used everywhere a lifecycle state, issue severity, or account status is displayed.
 *
 * PROPS:
 *   status  string — e.g. 'draft', 'released', 'active', 'critical'
 *   label   string (optional) — override the displayed text (defaults to status)
 *
 * STATUS → CSS class mapping is in fields.config.js (STATUS_BADGE_MAP).
 * CSS badge colours are defined in index.css (.badge-draft, .badge-released, etc.)
 *
 * USAGE:
 *   <StatusBadge status={row.status} />
 *   <StatusBadge status="active" label="Live" />
 */

import React from 'react';
import { STATUS_BADGE_MAP } from '../../config/fields.config';

/**
 * StatusBadge — renders a color-coded badge for any status value.
 * Uses the global STATUS_BADGE_MAP from fields.config; falls back to badge-draft.
 */
export default function StatusBadge({ status, label }) {
  if (!status) return null;
  const cls = STATUS_BADGE_MAP[status] || STATUS_BADGE_MAP[status?.toLowerCase()] || 'badge-draft';
  return (
    <span className={`badge ${cls}`}>
      {label || status}
    </span>
  );
}
