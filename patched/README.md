# DSS-PLM — Product Lifecycle Management System

An enterprise-grade PLM application built with:

- **Frontend:** React + Vite (`http://localhost:5173`)
- **Backend:** Node.js + Express + Socket.io (`http://localhost:3001`)
- **Database:** PostgreSQL 15
- **Search:** Typesense 26.0 (`http://localhost:8108`)

---

## Branch Strategy

| Branch  | Purpose                              |
|---------|--------------------------------------|
| `main`  | Production — Protected, no direct push |
| `team1` | Frontend Development                 |
| `team2` | Backend Development                  |

---

## Prerequisites

Install these before setup:

| Tool | Version | Download |
|------|---------|----------|
| Node.js | v18+ | https://nodejs.org |
| PostgreSQL | v15 | https://www.postgresql.org/download |
| pgAdmin 4 | Latest | https://www.pgadmin.org |
| Docker Desktop | Latest | https://www.docker.com/products/docker-desktop |
| Git | Latest | https://git-scm.com |
| VS Code | Latest | https://code.visualstudio.com |

---

## Initial Setup (Step-by-Step)

### Step 1 — Clone the Repository

```bash
git clone https://github.com/DevahuthiSolutions/DSS-PLM.git
cd DSS-PLM
```

### Step 2 — Switch to Your Team Branch

**Frontend Team (team1):**
```bash
git checkout team1
git pull origin team1
```

**Backend Team (team2):**
```bash
git checkout team2
git pull origin team2
```

### Step 3 — Set Up the `.env` File

The `.env` file is shared privately (not committed to the repo). Once received:

```
backend/.env
```

Open it and update your PostgreSQL password:

```env
# Update this to match your local PostgreSQL password
PGPASSWORD=your_postgres_password_here
```

### Step 4 — Start Typesense (Docker Required)

Typesense is the search engine used by DSS-PLM. You must start it before running the backend.

**Option A — Using Docker Compose (recommended):**

```bash
docker compose up -d typesense
```

**Option B — Using standalone Docker command:**

```bash
docker run -d \
  -p 8108:8108 \
  -v C:\typesense-data:/data \
  --name plm-typesense \
  --restart unless-stopped \
  typesense/typesense:26.0 \
    --data-dir /data \
    --api-key=plm-search-key-2026 \
    --enable-cors
```

> **Windows Note:** The `-v C:\typesense-data:/data` maps a local folder (`C:\typesense-data`) to store search data persistently. Docker Desktop must be running before executing this command.

**Verify Typesense is running:**
```bash
curl http://localhost:8108/health
# Expected response: {"ok":true}
```

Or open in browser: `http://localhost:8108/health`

### Step 5 — Install and Start the Backend

```bash
cd backend
npm install
npm run dev
```

Backend runs at: `http://localhost:3001`

### Step 6 — Install and Start the Frontend

Open a **new terminal**, then:

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at: `http://localhost:5173`

---

## Docker — Full Stack (Optional)

If you want to run PostgreSQL + Typesense together via Docker Compose:

```bash
# Start both services
docker compose up -d

# Check status
docker compose ps

# View logs
docker compose logs -f typesense

# Stop services
docker compose down
```

> **Note:** If you already have PostgreSQL installed locally, only start Typesense via Docker to avoid port conflicts.

---

## Typesense Docker — Detailed Explanation

```bash
docker run -d \
  -p 8108:8108 \
  -v C:\typesense-data:/data \
  --name plm-typesense \
  --restart unless-stopped \
  typesense/typesense:26.0 \
    --data-dir /data \
    --api-key=plm-search-key-2026 \
    --enable-cors
```

| Flag / Option | What it does |
|---------------|-------------|
| `run -d` | Runs container in background (detached mode) |
| `-p 8108:8108` | Maps port 8108 on your machine to port 8108 inside the container |
| `-v C:\typesense-data:/data` | Mounts local folder for persistent data storage |
| `--name plm-typesense` | Names the container for easy reference |
| `--restart unless-stopped` | Auto-restarts on system reboot or crash |
| `typesense/typesense:26.0` | Docker image version (must match backend config) |
| `--data-dir /data` | Where Typesense stores its index inside the container |
| `--api-key=plm-search-key-2026` | API key — must match `TYPESENSE_API_KEY` in backend `.env` |
| `--enable-cors` | Allows browser requests directly to Typesense |

**Useful Docker commands:**

```bash
# Check if Typesense is running
docker ps --filter "name=plm-typesense"

# View logs
docker logs plm-typesense

# Stop the container
docker stop plm-typesense

# Start it again
docker start plm-typesense

# Remove and recreate (data is preserved in C:\typesense-data)
docker rm -f plm-typesense
# Then re-run the docker run command above
```

---

## Daily Development Workflow

```bash
# 1. Pull latest changes
git pull origin team1   # or team2

# 2. Create a feature branch
git checkout -b feature/your-feature-name

# 3. Make changes, then commit
git add .
git commit -m "describe what you changed"
git push origin feature/your-feature-name

# 4. Open a Pull Request on GitHub
# Frontend: feature → team1
# Backend:  feature → team2
```

---

## Merge Flow

```
feature branch → team branch → main (Production)
```

Examples:
- `feature/login-page` → `team1` → `main`
- `feature/auth-api` → `team2` → `main`

---

## Project Structure

```
DSS-PLM/
├── backend/
│   ├── src/
│   │   ├── routes/        # Express API routes
│   │   ├── middleware/    # Auth, tenant middleware
│   │   ├── utils/         # PDF conversion, helpers
│   │   └── server.js      # Entry point
│   ├── package.json
│   └── .env               # Not in repo — shared privately
├── frontend/
│   ├── src/
│   │   ├── components/    # React components
│   │   ├── services/      # API wrappers (api.js)
│   │   └── main.jsx       # Entry point
│   └── package.json
├── docker-compose.yml     # Typesense + PostgreSQL
├── start.bat              # Windows quick-start
├── start.sh               # Linux/Mac quick-start
└── README.md
```

---

## Modules

| Module | Description |
|--------|-------------|
| Document Management | Upload, version, checkout/check-in, PDF conversion |
| Parts & BOM | Part catalog and bill of materials |
| Change Management | ECR / Change Requests and Actions |
| Issue Tracking | Issue lifecycle management |
| Quality (NCR) | Non-conformance reporting |
| CAPA (8D) | Corrective and preventive actions |
| Projects & Programs | Project planning with Gantt and milestones |
| Workflow Engine | Configurable approval workflows |
| Audit & Compliance | Full audit trail |
| Search | Full-text search powered by Typesense |

---

## Rules — Do Not Break

| Rule | Detail |
|------|--------|
| Never push to `main` | Only via Pull Request after review |
| Never commit `.env` | Contains secrets — share privately |
| Never work directly on `team1` or `team2` | Always use a feature branch |
| Always pull before branching | Avoid merge conflicts |
| Never skip PR review | All changes need approval |

---

## Troubleshooting

### Backend won't start
- Check `.env` file exists in `backend/` folder
- Verify PostgreSQL is running on port 5432
- Run `npm install` inside `backend/`

### Typesense connection error
- Ensure Docker Desktop is running
- Run `docker start plm-typesense` or re-run the `docker run` command
- Check `http://localhost:8108/health` returns `{"ok":true}`
- Verify `TYPESENSE_API_KEY=plm-search-key-2026` in backend `.env`

### Frontend can't connect to backend
- Ensure backend is running on port 3001
- Check `frontend/vite.config.js` proxy settings point to `http://localhost:3001`

### Port already in use
```bash
# Find what's using port 3001
netstat -ano | findstr :3001

# Find what's using port 5173
netstat -ano | findstr :5173
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, Vite, Axios, Socket.io-client |
| Backend | Node.js, Express.js, Socket.io, JWT |
| Database | PostgreSQL 15 |
| Search | Typesense 26.0 |
| File Processing | pdf-lib, sharp (image-to-PDF conversion) |
| Auth | JWT with multi-tenant support |
