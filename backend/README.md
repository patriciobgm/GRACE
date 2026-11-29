# GRACE Backend

The backend is a versioned REST API at `/api/v1/` with OpenAPI at `/api/schema/` and Swagger UI at `/api/docs/`.

## Commands

```bash
python manage.py migrate
python manage.py seed_demo
python manage.py run_monitoring
python manage.py runserver
pytest
```

Use `config.settings.development` locally and `config.settings.production` in deployment. Environment variables are documented in `.env.example`. PostgreSQL is required for normal operation; the test settings use SQLite only to isolate automated domain tests.

## Local AI with Ollama

The development environment can use a free local model without an external API key:

```bash
ollama pull qwen3:4b
ollama serve
```

Configure `.env` with `AI_PROVIDER=ollama`, `AI_MODEL=qwen3:4b`, and `OLLAMA_BASE_URL=http://localhost:11434`. Use `qwen3:1.7b` on lower-memory machines, or `AI_PROVIDER=mock` when a generative provider is not available.

### Evaluating AI advice

Generate advice from an obligation or risk to save the source links, model output, exact input snapshot, and a versioned rule-based summary from the same input. The review page displays both outputs. Executives and GRC administrators can record a decision and reason. Accepting with revisions also requires a final management note. Run migrations before generating new analyses.

For an LPC evaluation, use approved, de-identified cases that cover an overdue obligation, pending evidence, accepted evidence, and a critical risk. Have reviewers compare the two outputs against the saved snapshot and source records. For each case, record the analysis ID, model and baseline version, factual errors, unsupported claims, missed priorities, usefulness rating, review time, and reviewer reasons. Use the same criteria for both outputs.

The monitoring command can be invoked by cron or Windows Task Scheduler. Celery and Redis are intentionally not required for this MVP.

The GRC administrator can also select **Run Monitoring** on the Monitoring Alerts page. Open and acknowledged alerts remain active while the rule applies. A later run resolves an alert when its rule clears and records the reason. For obligations, accepted evidence clears the missing-evidence rule and completion clears the overdue rule. A condition that returns after resolution produces a new alert with its own history.

## API areas

- Authentication: login, refresh, logout, and current user.
- Organization and user administration.
- Governance objectives, KPIs, and decisions.
- Risks, categories, mitigations, indicators, and heat map.
- Compliance obligations, evidence, findings, and corrective actions.
- Monitoring alerts and authorized execution.
- Advisory AI analysis generation and human review.
- Dashboard, reports, audit, activity history, attachments, notifications, and system settings.

## Compliance evidence

Assigned staff and risk owners in the responsible office can submit evidence. Compliance officers and GRC administrators can review submissions across offices, and reviewers cannot review their own submissions. Executives and auditors can read across offices. These rules are the initial workflow policy for LPC to validate.

Submit a file and its obligation together using a multipart request to `/api/v1/compliance/evidence/`. New entries start in Pending Review. Use `/api/v1/compliance/evidence/{id}/review/` to accept, reject, or request a revision. Rejection and revision require remarks. Submit a revised file as a new entry to retain the original decision.

Serve evidence files through the authenticated download actions. Keep the media directory private in the web server or storage configuration.

## Risk mitigation

From a risk record, its assigned risk owner or a GRC administrator can assign mitigation to an eligible active user in the risk's office. The assignee or a GRC administrator records progress with remarks. Recording 100% marks the action complete. A risk manager can cancel an action with a reason. The next monitoring run resolves overdue alerts for completed or cancelled actions.

The risk owner or GRC administrator can record a separate residual risk reassessment with a reason. The Risk and Mitigation History shows assignment, progress, and the previous and new residual scores.

## Governance decisions

System and GRC administrators record the meeting reference, action, assignee, and deadline. The assignee records progress and submits completion remarks or private evidence. An executive or GRC administrator other than the submitter verifies completion or returns the submission with a reason. These are initial role rules for LPC to validate.

An overdue alert remains active while completion is awaiting verification. After verification, the next monitoring run resolves the alert. The decision record retains earlier submissions and the assignment, progress, and verification history. Apply migrations before using this workflow.

## Objectives and KPI measurements

Open a strategic objective to view its reporting office, KPI definitions, and linked decisions. A decision can link to an objective in the same office. Configure KPI definitions through the governance API, then record measurements from the KPI page using a closed period end and a verifiable source reference.

Monthly, quarterly, and annual schedules use calendar period ends within the objective's dates. Monitoring flags a missing measurement for the latest closed period separately from the latest recorded measurement's performance. Results meeting the target are On Track. Results meeting the warning level but missing the target are Watch. Results worse than the warning threshold are At Risk, with critical severity at or beyond the critical threshold. Historical measurements retain their original thresholds. Legacy current values without a recorded source do not trigger performance alerts.

