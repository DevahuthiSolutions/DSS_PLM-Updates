/**
 * FILE: constants.js
 * PATH: backend/src/config/constants.js
 *
 * PURPOSE:
 *   Single source of truth for all hard-coded values used by the backend.
 *   Change a value here and it takes effect everywhere — no searching through route files.
 *
 * EXPORTS:
 *   DOC_PREFIX_MAP        — document type → prefix (SOP, WI, SPEC, DWG …)
 *   LIFECYCLE_TRANSITIONS — valid state-machine transitions for every lifecycle state
 *   LIFECYCLE_LABELS      — human-readable labels for lifecycle states
 *   JWT_EXPIRY            — JWT token lifetime (default '8h')
 *   BCRYPT_ROUNDS         — bcrypt hashing cost factor (default 12)
 *   RATE_LIMIT_WINDOW_MS  — rate-limiting window in milliseconds (default 15 min)
 *   RATE_LIMIT_MAX        — max requests per window in production (default 200)
 *   AUTH_RATE_LIMIT_MAX   — max login attempts per window in production (default 20)
 *   PLATFORM_POOL_SIZE    — max DB connections for the platform pool
 *   TENANT_POOL_SIZE      — max DB connections per tenant pool
 *
 * USAGE:
 *   const { BCRYPT_ROUNDS, LIFECYCLE_TRANSITIONS } = require('../config/constants');
 */
'use strict';

module.exports = {
  // ── Document number prefixes ────────────────────────────────
  // Add entries here when you add new document types — prefix is used to
  // generate the document_number (e.g. SOP-202604-0001).
  DOC_PREFIX_MAP: {
    SOP:               'SOP',
    WI:                'WI',
    'Work Instruction':'WI',
    Specification:     'SPEC',
    Drawing:           'DWG',
    Report:            'RPT',
    'Test Plan':       'RPT',
    Manual:            'MAN',
    Procedure:         'SOP',
    Design:            'DES',
    Template:          'TPL',
    Form:              'FRM',
    Policy:            'POL',
    Standard:          'STD',
    CAPA:              'CAPA',
    ECO:               'ECO',
    Other:             'DOC',
  },

  // ── Lifecycle state machine ─────────────────────────────────
  LIFECYCLE_TRANSITIONS: {
    draft:            ['in_review', 'cancelled'],
    in_review:        ['pending_approval', 'draft'],
    pending_approval: ['approved', 'draft'],
    approved:         ['released', 'draft'],
    released:         ['under_change', 'obsolete'],
    under_change:     ['draft', 'released'],
    obsolete:         [],
    cancelled:        [],
  },

  // ── Lifecycle display labels ────────────────────────────────
  LIFECYCLE_LABELS: {
    draft:            'Draft',
    in_review:        'In Review',
    pending_approval: 'Pending Approval',
    approved:         'Approved',
    released:         'Released',
    under_change:     'Under Change',
    obsolete:         'Obsolete',
    cancelled:        'Cancelled',
  },

  // ── JWT ─────────────────────────────────────────────────────
  JWT_EXPIRY: '8h',

  // ── Pagination ──────────────────────────────────────────────
  DEFAULT_PAGE_SIZE: 20,

  // ── Bcrypt ──────────────────────────────────────────────────
  BCRYPT_ROUNDS: 12,

  // ── Rate limiting ───────────────────────────────────────────
  RATE_LIMIT_WINDOW_MS:   15 * 60 * 1000,  // 15 minutes
  RATE_LIMIT_MAX:         200,
  AUTH_RATE_LIMIT_MAX:    20,

  // ── DB pool sizes ───────────────────────────────────────────
  // Keeping these small prevents "too many clients" on PostgreSQL.
  // Formula: (tenants × TENANT_POOL_SIZE) + PLATFORM_POOL_SIZE < max_connections (100).
  // With 10 tenants × 3 = 30 + 3 platform = 33 — well within default 100.
  PLATFORM_POOL_SIZE: 3,
  TENANT_POOL_SIZE:   3,
};
