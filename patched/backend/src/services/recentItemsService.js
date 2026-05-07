'use strict';
// ============================================================
// DSS PLM — Recent Items Service
// Tenant-isolated: each user's recent items are scoped to their tenant
// so users in different tenants never see each other's history.
// ============================================================
const { client, isAvailable } = require('../config/typesense');

async function logRecentItem(userId, entityType, entityId, title, number, module, action, tenantId) {
  if (!(await isAvailable())) return;
  try {
    const now = Math.floor(Date.now() / 1000);
    // Composite id: user + tenant + entity ensures cross-tenant isolation
    const id  = `recent-${tenantId || 'none'}-${userId}-${entityId}`;
    await client.collections('plm_recent_items').documents().upsert({
      id, user_id: userId, tenant_id: tenantId || '',
      entity_type: entityType || '',
      entity_id: entityId, entity_title: title || '',
      entity_number: number || '', action: action || 'viewed',
      module: module || '', accessed_at: now,
    });
    // Keep max 20 per user per tenant
    const all = await client.collections('plm_recent_items').documents().search({
      q: '*', query_by: 'entity_title',
      filter_by: `user_id:=${userId} && tenant_id:=\`${tenantId || ''}\``,
      sort_by: 'accessed_at:desc', per_page: 100,
    });
    const hits = all.hits || [];
    if (hits.length > 20) {
      const toDelete = hits.slice(20);
      await Promise.all(toDelete.map(h =>
        client.collections('plm_recent_items').documents(h.document.id).delete().catch(() => {})
      ));
    }
  } catch {}
}

async function getRecentItems(userId, tenantId) {
  if (!(await isAvailable())) return [];
  try {
    const result = await client.collections('plm_recent_items').documents().search({
      q: '*', query_by: 'entity_title',
      filter_by: `user_id:=${userId} && tenant_id:=\`${tenantId || ''}\``,
      sort_by: 'accessed_at:desc', per_page: 20,
    });
    return (result.hits || []).map(h => h.document);
  } catch { return []; }
}

async function clearRecentItems(userId, tenantId) {
  if (!(await isAvailable())) return;
  try {
    const result = await client.collections('plm_recent_items').documents().search({
      q: '*', query_by: 'entity_title',
      filter_by: `user_id:=${userId} && tenant_id:=\`${tenantId || ''}\``,
      per_page: 100,
    });
    await Promise.all((result.hits || []).map(h =>
      client.collections('plm_recent_items').documents(h.document.id).delete().catch(() => {})
    ));
  } catch {}
}

module.exports = { logRecentItem, getRecentItems, clearRecentItems };
