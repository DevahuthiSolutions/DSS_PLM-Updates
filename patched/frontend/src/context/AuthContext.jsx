/**
 * FILE: AuthContext.jsx
 * PATH: src/context/AuthContext.jsx
 *
 * PURPOSE:
 *   Global authentication state and permission helpers for the entire application.
 *   Wraps the app in <AuthProvider> so any component can access the current user
 *   and check permissions via the useAuth() hook.
 *
 * WHAT IT STORES:
 *   user         — the logged-in user object (id, name, email, role, permissions,
 *                  tenantId, tenantName, tenantCode, isSuperAdmin, enabledServices)
 *
 * KEY HELPERS (available via useAuth()):
 *   login(token, user)   — called after successful API login; persists to localStorage
 *   logout()             — clears localStorage and disconnects socket
 *   refreshUser(updates) — merges partial user updates (e.g. after permission change)
 *   isAdmin              — true if user is a System Administrator (sees all modules)
 *   hasPermission(key)   — returns true if user may access a module
 *                          key=null → always allowed (Dashboard)
 *                          key='admin' → only System Administrators
 *                          key='documents' → user must have 'documents' in permissions
 *   userPerms            — the raw permissions array, e.g. ["documents","parts"]
 *
 * PERMISSION LOGIC:
 *   System Administrator (role OR permissions.includes('all')) → hasPermission() always true
 *   Regular user → hasPermission(key) checks userPerms.includes(key)
 *   Permissions string from old sessions is auto-parsed (JSON.parse if needed)
 *
 * USAGE:
 *   const { user, isAdmin, hasPermission, logout } = useAuth();
 */

import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { disconnectSocket } from '../services/socket';

const AuthContext = createContext(null);

// ── Permission helpers ────────────────────────────────────────
function buildPermissions(user) {
  if (!user) return { isAdmin: false, hasAll: false, perms: [] };

  // Normalise permissions — could be array, JSON string, or undefined
  let rawPerms = user.permissions || [];
  if (typeof rawPerms === 'string') {
    try { rawPerms = JSON.parse(rawPerms); } catch { rawPerms = []; }
  }
  const perms = Array.isArray(rawPerms) ? rawPerms : [];

  // System Admin: role check OR explicit 'all' permission
  const hasAll  = perms.includes('all') || user.role === 'System Administrator';
  const isAdmin = hasAll;

  return { isAdmin, hasAll, perms };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('plm_user')); } catch { return null; }
  });

  const login = useCallback((token, userData) => {
    localStorage.setItem('plm_token', token);
    localStorage.setItem('plm_user', JSON.stringify(userData));
    setUser(userData);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem('plm_token');
    localStorage.removeItem('plm_user');
    disconnectSocket();
    setUser(null);
  }, []);

  // Update stored user when permissions change (e.g. admin edits the user)
  const refreshUser = useCallback((updated) => {
    const merged = { ...user, ...updated };
    localStorage.setItem('plm_user', JSON.stringify(merged));
    setUser(merged);
  }, [user]);

  const { isAdmin, hasAll, perms } = useMemo(() => buildPermissions(user), [user]);

  /**
   * hasPermission(key) — returns true if the current user can access a module.
   * key === null → always allowed (Dashboard, etc.)
   * key === 'admin' → System Administrator only
   * key === 'audit' → admin OR has 'audit' in permissions
   * key === 'xxx'   → admin OR has 'xxx' in permissions
   */
  const hasPermission = useCallback((key) => {
    if (!user) return false;
    if (hasAll) return true;        // System Admin sees everything
    if (key === null) return true;  // always-visible modules
    if (key === 'admin') return false;  // admin-only, not a regular permission
    return perms.includes(key);
  }, [user, hasAll, perms]);

  const value = {
    user,
    login,
    logout,
    refreshUser,
    isAuthenticated: !!user,
    isAdmin,         // true for System Administrators
    hasPermission,   // (key: string | null) => boolean
    userPerms: perms,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
