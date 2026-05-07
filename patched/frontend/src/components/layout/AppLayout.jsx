/**
 * FILE: AppLayout.jsx
 * PATH: src/components/layout/AppLayout.jsx
 *
 * Purpose: Main application shell with sidebar navigation, top bar,
 *   notification panel, and module routing.
 *
 * Changes:
 *  - handleNotifClick: marks notification read, removes from list, and
 *    navigates to the linked module/object (req #12, #10).
 *  - markAllRead: removes all notifications from list after marking read.
 *  - Notification panel uses handleNotifClick instead of markNotifRead.
 */
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { useAuth }   from '../../context/AuthContext';
import { useToast }  from '../../context/ToastContext';
import { notifAPI }  from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { NAV_ITEMS } from '../../config/modules.config';
import APP_CONFIG    from '../../config/app.config';

import DetailPage       from '../common/DetailPage';
import GlobalSearch     from '../common/GlobalSearch';
import Dashboard        from '../modules/dashboard/Dashboard';
import Documents        from '../modules/documents/Documents';
import Parts            from '../modules/parts/Parts';
import BOM              from '../modules/bom/BOM';
import ChangeManagement from '../modules/change/ChangeManagement';
import IssueTracker     from '../modules/issues/IssueTracker';
import Quality          from '../modules/quality/Quality';
import CAPA             from '../modules/capa/CAPA';
import Projects         from '../modules/projects/Projects';
import Programs         from '../modules/programs/Programs';
import Users            from '../modules/users/Users';
import Workflow         from '../modules/workflow/Workflow';
import Audit            from '../modules/audit/Audit';
import TenantManagement from '../modules/tenants/TenantManagement';

const MODULE_COMPONENTS = {
  dashboard: Dashboard, documents: Documents, parts: Parts, bom: BOM,
  change: ChangeManagement, issues: IssueTracker, quality: Quality, capa: CAPA,
  projects: Projects, programs: Programs, users: Users, workflow: Workflow, audit: Audit,
  tenants: TenantManagement,
};

export default function AppLayout() {
  const { user, logout, isAdmin, hasPermission } = useAuth();
  const { addToast } = useToast();
  const [active, setActive] = useState('dashboard');
  const [collapsed, setCollapsed] = useState(false);
  const [showNotif, setShowNotif] = useState(false);
  const [notifications, setNotifications] = useState([]);
  // search managed inside <GlobalSearch>
  const [openItemId, setOpenItemId] = useState(null);
  const [detailView, setDetailView] = useState(null); // { module, item }
  const [show6W, setShow6W]         = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const searchRef = useRef(null);
  const unreadCount = notifications.filter(n => !n.isRead).length;

  // Load notifications from database
  useEffect(() => {
    notifAPI.list().then(({ data }) => setNotifications(data)).catch(() => {});
  }, []);

  useSocket('ncr:created', useCallback((ncr) => {
    setNotifications(prev => [{
      id: Date.now(), title: 'New NCR Created', text: `${ncr.id} — ${ncr.severity} severity`,
      time: 'just now', unread: true, type: 'quality'
    }, ...prev]);
    addToast(`New NCR ${ncr.id} created`, 'warning');
  }, [addToast]));

  useSocket('capa:created', useCallback((capa) => {
    setNotifications(prev => [{
      id: Date.now(), title: 'New CAPA Opened', text: `${capa.id} — ${capa.title}`,
      time: 'just now', unread: true, type: 'capa'
    }, ...prev]);
  }, []));

  useSocket('doc:updated', useCallback((doc) => {
    if (doc.status === 'released') {
      setNotifications(prev => [{
        id: Date.now(), title: 'Document Released', text: `${doc.id} — ${doc.title}`,
        time: 'just now', unread: true, type: 'doc'
      }, ...prev]);
    }
  }, []));

  useEffect(() => {
    const h = (e) => {
      setShowUserMenu(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  const navigate = (mod, itemId) => {
    setDetailView(null);
    setOpenItemId(null);           // reset first so same-module re-open triggers effect
    setActive(mod);
    if (itemId) setTimeout(() => setOpenItemId(itemId), 50); // after module mounts
    setShowNotif(false);
  };

  const markNotifRead = async (notif) => {
    if (notif.isRead) return;
    try {
      await notifAPI.markRead(notif.id);
      setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, isRead: true } : n));
    } catch {}
  };

  // Handle notification click: navigate to linked object
  // For requiresAction notifications (assignments): navigate but DO NOT dismiss —
  // notification stays until the user explicitly dismisses it or the task is completed.
  // For regular notifications: mark read and remove from list.
  const handleNotifClick = async (notif) => {
    if (notif.requiresAction) {
      // Task notification: navigate but keep visible
      if (notif.link) {
        const parts = notif.link.replace(/^\//, '').split('/');
        const mod   = parts[0];
        const objId = parts[1] || null;
        if (mod) navigate(mod, objId);
      }
      setShowNotif(false); // close panel but keep notification
    } else {
      // Regular notification: mark read and remove
      await markNotifRead(notif);
      setNotifications(prev => prev.filter(n => n.id !== notif.id));
      if (notif.link) {
        const parts = notif.link.replace(/^\//, '').split('/');
        const mod   = parts[0];
        const objId = parts[1] || null;
        if (mod) navigate(mod, objId);
      }
    }
  };

  // Explicitly dismiss a task notification (user says "I've completed this task")
  const dismissTaskNotif = async (notif, e) => {
    e.stopPropagation();
    await markNotifRead(notif);
    setNotifications(prev => prev.filter(n => n.id !== notif.id));
  };

  const markAllRead = async () => {
    try {
      await notifAPI.markAllRead();
      // Remove all notifications from list after marking all read
      setNotifications([]);
    } catch {}
  };

  const handleLogout = () => { logout(); addToast('Signed out', 'info'); };

  const ActiveModule = MODULE_COMPONENTS[active] || Dashboard;

  const notifIconMap = { approval: '▶', quality: '⚠', doc: '▣', capa: '◉' };

  return (
    <div className="app-shell">
      {/* TOP BAR */}
      <header className="topbar">
        <div className="topbar-brand">
          <div className="topbar-brand-icon">&#9783;</div>
          <div>
            <div>{APP_CONFIG.name}</div>
            <span className="topbar-brand-sub">{user?.tenantName || APP_CONFIG.edition}</span>
          </div>
        </div>

        <GlobalSearch
          searchRef={searchRef}
          onOpenItem={(r) => {
            const MOD_ACTIVE = {
              documents: 'documents', parts: 'parts', bom: 'bom',
              change: 'change', quality: 'quality', capa: 'capa',
              issues: 'issues', projects: 'projects', users: 'users',
            };
            const activeKey = MOD_ACTIVE[r.module] || r.module;
            setActive(activeKey);
            setDetailView({ module: r.module, item: { ...r, rawId: r.rawId || r._id || r.id } });
            setOpenItemId(null);
          }}
        />

        <div className="topbar-right">
          <button className="topbar-btn" onClick={() => setCollapsed(c => !c)} title="Toggle sidebar">
            &#9776;
          </button>
          <div className="topbar-divider" />
          <button className="topbar-btn" onClick={() => { setShowNotif(v => !v); setShowUserMenu(false); }} title="Notifications">
            &#128276;
            {unreadCount > 0 && <span className="notif-badge">{unreadCount}</span>}
          </button>
          <div className="topbar-divider" />
          <div className="topbar-user" onClick={() => { setShowUserMenu(v => !v); setShowNotif(false); }}>
            <div className="topbar-avatar">{user?.avatar || user?.name?.[0] || 'U'}</div>
            <div>
              <div className="topbar-user-name">{user?.name || 'User'}</div>
              <div className="topbar-user-role">{user?.role || 'Engineer'}</div>
            </div>
          </div>
          {showUserMenu && (
            <div onMouseDown={e => e.stopPropagation()} style={{
              position: 'absolute', top: 46, right: 8, background: 'white',
              border: '1px solid var(--border)', borderRadius: 2,
              boxShadow: 'var(--shadow-md)', z: 400, minWidth: 180, zIndex: 400,
            }}>
              <div style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', fontSize: 12, color: 'var(--text-muted)' }}>
                <div>{user?.email}</div>
                <div style={{ fontSize: 11, marginTop: 2, color: '#005686', fontWeight: 600 }}>
                  {user?.tenantCode} — {user?.tenantName}
                </div>
              </div>
              <button onClick={handleLogout} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px', width: '100%', background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: 'var(--text-primary)' }}>
                &#128682; Sign Out
              </button>
            </div>
          )}
        </div>
      </header>

      {/* SIDEBAR */}
      <nav className={`sidebar${collapsed ? ' collapsed' : ''}`}>
        {NAV_ITEMS.map((item, i) => {
          if (item.section) {
            return <div key={i} className="nav-section-label">{item.section}</div>;
          }

          // Platform super-admin only (Tenant Management)
          if (item.superAdminOnly && !user?.isSuperAdmin) return null;

          // Admin-only modules (Users, Workflow): only System Administrators
          if (item.adminOnly && !isAdmin) return null;

          // Tenant-level service gate — hide modules not enabled for this tenant.
          // Applies to ALL non-platform-admin items (including adminOnly items like
          // Users & Workflow) so the sidebar always reflects what the tenant purchased.
          const services = user?.enabledServices || [];
          if (services.length > 0 && !item.superAdminOnly && !services.includes(item.id)) return null;

          // User-level permission gate: check what this user is allowed to see
          if (!hasPermission(item.permKey)) return null;

          return (
            <button
              key={item.id}
              className={`nav-item${active === item.id ? ' active' : ''}`}
              onClick={() => navigate(item.id)}
              title={collapsed ? item.label : undefined}
            >
              <span className="nav-item-icon">{item.icon || '▸'}</span>
              <span className="nav-label">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* NOTIFICATION PANEL */}
      {showNotif && (
        <div className="notif-panel">
          <div className="notif-header">
            <h3>Notifications</h3>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {unreadCount > 0 && (
                <button onClick={markAllRead} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.8)', cursor: 'pointer', fontSize: 11 }}>
                  Mark all read
                </button>
              )}
              <button onClick={() => setShowNotif(false)} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.8)', cursor: 'pointer', fontSize: 18 }}>&#215;</button>
            </div>
          </div>
          <div className="notif-list">
            {notifications.length === 0 && (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>No notifications</div>
            )}
            {notifications.map(n => (
              <div
                key={n.id}
                className={`notif-item${!n.isRead ? ' unread' : ''}${n.requiresAction ? ' requires-action' : ''}`}
                onClick={() => handleNotifClick(n)}
                style={{ cursor: 'pointer', position: 'relative' }}
              >
                {/* Task badge for notifications that require action */}
                {n.requiresAction && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                    <span style={{ fontSize: 9, fontWeight: 700, background: '#fef3c7', color: '#92400e', padding: '1px 6px', borderRadius: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      ⏳ Action Required
                    </span>
                    <button
                      onClick={(e) => dismissTaskNotif(n, e)}
                      title="Mark as done / dismiss"
                      style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--success)', fontSize: 10, padding: '1px 6px', cursor: 'pointer', flexShrink: 0 }}
                    >
                      ✓ Done
                    </button>
                  </div>
                )}
                <div className="notif-item-title">{n.title}</div>
                <div className="notif-item-text">{n.message || n.text}</div>
                <div className="notif-item-time">{n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className={`main-content${collapsed ? ' collapsed' : ''}`}>
        {/* 6W panel — temporarily hidden
        show6W ? (
          <SixWTags
            onClose={() => setShow6W(false)}
            onOpenDetail={(mod, item) => { setShow6W(false); setActive(mod); setDetailView({ module: mod, item }); }}
          />
        ) : */ detailView ? (
          <DetailPage
            module={detailView.module}
            item={detailView.item}
            onClose={() => setDetailView(null)}
            onNavigate={navigate}
          />
        ) : (
          <ActiveModule
            onNavigate={navigate}
            openItemId={openItemId}
            onOpenDetail={(item) => setDetailView({ module: active, item })}
          />
        )}
      </main>
    </div>
  );
}

