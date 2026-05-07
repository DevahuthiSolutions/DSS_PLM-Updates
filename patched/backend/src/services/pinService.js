'use strict';
// ============================================================
// DSS PLM — Pin Service
// Tenant-isolated: pins are scoped to user + tenant so users
// in different tenants never see each other's pinned items.
// ============================================================
const { client, isAvailable } = require('../config/typesense');
const { v4: uuidv4 } = require('uuid');

async function addPin(userId, entityType, entityId, title, number, module, tenantId) {
  if (!(await isAvailable())) return null;
  const existing = await getPins(userId, tenantId);
  if (existing.some(p => p.entity_id === entityId && p.module === module)) {
    return existing.find(p => p.entity_id === entityId && p.module === module);
  }
  if (existing.length >= 20) throw new Error('Maximum 20 pins reached');
  const doc = {
    id:            uuidv4(),
    user_id:       userId,
    tenant_id:     tenantId || '',
    entity_type:   entityType || module || '',
    entity_id:     entityId,
    entity_title:  title  || '',
    entity_number: number || entityId || '',
    module:        module || '',
    pinned_at:     Math.floor(Date.now() / 1000),
  };
  await client.collections('plm_pins').documents().create(doc);
  return doc;
}

async function removePin(entityId, userId, tenantId) {
  if (!(await isAvailable())) return;
  try {
    const result = await client.collections('plm_pins').documents().search({
      q: '*', query_by: 'entity_title,entity_id',
      filter_by: `user_id:=${userId} && tenant_id:=\`${tenantId || ''}\``,
      per_page: 50,
    });
    const pins = (result.hits || []).map(h => h.document);
    const pin  = pins.find(p => p.entity_id === entityId);
    if (pin) await client.collections('plm_pins').documents(pin.id).delete();
  } catch(e) { console.error('[pinService] removePin error:', e.message); }
}

async function getPins(userId, tenantId) {
  if (!(await isAvailable())) return [];
  try {
    const result = await client.collections('plm_pins').documents().search({
      q: '*', query_by: 'entity_title',
      filter_by: `user_id:=${userId} && tenant_id:=\`${tenantId || ''}\``,
      sort_by: 'pinned_at:desc',
      per_page: 20,
    });
    return (result.hits || []).map(h => h.document);
  } catch { return []; }
}

async function isPinned(userId, entityId, tenantId) {
  const pins = await getPins(userId, tenantId);
  return pins.some(p => p.entity_id === entityId);
}

module.exports = { addPin, removePin, getPins, isPinned };
