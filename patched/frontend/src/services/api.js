import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

// ── Request interceptor: attach token ────────────────────────
api.interceptors.request.use(cfg => {
  const token = localStorage.getItem('plm_token');
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

// ── Response interceptor ─────────────────────────────────────
api.interceptors.response.use(
  res => res,
  err => {
    const status = err.response?.status;
    if (status === 401) {
      // Token expired or invalid — clear session and go back to login
      localStorage.removeItem('plm_token');
      localStorage.removeItem('plm_user');
      window.location.reload();
    }
    if (status === 429) {
      // Rate limited — attach a friendly message so modules can display it
      err.message = 'Too many requests. Please wait a moment and try again.';
    }
    return Promise.reject(err);
  }
);

export const authAPI = {
  login:        (email, password, tenantCode) => api.post('/auth/login', { email, password, tenantCode }),
  me:           () => api.get('/auth/me'),
  lookupTenant: (code) => api.get(`/auth/tenant?code=${encodeURIComponent(code)}`),
};

export const documentsAPI = {
  list:         (params)    => api.get('/documents', { params }),
  get:          (id)        => api.get(`/documents/${id}`),
  create:       (data)      => api.post('/documents', data),
  update:       (id, d)     => api.put(`/documents/${id}`, d),
  delete:       (id)        => api.delete(`/documents/${id}`),
  transition:   (id, to, comment) => api.post(`/documents/${id}/transition`, { to, comment }),
  checkout:     (id)        => api.post(`/documents/${id}/checkout`),
  checkin:      (id, d)     => api.post(`/documents/${id}/checkin`, d),
  startWorkflow:(id, d)     => api.post(`/documents/${id}/workflow/start`, d),
  qualityChain: (id)        => api.get(`/documents/${id}/quality-chain`),
  uploadFile:   (id, fd, onProgress) => api.post(`/documents/${id}/upload`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: e => onProgress && onProgress(Math.round(e.loaded * 100 / e.total)),
  }),
  compareVersions: (id, v1, v2) => api.get(`/documents/${id}/versions/compare`, { params: { v1, v2 } }),
  previewUrl:   (docId, versionNum) => `/api/documents/${docId}/versions/${versionNum}/preview`,
  downloadVersion: (docId, versionNum, opts = {}) => api.get(
    `/documents/${docId}/versions/${versionNum}/download`,
    { params: { pdf: opts.asPdf ? '1' : undefined }, responseType: 'blob' }
  ),
};

export const partsAPI = {
  list:   (params) => api.get('/parts', { params }),
  get:    (id)     => api.get(`/parts/${id}`),
  create: (data)   => api.post('/parts', data),
  update: (id, d)  => api.put(`/parts/${id}`, d),
  delete: (id)     => api.delete(`/parts/${id}`),
};

export const bomAPI = {
  list:   (partId) => api.get(`/parts/${partId}/bom`),
  add:    (partId, d) => api.post(`/parts/${partId}/bom`, d),
  remove: (partId, entryId) => api.delete(`/parts/${partId}/bom/${entryId}`),
};

export const ecrsAPI = {
  list:   (params) => api.get('/ecrs', { params }),
  get:    (id)     => api.get(`/ecrs/${id}`),
  create: (data)   => api.post('/ecrs', data),
  update: (id, d)  => api.put(`/ecrs/${id}`, d),
  delete: (id)     => api.delete(`/ecrs/${id}`),
};

export const issuesAPI = {
  list:   (params) => api.get('/issues', { params }),
  get:    (id)     => api.get(`/issues/${id}`),
  create: (data)   => api.post('/issues', data),
  update: (id, d)  => api.put(`/issues/${id}`, d),
  delete: (id)     => api.delete(`/issues/${id}`),
};

export const ncrsAPI = {
  list:   (params) => api.get('/ncrs', { params }),
  get:    (id)     => api.get(`/ncrs/${id}`),
  create: (data)   => api.post('/ncrs', data),
  update: (id, d)  => api.put(`/ncrs/${id}`, d),
  delete: (id)     => api.delete(`/ncrs/${id}`),
};

export const capaAPI = {
  list:          (params)        => api.get('/capas', { params }),
  get:           (id)            => api.get(`/capas/${id}`),
  create:        (data)          => api.post('/capas', data),
  update:        (id, d)         => api.put(`/capas/${id}`, d),
  delete:        (id)            => api.delete(`/capas/${id}`),
  advancePhase:  (id)            => api.post(`/capas/${id}/advance-phase`),
  addAction:     (id, d)         => api.post(`/capas/${id}/actions`, d),
  updateAction:  (id, aid, d)    => api.put(`/capas/${id}/actions/${aid}`, d),
  addRCA:        (id, d)         => api.post(`/capas/${id}/rca`, d),
  updateRCA:     (id, rid, d)    => api.put(`/capas/${id}/rca/${rid}`, d),
};

export const projectsAPI = {
  list:        (params)     => api.get('/projects', { params }),
  get:         (id)         => api.get(`/projects/${id}`),
  create:      (data)       => api.post('/projects', data),
  update:      (id, d)      => api.put(`/projects/${id}`, d),
  delete:      (id)         => api.delete(`/projects/${id}`),
  transition:  (id, to)     => api.post(`/projects/${id}/transition`, { to }),
  dashboard:   (id)         => api.get(`/projects/${id}/dashboard`),
  criticalPath:(id)         => api.get(`/projects/${id}/critical-path`),
  gantt:       (id)         => api.get(`/projects/${id}/gantt`),
  milestones:  (id)         => api.get(`/projects/${id}/milestones`),
  addMilestone:(id, d)      => api.post(`/projects/${id}/milestones`, d),
  updateMilestone:(id,mid,d)=> api.put(`/projects/${id}/milestones/${mid}`, d),
  deleteMilestone:(id, mid) => api.delete(`/projects/${id}/milestones/${mid}`),
};

export const projectTasksAPI = {
  list:        (projectId)               => api.get(`/projects/${projectId}/tasks`),
  create:      (projectId, data)         => api.post(`/projects/${projectId}/tasks`, data),
  update:      (projectId, taskId, d)    => api.put(`/projects/${projectId}/tasks/${taskId}`, d),
  delete:      (projectId, taskId)       => api.delete(`/projects/${projectId}/tasks/${taskId}`),
  demote:      (projectId, taskId)       => api.post(`/projects/${projectId}/tasks/${taskId}/demote`),
  insertAbove: (projectId, taskId, data) => api.post(`/projects/${projectId}/tasks/${taskId}/insert-above`, data),
  listAssignees:  (pId, tId)         => api.get(`/projects/${pId}/tasks/${tId}/assignees`),
  addAssignee:    (pId, tId, data)   => api.post(`/projects/${pId}/tasks/${tId}/assignees`, data),
  removeAssignee: (pId, tId, uid)    => api.delete(`/projects/${pId}/tasks/${tId}/assignees/${uid}`),
  listDeps:    (pId, tId)            => api.get(`/projects/${pId}/tasks/${tId}/dependencies`),
  addDep:      (pId, tId, data)      => api.post(`/projects/${pId}/tasks/${tId}/dependencies`, data),
  removeDep:   (pId, tId, depId)     => api.delete(`/projects/${pId}/tasks/${tId}/dependencies/${depId}`),
};

export const projectMembersAPI = {
  list:   (projectId)         => api.get(`/projects/${projectId}/members`),
  add:    (projectId, data)   => api.post(`/projects/${projectId}/members`, data),
  update: (projectId, uid, d) => api.put(`/projects/${projectId}/members/${uid}`, d),
  remove: (projectId, uid)    => api.delete(`/projects/${projectId}/members/${uid}`),
};

export const templatesAPI = {
  list:          (params)      => api.get('/templates', { params }),
  get:           (id)          => api.get(`/templates/${id}`),
  create:        (data)        => api.post('/templates', data),
  update:        (id, d)       => api.put(`/templates/${id}`, d),
  delete:        (id)          => api.delete(`/templates/${id}`),
  clone:         (id, d)       => api.post(`/templates/${id}/clone`, d),
  tasks:         (id)          => api.get(`/templates/${id}/tasks`),
  createTask:    (id, d)       => api.post(`/templates/${id}/tasks`, d),
  updateTask:    (id, tid, d)  => api.put(`/templates/${id}/tasks/${tid}`, d),
  deleteTask:    (id, tid)     => api.delete(`/templates/${id}/tasks/${tid}`),
  createProject: (data)        => api.post('/projects/from-template', data),
};

export const usersAPI = {
  list:   () => api.get('/users'),
  create: (d) => api.post('/users', d),
  update: (id, d) => api.put(`/users/${id}`, d),
  delete: (id) => api.delete(`/users/${id}`),
};

export const teamsAPI = {
  list:         ()           => api.get('/teams'),
  create:       (d)          => api.post('/teams', d),
  update:       (id, d)      => api.put(`/teams/${id}`, d),
  addMember:    (id, d)      => api.post(`/teams/${id}/members`, d),
  removeMember: (id, userId) => api.delete(`/teams/${id}/members/${userId}`),
};

export const rolesAPI = {
  list:   ()         => api.get('/roles'),
  create: (data)     => api.post('/roles', data),
  update: (id, data) => api.put(`/roles/${id}`, data),
  delete: (id)       => api.delete(`/roles/${id}`),
};

export const workflowsAPI = {
  list:    () => api.get('/workflows'),
  create:  (d) => api.post('/workflows', d),
  update:  (id, d) => api.put(`/workflows/${id}`, d),
  delete:  (id) => api.delete(`/workflows/${id}`),
};

export const workflowInstancesAPI = {
  list:   (params) => api.get('/workflow-instances', { params }),
  get:    (id)     => api.get(`/workflow-instances/${id}`),
  decide: (id, d)  => api.post(`/workflow-instances/${id}/decide`, d),
};

export const dashboardAPI  = { stats: () => api.get('/dashboard') };
export const activityAPI   = { list:  (p) => api.get('/activity', { params:p }) };
export const auditAPI      = { list:  (p) => api.get('/audit', { params:p }) };
export const notifAPI      = {
  list:       () => api.get('/notifications'),
  markRead:   (id) => api.put(`/notifications/${id}/read`),
  markAllRead:() => api.put('/notifications/mark-all-read'),
};
export const searchAPI = {
  // Feature A+B: Global + contextual search
  search:       (q, filters = {}, mode = 'suggest') => api.get('/search', { params: { q, mode, ...filters } }),
  // Feature C: Advanced multi-condition search
  advanced:     (body)            => api.post('/search/advanced', body),
  // Feature D: Where-used / cross-reference
  whereUsed:    (id)              => api.get('/search/where-used', { params: { id } }),
  // Feature E: Recent items
  getRecent:    ()                => api.get('/search/recent'),
  logRecent:    (body)            => api.post('/search/recent', body),
  clearRecent:  ()                => api.delete('/search/recent'),
  // Feature F: Pins
  getPins:      ()                => api.get('/search/pins'),
  addPin:       (body)            => api.post('/search/pins', body),
  removePin:    (entityId, mod)   => api.delete(`/search/pins/${entityId}`, { params: { module: mod } }),
  // Feature Q: Saved searches
  getSaved:     ()                => api.get('/search/saved'),
  saveSearch:   (body)            => api.post('/search/saved', body),
  deleteSaved:  (id)              => api.delete(`/search/saved/${id}`),
  // Feature R: History
  getHistory:   ()                => api.get('/search/history'),
  logHistory:   (body)            => api.post('/search/history', body),
  clearHistory: ()                => api.delete('/search/history'),
  // Feature I: Analytics
  analytics:    ()                => api.get('/search/analytics'),
  // Feature S: Export CSV (full fields, blob response)
  exportCsv:    (q, filters = {}) => api.get('/search/export', { params: { q, ...filters }, responseType: 'blob' }),
  // Facets (6W)
  facets:       ()                => api.get('/search/facets'),
  // Admin: reindex all (preserve schema)
  reindex:      ()                => api.post('/search/reindex'),
  // Admin: drop+recreate schema then reindex (use when schema changes)
  reindexFull:  ()                => api.post('/search/reindex-full'),
};

// Trigger browser file download from a blob axios response
export function downloadCsv(response, filename) {
  const blob = new Blob([response.data], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename || 'plm-export.csv';
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// workflowAPI — combined: template management + instance querying + decisions
export const workflowAPI = {
  list:        ()              => api.get('/workflows'),
  create:      (d)             => api.post('/workflows', d),
  update:      (id, d)         => api.put(`/workflows/${id}`, d),
  delete:      (id)            => api.delete(`/workflows/${id}`),
  instances:   (params)        => api.get('/workflow-instances', { params }),
  getInstance: (id)            => api.get(`/workflow-instances/${id}`),
  decide:      (instanceId, d) => api.post(`/workflow-instances/${instanceId}/decide`, d),
};

// ── Change Management & Issue Tracker APIs ────────────────────
export const crAPI = {
  list:        (p)               => api.get('/change-requests', { params: p }),
  get:         (id)              => api.get(`/change-requests/${id}`),
  create:      (d)               => api.post('/change-requests', d),
  update:      (id, d)           => api.put(`/change-requests/${id}`, d),
  delete:      (id)              => api.delete(`/change-requests/${id}`),
  forceDelete: (id)              => api.delete(`/change-requests/${id}/force`),
  transition:  (id, to, comment) => api.post(`/change-requests/${id}/transition`, { to, comment }),
  comments:    (id)              => api.get(`/change-requests/${id}/comments`),
  addComment:  (id, body)        => api.post(`/change-requests/${id}/comments`, { body }),
  history:     (id)              => api.get(`/change-requests/${id}/history`),
};

export const caAPI = {
  list:        (p)                      => api.get('/change-actions', { params: p }),
  get:         (id)                     => api.get(`/change-actions/${encodeURIComponent(id)}`),
  create:      (d)                      => api.post('/change-actions', d),
  update:      (id, d)                  => api.put(`/change-actions/${encodeURIComponent(id)}`, d),
  delete:      (id)                     => api.delete(`/change-actions/${encodeURIComponent(id)}`),
  forceDelete: (id)                     => api.delete(`/change-actions/${encodeURIComponent(id)}/force`),
  transition:  (id, to, comment, extra) => api.post(`/change-actions/${encodeURIComponent(id)}/transition`, { to, comment, ...extra }),
  comments:    (id)                     => api.get(`/change-actions/${encodeURIComponent(id)}/comments`),
  addComment:  (id, body)               => api.post(`/change-actions/${encodeURIComponent(id)}/comments`, { body }),
  history:     (id)                     => api.get(`/change-actions/${encodeURIComponent(id)}/history`),
};

export const cmIssueAPI = {
  list:        (p)                      => api.get('/cm-issues', { params: p }),
  get:         (id)                     => api.get(`/cm-issues/${id}`),
  create:      (d)                      => api.post('/cm-issues', d),
  update:      (id, d)                  => api.put(`/cm-issues/${id}`, d),
  delete:      (id)                     => api.delete(`/cm-issues/${id}`),
  forceDelete: (id)                     => api.delete(`/cm-issues/${id}/force`),
  transition:  (id, to, comment, extra) => api.post(`/cm-issues/${id}/transition`, { to, comment, ...extra }),
  promoteToCR: (id)                     => api.post(`/cm-issues/${id}/promote-to-cr`),
  comments:    (id)                     => api.get(`/cm-issues/${id}/comments`),
  addComment:  (id, body)               => api.post(`/cm-issues/${id}/comments`, { body }),
  analytics:   ()                       => api.get('/cm-issues/analytics/summary'),
  history:     (id)                     => api.get(`/cm-issues/${id}/history`),
};

// ── Attachments API ───────────────────────────────────────────
export const attachmentsAPI = {
  list:     (entityType, entityId) => api.get(`/attachments/${entityType}/${entityId}`),
  upload:   (entityType, entityId, data) => api.post(`/attachments/${entityType}/${entityId}`, data),
  download: (entityType, entityId, attId) => api.get(`/attachments/${entityType}/${entityId}/${attId}/download`),
  delete:   (entityType, entityId, attId) => api.delete(`/attachments/${entityType}/${entityId}/${attId}`),
};

// ── Tenants API (multi-tenant management) ─────────────────────
export const tenantsAPI = {
  list:       ()              => api.get('/tenants'),
  get:        (id)            => api.get(`/tenants/${id}`),
  create:     (d)             => api.post('/tenants', d),
  update:     (id, d)         => api.put(`/tenants/${id}`, d),
  deactivate: (id)            => api.delete(`/tenants/${id}`),
  // Permanently deletes tenant record + drops the entire tenant database.
  // confirmCode must match the tenant's company code exactly.
  destroy:    (id, confirmCode) => api.delete(`/tenants/${id}/destroy`, { data: { confirmCode } }),
};

// ── Default export: raw axios instance (used by UserSuggest, ItemSuggest) ──
export default api;

// ── Extended Parts API (added for Part & BOM module) ──────────
// Extending partsAPI with new endpoints
partsAPI.getById      = (id)              => api.get(`/parts/${id}`);
partsAPI.status       = (id, to, comment, esig) => api.patch(`/parts/${id}/status`, { to, comment, esig_password: esig });
partsAPI.transition   = (id, body)        => api.patch(`/parts/${id}/status`, body);
partsAPI.clone        = (id)              => api.post(`/parts/${id}/clone`);
partsAPI.getRevision  = (id, revId)       => api.get(`/parts/${id}/revisions/${revId}`);
partsAPI.addRelated   = (id, data)        => api.post(`/parts/${id}/related`, data);
partsAPI.removeRelated= (id, relId)       => api.delete(`/parts/${id}/related/${relId}`);
partsAPI.whereUsed    = (id)              => api.get(`/parts/${id}/where-used`);
partsAPI.bomTree      = (id)              => api.get(`/parts/${id}/bom/tree`);
partsAPI.bomRollup    = (id)              => api.get(`/parts/${id}/bom/rollup`);
partsAPI.bomExport    = (id, fmt)         => api.get(`/parts/${id}/bom/export?format=${fmt||'csv'}`, { responseType: 'blob' });
partsAPI.bomSnapshot  = (id, label)       => api.post(`/parts/${id}/bom/snapshot`, { label });
partsAPI.bomSnapshots = (id)              => api.get(`/parts/${id}/bom/snapshots`);
partsAPI.bomCompare   = (id, a, b)        => api.get(`/parts/${id}/bom/compare?a=${a}&b=${b}`);
partsAPI.getMbom      = (id)              => api.get(`/parts/${id}/mbom`);
partsAPI.addMbom      = (id, data)        => api.post(`/parts/${id}/mbom`, data);
partsAPI.updateMbom   = (id, rid, data)   => api.put(`/parts/${id}/mbom/${rid}`, data);
partsAPI.deleteMbom   = (id, rid)         => api.delete(`/parts/${id}/mbom/${rid}`);
partsAPI.addOptionGroup = (id, data)      => api.post(`/parts/${id}/bom/option-groups`, data);
partsAPI.getSavedSearches = ()            => api.get('/parts/saved-searches');
partsAPI.saveSearch   = (data)            => api.post('/parts/saved-searches', data);
partsAPI.deleteSavedSearch = (id)         => api.delete(`/parts/saved-searches/${id}`);

// Extend bomAPI with inline edit
bomAPI.update = (partId, entryId, data) => api.patch(`/parts/${partId}/bom/${entryId}`, data);
