import React from 'react';

/**
 * StatsGrid — row of KPI stat cards used at the top of every module.
 *
 * stats: Array of { label, value, sub, color }
 * color: 'blue' | 'green' | 'orange' | 'red' | 'purple' | 'cyan'
 */
export default function StatsGrid({ stats = [], columns }) {
  const colStyle = columns
    ? { gridTemplateColumns: `repeat(${columns}, 1fr)` }
    : {};

  return (
    <div className="stats-grid" style={{ marginBottom: 16, ...colStyle }}>
      {stats.map((s, i) => (
        <div key={i} className={`stat-card${s.color ? ' ' + s.color : ''}`} onClick={s.onClick}>
          <div className="stat-label">{s.label}</div>
          <div className="stat-value">{s.value ?? '—'}</div>
          {s.sub && <div className="stat-sub">{s.sub}</div>}
        </div>
      ))}
    </div>
  );
}
