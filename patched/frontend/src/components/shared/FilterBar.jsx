import React from 'react';

/**
 * FilterBar — standard search + filter controls used by every module list.
 *
 * filters:  Array of filter configs
 *   { type: 'search', key, placeholder }
 *   { type: 'select', key, label, options: [{ value, label }] | string[] }
 * values:   { [key]: value }
 * onChange: (key, value) => void
 * count:    number (record count to display on the right)
 * countLabel: string (default 'records')
 */
export default function FilterBar({ filters = [], values = {}, onChange, count, countLabel = 'records', children }) {
  return (
    <div className="filters-bar">
      {filters.map((f, i) => {
        if (f.type === 'search') {
          return (
            <div key={i} className="filter-input-wrap">
              <span style={{ fontSize: 14, color: 'var(--text-muted)' }}>&#128269;</span>
              <input
                placeholder={f.placeholder || 'Search…'}
                value={values[f.key] || ''}
                onChange={e => onChange(f.key, e.target.value)}
              />
            </div>
          );
        }
        if (f.type === 'select') {
          const opts = f.options || [];
          return (
            <select
              key={i}
              className="filter-select"
              value={values[f.key] || 'all'}
              onChange={e => onChange(f.key, e.target.value)}
            >
              <option value="all">{f.label || 'All'}</option>
              {opts.map(o => {
                const val   = typeof o === 'string' ? o : o.value;
                const label = typeof o === 'string' ? o : (o.label || o.value);
                return <option key={val} value={val}>{label}</option>;
              })}
            </select>
          );
        }
        return null;
      })}
      {children}
      {count !== undefined && (
        <span className="filter-count" style={{ marginLeft: 'auto' }}>
          {count} {countLabel}
        </span>
      )}
    </div>
  );
}
