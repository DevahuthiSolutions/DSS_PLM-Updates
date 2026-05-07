import React from 'react';

/**
 * EmptyState — consistent empty-data placeholder across all modules.
 */
export default function EmptyState({ icon = '⊘', title = 'No records found', subtitle, action }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon">{icon}</span>
      <div className="empty-state-title">{title}</div>
      {subtitle && <div className="empty-state-sub">{subtitle}</div>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}
