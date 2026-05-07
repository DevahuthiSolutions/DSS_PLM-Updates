import React from 'react';

/**
 * ModuleHeader — standard header used by every module.
 * Props: title, subtitle, actions (ReactNode), liveIndicator (bool)
 */
export default function ModuleHeader({ title, subtitle, actions, liveIndicator = false }) {
  return (
    <div className="module-header">
      <div>
        <div className="module-title">{title}</div>
        {subtitle && <div className="module-subtitle">{subtitle}</div>}
      </div>
      <div className="header-actions">
        {liveIndicator && (
          <span className="live-badge">
            <span className="live-dot" />Live
          </span>
        )}
        {actions}
      </div>
    </div>
  );
}
