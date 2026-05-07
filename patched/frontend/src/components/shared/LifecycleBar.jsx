import React from 'react';

/**
 * LifecycleBar — horizontal state progression bar.
 *
 * states:  string[] — all lifecycle steps in order
 * current: string  — the active state value
 */
export default function LifecycleBar({ states = [], current }) {
  if (!states.length) return null;

  const currentIdx = states.findIndex(s =>
    typeof s === 'string'
      ? s === current
      : s.value === current || s.label === current
  );

  return (
    <div className="lifecycle-bar">
      {states.map((s, i) => {
        const value = typeof s === 'string' ? s : s.value;
        const label = typeof s === 'string' ? s.replace(/_/g, ' ') : s.label;

        const isDone   = i < currentIdx;
        const isActive = i === currentIdx;

        return (
          <React.Fragment key={value}>
            <div
              className={`lifecycle-state-item${isActive ? ' active' : isDone ? ' done' : ''}`}
              title={label}
            >
              {label}
            </div>
            {i < states.length - 1 && (
              <div className="lifecycle-arrow">›</div>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}
