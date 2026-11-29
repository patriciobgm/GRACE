# GRACE

**Development of an AI-Enabled Governance, Risk, and Compliance Management System with Intelligent Monitoring and Decision Support for Limay Polytechnic College**

GRACE is a centralized institutional GRC application for governance accountability, deterministic risk and compliance monitoring, evidence workflows, traceable AI-assisted interpretation, and human decision-making. AI output is advisory and never declares compliance, approves decisions, closes risks, or overrides accountable personnel.

## Architecture and stack

- `backend/` — Python 3.12+, Django, Django REST Framework, Simple JWT, django-filter, drf-spectacular, PostgreSQL, pytest.
- `frontend/` — React, TypeScript, Vite, Material UI, TanStack Query, React Router, Axios.
- `docs/ARCHITECTURE.md` — system, module, and AI/human-validation diagrams.

## Main features

- Governance objectives, deterministic KPI state, and decision accountability.
- A 5×5 risk register, mitigation tracking, KRIs, and dynamic heat map.
- Compliance obligations, evidence review, findings, and corrective actions.
- Deduplicated deterministic monitoring rules and in-app alerts.
- Mock or OpenAI advisory analyses with immutable inputs and human review.
- Aggregate executive dashboard, CSV reports, activity history, and audit trail.
- Custom user model, JWT authentication, role-based authorization, pagination, search, filtering, and ordering.

## Development setup

### Docker Compose on your Mac

Start Docker Desktop. From the project root, run:

```bash
docker compose up -d --build
docker compose ps -a
```

Open [GRACE](http://localhost:8090). Compose runs the frontend, Django, PostgreSQL, scheduled monitoring, and Ollama. On the first startup, Django applies migrations and seeds an empty database with demo accounts. The Ollama setup job downloads `qwen3:4b` into a Docker volume. The web app can open while the model downloads.

```bash
docker compose exec ollama ollama list
docker compose exec backend python manage.py run_monitoring
```

Follow the first model download with `docker compose logs -f ollama-model`. Stop the stack with `docker compose down`.

PostgreSQL data, private evidence, and Ollama models persist across `docker compose down`. This is a separate database from the manually run SQLite or PostgreSQL setup. Default monitoring runs every 15 minutes, and GRC administrators can trigger it immediately in the UI. Ollama runs with Alpine's CPU package in this Docker configuration.

To change local settings, create a `.env` file at the project root and set `GRACE_WEB_PORT`, `GRACE_AI_MODEL`, or `GRACE_MONITOR_INTERVAL_SECONDS`. To set up a clean pilot database, set `GRACE_SEED_DEMO=0` before the first startup and create your participant accounts instead. Set a unique `GRACE_SECRET_KEY` and `GRACE_DB_PASSWORD` before initializing a pilot database. The web port is bound to your Mac's loopback interface.

### Manual development

PostgreSQL is the primary database. Create a `grace` database/user, then copy the environment template and supply local values.

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
python manage.py migrate
python manage.py seed_demo
python manage.py runserver
```

In a second terminal:

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173`. API documentation is available at `http://localhost:8000/api/docs/`.

## Demo data

`python manage.py seed_demo` creates clearly labeled **DEMO / SAMPLE DATA**, not actual LPC records. Development-only accounts are `sysadmin`, `grcadmin`, `executive`, `compliance`, `riskowner`, and `auditor`, using the password printed by the command. Change or remove them outside a local demonstration environment.

## AI configuration

GRACE supports three interchangeable advisory providers:

- `ollama` — recommended no-per-request-cost local provider for development and institutional demonstrations. The example configuration uses `qwen3:4b`.
- `mock` — deterministic offline fallback used by automated tests and demonstrations that do not need generative output.
- `openai` — optional hosted provider requiring an API key.

Install Ollama, run `ollama pull qwen3:4b`, and set `AI_PROVIDER=ollama`. Controlled prompts treat stored text as untrusted data and send only the structured record snapshot required for analysis. Provider, model, input snapshot, response, and human review are retained for traceability.

## Tests

```bash
cd backend
../.venv/bin/pytest
```

Tests use an isolated SQLite database for portability; deployed and local application settings remain PostgreSQL-first.

## Security and privacy notes

Use unique production secrets, HTTPS, a strict host/CORS allowlist, secure cookies, managed PostgreSQL backups, malware scanning for uploaded files, and a deployment-level Content Security Policy. GRACE minimizes personal data and does not claim that software use itself establishes compliance with the Philippine Data Privacy Act. The institution remains responsible for privacy governance, retention, access reviews, incident response, and legal interpretation.

