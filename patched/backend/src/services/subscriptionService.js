'use strict';
// ============================================================
// DSS PLM — Subscription + Saved Search Service
// node-cron checks subscriptions daily at 8am
// ============================================================
const { client, isAvailable } = require('../config/typesense');
const { v4: uuidv4 } = require('uuid');
const cron = require('node-cron');

// Lazy-load createNotification to avoid circular deps
function getCreateNotification() {
  try { return require('../utils/db').createNotification; } catch { return null; }
}

// ── Saved Searches ────────────────────────────────────────────
async function saveSearch(userId, name, query, filters, collection, tenantId) {
  if (!(await isAvailable())) return null;
  const doc = {
    id: uuidv4(), user_id: userId, tenant_id: tenantId || '', name, query: query || '',
    filters: filters ? JSON.stringify(filters) : '',
    collection: collection || 'all', subscribed: false,
    last_checked: 0, created_at: Math.floor(Date.now() / 1000),
  };
  await client.collections('plm_saved_searches').documents().create(doc);
  return doc;
}

async function getSavedSearches(userId, tenantId) {
  if (!(await isAvailable())) return [];
  const filterExpr = tenantId
    ? `user_id:=${userId} && tenant_id:=\`${tenantId}\``
    : `user_id:=${userId}`;
  const result = await client.collections('plm_saved_searches').documents().search({
    q: '*', query_by: 'name,query', filter_by: filterExpr,
    sort_by: 'created_at:desc', per_page: 50,
  });
  return (result.hits || []).map(h => h.document);
}

async function updateSavedSearch(id, userId, updates) {
  if (!(await isAvailable())) return null;
  return client.collections('plm_saved_searches').documents(id).update(updates);
}

async function deleteSavedSearch(id, userId) {
  if (!(await isAvailable())) return;
  try { await client.collections('plm_saved_searches').documents(id).delete(); } catch {}
}

// ── History ───────────────────────────────────────────────────
async function addToHistory(userId, query, module, resultsCount, tenantId) {
  if (!userId || !query || !(await isAvailable())) return;
  const id = uuidv4();
  const tenantFilter = tenantId
    ? `user_id:=${userId} && tenant_id:=\`${tenantId}\``
    : `user_id:=${userId}`;
  // Remove duplicate if same query exists for this user+tenant
  try {
    const existing = await client.collections('plm_history').documents().search({
      q: query, query_by: 'query', filter_by: tenantFilter, per_page: 5,
    });
    const dup = (existing.hits || []).find(h => h.document.query === query);
    if (dup) await client.collections('plm_history').documents(dup.document.id).delete().catch(() => {});
  } catch {}

  await client.collections('plm_history').documents().create({
    id, user_id: userId, tenant_id: tenantId || '',
    query, module: module || 'all',
    results_count: resultsCount || 0,
    searched_at: Math.floor(Date.now() / 1000),
  });

  // Keep max 10 per user per tenant
  const all = await client.collections('plm_history').documents().search({
    q: '*', query_by: 'query', filter_by: tenantFilter,
    sort_by: 'searched_at:desc', per_page: 50,
  });
  const hits = all.hits || [];
  if (hits.length > 10) {
    await Promise.all(hits.slice(10).map(h =>
      client.collections('plm_history').documents(h.document.id).delete().catch(() => {})
    ));
  }
}

async function getHistory(userId, tenantId) {
  if (!(await isAvailable())) return [];
  const filterExpr = tenantId
    ? `user_id:=${userId} && tenant_id:=\`${tenantId}\``
    : `user_id:=${userId}`;
  const result = await client.collections('plm_history').documents().search({
    q: '*', query_by: 'query', filter_by: filterExpr,
    sort_by: 'searched_at:desc', per_page: 10,
  });
  return (result.hits || []).map(h => h.document);
}

async function clearHistory(userId, tenantId) {
  if (!(await isAvailable())) return;
  const filterExpr = tenantId
    ? `user_id:=${userId} && tenant_id:=\`${tenantId}\``
    : `user_id:=${userId}`;
  const result = await client.collections('plm_history').documents().search({
    q: '*', query_by: 'query', filter_by: filterExpr, per_page: 100,
  });
  await Promise.all((result.hits || []).map(h =>
    client.collections('plm_history').documents(h.document.id).delete().catch(() => {})
  ));
}

// ── Subscriptions ─────────────────────────────────────────────
async function subscribe(userId, savedSearchId, savedSearchName, query, filters, collection) {
  if (!(await isAvailable())) return null;
  // Mark saved search as subscribed
  if (savedSearchId) {
    await updateSavedSearch(savedSearchId, userId, { subscribed: true });
  }
  const doc = {
    id: uuidv4(), user_id: userId,
    saved_search_id: savedSearchId || '', saved_search_name: savedSearchName || '',
    query: query || '', filters: filters ? JSON.stringify(filters) : '',
    collection: collection || 'all', last_notified: 0, is_active: true,
    created_at: Math.floor(Date.now() / 1000),
  };
  await client.collections('plm_subscriptions').documents().create(doc);
  return doc;
}

async function unsubscribe(id, userId) {
  if (!(await isAvailable())) return;
  try {
    const sub = await client.collections('plm_subscriptions').documents(id).retrieve();
    if (sub.saved_search_id) {
      await updateSavedSearch(sub.saved_search_id, userId, { subscribed: false }).catch(() => {});
    }
    await client.collections('plm_subscriptions').documents(id).delete();
  } catch {}
}

async function getSubscriptions(userId) {
  if (!(await isAvailable())) return [];
  const result = await client.collections('plm_subscriptions').documents().search({
    q: '*', query_by: 'saved_search_name,query',
    filter_by: `user_id:=${userId} && is_active:=true`,
    sort_by: 'created_at:desc', per_page: 50,
  });
  return (result.hits || []).map(h => h.document);
}

// ── Cron job — check subscriptions daily at 8am ───────────────
async function checkSubscriptions() {
  if (!(await isAvailable())) return;
  const createNotification = getCreateNotification();
  if (!createNotification) return;

  try {
    const result = await client.collections('plm_subscriptions').documents().search({
      q: '*', query_by: 'query', filter_by: 'is_active:=true', per_page: 200,
    });
    const subs = (result.hits || []).map(h => h.document);

    for (const sub of subs) {
      try {
        const { searchAll } = require('./searchService');
        const searchResult = await searchAll(sub.query, {
          module: sub.collection !== 'all' ? sub.collection.replace('plm_', '') : undefined,
        }, { role: 'System Administrator' });

        const lastTs   = sub.last_notified || 0;
        const newHits  = searchResult.hits.filter(h => {
          const ts = h.updatedAt ? Math.floor(new Date(h.updatedAt).getTime() / 1000) : 0;
          return ts > lastTs;
        });

        if (newHits.length > 0) {
          await createNotification(
            sub.user_id, 'search',
            `Search Alert: ${sub.saved_search_name || sub.query}`,
            `${newHits.length} new result${newHits.length > 1 ? 's' : ''} found`
          ).catch(() => {});

          await client.collections('plm_subscriptions').documents(sub.id).update({
            last_notified: Math.floor(Date.now() / 1000),
          }).catch(() => {});
        }
      } catch {}
    }
  } catch (err) {
    console.error('⚠️  Subscription check error:', err.message);
  }
}

// Schedule daily at 8am
cron.schedule('0 8 * * *', checkSubscriptions);

module.exports = {
  saveSearch, getSavedSearches, updateSavedSearch, deleteSavedSearch,
  addToHistory, getHistory, clearHistory,
  subscribe, unsubscribe, getSubscriptions, checkSubscriptions,
};
