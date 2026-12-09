# IA-DS production deployment gates

Before production deployment:

1. Confirm the Cloudflare D1 database name and database ID match the intended production database.
2. Confirm the Worker has the D1 binding `DB`, R2 binding `EVIDENCE_BUCKET`, and secrets `JWT_SECRET` (minimum 32 characters), `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD` for initial administrator provisioning.
3. Configure Worker variable `ALLOWED_ORIGINS` as a comma-separated list of exact frontend origins if using a custom domain (for example `https://audit.company.co.id`). The production Pages origin and local development origins are built in; preview/custom domains must be explicitly listed.
4. Confirm the Pages project name and frontend `VITE_API_URL`.
5. Run backend typecheck, frontend production build, and ordered SQL migration validation.
6. Apply D1 migrations only after confirming the target database and taking a backup/export.
7. Deploy the Worker, verify `/health` and authenticated API flows, then deploy Pages.
8. Verify login, role restrictions, finding create/edit/archive, PIC access boundaries, evidence upload/download, comments, monthly cutoff snapshots, and dashboard calculations.

Never paste Cloudflare API tokens or application secrets into chat or commit them to the repository.


## Security & workflow gates (updated)
- Public self-registration creates `PIC` account with `is_active=0` (pending Admin approval). Admin can activate via Admin Settings.
- Login/registration have basic rate limiting (D1 `login_attempts_v2`) and JWT expiry is 8 hours (`HS256`).
- Evidence upload validates size (10MB), MIME allowlist, extension match, and file signature (magic bytes). File names are sanitized and downloads are access-controlled.
- Monthly cut-off cron runs `0 17 * * *` UTC (= 00:00 WIB). Handler snapshots the previous Jakarta month on day 01, retries unfinished snapshots, and keeps completed snapshots immutable.
- Due-soon/overdue notifications are deduped daily per action plan/type in the scheduled worker.

## Verification commands
- `cd backend && npm run typecheck`
- `cd backend && npm run test`
- `cd frontend && npm run build`
- SQL migration validation: apply `backend/migrations/*.sql` in order on a clean SQLite DB with `PRAGMA foreign_keys=ON` and run `PRAGMA foreign_key_check`.
