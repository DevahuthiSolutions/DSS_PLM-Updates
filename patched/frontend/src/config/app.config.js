/**
 * FILE: app.config.js
 * PATH: src/config/app.config.js
 *
 * PURPOSE:
 *   Central place for application-wide constants.
 *   Change branding, pagination size, locale, etc. here — no component edits needed.
 *
 * USAGE:
 *   import APP_CONFIG from '../config/app.config';
 *   APP_CONFIG.name          → 'DSS PLM'
 *   APP_CONFIG.defaultPageSize → 15
 */

const APP_CONFIG = {
  name:        'DSS PLM',
  fullName:    'DSS Product Lifecycle Management',
  version:     '3.1.0',
  edition:     'Enterprise Edition',
  tagline:     'PRODUCT LIFECYCLE MANAGEMENT',

  // ── Table pagination ───────────────────────────────────────
  defaultPageSize: 15,

  // ── Date / currency ────────────────────────────────────────
  dateLocale:    'en-US',
  dateFormat:    { year: 'numeric', month: 'short', day: 'numeric' },
  currency:      'USD',
  currencyLocale:'en-US',
};

export default APP_CONFIG;
