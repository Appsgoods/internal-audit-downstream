# Internal Audit - Downstream (IA-DS)

IA-DS tracks internal-audit findings and their follow-up action plans. The frontend is a React/Vite application, the API is a Hono Cloudflare Worker, structured data is stored in Cloudflare D1, and evidence files are stored in R2.

## Repository layout

- `frontend/` - React, TypeScript, Vite, Tailwind CSS.
- `backend/src/` - Worker API, routes, authentication, validation, and D1 schema.
- `backend/migrations/` - ordered, forward-only D1 migrations.

## Local development

Install dependencies separately in each package:

```sh
cd backend
npm ci
npm run db:migrate:local
npm run dev
```

In another terminal:

```sh
cd frontend
npm ci
npm run dev
```

The frontend toolchain requires Node.js `^20.19.0 || >=22.12.0`. The backend Wrangler CLI requires Node.js `>=22.12.0`.

Vite proxies `/api` requests to `http://localhost:8787`. Set `VITE_API_URL` in the Pages build environment when building the production frontend; it should be the HTTPS URL of the backend Worker.

## Cloudflare configuration

The Worker uses the `DB` D1 binding and `EVIDENCE_BUCKET` R2 binding defined in `backend/wrangler.toml`. Configure these secrets in the Worker settings or with `wrangler secret put`; never commit their values:

- `JWT_SECRET`
- `BOOTSTRAP_ADMIN_EMAIL`
- `BOOTSTRAP_ADMIN_PASSWORD`

The bootstrap credentials are used only while no approved account exists, so pending self-registrations cannot block first Admin setup. Users can request an account from the login page; registrations are created as inactive PIC accounts and remain visible in Admin Settings until an Admin approves and activates them. Admins may adjust a registrant's role before approval. Existing users and Admin-created accounts remain approved by default. Apply migration `0013_user_registration_approval.sql` before deploying this workflow.

Users can request a password-reset link from the login page. Links are single-use, expire after 60 minutes, and successful resets revoke existing sessions. Requests use a non-enumerating response and are limited to five per IP per 15-minute window. Email delivery uses Microsoft Graph app-only authentication. To configure Outlook delivery:

1. In [Microsoft Entra admin center](https://entra.microsoft.com/), create a single-tenant app registration and record its **Directory (tenant) ID** and **Application (client) ID**.
2. Under **Certificates & secrets**, create a client secret and copy its value immediately.
3. Under **API permissions**, add Microsoft Graph **Application** permission `Mail.Send`, then have a tenant administrator grant consent. This requires an Exchange Online mailbox as the configured sender.
4. Restrict the application's mailbox access to the chosen sender mailbox using [Exchange Online Application RBAC](https://learn.microsoft.com/exchange/permissions-exo/application-rbac). App-only `Mail.Send` can otherwise be broader than the one sender used here.
5. From `backend/`, enter each value at the secure Wrangler prompt; do not put secrets in source control or chat:

   ```sh
   npx wrangler secret put MICROSOFT_TENANT_ID
   npx wrangler secret put MICROSOFT_CLIENT_ID
   npx wrangler secret put MICROSOFT_CLIENT_SECRET
   npx wrangler secret put PASSWORD_RESET_SENDER
   ```

`PASSWORD_RESET_SENDER` must be the mailbox address authorized for sending; `PUBLIC_APP_URL` is configured in `backend/wrangler.toml`. The implementation uses the [Microsoft Graph client-credentials flow](https://learn.microsoft.com/graph/auth-v2-service) and [sendMail API](https://learn.microsoft.com/graph/api/user-sendmail). Apply migration `0014_password_reset_tokens.sql` before deploying password reset. Until the Worker secrets and app permissions are configured, the reset endpoint clearly reports that email recovery is unavailable; after setup, inspect Worker logs for delivery errors.

Login failures are counted in a rolling 15-minute window per email; five failures lock the account for five minutes. IP attempts are limited per five-minute window. Expired rate-limit rows are pruned on login.
Password resets and access-role changes revoke the affected user's existing sessions. Notification events for assignments, verification decisions, comments, and submission-to-review are delivered in-app to the assigned PIC or active Admin/Auditor users as applicable. The inbox is scoped to the signed-in user.

## Database changes

Apply migrations locally with `cd backend && npm run db:migrate:local`. Before applying remote migrations, confirm the remote D1 migration history, take and verify a backup, and review the SQL:

```sh
cd backend
npm run db:migrate:remote
```

Do not edit an already-applied migration. Add a new numbered migration for subsequent schema changes.

## Action Plan workflow and monthly cut-offs

Admin and Auditor users can create and edit follow-ups and assign active PICs. Corrective and preventive work is presented as one `Tindak Lanjut` category. Admin/Auditor users can correct a plan's description, PIC, or target date. An accidental plan can be archived only before it starts and before it has activity, evidence, or comments; its audit history is retained. A PIC can advance only their own plan from `Belum Jalan` to `Jalan` to `Selesai`, and must attach at least one evidence file before submitting it for verification. After a repair request, the assigned PIC can return it to `Jalan` or resubmit it as `Selesai`. Admin/Auditor users can verify a completed plan or request repairs with a note. Verified plans cannot be edited or reopened.

Finding status is derived from its active follow-ups: all verified means `Closed`; any repair request means `Perlu Perbaikan`; work in progress or mixed unfinished stages means `In Progress`; all not started (or no active follow-ups) means `Open`; otherwise it is `Menunggu Verifikasi`. Admins cannot change a finding status manually. Apply migration `0010_sync_finding_status.sql` before deploying this behavior. PICs see only their own assignments, evidence, progress counts, and comments on their own follow-ups (plus finding-level comments); the PIC directory is limited to Admin and Auditor users.

PICs must attach at least one evidence file before submitting a follow-up for verification. The dashboard shows how long items have waited for verification for reporting only; no SLA or automatic escalation is enforced until approved thresholds are defined. Admin and Auditor users retain the existing management dashboard and can reassign up to 50 unfinished follow-ups in one operation; reassignment changes are included in activity history.

The Worker generates the previous calendar month's cut-off at 00:00 UTC on the first day of each month. A PIC follow-up is a comment, evidence upload, or status change by the PIC assigned to that plan at snapshot time during that month. Dashboard labels explain these counts as activity from the PIC or no activity from the PIC during that month. The snapshot records the plan status at generation, active plans/findings at period end, verifications timestamped during the month, and counts of findings added, closed, and unfinished at the cut-off. Apply migration `0015_monthly_cutoff_finding_counts.sql` before deploying these counts. Older snapshots show an em dash where those counts were not recorded. Final snapshots are immutable; the API exposes reports with PIC records scoped to the signed-in PIC.

The dashboard also provides a read-only manual cut-off report for any past or current date. It reconstructs action-plan status from the activity history, scopes PIC results to their assignments, and labels findings with missing status history as **Riwayat Tidak Lengkap** instead of guessing. This report does not modify monthly snapshots.

The scheduler runs only after the Worker is deployed with the D1 migration applied. Deployments do not backfill older periods; existing periods without snapshots remain unavailable through the report API.

## Admin data management

Admins can remove company names from the master list; existing findings keep their saved company name. Deleting a user revokes access and anonymizes their account while preserving linked findings and audit history. The signed-in Admin and the last active Admin cannot be deleted. A user with active, unverified follow-ups must have them reassigned before their role is changed, their account is deactivated, or their account is deleted. Apply migrations `0008_admin_deletions.sql` through `0012_in_app_notifications.sql` before deploying the associated current functionality.

The Admin user-management page can be used to see users and their unfinished assigned-plan counts. Keep at least one active Admin; account role/deactivation changes are rejected when they would remove the last active Admin.

Admin and Auditor users can open **Lihat arsip** on the findings page and restore an archived finding. This also restores action plans archived in the same finding-archive operation; independently archived plans remain archived. Permanently purged findings cannot be restored from this page.

Admins can delete an individual evidence file from a finding detail or select up to 20 eligible files for sequential bulk deletion in Backup & Storage. Both flows require a 10–1,000 character reason recorded in the audit trail and block deletion once an action plan has been submitted for verification or verified. Bulk deletion requires downloading and confirming storage of the Excel and evidence ZIP backups. Orphaned R2 objects are reported by the integrity check but are not automatically deleted. Auditors can view and download evidence but cannot delete it.

Migration `0016_audit_log_finding_titles.sql` replaces legacy finding/action-plan IDs with their human-readable titles in existing audit entries where the referenced records are still available. Future finding-related audit entries use titles directly.

## Admin backup and storage cleanup

The Admin-only **Backup & Storage** page exports selected findings to an Excel workbook with related action plans, comments, activities, monthly snapshots, and evidence metadata. It also creates a ZIP of the selected findings' R2 evidence. The page can run a read-only D1/R2 consistency check; it reports metadata with missing objects and orphaned R2 objects, and never deletes them automatically. Download and verify both backup files, then store them outside Cloudflare before using the per-finding permanent-delete action. The export is for manual records; the application does not restore from it.

Permanent deletion removes the finding, its plans, comments, activities, monthly snapshot details, evidence metadata, and R2 objects. Affected monthly snapshot totals are recalculated and recorded in `monthly_cutoff_corrections`; global audit logs are retained. The deletion requires the Admin to confirm the exact finding title after both exports have been downloaded and explicitly confirmed as saved. Migration `0009_admin_finding_purge.sql` restricts snapshot update/delete trigger exceptions to the audited purge batch by using a temporary D1 scope table.

R2 object deletion can free R2 storage, but deleting D1 rows does not guarantee that the physical D1 database shrinks or that Cloudflare quota usage resets immediately. Check actual Cloudflare usage and backup/Time Travel settings; do not treat these exports as an automatic restore mechanism.

Automatic retention-based deletion is disabled until an approved retention duration and start date are defined. Permanent finding deletion requires the documented, confirmed backup workflow; individual evidence deletion follows the reasoned and audited workflow above.

## Checks

```sh
cd backend && npm run typecheck
cd backend && npm test
cd frontend && npm run build
cd backend && npx wrangler d1 migrations apply internal-audit-downstream --local --persist-to /tmp/ia-ds-local-check
```

## Deployments

For Cloudflare Pages, configure the project with root directory `frontend`, build command `npm run build`, and output directory `dist`. Set the Production build variable `VITE_API_URL` to the HTTPS backend Worker URL before triggering a new deployment. A manual deployment can be started with:

```sh
cd frontend
npm run build
npx wrangler pages deploy dist --project-name "nama-project-pages-anda"
```

Deploy the backend separately from `backend/` with `npm run deploy`. Apply approved D1 migrations before deploying code that depends on their new schema. Add any additional production Pages domain to the Worker CORS allowlist in `backend/src/index.ts`. This repository does not deploy automatically as part of local builds.

## Backup, restore, and troubleshooting

Before production changes, verify the D1 backup/Time Travel retention and the account's R2 backup/versioning policy in Cloudflare. Record the selected D1 recovery point and preserve the matching R2 object version/backup. Test restore into a separate non-production database and bucket first, validate the restored migration history and evidence metadata, then follow the approved incident/change procedure for any production restore. Do not run restore or destructive database operations directly from this repository without explicit approval.

For common local issues, check that the Worker is listening on port `8787`, the Vite proxy is active on port `5173`, the local D1 migrations have been applied, and Pages has the correct `VITE_API_URL`. Inspect Worker logs for server-side errors; API responses intentionally avoid returning internal database error details.
