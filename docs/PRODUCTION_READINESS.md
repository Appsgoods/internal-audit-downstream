# IA-DS production deployment gates

Before production deployment:

1. Confirm the Cloudflare D1 database name and database ID match the intended production database.
2. Confirm the Worker has the D1 binding `DB`, R2 binding `EVIDENCE_BUCKET`, and secrets `JWT_SECRET`, `BOOTSTRAP_ADMIN_EMAIL`, and `BOOTSTRAP_ADMIN_PASSWORD`.
3. Confirm the Pages project name and frontend `VITE_API_URL`.
4. Run backend typecheck, frontend production build, and ordered SQL migration validation.
5. Apply D1 migrations only after confirming the target database and taking a backup/export.
6. Deploy the Worker, verify `/health` and authenticated API flows, then deploy Pages.
7. Verify login, role restrictions, finding create/edit/archive, PIC access boundaries, evidence upload/download, comments, and dashboard calculations.

Never paste Cloudflare API tokens or application secrets into chat or commit them to the repository.
