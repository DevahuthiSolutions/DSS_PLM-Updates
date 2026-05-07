// ============================================================
// DSS PLM — Server  (Multi-Tenant SaaS)
// ============================================================
require('dotenv').config();
const express       = require('express');
const http          = require('http');
const { Server }    = require('socket.io');
const cors          = require('cors');
const helmet        = require('helmet');
const rateLimit     = require('express-rate-limit');
const path          = require('path');

const { connectDB }            = require('./utils/db');
const {
  RATE_LIMIT_WINDOW_MS,
  RATE_LIMIT_MAX,
  AUTH_RATE_LIMIT_MAX,
} = require('./config/constants');

const authRoutes           = require('./routes/auth');
const tenantsRoutes        = require('./routes/tenants');
const documentsRoutes      = require('./routes/documents');
const partsRoutes          = require('./routes/parts');
const ecrsRoutes           = require('./routes/ecrs');
const issuesRoutes         = require('./routes/issues');
const ncrsRoutes           = require('./routes/ncrs');
const capaRoutes           = require('./routes/capas');
const projectsRoutes       = require('./routes/projects');
const templatesRoutes      = require('./routes/templates');
const changeRequestsRouter = require('./routes/changeRequests');
const changeActionsRouter  = require('./routes/changeActions');
const cmIssuesRouter       = require('./routes/cmIssues');
const attachmentsRouter    = require('./routes/attachments');
const searchRouter         = require('./routes/search');
const {
  usersRouter, teamsRouter, rolesRouter, workflowsRouter, workflowInstancesRouter,
  auditRouter, notificationsRouter, activityRouter, dashboardRouter,
} = require('./routes/misc');

const app    = express();
const server = http.createServer(app);

// ── CORS ──────────────────────────────────────────────────────
const allowedOrigins = process.env.CORS_ORIGINS
  ? process.env.CORS_ORIGINS.split(',').map(o => o.trim())
  : ['http://localhost:5173', 'http://localhost:3000', 'http://localhost:4173'];

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    callback(new Error('Not allowed by CORS'));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
};

const io = new Server(server, {
  cors: { origin: allowedOrigins, methods: ['GET', 'POST'] },
});

// ── Security middleware ───────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false,   // SPA manages its own CSP
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// ── Rate limiting ─────────────────────────────────────────────
// In development mode: very high limits so normal usage is never blocked.
// In production: tighter limits to protect against abuse.
const isDev = process.env.NODE_ENV !== 'production';

const globalLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max:      isDev ? 10000 : RATE_LIMIT_MAX,   // dev: virtually unlimited
  standardHeaders: true,
  legacyHeaders:   false,
  skip: (req) => isDev,                        // skip entirely in dev
  message: { error: 'Too many requests, please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: RATE_LIMIT_WINDOW_MS,
  max:      isDev ? 500 : AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders:   false,
  skip: (req) => isDev,
  message: { error: 'Too many login attempts, please wait 15 minutes.' },
});

app.use('/api', globalLimiter);
app.use('/api/auth/login', authLimiter);

// ── Body parsing ──────────────────────────────────────────────
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ── Attach Socket.IO to every request ────────────────────────
app.use((req, _res, next) => { req.io = io; next(); });

// ── API routes ────────────────────────────────────────────────
app.use('/api/auth',               authRoutes);
app.use('/api/tenants',            tenantsRoutes);
app.use('/api/documents',          documentsRoutes);
app.use('/api/parts',              partsRoutes);
app.use('/api/ecrs',               ecrsRoutes);
app.use('/api/issues',             issuesRoutes);
app.use('/api/ncrs',               ncrsRoutes);
app.use('/api/capas',              capaRoutes);
app.use('/api/projects',           projectsRoutes);
app.use('/api/templates',          templatesRoutes);
app.use('/api/users',              usersRouter);
app.use('/api/teams',              teamsRouter);
app.use('/api/roles',              rolesRouter);
app.use('/api/workflows',          workflowsRouter);
app.use('/api/workflow-instances', workflowInstancesRouter);
app.use('/api/audit',              auditRouter);
app.use('/api/notifications',      notificationsRouter);
app.use('/api/activity',           activityRouter);
app.use('/api/dashboard',          dashboardRouter);
app.use('/api/search',             searchRouter);
app.use('/api/change-requests',    changeRequestsRouter);
app.use('/api/change-actions',     changeActionsRouter);
app.use('/api/cm-issues',          cmIssuesRouter);
app.use('/api/attachments',        attachmentsRouter);

app.get('/api/health', (_req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

// ── Serve frontend in production ──────────────────────────────
if (process.env.NODE_ENV === 'production') {
  const distPath = path.join(__dirname, '../../frontend/dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => res.sendFile(path.join(distPath, 'index.html')));
}

// ── Socket.IO ─────────────────────────────────────────────────
io.on('connection', (socket) => {
  socket.on('join:module', m => socket.join(m));
  socket.on('ecr:move',    d => io.emit('ecr:moved', d));
  socket.on('disconnect',  () => {});
});

// ── Periodic background jobs ──────────────────────────────────
setInterval(() => changeActionsRouter.markOverdueCAs(),    15 * 60 * 1000);
setInterval(() => cmIssuesRouter.updateIssueSLAStatuses(), 15 * 60 * 1000);

// ── Startup ───────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;

async function initTypesenseWithRetry(maxRetries = 5, delayMs = 4000) {
  const { createCollections, dropAndRecreateMainCollections, client, isAvailable } = require('./config/typesense');
  const sync = require('./services/indexSyncService');

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await dropAndRecreateMainCollections();
      await createCollections();
      sync.reindexAll()
        .then(() => console.log('✅  Typesense index populated'))
        .catch(e => console.warn('⚠️   Background reindex error:', e.message));
      console.log('✅  Typesense collections ready');
      return;
    } catch (e) {
      if (attempt < maxRetries) {
        console.warn(`⚠️   Typesense not ready (attempt ${attempt}/${maxRetries}), retrying in ${delayMs/1000}s…`);
        await new Promise(r => setTimeout(r, delayMs));
      } else {
        console.warn('⚠️   Typesense unavailable at startup — search will activate when Typesense starts:', e.message);
        // Schedule a deferred retry once Typesense may be available
        setTimeout(async () => {
          try {
            if (await isAvailable()) {
              await dropAndRecreateMainCollections();
              await createCollections();
              sync.reindexAll()
                .then(() => console.log('✅  Deferred Typesense reindex complete'))
                .catch(() => {});
            }
          } catch {}
        }, 60000); // retry after 60 seconds
      }
    }
  }
}

// Check if a Typesense collection is empty and trigger reindex if needed
async function ensureIndexNotEmpty() {
  try {
    const { client, isAvailable } = require('./config/typesense');
    const sync = require('./services/indexSyncService');
    if (!(await isAvailable())) return;
    // Check plm_documents as a proxy for whether reindex has run
    const col = await client.collections('plm_documents').retrieve();
    const count = col.num_documents || 0;
    if (count === 0) {
      console.log('⚠️  Typesense index is empty — triggering reindex…');
      sync.reindexAll()
        .then(() => console.log('✅  Auto-reindex complete'))
        .catch(e => console.warn('⚠️  Auto-reindex error:', e.message));
    }
  } catch {}
}

(async () => {
  await connectDB();
  await initTypesenseWithRetry();

  // 30 seconds after startup, verify the index has data (handles Typesense slow-start edge case)
  setTimeout(ensureIndexNotEmpty, 30000);

  // Background re-sync every 30 minutes so search stays accurate even after crashes or missed hooks
  const REINDEX_INTERVAL_MS = parseInt(process.env.REINDEX_INTERVAL_MIN || '30') * 60 * 1000;
  setInterval(() => {
    const sync = require('./services/indexSyncService');
    sync.reindexAll().catch(e => console.warn('⚠️  Periodic reindex error:', e.message));
  }, REINDEX_INTERVAL_MS);

  server.listen(PORT, () => {
    console.log(`\n🚀  DSS PLM Server  →  http://localhost:${PORT}`);
    console.log(`🔑  Demo login — Company: ACME | Email: admin@acme.com | Password: admin123\n`);
    console.log(`🔄  Search re-sync interval: ${REINDEX_INTERVAL_MS / 60000} minutes\n`);
  });
})();
