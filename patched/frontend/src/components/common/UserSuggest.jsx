// ── UserSuggest ───────────────────────────────────────────────
// Typeahead input that shows matching users from the tenant.
// Props:
//   value        – current string value
//   onChange     – (name, user?) => void  (user is the full user object if selected from list)
//   placeholder  – input placeholder text
//   className    – extra class for the <input>
//   style        – extra style for the wrapper <div>
// ─────────────────────────────────────────────────────────────
import React, { useState, useEffect, useRef, useCallback } from 'react';
import api from '../../services/api';

let _usersCache = null;
let _fetchPromise = null;

async function fetchUsers() {
  if (_usersCache) return _usersCache;
  if (_fetchPromise) return _fetchPromise;
  _fetchPromise = api.get('/users').then(r => {
    _usersCache = (r.data || []).filter(u => u.status === 'active' || !u.status);
    _fetchPromise = null;
    return _usersCache;
  }).catch(() => {
    _fetchPromise = null;
    return [];
  });
  return _fetchPromise;
}

// Invalidate cache on logout / tenant switch
export function clearUserSuggestCache() { _usersCache = null; }

export default function UserSuggest({ value, onChange, placeholder = 'Search user…', className = '', style = {} }) {
  const [users, setUsers]     = useState([]);
  const [open, setOpen]       = useState(false);
  const [focused, setFocused] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => { fetchUsers().then(setUsers); }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handler = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = value.length >= 1
    ? users.filter(u => u.name?.toLowerCase().includes(value.toLowerCase()))
    : [];

  const handleSelect = (user) => {
    onChange(user.name, user);
    setOpen(false);
  };

  return (
    <div ref={wrapRef} style={{ position: 'relative', ...style }}>
      <input
        className={`form-input ${className}`}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => { setFocused(true); if (filtered.length) setOpen(true); }}
        onBlur={() => setFocused(false)}
        onChange={e => {
          onChange(e.target.value, null);
          setOpen(true);
        }}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
      />
      {open && filtered.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
          background: 'var(--bg-card, #fff)', border: '1px solid var(--border, #ddd)',
          borderTop: 'none', borderRadius: '0 0 4px 4px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: 200, overflowY: 'auto',
        }}>
          {filtered.slice(0, 10).map(user => (
            <div
              key={user.id}
              onMouseDown={e => { e.preventDefault(); handleSelect(user); }}
              style={{
                padding: '7px 12px', cursor: 'pointer', fontSize: 13,
                display: 'flex', alignItems: 'center', gap: 10,
                borderBottom: '1px solid var(--border-light, #f0f0f0)',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--active-bg, #f0f4ff)'}
              onMouseLeave={e => e.currentTarget.style.background = ''}
            >
              <span style={{
                width: 26, height: 26, borderRadius: '50%',
                background: 'var(--primary, #4f46e5)', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 11, fontWeight: 700, flexShrink: 0,
              }}>
                {user.avatar || user.name?.charAt(0)?.toUpperCase() || '?'}
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{user.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted, #999)' }}>
                  {user.role || ''}{user.dept ? ` · ${user.dept}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ── MultiUserSuggest ──────────────────────────────────────────
// Tag-style input for selecting multiple users (used in workflow steps).
// Props:
//   values   – string[]  list of currently selected names
//   onChange – (names: string[]) => void
//   placeholder
// ─────────────────────────────────────────────────────────────
export function MultiUserSuggest({ values = [], onChange, placeholder = 'Add assignee…' }) {
  const [input, setInput]   = useState('');
  const [users, setUsers]   = useState([]);
  const [open, setOpen]     = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => { fetchUsers().then(setUsers); }, []);

  useEffect(() => {
    const handler = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = input.length >= 1
    ? users.filter(u => u.name?.toLowerCase().includes(input.toLowerCase()) && !values.includes(u.name))
    : [];

  const add = (name) => {
    if (name.trim() && !values.includes(name.trim())) {
      onChange([...values, name.trim()]);
    }
    setInput('');
    setOpen(false);
  };

  const remove = (name) => onChange(values.filter(v => v !== name));

  return (
    <div ref={wrapRef} style={{ position: 'relative' }}>
      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center',
        padding: '4px 8px', border: '1px solid var(--border, #ddd)',
        borderRadius: 4, background: 'var(--bg-input, #fff)', minHeight: 36,
      }}>
        {values.map(name => (
          <span key={name} style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '2px 8px', borderRadius: 12, fontSize: 12,
            background: 'var(--primary, #4f46e5)', color: '#fff', fontWeight: 500,
          }}>
            {name}
            <span
              onMouseDown={e => { e.preventDefault(); remove(name); }}
              style={{ cursor: 'pointer', fontSize: 14, lineHeight: 1, marginLeft: 2 }}
            >×</span>
          </span>
        ))}
        <input
          value={input}
          placeholder={values.length === 0 ? placeholder : '+ add…'}
          autoComplete="off"
          style={{ border: 'none', outline: 'none', flex: 1, minWidth: 80, fontSize: 13, background: 'transparent', padding: '2px 4px' }}
          onChange={e => { setInput(e.target.value); setOpen(true); }}
          onKeyDown={e => {
            if ((e.key === 'Enter' || e.key === ',') && input.trim()) { e.preventDefault(); add(input); }
            if (e.key === 'Backspace' && !input && values.length) remove(values[values.length - 1]);
            if (e.key === 'Escape') setOpen(false);
          }}
        />
      </div>
      {open && filtered.length > 0 && (
        <div style={{
          position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 9999,
          background: 'var(--bg-card, #fff)', border: '1px solid var(--border, #ddd)',
          borderTop: 'none', borderRadius: '0 0 4px 4px',
          boxShadow: '0 4px 12px rgba(0,0,0,0.12)', maxHeight: 200, overflowY: 'auto',
        }}>
          {filtered.slice(0, 10).map(user => (
            <div
              key={user.id}
              onMouseDown={e => { e.preventDefault(); add(user.name); }}
              style={{
                padding: '7px 12px', cursor: 'pointer', fontSize: 13,
                display: 'flex', alignItems: 'center', gap: 10,
                borderBottom: '1px solid var(--border-light, #f0f0f0)',
              }}
              onMouseEnter={e => e.currentTarget.style.background = 'var(--active-bg, #f0f4ff)'}
              onMouseLeave={e => e.currentTarget.style.background = ''}
            >
              <span style={{
                width: 26, height: 26, borderRadius: '50%',
                background: 'var(--primary, #4f46e5)', color: '#fff',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 11, fontWeight: 700, flexShrink: 0,
              }}>
                {user.avatar || user.name?.charAt(0)?.toUpperCase() || '?'}
              </span>
              <div>
                <div style={{ fontWeight: 600 }}>{user.name}</div>
                <div style={{ fontSize: 11, color: 'var(--text-muted, #999)' }}>
                  {user.role || ''}{user.dept ? ` · ${user.dept}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
