'use strict';
// ============================================================
// DSS PLM — Search Routes  /api/search
// 100% Typesense — zero SQL.
// All route shapes match v5 exactly so the frontend works
// without any changes.
// ============================================================
const express   = require('express');
const { authMiddleware } = require('../middleware/auth');
const search    = require('../services/searchService');
const analytics = require('../services/analyticsService');
const recent    = require('../services/recentItemsService');
const pins      = require('../services/pinService');
const subs      = require('../services/subscriptionService');
const { isAvailable } = require('../config/typesense');

const router = express.Router();
router.use(authMiddleware);

const ok   = (res, data, extra) => res.json({ success: true, data, ...(extra || {}) });
const fail = (res, msg, code)   => res.status(code || 500).json({ success: false, error: msg });
const esc  = (v) => (v == null ? '' : String(v).replace(/"/g, '""'));

// ── Central module config — drives ALL dynamic logic ─────────
// Adding a new module = add ONE entry here.  Nothing else changes.
const MODULE_CONFIG = {
  documents: {
    collection: 'plm_documents',
    displayLabel: 'DOCUMENTS',
    csvColumns: [
      { h:'Doc Number',      f: r => r.document_number || r.display_id || r.id },
      { h:'Title',           f: r => r.title },
      { h:'Type',            f: r => r.type },
      { h:'Revision',        f: r => r.rev },
      { h:'Status',          f: r => r.status },
      { h:'Owner',           f: r => r.owner },
      { h:'Confidentiality', f: r => r.confidentiality },
      { h:'Tags',            f: r => Array.isArray(r.tags) ? r.tags.join(';') : (r.tags||'') },
      { h:'Description',     f: r => r.description },
      { h:'Created',         f: r => r.created_at ? new Date(r.created_at*1000).toISOString() : '' },
      { h:'Updated',         f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  parts: {
    collection: 'plm_parts',
    displayLabel: 'PARTS',
    csvColumns: [
      { h:'Part ID',     f: r => r.display_id || r.id },
      { h:'Name',        f: r => r.name },
      { h:'Class',       f: r => r.class },
      { h:'Revision',    f: r => r.rev },
      { h:'Status',      f: r => r.status },
      { h:'Supplier',    f: r => r.supplier },
      { h:'Material',    f: r => r.material },
      { h:'Cost',        f: r => r.cost },
      { h:'Lead Time',   f: r => r.lead_time },
      { h:'Description', f: r => r.description },
      { h:'Updated',     f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  change: {
    collection: 'plm_ecr',
    displayLabel: 'ENGINEERING CHANGE REQUESTS (ECR)',
    csvColumns: [
      { h:'ECR ID',       f: r => r.display_id || r.id },
      { h:'Title',        f: r => r.title },
      { h:'Type',         f: r => r.type },
      { h:'Priority',     f: r => r.priority },
      { h:'Status',       f: r => r.status },
      { h:'Requested By', f: r => r.requested_by },
      { h:'Part ID',      f: r => r.part_id },
      { h:'Description',  f: r => r.description },
      { h:'Updated',      f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  quality: {
    collection: 'plm_ncr',
    displayLabel: 'NON-CONFORMANCE REPORTS (NCR)',
    csvColumns: [
      { h:'NCR ID',      f: r => r.display_id || r.id },
      { h:'Title',       f: r => r.title },
      { h:'Severity',    f: r => r.severity },
      { h:'Status',      f: r => r.status },
      { h:'Assignee',    f: r => r.assignee },
      { h:'Disposition', f: r => r.disposition },
      { h:'Part ID',     f: r => r.part_id },
      { h:'Description', f: r => r.description },
      { h:'Updated',     f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  capa: {
    collection: 'plm_capa',
    displayLabel: 'CAPA',
    csvColumns: [
      { h:'CAPA Number',       f: r => r.capa_number || r.display_id || r.id },
      { h:'Title',             f: r => r.title },
      { h:'Type',              f: r => r.type },
      { h:'Source',            f: r => r.source },
      { h:'Severity',          f: r => r.severity },
      { h:'Status',            f: r => r.status },
      { h:'Phase',             f: r => r.phase },
      { h:'Owner',             f: r => r.owner },
      { h:'Due Date',          f: r => r.due_date ? new Date(r.due_date*1000).toISOString() : '' },
      { h:'Description',       f: r => r.description },
      { h:'Root Cause',        f: r => r.root_cause },
      { h:'Corrective Action', f: r => r.corrective_action },
      { h:'Created',           f: r => r.created_at ? new Date(r.created_at*1000).toISOString() : '' },
      { h:'Updated',           f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  issues: {
    collection: 'plm_issues',
    displayLabel: 'ISSUES',
    csvColumns: [
      { h:'Issue ID',      f: r => r.display_id || r.id },
      { h:'Title',         f: r => r.title },
      { h:'Severity',      f: r => r.severity },
      { h:'Status',        f: r => r.status },
      { h:'Assignee',      f: r => r.assignee },
      { h:'Linked Module', f: r => r.linked_module },
      { h:'Description',   f: r => r.description },
      { h:'Updated',       f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  projects: {
    collection: 'plm_projects',
    displayLabel: 'PROJECTS',
    csvColumns: [
      { h:'Project Code', f: r => r.code || r.display_id || r.id },
      { h:'Name',         f: r => r.name },
      { h:'Type',         f: r => r.type },
      { h:'Status',       f: r => r.status },
      { h:'PM',           f: r => r.pm },
      { h:'Phase',        f: r => r.phase },
      { h:'Progress (%)', f: r => r.progress },
      { h:'Start Date',   f: r => r.start_date ? new Date(r.start_date*1000).toISOString() : '' },
      { h:'End Date',     f: r => r.end_date   ? new Date(r.end_date*1000).toISOString()   : '' },
      { h:'Description',  f: r => r.description },
      { h:'Updated',      f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  change_action: {
    collection: 'plm_change_actions',
    displayLabel: 'CHANGE ACTIONS (CA)',
    csvColumns: [
      { h:'CA ID',       f: r => r.display_id || r.id },
      { h:'Title',       f: r => r.title },
      { h:'Parent CR',   f: r => r.cr_id },
      { h:'Status',      f: r => r.status },
      { h:'Assignee',    f: r => r.assignee },
      { h:'Verifier',    f: r => r.verifier },
      { h:'Overdue',     f: r => r.is_overdue ? 'Yes' : 'No' },
      { h:'Description', f: r => r.description },
      { h:'Updated',     f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
  users: {
    collection: 'plm_users',
    displayLabel: 'USERS',
    csvColumns: [
      { h:'User ID',    f: r => r.display_id || r.id },
      { h:'Name',       f: r => r.name || r.title },
      { h:'Email',      f: r => r.email || r.description },
      { h:'Role',       f: r => r.role || r.type },
      { h:'Department', f: r => r.dept || r.severity },
      { h:'Status',     f: r => r.status },
      { h:'Updated',    f: r => r.updated_at ? new Date(r.updated_at*1000).toISOString() : '' },
    ],
  },
};

// Module keyword aliases — same as v5 GlobalSearch behaviour
// Typing "ncr" resolves to module "quality", "ecr" to "change", etc.
const MODULE_ALIASES = {
  documents:     ['document','documents','doc','docs','sop','wi','drawing',
                  'specification','spec','report','manual','procedure','design','testplan','test plan'],
  change:        ['change','ecr','ecrs','engineering change','change request','ecn','eco'],
  change_action: ['ca','change action','change actions','action item'],
  quality:       ['quality','ncr','ncrs','non conformance','nonconformance','non-conformance','ncr report'],
  capa:          ['capa','capas','corrective action','corrective','preventive'],
  issues:        ['issue','issues','iss','bug','bugs','defect','defects','ticket','tickets','problem'],
  parts:         ['part','parts','catalog','component','components','item','items'],
  projects:      ['project','projects','prj','program','programs','initiative'],
  users:         ['user','users','team member','staff','people'],
};

function resolveAlias(q) {
  if (!q) return null;
  const ql = q.trim().toLowerCase();
  for (const [mod, aliases] of Object.entries(MODULE_ALIASES)) {
    if (aliases.includes(ql)) return mod;
  }
  return null;
}

// ── GET /search ───────────────────────────────────────────────
// mode=suggest → 5 per module  (debounced dropdown)
// mode=page    → up to 100 per module (full results page)
// empty query + mode=page → returns all recent (Typesense '*')
router.get('/', async (req, res) => {
  try {
    const { q, module: modFilter, status, type, severity, owner,
            dateFrom, dateTo, sortBy, sortOrder, page, limit, mode } = req.query;

    const isEmpty      = !q || q.trim().length < 1;
    if (isEmpty && mode !== 'page') return ok(res, []);

    const alias        = isEmpty ? null : resolveAlias(q.trim());
    const perPage      = mode === 'page' ? (parseInt(limit) || 100) : 5;
    const targetModule = (modFilter && modFilter !== 'all') ? modFilter : (alias || null);

    const params = {
      page:      parseInt(page) || 1,
      limit:     perPage,
      module:    targetModule,
      status, type, severity, owner,
      dateFrom, dateTo, sortBy, sortOrder,
    };

    const searchQ = isEmpty ? '*' : q.trim();
    const result  = await search.searchAll(searchQ, params, req.user);

    if (q && q.trim().length >= 2) {
      analytics.logSearch(req.user.id, q.trim(), targetModule || 'all',
        result.totalHits, result.processingTimeMs, { status, type }).catch(() => {});
      subs.addToHistory(req.user.id, q.trim(), targetModule || 'all', result.totalHits, req.user.tenantDbName).catch(() => {});
    }

    // Return hits array as data (matches v5 frontend expectation)
    return ok(res, result.hits || [], {
      pagination: { page: params.page, limit: perPage, total: result.totalHits },
      grouped: result.grouped || {},
      source: result.source,
    });
  } catch (e) { fail(res, e.message); }
});

// ── GET /search/suggestions ───────────────────────────────────
router.get('/suggestions', async (req, res) => {
  try { return ok(res, await search.getSuggestions(req.query.q, req.user)); }
  catch { return ok(res, []); }
});

// ── POST /search/advanced ─────────────────────────────────────
// Body: { module, conditions, sortField, sortOrder, limit }
// Accepts both module name and direct collection name.
// Operator values match v5 GlobalSearch ADV_OPS:
//   contains | equals | starts_with | not_equals
//   is_empty | not_empty
// Also accepts FINAL-style: notEquals | isEmpty | isNotEmpty |
//   greaterThan | lessThan | between | isOverdue | before | after
router.post('/advanced', async (req, res) => {
  try {
    const { module: mod, collection, conditions = [],
            sortField, sortOrder = 'DESC', page = 1, limit = 100 } = req.body;

    // ── Users advanced search: Typesense plm_users collection ──
    if (mod === 'users' || collection === 'users') {
      try {
        const result = await search.advancedSearch(
          'plm_users', conditions, sortField, sortOrder, page, limit, req.user
        );
        return ok(res, result.hits, { pagination: { total: result.totalHits } });
      } catch (e) { return fail(res, e.message); }
    }

    let col = collection;
    if (!col && mod) {
      const cfg = MODULE_CONFIG[mod];
      if (!cfg) return fail(res, 'Unknown module: ' + mod, 400);
      col = cfg.collection;
    }
    if (!col) return fail(res, 'module or collection required', 400);

    // Normalise operator names — v5 GlobalSearch sends lowercase_underscore,
    // FINAL searchService expects camelCase. Support both here.
    const opNorm = {
      'contains':    'contains',
      'equals':      'equals',
      'starts_with': 'contains',
      'not_equals':  'not_equals',
      'is_empty':    'is_empty',
      'not_empty':   'not_empty',
      'notEquals':   'not_equals',
      'isEmpty':     'is_empty',
      'isNotEmpty':  'not_empty',
      'greaterThan': 'greaterThan',
      'lessThan':    'lessThan',
      'between':     'between',
      'isOverdue':   'isOverdue',
      'before':      'before',
      'after':       'after',
    };
    // Normalise so both c.op and c.operator are set to the canonical op name
    const normalisedConditions = conditions.map(c => {
      const raw = c.op || c.operator;
      const canonical = opNorm[raw] || raw;
      return { ...c, op: canonical, operator: canonical };
    });

    const result = await search.advancedSearch(
      col, normalisedConditions, sortField,
      (sortOrder || 'DESC').toLowerCase(),
      parseInt(page) || 1,
      Math.min(parseInt(limit) || 100, 1000),
      req.user
    );
    return ok(res, result.hits || [], {
      pagination: { total: result.totalHits },
      grouped: result.grouped || {},
    });
  } catch (e) { fail(res, e.message); }
});

// ── GET /search/where-used ────────────────────────────────────
// ?id=<entityId>  &type=<part|document|ncr|...>
// Returns { id, references: [...] }
router.get('/where-used', async (req, res) => {
  try {
    const { id, type } = req.query;
    if (!id) return fail(res, 'id required', 400);
    // Pass the module type and the user so whereUsed can apply proper filters
    const result     = await search.whereUsed(type || 'generic', id.trim(), req.user);
    const references = Object.values(result).flat();
    return ok(res, { id: id.trim(), references });
  } catch (e) { fail(res, e.message); }
});

// ── GET /search/similar/:id ───────────────────────────────────
router.get('/similar/:id', async (req, res) => {
  try {
    const { collection } = req.query;
    if (!collection) return fail(res, 'collection required', 400);
    return ok(res, await search.getSimilarItems(collection, req.params.id));
  } catch (e) { fail(res, e.message); }
});

// ── GET /search/revisions/:id ─────────────────────────────────
router.get('/revisions/:id', async (req, res) => {
  try { return ok(res, await search.getRevisions(req.params.id)); }
  catch (e) { fail(res, e.message); }
});

// ── Recent Items ──────────────────────────────────────────────
router.get('/recent', async (req, res) => {
  try { return ok(res, await recent.getRecentItems(req.user.id, req.user.tenantDbName)); }
  catch (e) { fail(res, e.message); }
});

router.post('/recent', async (req, res) => {
  try {
    const { entityType, entityId, title, number, module, action } = req.body;
    await recent.logRecentItem(req.user.id, entityType, entityId, title, number, module, action, req.user.tenantDbName);
    return ok(res, { logged: true });
  } catch (e) { fail(res, e.message); }
});

router.delete('/recent', async (req, res) => {
  try { await recent.clearRecentItems(req.user.id, req.user.tenantDbName); return ok(res, { cleared: true }); }
  catch (e) { fail(res, e.message); }
});

// ── Pins ──────────────────────────────────────────────────────
router.get('/pins', async (req, res) => {
  try { return ok(res, await pins.getPins(req.user.id, req.user.tenantDbName)); }
  catch (e) { fail(res, e.message); }
});

router.post('/pins', async (req, res) => {
  try {
    const { entityType, entityId, title, number, module } = req.body;
    const eid = entityId || req.body.id;
    const etitle = title || req.body.entity_title || '';
    const pin = await pins.addPin(req.user.id, entityType || module, eid, etitle, number, module, req.user.tenantDbName);
    return ok(res, pin);
  } catch (e) { fail(res, e.message); }
});

router.delete('/pins/:id', async (req, res) => {
  try {
    await pins.removePin(req.params.id, req.user.id, req.user.tenantDbName);
    return ok(res, { removed: true });
  } catch (e) { fail(res, e.message); }
});

// ── Saved Searches ────────────────────────────────────────────
router.get('/saved', async (req, res) => {
  try { return ok(res, await subs.getSavedSearches(req.user.id, req.user.tenantDbName)); }
  catch (e) { fail(res, e.message); }
});

router.post('/saved', async (req, res) => {
  try {
    const { name, query, filters, collection, module } = req.body;
    if (!name) return fail(res, 'name required', 400);
    const col = collection ||
      (module && MODULE_CONFIG[module] ? MODULE_CONFIG[module].collection : 'all');
    return ok(res, await subs.saveSearch(req.user.id, name, query, filters, col, req.user.tenantDbName));
  } catch (e) { fail(res, e.message); }
});

router.put('/saved/:id', async (req, res) => {
  try { return ok(res, await subs.updateSavedSearch(req.params.id, req.user.id, req.body)); }
  catch (e) { fail(res, e.message); }
});

router.delete('/saved/:id', async (req, res) => {
  try { await subs.deleteSavedSearch(req.params.id, req.user.id); return ok(res, { deleted: true }); }
  catch (e) { fail(res, e.message); }
});

// ── History ───────────────────────────────────────────────────
router.get('/history', async (req, res) => {
  try { return ok(res, await subs.getHistory(req.user.id, req.user.tenantDbName)); }
  catch (e) { fail(res, e.message); }
});

router.post('/history', async (req, res) => {
  try {
    const { query, resultCount, module } = req.body;
    if (!query || !query.trim()) return ok(res, {});
    await subs.addToHistory(req.user.id, query.trim(), module || 'all', resultCount || 0, req.user.tenantDbName);
    return ok(res, { ok: true });
  } catch (e) { fail(res, e.message); }
});

router.delete('/history', async (req, res) => {
  try { await subs.clearHistory(req.user.id, req.user.tenantDbName); return ok(res, { cleared: true }); }
  catch (e) { fail(res, e.message); }
});

// ── Subscriptions ─────────────────────────────────────────────
router.get('/subscriptions', async (req, res) => {
  try { return ok(res, await subs.getSubscriptions(req.user.id)); }
  catch (e) { fail(res, e.message); }
});

router.post('/subscriptions', async (req, res) => {
  try {
    const { savedSearchId, savedSearchName, query, filters, collection } = req.body;
    return ok(res, await subs.subscribe(req.user.id, savedSearchId, savedSearchName, query, filters, collection));
  } catch (e) { fail(res, e.message); }
});

router.delete('/subscriptions/:id', async (req, res) => {
  try { await subs.unsubscribe(req.params.id, req.user.id); return ok(res, { removed: true }); }
  catch (e) { fail(res, e.message); }
});

// ── Export CSV ────────────────────────────────────────────────
// Fully dynamic — driven by MODULE_CONFIG.csvColumns.
// Supports per-module or all-modules export.
// UTF-8 BOM for Excel compatibility.
// FIXED: graceful handling of empty results, Typesense unavailability,
//        and proper CSV content-type so browser downloads correctly.
router.get('/export', async (req, res) => {
  try {
    const { q, module: modFilter, status, severity, type,
            dateFrom, dateTo, limit } = req.query;

    const rawQ         = (q || '').trim();
    const alias        = rawQ ? resolveAlias(rawQ) : null;
    const searchQ      = rawQ || '*';
    const targetModule = (modFilter && modFilter !== 'all') ? modFilter : (alias || null);
    const modulesToExp = targetModule
      ? (MODULE_CONFIG[targetModule] ? [targetModule] : [])
      : Object.keys(MODULE_CONFIG);
    const perPage = Math.min(parseInt(limit) || 50000, 50000);

    // Fetch from each module with pagination (Typesense max 250/page)
    // Errors are swallowed per-module so one failure doesn't break all
    const TS_PAGE_SIZE = 250;
    const sections = await Promise.all(
      modulesToExp.map(async (mod) => {
        const cfg = MODULE_CONFIG[mod];
        const allHits = [];
        try {
          let page = 1;
          while (allHits.length < perPage) {
            const result = await search.searchCollection(
              cfg.collection, searchQ,
              { status, type, severity, dateFrom, dateTo, limit: TS_PAGE_SIZE, page },
              req.user
            );
            const hits = result.hits || [];
            allHits.push(...hits);
            // Stop if we got fewer results than a full page (end of data)
            if (hits.length < TS_PAGE_SIZE) break;
            // Stop if we have enough
            if (allHits.length >= perPage) break;
            page++;
          }
        } catch (e) {
          console.error('[Export] collection error [' + mod + ']:', e.message);
        }
        return { mod, cfg, hits: allHits.slice(0, perPage) };
      })
    );

    const csvParts = [];
    for (const { mod, cfg, hits } of sections) {
      if (!hits.length) continue;
      csvParts.push('=== ' + cfg.displayLabel + ' ===');
      csvParts.push(cfg.csvColumns.map(c => '"' + c.h + '"').join(','));
      for (const hit of hits) {
        const raw = hit._raw || hit;
        csvParts.push(cfg.csvColumns.map(c => '"' + esc(c.f(raw)) + '"').join(','));
      }
      csvParts.push('');
    }

    // Return empty CSV with headers instead of 404 so frontend handles it gracefully
    if (!csvParts.length) {
      const label = targetModule ? targetModule.toUpperCase() : 'ALL';
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition',
        'attachment; filename="plm-' + label + '-empty-' + Date.now() + '.csv"');
      return res.send('\uFEFFNo data found for the selected filters.\n');
    }

    const label = targetModule ? targetModule.toUpperCase() : 'ALL';
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition',
      'attachment; filename="plm-' + label + '-' + Date.now() + '.csv"');
    return res.send('\uFEFF' + csvParts.join('\n'));
  } catch (e) {
    console.error('[Export] error:', e.message);
    fail(res, e.message);
  }
});

// ── Analytics ─────────────────────────────────────────────────
router.get('/analytics', async (req, res) => {
  try {
    if (req.user.role === 'System Administrator') {
      const [topQueries, zeroResults, byModule, activeUsers, peakTimes, stats] = await Promise.all([
        analytics.getTopQueries(10),
        analytics.getZeroResultQueries(),
        analytics.getVolumeByModule(),
        analytics.getMostActiveUsers(10),
        analytics.getPeakTimes(),
        analytics.getSummaryStats(),
      ]);
      return ok(res, { topQueries, zeroResults, byModule, activeUsers, peakTimes, stats });
    }
    const history = await subs.getHistory(req.user.id);
    return ok(res, { recentHistory: history, topQueries: [] });
  } catch (e) { fail(res, e.message); }
});

// ── 6W Facets ─────────────────────────────────────────────────
router.get('/facets', async (req, res) => {
  try {
    const { client: tsClient } = require('../config/typesense');
    const searches = [
      { collection:'plm_documents', q:'*', query_by:'title', per_page:200, sort_by:'updated_at:desc',
        include_fields:'id,document_number,display_id,title,type,status,owner,updated_at' },
      { collection:'plm_ecr', q:'*', query_by:'title', per_page:100, sort_by:'updated_at:desc',
        include_fields:'id,display_id,title,type,priority,status,requested_by,updated_at' },
      { collection:'plm_ncr', q:'*', query_by:'title', per_page:100, sort_by:'updated_at:desc',
        include_fields:'id,display_id,title,severity,status,assignee,updated_at' },
    ];
    const resp = await tsClient.multiSearch.perform({ searches });
    const items = [
      ...(resp.results[0]?.hits||[]).map(h => {
        const d=h.document;
        return { id:d.document_number||d.display_id||d.id, rawId:d.id, title:d.title, module:'documents', who:d.owner, what:d.type, why:d.status };
      }),
      ...(resp.results[1]?.hits||[]).map(h => {
        const d=h.document;
        return { id:d.display_id||d.id, rawId:d.id, title:d.title, module:'change', who:d.requested_by, what:d.type, why:d.status };
      }),
      ...(resp.results[2]?.hits||[]).map(h => {
        const d=h.document;
        return { id:d.display_id||d.id, rawId:d.id, title:d.title, module:'quality', who:d.assignee, what:'NCR', why:d.status };
      }),
    ];
    return res.json({ items, facets: {} });
  } catch (e) { fail(res, e.message); }
});

// ── Reindex (admin only) ─────────────────────────────────────
// Async fire-and-forget — returns immediately so the UI stays responsive
router.post('/reindex', async (req, res) => {
  try {
    if (req.user.role !== 'System Administrator') return fail(res, 'Admin only', 403);
    require('../services/indexSyncService').reindexAll()
      .catch(e => console.warn('[reindex]', e.message));
    return ok(res, { message: 'Reindex started in background. Check server logs for progress.' });
  } catch (e) { fail(res, e.message); }
});

// Full schema reset + reindex — use when Typesense schema has changed
router.post('/reindex-full', async (req, res) => {
  try {
    if (req.user.role !== 'System Administrator') return fail(res, 'Admin only', 403);
    const { dropAndRecreateMainCollections, createCollections } = require('../config/typesense');
    // Drop + recreate synchronously (schema must match), then reindex async
    await dropAndRecreateMainCollections();
    await createCollections();
    require('../services/indexSyncService').reindexAll()
      .then(() => console.log('[reindex-full] ✅ Complete'))
      .catch(e => console.warn('[reindex-full]', e.message));
    return ok(res, { message: 'Full reindex started — collections reset, data repopulating in background.' });
  } catch (e) { console.error('[reindex-full]', e.message); fail(res, e.message); }
});

// ── Status / health ───────────────────────────────────────────
router.get('/status', async (req, res) => {
  const up = await isAvailable();
  return ok(res, { typesense: up ? 'online' : 'offline' });
});

module.exports = router;
