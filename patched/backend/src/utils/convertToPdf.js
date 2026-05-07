// ============================================================
// FILE    : convertToPdf.js
// PATH    : backend/src/utils/convertToPdf.js
// USED BY : backend/src/routes/documents.js  (download with ?pdf=1)
//
// PURPOSE
//   Converts any uploaded file to a PDF buffer for checkout download.
//   Each format is handled natively — no LibreOffice or external
//   tools required.
//
// SUPPORTED CONVERSIONS
//   .pdf                   → pass through (no conversion needed)
//   .txt  .csv             → text → paginated PDF via pdf-lib
//   .html .htm             → strip tags, then text PDF
//   .png  .jpg  .webp .gif → image embedded in A4 PDF via pdf-lib + sharp
//   .docx .doc             → mammoth extracts HTML → styled PDF via pdf-lib
//   .xlsx .xls             → xlsx extracts sheets → tabular text PDF
//   .pptx .ppt             → xlsx extracts slide text → text PDF
//   everything else        → cover page PDF (shows file info)
// ============================================================
'use strict';

const { PDFDocument, rgb, StandardFonts } = require('pdf-lib');

// ── Unicode → WinAnsi sanitizer ───────────────────────────────
// pdf-lib standard fonts (Helvetica, Courier, Times) use WinAnsiEncoding
// (CP1252), which only covers U+0000–U+00FF. Any character outside that
// range causes "WinAnsi cannot encode 'X'" errors at render time.
// This function converts common Unicode characters to ASCII equivalents
// and removes anything that still falls outside the safe range.
function s(text) {
  if (!text) return '';
  return text
    // Curly / smart quotes → straight quotes
    .replace(/[‘’‚‛ʼ]/g, "'")
    .replace(/[“”„‟«»]/g, '"')
    // Dashes
    .replace(/[–−―﹘]/g, '-')     // en dash, minus, horizontal bar
    .replace(/[—⸺⸻]/g, '--')           // em dash, 2-em, 3-em
    // Ellipsis
    .replace(/…/g, '...')
    // Arrows → ASCII equivalents
    .replace(/→|➡|➔|⇒|⟹/g, '->')
    .replace(/←|⇐|⟸/g, '<-')
    .replace(/↑|⇑|⟰/g, '^')
    .replace(/↓|⇓|⟱/g, 'v')
    .replace(/↔|⇔/g, '<->')
    .replace(/↪|↦/g, '->')
    // Bullets / list markers
    .replace(/[•‣⁃◦▪▫●○∙]/g, '*')
    .replace(/[►▶◀◄]/g, '>')
    // Mathematical / special symbols
    .replace(/×/g, 'x')           // multiplication sign
    .replace(/÷/g, '/')           // division sign
    .replace(/±/g, '+/-')         // plus-minus
    .replace(/°/g, ' deg')        // degree
    .replace(/≈/g, '~')           // approximately equal
    .replace(/≠/g, '!=')          // not equal
    .replace(/≤/g, '<=')          // less-than-or-equal
    .replace(/≥/g, '>=')          // greater-than-or-equal
    .replace(/∞/g, 'inf')         // infinity
    .replace(/π/g, 'pi')          // pi
    .replace(/μ|µ/g, 'u')    // micro/mu
    .replace(/∑/g, 'SUM')         // summation
    .replace(/√/g, 'sqrt')        // square root
    .replace(/²/g, '^2')          // superscript 2
    .replace(/³/g, '^3')          // superscript 3
    .replace(/[¼½¾]/g, match =>
      ({ '¼':'1/4', '½':'1/2', '¾':'3/4' })[match])
    // Intellectual property symbols
    .replace(/©/g, '(c)')         // copyright
    .replace(/®/g, '(R)')         // registered
    .replace(/™/g, '(TM)')        // trademark
    // Whitespace variants
    .replace(/[   　]/g, ' ')   // non-breaking + other spaces
    .replace(/­/g, '')             // soft hyphen (invisible)
    // Checkmarks / crosses
    .replace(/[✓✔✅]/g, '[OK]')
    .replace(/[✕✖❌✗]/g, '[x]')
    // Greek letters (common in technical docs)
    .replace(/α/g, 'alpha').replace(/β/g, 'beta').replace(/γ/g, 'gamma')
    .replace(/δ/g, 'delta').replace(/ε/g, 'epsilon').replace(/λ/g, 'lambda')
    .replace(/σ/g, 'sigma').replace(/τ/g, 'tau').replace(/ω/g, 'omega')
    .replace(/Δ/g, 'Delta').replace(/Σ/g, 'Sigma').replace(/Ω/g, 'Omega')
    // Box-drawing / table chars (common in text exports)
    .replace(/[─-╿]/g, '-')
    .replace(/[▀-▟]/g, '#')
    // Emoji and everything else outside CP1252 (U+0100 and above that
    // wasn't already replaced) → stripped to avoid encoding errors
    .replace(/[^\x20-\x7E\x80-\xFF]/g, '')
    // Remove ASCII control characters (except tab)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

// ── Main entry point ──────────────────────────────────────────
async function convertToPdf(buffer, mimeType = '', filename = 'document') {
  const mime = mimeType.toLowerCase();
  const name = filename.toLowerCase();

  // Already a PDF — pass through unchanged
  if (mime === 'application/pdf' || name.endsWith('.pdf')) {
    return buffer;
  }

  // Images → embed in A4 page
  if (mime.startsWith('image/')) {
    return imageBufferToPdf(buffer, mime, filename);
  }

  // Plain text / CSV
  if (mime === 'text/plain' || mime === 'text/csv' || name.endsWith('.txt') || name.endsWith('.csv')) {
    return textBufferToPdf(buffer.toString('utf8'), filename);
  }

  // HTML
  if (mime === 'text/html' || name.endsWith('.html') || name.endsWith('.htm')) {
    const text = buffer.toString('utf8')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?(p|div|h[1-6]|li|tr)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
    return textBufferToPdf(text, filename);
  }

  // DOCX / DOC — full structured conversion via mammoth
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'application/msword' ||
    name.endsWith('.docx') || name.endsWith('.doc')
  ) {
    return docxToPdf(buffer, filename);
  }

  // XLSX / XLS — sheet data via xlsx
  if (
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mime === 'application/vnd.ms-excel' ||
    name.endsWith('.xlsx') || name.endsWith('.xls')
  ) {
    return xlsxToPdf(buffer, filename);
  }

  // PPTX / PPT — slide text via xlsx
  if (
    mime === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    mime === 'application/vnd.ms-powerpoint' ||
    name.endsWith('.pptx') || name.endsWith('.ppt')
  ) {
    return pptxToPdf(buffer, filename);
  }

  // Unsupported format — cover page
  return coverPagePdf(filename, mimeType, buffer.length);
}

// ── DOCX → PDF ────────────────────────────────────────────────
// Uses mammoth to convert DOCX to HTML, parses block structure,
// renders each block with appropriate font size and style via pdf-lib.
async function docxToPdf(buffer, filename) {
  try {
    const mammoth = require('mammoth');
    const { value: html } = await mammoth.convertToHtml({ buffer });
    const blocks = parseHtmlBlocks(html);
    if (blocks.length > 0) {
      return renderBlocksToPdf(blocks, filename);
    }
    // No structured content → fall back to raw text
    const { value: rawText } = await mammoth.extractRawText({ buffer });
    if (rawText && rawText.trim()) return textBufferToPdf(rawText, filename);
  } catch (err) {
    console.warn('[convertToPdf] DOCX error:', err.message);
  }
  return coverPagePdf(filename, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer.length);
}

// ── XLSX → PDF ───────────────────────────────────────────────
async function xlsxToPdf(buffer, filename) {
  try {
    const XLSX  = require('xlsx');
    const wb    = XLSX.read(buffer, { type: 'buffer' });
    const parts = wb.SheetNames.map(name => {
      const csv = XLSX.utils.sheet_to_csv(wb.Sheets[name], { blankrows: false });
      return `── Sheet: ${name} ──\n${csv}`;
    });
    return textBufferToPdf(parts.join('\n\n'), filename);
  } catch (err) {
    console.warn('[convertToPdf] XLSX error:', err.message);
    return coverPagePdf(filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer.length);
  }
}

// ── PPTX → PDF ───────────────────────────────────────────────
async function pptxToPdf(buffer, filename) {
  try {
    const XLSX  = require('xlsx');
    const wb    = XLSX.read(buffer, { type: 'buffer' });
    const parts = wb.SheetNames.map((name, i) => {
      const text = XLSX.utils.sheet_to_txt(wb.Sheets[name]);
      return `── Slide ${i + 1}: ${name} ──\n${text}`;
    });
    const combined = parts.join('\n\n').trim();
    if (combined.length > 10) return textBufferToPdf(combined, filename);
  } catch (err) {
    console.warn('[convertToPdf] PPTX error:', err.message);
  }
  return coverPagePdf(filename, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', buffer.length);
}

// ── HTML block parser ─────────────────────────────────────────
// Extracts block-level elements from mammoth HTML output.
function parseHtmlBlocks(html) {
  const blocks = [];
  // Match block-level tags including their content
  const re = /<(h[1-6]|p|li|td|th|dt|dd|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag   = m[1].toLowerCase();
    const inner = m[2]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '$1')
      .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '$1')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ').replace(/&#[0-9]+;/g, '').replace(/&[a-z]+;/g, '')
      .trim();
    if (inner) blocks.push({ tag, text: inner });
  }
  return blocks;
}

// ── Render blocks to PDF via pdf-lib ─────────────────────────
async function renderBlocksToPdf(blocks, filename) {
  const pdfDoc = await PDFDocument.create();

  const regular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold    = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const mono    = await pdfDoc.embedFont(StandardFonts.Courier);

  const primary = rgb(0, 0.34, 0.52);
  const dark    = rgb(0.12, 0.12, 0.12);
  const mid     = rgb(0.35, 0.35, 0.35);

  // Style per HTML tag
  const STYLES = {
    h1: { font: bold,    size: 18, color: primary, lineH: 14, before: 18 },
    h2: { font: bold,    size: 15, color: primary, lineH: 12, before: 12 },
    h3: { font: bold,    size: 13, color: primary, lineH: 10, before: 10 },
    h4: { font: bold,    size: 11, color: dark,    lineH: 9,  before: 8  },
    h5: { font: bold,    size: 10, color: dark,    lineH: 8,  before: 6  },
    h6: { font: bold,    size: 10, color: mid,     lineH: 8,  before: 6  },
    p:  { font: regular, size: 10, color: dark,    lineH: 7,  before: 6  },
    li: { font: regular, size: 10, color: dark,    lineH: 7,  before: 3,  indent: 16, prefix: '*  ' },
    td: { font: mono,    size: 8,  color: dark,    lineH: 5,  before: 2  },
    th: { font: bold,    size: 8,  color: dark,    lineH: 5,  before: 2  },
    dt: { font: bold,    size: 10, color: dark,    lineH: 7,  before: 6  },
    dd: { font: regular, size: 10, color: mid,     lineH: 7,  before: 2,  indent: 20 },
    blockquote: { font: regular, size: 10, color: mid, lineH: 7, before: 6, indent: 24 },
  };

  const A4_W = 595, A4_H = 842;
  const marginX = 50, marginTop = 56, marginBot = 45;

  let page, y, pageCount = 0;

  function newPage() {
    page = pdfDoc.addPage([A4_W, A4_H]);
    pageCount++;
    // Header bar on every page
    page.drawRectangle({ x: 0, y: A4_H - 38, width: A4_W, height: 38, color: primary });
    page.drawText(s(filename).slice(0, 70), {
      x: marginX, y: A4_H - 24, size: 10, font: bold, color: rgb(1, 1, 1),
    });
    y = A4_H - marginTop;
  }

  function wrapLine(text, font, fontSize, maxW) {
    const safe = s(text);
    if (!safe || !safe.trim()) return [''];
    const words  = safe.split(/\s+/);
    const lines  = [];
    let   cur    = '';
    for (const word of words) {
      const candidate = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) > maxW && cur) {
        lines.push(cur);
        cur = word;
      } else {
        cur = candidate;
      }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [''];
  }

  newPage();

  for (const block of blocks) {
    const st     = STYLES[block.tag] || STYLES.p;
    const indent = st.indent || 0;
    const maxW   = A4_W - marginX * 2 - indent;
    const prefix = st.prefix || '';

    // Space before block
    y -= st.before;

    // Wrap all source lines (sanitize Unicode before wrapping)
    const srcLines = (prefix + block.text).split('\n');
    const allWrapped = [];
    for (const srcLine of srcLines) {
      allWrapped.push(...wrapLine(srcLine, st.font, st.size, maxW));
    }

    for (const line of allWrapped) {
      if (y - st.size < marginBot) newPage();
      page.drawText(line || ' ', {   // wrapLine already calls s() internally
        x:     marginX + indent,
        y:     y - st.size,
        size:  st.size,
        font:  st.font,
        color: st.color,
      });
      y -= st.size + st.lineH;
    }
  }

  // Page number footer on every page
  for (let i = 0; i < pdfDoc.getPageCount(); i++) {
    pdfDoc.getPage(i).drawText(`Page ${i + 1} of ${pdfDoc.getPageCount()}`, {
      x: A4_W / 2 - 28, y: 18, size: 8,
      font: regular, color: rgb(0.6, 0.6, 0.6),
    });
  }

  return Buffer.from(await pdfDoc.save());
}

// ── Plain text → paginated PDF ────────────────────────────────
async function textBufferToPdf(text, filename) {
  const pdfDoc  = await PDFDocument.create();
  const regular = await pdfDoc.embedFont(StandardFonts.Courier);
  const boldH   = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const A4_W = 595, A4_H = 842;
  const marginX = 40, marginTop = 50, marginBot = 40;
  const fontSize = 9, lineH = fontSize * 1.55;
  const maxCols  = Math.floor((A4_W - marginX * 2) / (fontSize * 0.6));
  const maxLines = Math.floor((A4_H - marginTop - marginBot) / lineH);

  // Sanitize Unicode then word-wrap source lines
  const rawLines = s(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const wrapped  = [];
  for (const line of rawLines) {
    if (line.length <= maxCols) {
      wrapped.push(line);
    } else {
      for (let i = 0; i < line.length; i += maxCols) wrapped.push(line.slice(i, i + maxCols));
    }
  }

  const totalPages = Math.max(1, Math.ceil(wrapped.length / maxLines));

  for (let p = 0; p < totalPages; p++) {
    const page  = pdfDoc.addPage([A4_W, A4_H]);
    const slice = wrapped.slice(p * maxLines, (p + 1) * maxLines);

    // Header
    page.drawRectangle({ x: 0, y: A4_H - 36, width: A4_W, height: 36, color: rgb(0, 0.34, 0.52) });
    page.drawText(s(filename).slice(0, 70), { x: marginX, y: A4_H - 23, size: 10, font: boldH, color: rgb(1,1,1) });

    slice.forEach((line, i) => {
      page.drawText(s(line) || ' ', {
        x: marginX, y: A4_H - marginTop - i * lineH,
        size: fontSize, font: regular, color: rgb(0.1, 0.1, 0.1),
      });
    });

    // Footer
    page.drawText(`Page ${p + 1} of ${totalPages}`, {
      x: A4_W / 2 - 28, y: 18, size: 8, font: regular, color: rgb(0.6, 0.6, 0.6),
    });
  }

  return Buffer.from(await pdfDoc.save());
}

// ── Image → PDF ───────────────────────────────────────────────
async function imageBufferToPdf(buffer, mime, filename) {
  const pdfDoc = await PDFDocument.create();
  const font   = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const A4_W = 595, A4_H = 842, margin = 40;

  let imgBuf = buffer;
  // Convert webp/gif to JPEG first
  if (mime.includes('webp') || mime.includes('gif')) {
    try {
      const sharp = require('sharp');
      imgBuf = await sharp(buffer).jpeg({ quality: 90 }).toBuffer();
      mime = 'image/jpeg';
    } catch { /* sharp unavailable — try embedding as-is */ }
  }

  let image;
  try {
    image = mime.includes('png') ? await pdfDoc.embedPng(imgBuf) : await pdfDoc.embedJpg(imgBuf);
  } catch {
    return coverPagePdf(filename, mime, buffer.length);
  }

  const maxW = A4_W - margin * 2;
  const maxH = A4_H - margin * 2 - 30;
  const scale = Math.min(maxW / image.width, maxH / image.height, 1);
  const drawW = image.width * scale;
  const drawH = image.height * scale;

  const page = pdfDoc.addPage([A4_W, A4_H]);
  page.drawImage(image, {
    x: (A4_W - drawW) / 2, y: (A4_H - drawH) / 2 + 10,
    width: drawW, height: drawH,
  });
  page.drawText(`DSS PLM - ${s(filename)}`, {
    x: margin, y: 18, size: 8, font, color: rgb(0.6, 0.6, 0.6),
  });

  return Buffer.from(await pdfDoc.save());
}

// ── Cover page for truly unsupported formats ──────────────────
async function coverPagePdf(filename, mimeType, fileSize) {
  const pdfDoc = await PDFDocument.create();
  const page   = pdfDoc.addPage([595, 842]);
  const font   = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold   = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const primary = rgb(0, 0.34, 0.52);
  const gray    = rgb(0.45, 0.45, 0.45);

  page.drawRectangle({ x: 0, y: 792, width: 595, height: 50, color: primary });
  page.drawText('DSS PLM - Document Checkout', { x: 30, y: 808, size: 14, font: bold, color: rgb(1,1,1) });

  const ext = (filename.split('.').pop() || '').toUpperCase();
  page.drawRectangle({ x: 197, y: 540, width: 200, height: 180, color: rgb(0.95, 0.97, 1), borderColor: rgb(0.8,0.8,0.8), borderWidth: 1 });
  page.drawText(ext || 'FILE', { x: 595/2 - ext.length*5, y: 612, size: 22, font: bold, color: primary });

  const rows = [
    ['File Name',  s(filename)],
    ['File Type',  s(mimeType || 'Unknown')],
    ['File Size',  `${(fileSize / 1024).toFixed(1)} KB`],
    ['Note',       'Original file has been downloaded.'],
    ['',           'PDF preview not available for this format.'],
  ];
  let y = 500;
  for (const [label, value] of rows) {
    if (label) page.drawText(label + ':', { x: 80, y, size: 10, font: bold, color: gray });
    page.drawText(value, { x: 200, y, size: 10, font, color: rgb(0.2,0.2,0.2) });
    y -= 22;
  }

  page.drawLine({ start:{x:30,y:50}, end:{x:565,y:50}, thickness:0.5, color:rgb(0.85,0.85,0.85) });
  page.drawText(`DSS PLM Enterprise -- Checked out ${new Date().toLocaleString()}`, {
    x: 30, y: 30, size: 8, font, color: gray,
  });

  return Buffer.from(await pdfDoc.save());
}

module.exports = { convertToPdf };
