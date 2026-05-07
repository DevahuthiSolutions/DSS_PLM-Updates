// ============================================================
// FILE    : textExtractor.js
// PATH    : backend/src/utils/textExtractor.js
// USED BY : backend/src/routes/documents.js  (upload + check-in)
//
// PURPOSE
//   Extracts plain text from uploaded document files so the
//   content can be stored in PostgreSQL and indexed in Typesense
//   for full-text content-based search.
//
// SUPPORTED FORMATS (text is extracted)
//   .txt  .csv               — plain text, read directly
//   .html .htm               — HTML, strip tags
//   .pdf                     — PDF, uses pdf-parse
//   .docx .doc               — Word, uses mammoth
//   .xlsx .xls               — Excel, uses xlsx (all sheets joined)
//   .pptx .ppt               — PowerPoint, uses xlsx (slide text)
//
// SKIPPED FORMATS (returns null — no text to extract)
//   Images  : .png .jpg .jpeg .gif .webp .svg
//   CAD     : .dwg .dxf .step .stp .iges .igs .prt .asm
//   Archives: .zip .rar .7z
//   Binary  : application/octet-stream (unknown binary)
//
// USAGE
//   const { extractText } = require('./textExtractor');
//   const text = await extractText(buffer, mimeType, filename);
//   // text is a string or null (if format not supported)
//
// LIMITS
//   Extracted text is capped at 100,000 characters to stay within
//   Typesense field size limits and avoid DB bloat.
// ============================================================
'use strict';

const MAX_CHARS = 100_000;

// ── Formats we intentionally skip ────────────────────────────
const SKIP_MIME = new Set([
  'image/png', 'image/jpeg', 'image/jpg', 'image/gif',
  'image/webp', 'image/svg+xml',
  'application/zip', 'application/x-zip-compressed',
  'application/octet-stream',
]);

const SKIP_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg',
  '.dwg', '.dxf', '.step', '.stp', '.iges', '.igs', '.prt', '.asm',
  '.zip', '.rar', '.7z',
]);

// ── Helper: get lowercase file extension ─────────────────────
function ext(filename) {
  const i = filename.lastIndexOf('.');
  return i >= 0 ? filename.slice(i).toLowerCase() : '';
}

// ── Helper: clean up whitespace ───────────────────────────────
function clean(str) {
  return str.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, MAX_CHARS);
}

// ── Main export ───────────────────────────────────────────────
/**
 * Extract plain text from a file buffer.
 *
 * @param {Buffer} buffer       - Raw file bytes.
 * @param {string} mimeType     - MIME type from multer.
 * @param {string} filename     - Original filename (e.g. "spec.docx").
 * @returns {Promise<string|null>} Extracted text, or null if not supported.
 */
async function extractText(buffer, mimeType, filename = '') {
  const fileExt = ext(filename);

  // Skip images, CAD, archives
  if (SKIP_MIME.has(mimeType) || SKIP_EXT.has(fileExt)) return null;

  try {

    // ── Plain text: .txt .csv ─────────────────────────────────
    if (
      mimeType === 'text/plain' ||
      mimeType === 'text/csv'   ||
      fileExt === '.txt'        ||
      fileExt === '.csv'
    ) {
      return clean(buffer.toString('utf8'));
    }

    // ── HTML: .html .htm ─────────────────────────────────────
    if (
      mimeType === 'text/html' ||
      fileExt === '.html'      ||
      fileExt === '.htm'
    ) {
      const text = buffer.toString('utf8')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')  // remove scripts
        .replace(/<style[\s\S]*?<\/style>/gi,  ' ')   // remove styles
        .replace(/<[^>]+>/g, ' ');                     // strip remaining tags
      return clean(text);
    }

    // ── PDF: .pdf ─────────────────────────────────────────────
    if (mimeType === 'application/pdf' || fileExt === '.pdf') {
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(buffer);
      return clean(data.text);
    }

    // ── Word: .docx .doc ──────────────────────────────────────
    if (
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      mimeType === 'application/msword' ||
      fileExt === '.docx' ||
      fileExt === '.doc'
    ) {
      const mammoth = require('mammoth');
      const { value } = await mammoth.extractRawText({ buffer });
      return clean(value);
    }

    // ── Excel: .xlsx .xls ────────────────────────────────────
    if (
      mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      mimeType === 'application/vnd.ms-excel' ||
      fileExt === '.xlsx' ||
      fileExt === '.xls'
    ) {
      const XLSX = require('xlsx');
      const wb   = XLSX.read(buffer, { type: 'buffer' });
      const parts = wb.SheetNames.map(name => {
        const ws = wb.Sheets[name];
        // sheet_to_csv gives all cell values as text
        return XLSX.utils.sheet_to_csv(ws);
      });
      return clean(parts.join('\n'));
    }

    // ── PowerPoint: .pptx .ppt ───────────────────────────────
    if (
      mimeType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      mimeType === 'application/vnd.ms-powerpoint' ||
      fileExt === '.pptx' ||
      fileExt === '.ppt'
    ) {
      // xlsx package can parse pptx XML to extract text from slides
      const XLSX = require('xlsx');
      const wb   = XLSX.read(buffer, { type: 'buffer' });
      const parts = wb.SheetNames.map(name => {
        return XLSX.utils.sheet_to_csv(wb.Sheets[name]);
      });
      const text = parts.join('\n');
      return text.trim().length > 0 ? clean(text) : null;
    }

  } catch (err) {
    // Log but never crash the upload — content search is best-effort
    console.warn(`[TextExtractor] Could not extract text from "${filename}" (${mimeType}):`, err.message);
  }

  return null; // unsupported or extraction failed
}

module.exports = { extractText };
