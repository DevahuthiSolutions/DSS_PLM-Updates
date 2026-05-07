/**
 * ============================================================
 * FILE    : index.js
 * PATH    : src/config/modules/index.js
 * ============================================================
 *
 * PURPOSE
 *   Barrel export that re-exports every per-module config so
 *   components can import from a single location instead of
 *   referencing individual config file paths.
 *
 * USAGE
 *   // Import one or more module configs together:
 *   import { documentsConfig, capaConfig } from '../../config/modules';
 *
 *   // Or import a single config directly (also valid):
 *   import DOCS_CONFIG from '../../config/modules/documents.config';
 *
 * WHAT TO CHANGE HERE
 *   If you add a new module config file (e.g. inspections.config.js),
 *   add a matching export line below:
 *     export { default as inspectionsConfig } from './inspections.config';
 *   That is the ONLY change needed in this file.
 *
 * CONFIG FILES IN THIS FOLDER
 *   documents.config.js  → Document Management module
 *   parts.config.js      → Parts Catalog & BOM module
 *   issues.config.js     → Issue Tracker module
 *   quality.config.js    → Quality / NCR module
 *   capa.config.js       → CAPA Management module
 *   change.config.js     → Change Management module
 *   projects.config.js   → Projects module
 *   programs.config.js   → Programs (Portfolio) module
 * ============================================================
 */

export { default as documentsConfig } from './documents.config';
export { default as partsConfig }     from './parts.config';
export { default as issuesConfig }    from './issues.config';
export { default as qualityConfig }   from './quality.config';
export { default as capaConfig }      from './capa.config';
export { default as changeConfig }    from './change.config';
export { default as projectsConfig }  from './projects.config';
export { default as programsConfig }  from './programs.config';
