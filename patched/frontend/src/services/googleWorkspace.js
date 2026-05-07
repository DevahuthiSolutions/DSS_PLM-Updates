// ============================================================
// FILE    : googleWorkspace.js
// PATH    : src/services/googleWorkspace.js
//
// PURPOSE
//   Uploads a file to Google Drive and opens it in Google
//   Docs / Sheets / Slides in a new browser tab.
//
// WHY USER-TRIGGERED (not automatic)
//   Browsers block window.open() calls that are not the direct
//   result of a user gesture (click). Calling window.open()
//   automatically after an async operation (like a fetch) is
//   treated as a popup and blocked. This service must therefore
//   be called from an onClick handler, not from an effect or
//   a timer.
//
// HOW IT WORKS
//   1. Loads Google Identity Services (GIS) once.
//   2. Requests an OAuth2 access token with drive.file scope
//      (the app can only see files IT uploads — minimal permission).
//   3. Uploads the original file (DOCX / XLSX / PPTX) to Drive.
//      Google Drive automatically converts it to the matching
//      Google Workspace format.
//   4. Opens the Google Docs / Sheets / Slides /edit URL.
//
// CONFIGURATION  (frontend/.env.local)
//   VITE_GOOGLE_CLIENT_ID=xxxx.apps.googleusercontent.com
//
//   How to get it:
//     1. console.cloud.google.com → new project
//     2. APIs & Services → Enable "Google Drive API"
//     3. Credentials → Create → OAuth 2.0 Web Client ID
//     4. Add http://localhost:5173 to Authorized JS origins
//
//   Without this env var, the service throws so the caller can
//   show a helpful error instead of silently doing nothing.
// ============================================================

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

const SCOPE = 'https://www.googleapis.com/auth/drive.file';

// Original MIME → Google Workspace App MIME (triggers auto-conversion on upload)
const MIME_TO_GOOGLE = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'application/vnd.google-apps.document',
  'application/msword':                                                        'application/vnd.google-apps.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':        'application/vnd.google-apps.spreadsheet',
  'application/vnd.ms-excel':                                                  'application/vnd.google-apps.spreadsheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':'application/vnd.google-apps.presentation',
  'application/vnd.ms-powerpoint':                                             'application/vnd.google-apps.presentation',
};

// Google Workspace edit URL prefix per app type
const EDITOR_URL = {
  'application/vnd.google-apps.document':     'https://docs.google.com/document/d',
  'application/vnd.google-apps.spreadsheet':  'https://docs.google.com/spreadsheets/d',
  'application/vnd.google-apps.presentation': 'https://docs.google.com/presentation/d',
};

// ── Load Google Identity Services once ───────────────────────
let _gisReady = false;
function loadGIS() {
  if (_gisReady || window.google?.accounts?.oauth2) { _gisReady = true; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src    = 'https://accounts.google.com/gsi/client';
    s.async  = true;
    s.onload = () => { _gisReady = true; resolve(); };
    s.onerror = () => reject(new Error('Could not load Google sign-in script. Check your internet connection.'));
    document.head.appendChild(s);
  });
}

// ── Get short-lived Drive access token ───────────────────────
// Must be called from a synchronous user-gesture context so the
// OAuth popup is not blocked by the browser.
function getAccessToken() {
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope:     SCOPE,
      callback:  (resp) => {
        if (resp.error) reject(new Error(resp.error_description || resp.error));
        else resolve(resp.access_token);
      },
      error_callback: (err) => reject(new Error(err.message || 'Google sign-in failed')),
    });
    client.requestAccessToken({ prompt: '' }); // '' = reuse if already consented
  });
}

// ── Upload file to Google Drive with auto-conversion ─────────
async function uploadToDrive(blob, filename, originalMimeType, accessToken) {
  const googleMime = MIME_TO_GOOGLE[originalMimeType];
  const metadata   = {
    name:     filename,
    // Setting mimeType to a Google App type makes Drive auto-convert
    ...(googleMime ? { mimeType: googleMime } : {}),
  };

  const body = new FormData();
  body.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  body.append('file',     blob, filename);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,mimeType',
    { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` }, body }
  );

  if (!res.ok) {
    const text = await res.text().catch(() => res.status.toString());
    throw new Error(`Upload to Google Drive failed (${res.status}): ${text}`);
  }
  return res.json(); // { id, mimeType }
}

// ── Main public function ──────────────────────────────────────
/**
 * Upload a file blob to Google Drive and open it in the
 * matching Google Workspace editor (Docs / Sheets / Slides).
 *
 * MUST be called from a direct user-click handler (onClick).
 * Calling it from setTimeout, useEffect, or after async
 * operations will result in a blocked popup.
 *
 * @param {Blob}   blob      - The original file (not PDF).
 * @param {string} filename  - e.g. "Design-Spec.docx"
 * @param {string} mimeType  - Original MIME type.
 * @throws {Error} if CLIENT_ID is not configured or Google sign-in fails.
 */
export async function openInGoogleWorkspace(blob, filename, mimeType) {
  if (!CLIENT_ID) {
    throw new Error(
      'VITE_GOOGLE_CLIENT_ID is not set. Add it to frontend/.env.local to enable Google Workspace. ' +
      'See frontend/.env.example for instructions.'
    );
  }

  await loadGIS();
  const token             = await getAccessToken();
  const { id, mimeType: resultMime } = await uploadToDrive(blob, filename, mimeType, token);

  const editorBase = EDITOR_URL[resultMime];
  const url        = editorBase
    ? `${editorBase}/${id}/edit`
    : `https://drive.google.com/file/d/${id}/view`;

  // window.open here is safe because this function is called from an onClick handler
  const tab = window.open(url, '_blank');
  if (!tab) throw new Error('Popup was blocked — allow popups for this site and try again.');
}

// ── Helpers exported for the UI ──────────────────────────────
export const hasGoogleClientId = () => !!CLIENT_ID;

export function googleAppLabel(mimeType) {
  const g = MIME_TO_GOOGLE[mimeType];
  if (!g) return 'Google Drive';
  if (g.includes('document'))     return 'Google Docs';
  if (g.includes('spreadsheet'))  return 'Google Sheets';
  if (g.includes('presentation')) return 'Google Slides';
  return 'Google Drive';
}

export function isWorkspaceSupported(mimeType) {
  return !!MIME_TO_GOOGLE[mimeType];
}
