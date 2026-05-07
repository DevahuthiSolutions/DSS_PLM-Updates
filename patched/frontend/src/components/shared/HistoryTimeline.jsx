import React from 'react';
import APP_CONFIG from '../../config/app.config';

/**
 * HistoryTimeline — lifecycle / audit history shown in detail views.
 *
 * entries: Array of { from, to, by, at, comment }
 *   OR     Array of { action, user, detail, createdAt }   (audit-log style)
 */
export default function HistoryTimeline({ entries = [] }) {
  if (!entries.length) {
    return (
      <div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '12px 0' }}>
        No history available.
      </div>
    );
  }

  return (
    <div className="timeline">
      {entries.map((e, i) => {
        const isLifecycle = e.from !== undefined;
        const dotColor = isLifecycle
          ? (e.to === 'released' || e.to === 'approved' ? 'green'
           : e.to === 'obsolete' || e.to === 'rejected' || e.to === 'cancelled' ? 'red'
           : '')
          : '';

        const title = isLifecycle
          ? `${e.from || '—'} → ${e.to}`
          : (e.action || e.type || 'Event');

        const author = e.by || e.user || e.userName || '';
        const time   = e.at || e.createdAt || e.changed_at;
        const note   = e.comment || e.detail || '';

        return (
          <div key={i} className="timeline-item">
            <div className={`timeline-dot ${dotColor}`} />
            <div className="timeline-time">
              {time ? new Date(time).toLocaleString(APP_CONFIG.dateLocale) : ''}
              {author && <span style={{ marginLeft: 8, color: 'var(--primary)', fontWeight: 600 }}>{author}</span>}
            </div>
            <div className="timeline-title">{title}</div>
            {note && <div className="timeline-desc">{note}</div>}
          </div>
        );
      })}
    </div>
  );
}
