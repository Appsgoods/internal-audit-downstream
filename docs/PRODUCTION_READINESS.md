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
