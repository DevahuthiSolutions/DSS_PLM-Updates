'use strict';
// ============================================================
// DSS PLM — Analytics Service
// All via Typesense — ZERO SQL
// ============================================================
const { client, isAvailable } = require('../config/typesense');
const { v4: uuidv4 } = require('uuid');

// Log every search to plm_analytics
async function logSearch(userId, query, module, resultsCount, tookMs, filtersUsed) {
  if (!(await isAvailable())) return;
  try {
    await client.collections('plm_analytics').documents().create({
      id:           uuidv4(),
      query:        query || '',
      user_id:      userId || '',
      module:       module || 'all',
      results_count: parseInt(resultsCount) || 0,
      took_ms:      parseInt(tookMs) || 0,
      filters_used: filtersUsed ? JSON.stringify(filtersUsed) : '',
      searched_at:  Math.floor(Date.now() / 1000),
    });
  } catch {}
}

// Top N queries by frequency
async function getTopQueries(limit = 10) {
  if (!(await isAvailable())) return [];
  const result = await client.collections('plm_analytics').documents().search({
    q: '*', query_by: 'query', per_page: 0, facet_by: 'query', max_facet_values: limit,
  });
  return (result.facet_counts?.[0]?.counts || []).map(c => ({ query: c.value, count: c.count }));
}

// Queries that returned zero results
async function getZeroResultQueries() {
  if (!(await isAvailable())) return [];
  const result = await client.collections('plm_analytics').documents().search({
    q: '*', query_by: 'query', filter_by: 'results_count:=0',
    per_page: 0, facet_by: 'query', max_facet_values: 20,
  });
  return (result.facet_counts?.[0]?.counts || []).map(c => ({ query: c.value, count: c.count }));
}

// Volume per module
async function getVolumeByModule() {
  if (!(await isAvailable())) return [];
  const result = await client.collections('plm_analytics').documents().search({
    q: '*', query_by: 'query', per_page: 0, facet_by: 'module', max_facet_values: 20,
  });
  return (result.facet_counts?.[0]?.counts || []).map(c => ({ module: c.value, count: c.count }));
}

// Most active users
async function getMostActiveUsers(limit = 10) {
  if (!(await isAvailable())) return [];
  const result = await client.collections('plm_analytics').documents().search({
    q: '*', query_by: 'query', per_page: 0, facet_by: 'user_id', max_facet_values: limit,
  });
  return (result.facet_counts?.[0]?.counts || []).map(c => ({ userId: c.value, count: c.count }));
}

// Peak search times (by hour bucket — last 7 days)
async function getPeakTimes() {
  if (!(await isAvailable())) return [];
  const sevenDaysAgo = Math.floor(Date.now() / 1000) - 7 * 86400;
  const result = await client.collections('plm_analytics').documents().search({
    q: '*', query_by: 'query',
    filter_by: `searched_at:>${sevenDaysAgo}`,
    per_page: 250, sort_by: 'searched_at:asc',
  });
  // Group by hour client-side
  const hourCounts = {};
  (result.hits || []).forEach(h => {
    const hour = new Date(h.document.searched_at * 1000).getHours();
    hourCounts[hour] = (hourCounts[hour] || 0) + 1;
  });
  return Array.from({ length: 24 }, (_, i) => ({ hour: i, count: hourCounts[i] || 0 }));
}

// Summary stats
async function getSummaryStats() {
  if (!(await isAvailable())) return {};
  const result = await client.collections('plm_analytics').documents().search({
    q: '*', query_by: 'query', per_page: 1,
  });
  const total    = result.found || 0;
  const tookList = (result.hits || []).map(h => h.document.took_ms).filter(Boolean);
  const avgTook  = tookList.length ? Math.round(tookList.reduce((a, b) => a + b, 0) / tookList.length) : 0;
  return { totalSearches: total, avgResponseMs: avgTook };
}

module.exports = { logSearch, getTopQueries, getZeroResultQueries, getVolumeByModule, getMostActiveUsers, getPeakTimes, getSummaryStats };
