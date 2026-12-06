# Build progress

The one page to read first in any new session, by any agent (Claude, Codex or other) or person. It says where the build is, what's next, and what's waiting on the product owner. Tick items off here in the same PR that finishes them.

**Last updated:** 22 Nov 2026, with the Asset Register, Helpdesk, notifications and the first three parts of work orders built.

## Where we are

| | |
|---|---|
| **Current phase** | Phase 2A (Comply) is next to build. Phase 1 (Core CAFM MVP) is built apart from two deferred items (P1-09d, P1-13). Phase 0 (Foundations) is **done**. |
| **Overall progress** | **About 23%** of the planned build (29 of 83 top-level roadmap items) |
| **Live demo** | https://cafm-production.up.railway.app: pick any demo account on the login page |
| **Approved to build** | Phases 1 and 2A, with the product owner's go-ahead (Phase 2A opened 29 Nov 2026) |
| **Next up** | Phase 2A (see `pnpm progress`) |

<!-- approved-phase: 2A -->

| Phase | Items done | Status |
|---|---|---|
| 0 · Foundations | 15 / 15 | Done (21 Nov 2026) |
| 1 · Core CAFM MVP | 11 / 13 | Built; P1-09d and P1-13 deferred |
| 2A · Comply | 3 / 12 | In progress |
| 2B · Commercial operations | 1 / 10 | In progress (P2B-01 built at the product owner's request, ahead of the phase gate) |
| 3 · Workplace and sustainability | 0 / 7 | Not started |
| 4 · Enterprise depth and sector packs | 0 / 14 | Not started |
| 5 · Commercialise and scale | 0 / 12 | Not started |

The percentage is weighted by each phase's planned length in doc 08, because the later items are much bigger than Phase 0's. Recalculate it when a phase finishes.

## Deferred

Items the product owner has chosen to put off, with the reason. Agents don't build these and don't wait on them. They stay unticked until the reason goes away. (Added 27 Nov 2026. The product owner opened the Phase 2A gate on 29 Nov 2026, after the Phase 1 audit and its mop-up.)

- P1-13, first design-partner tenants live: deferred. There are no design partners yet.
- P1-09d, custom domain and own sender address: deferred. There is no domain yet. Build it when a customer needs one.

- **Phase 1 catalogue items that were never in the build plan** (issue #123, decided 29 Nov 2026): deferred to Phase 2A, listed in doc 08 under Phase 2A. They are not Phase 1 checklist items, so they hold nothing open:
  - **Helpdesk:** automatic assignment rules (by category, location, skills, round-robin); guided triage scripts; announcements and banner messages to requesters; logging a request on behalf of someone, and VIP requesters; knowledge base answers before logging.
  - **Work orders:** job templates and bulk create across sites; follow-on works; recall and callback tracking (first-time fix); root cause and failure codes; a quote-required flag; sub-tasks and multi-resource jobs; geo-verified arrival; risk assessment and RAMS acknowledgement as a step (with Permit to Work and RAMS above).
  - **Locations:** site photos and documents (with the Documents module above).
  - **Assets:** transfers, loans and check-out; linked documents such as O&M manuals (with the Documents module); reliability figures (MTBF, MTTR); F-Gas refrigerant fields.
  - **Planned maintenance:** combining tasks into one visit (nested frequencies); grouping by route or contractor; missed-visit reasons; recording asset condition at each visit; drag to reschedule.

These stay unticked in the Phase 1 checklist below, so the tracker stays true.

Configurable statuses are not deferred, they moved: on 27 Nov 2026 they went from P1-09d to P2A-06 (doc 08 changed first), because they need the workflow engine. They are no longer a Phase 1 item.

## Waiting on the product owner

These are decisions or paid resources, so agents don't do them:

- [ ] **Redis on Railway.** The background worker needs it, for emails and the nightly demo reset. Until it exists, the live demo doesn't send or capture email and doesn't reset overnight.
- [ ] **An email provider** (`SMTP_URL` on Railway). Until then, email is captured in the database, never sent.
- [ ] **Railway PR environments** (Project Settings › Environments). These give each PR a preview link. The app is ready for them; see `docs/deploy/railway.md`.
- [ ] **Custom domain and own email sender address (P1-09d).** Needs DNS records and domain verification for each customer, so it is done by the owner with the customer.
- [ ] **GitGuardian:** mark the flagged test passwords from PR #22 as test credentials. They're generated test fixtures, not real secrets.
- [ ] **Parts on the technician's complete screen.** Technicians don't hold `costs.read`, so the phone app can't record parts used. Decide whether to give them a limited way to add parts (see `docs/mobile.md`).

## How to use this page

The full rules are in [AGENTS.md § Progress rules](../AGENTS.md#3-progress-rules-mandatory-checked-by-ci). CI checks them on every PR. In short:

- **Start of session:** read this page and run `pnpm progress`. It lists the next unclaimed items in the approved phase.
- **Before you build:** claim the item. Open a draft PR with `Progress: P1-02 in progress` and add a row to "In progress" below.
- **When it's done:** in that PR, tick it `[x]`, remove its row, update the phase table and the percentage, and write `Progress: P1-02 done`. `node scripts/progress.mjs check` gives the right numbers.
- **Stopping part-way:** update the row's "Next step" so anyone can carry on.
- **Big items:** track acceptance in indented sub-items. Owner-approved capability batches can finish related sub-items together.
- **Changing scope:** change doc 08 first, then mirror it here.

## In progress

Claim an item here before you start, in a draft PR you open straight away (see AGENTS.md § Progress rules). Remove the row when the item is ticked.

| Item | Who | Branch | Started | Next step |
|---|---|---|---|---|
| P1-09 | Claude (Builder routine) | claude/build-p1-09-* | 23 Nov 2026 | Batch 1 (P1-09a) merged. Batches 1 and 2 merged. Batch 3 merged (site access, delegated admin). Batch 4 (`claude/build-p1-09-impersonation-modules`): P1-09c modules on and off and terminology built; impersonation is the next batch. Batch 4 merged. Batch 5 (`claude/build-p1-09-impersonation`): impersonation built (P1-09c done). Batch 6 (`claude/build-p1-09-config-screens`, draft PR): branding built; next the custom fields screen, then statuses, SLA and calendars, categories. Batch 7 (`claude/build-p1-09-security-settings`, draft PR): P1-09e security settings (password policy, session timeout, MFA enforcement setting, audit log viewer) in progress. Batch 7 merged (P1-09e). Batch 8 (`claude/build-p1-09-username-accounts`, draft PR): P1-09f username-only accounts built. Batch 8 merged. Batch 9 (`claude/build-p1-09-custom-fields-screen`, draft PR): custom fields screen built. Batch 9 merged. Batch 10 (`claude/build-p1-09-service-levels`, draft PR): service levels and categories screen in the admin console (reads the helpdesk priority matrix and request types). Batch 10 merged. Batch 11 (`claude/build-p1-09-audit-filters`, draft PR): audit log filters by person, record and date range, and CSV export. Batch 11 merged. Batch 12 (`claude/build-p1-09-signin-message`, draft PR): built, the saved sign-in message shown on the organisation's sign-in page (public lookup by slug, no enumeration). Batch 12 merged. Batch 13 (`claude/build-p1-09-calendars`, draft PR): business calendars admin screen built. Statuses stay fixed until the workflow engine. Batch 14 (`claude/build-p1-09-team-scope`, draft PR): team scope built (P1-09b done). Batch 15 (`claude/build-p1-09-logo-sender`, draft PR): logo upload and email sender name. Batch 15 built (logo, email sender name). P1-12 merged, so P1-09e is ticked. Left in P1-09: custom domain and own sender address (owner action: DNS and domain verification). Configurable statuses moved to P2A-06 (Phase 2A), so they no longer hold P1-09 open. Nothing more can be built for P1-09 in Phase 1; tick P1-09d and P1-09 once the custom domain and sender address land. |
| P2A-03 | Claude | claude/build-p2a-03-* | 1 Dec 2026 | Batch 1 built (P2A-03a companies, P2A-03b accreditation and auto-suspension, P2A-03g directory and profile screens). Next: P2A-03c: jobs page built (batch 2); batch 3 (`claude/build-p2a-03-portal-certs`, PR #262): certificate upload from the portal built; performance tile and organisation switch remain, then P2A-03d quotes and RFQ, P2A-03e site sign-in, P2A-03f scorecards.; batch 4 (`claude/build-p2a-03-rfq-api`): P2A-03d data model and API built; staff screens built (batch 5, `claude/build-p2a-03-rfq-screens`); portal quote form built (batch 6, `claude/build-p2a-03-portal-quotes`); batch 7 (`claude/build-p2a-03-rfq-emails`, draft PR): emails to the companies on send and award, and the award noted on the work order; assigning the awarded company to the work order stays with the existing send-to-contractor action. Batch 8 (merged): P2A-03e site sign-in data model and API built; batch 9 (`claude/build-p2a-03-signin-screens`, draft PR #278): sign-in and on-site screens built; merged; batch 10 (`claude/build-p2a-03-site-rules`, draft PR): site rule and induction screens built (P2A-03e done). Batch 11 (`claude/build-p2a-03-scorecards`, draft PR): P2A-03f scorecard maths and API built; scorecard maths and API merged. Batch 12 (`claude/build-p2a-03-scorecard-screens`, draft PR): scorecard screens built (P2A-03f done, portal performance tile done). Batch 13 (`claude/build-p2a-03-portal-photos`, draft PR #293): photos from the portal built. Batch 14 (`claude/build-p2a-03-portal-org-switch`, draft PR #295): switching organisations built (P2A-03c done). Left in P2A-03: the purchase order from an awarded quote (needs P2B-04, P2A-03d). |
| P2A-04 | Claude | claude/build-p2a-04-* | 4 Dec 2026 | P2A-04a (RAMS data model, API, demo data) built and merged. Batch 2 (`claude/build-p2a-04-permit-api`, draft PR): P2A-04b Permit to Work and P2A-04c LOTO built (data model, API, demo data). Batch 3 (`claude/build-p2a-04-permit-screens`, draft PR): P2A-04d screens mostly built (lists, permit and RAMS pages, request form, work order link). Batch 4 (`claude/build-p2a-04-rams-portal`, draft PR): RAMS authoring form built. Batch 4 merged. Batch 5 (`claude/build-p2a-04-rams-ack`, draft PR): contractor portal link and RAMS acknowledgement built. Batch 5 merged. Batch 6 (`claude/build-p2a-04-permit-phone`, draft PR): fire watch countdown and print view built. Batch 6 merged. Batch 7 (`claude/build-p2a-04-permit-mobile`, draft PR): permit actions on the phone (mobile permit page, online only) in progress. |
| P2A-05 | Claude | claude/build-p2a-05-* | 5 Dec 2026 | P2A-05a (library data model, API, demo data) built and merged. Batch 2 (`claude/build-p2a-05-library-screens`): P2A-05b library screens built (list, upload, document page). Batch 3 (`claude/build-p2a-05-preview-reminders`, draft PR #289): P2A-05c preview of images and PDF and the daily expiry and review reminders built (Office preview left, so P2A-05c stays unticked). Batch 4 (`claude/build-p2a-05-document-requests`, draft PR): P2A-05d document requests built (overview page and chasing; the request, portal upload and accept already existed from P2A-03b/c). Batch 4 merged. Batch 5 (`claude/build-p2a-05-external-sharing`, draft PR): P2A-05e external sharing with expiring links built (P2A-05e done). Left in P2A-05: Office file preview (P2A-05c), which needs a file converter service (an owner infrastructure choice). Adding and removing links from the document page is still to do. Known: uploads accept images and PDF up to 8 MB only, so Office files wait for P2A-05c. |
| P2A-06 | Claude | claude/build-p2a-06-* | 6 Dec 2026 | Batch 1 (`claude/build-p2a-06-workflow-data`, draft PR): P2A-06a workflow definitions built (validation, tables with RLS, API with versions and rollback). Batch 2 (`claude/build-p2a-06-statuses`, draft PR #296): P2A-06b work orders follow the saved workflow in the API (staff status change, record moves, start state, assignment); P2A-06b stays unticked. Batch 3 (`claude/build-p2a-06-request-statuses`, draft PR): requests follow the saved workflow in the API (staff status change, start state, converting to jobs, job sync, open queue and rating); P2A-06b stays unticked until the web buttons, bulk, counts and board follow. Batch 4 (`claude/build-p2a-06-web-statuses`, PR #298): web status menus and the bulk status change follow the workflow. Batch 5 (`claude/build-p2a-06-board-filters`, merged): the board lanes and status names on the list follow the workflow. Batch 6 (`claude/build-p2a-06-status-filters`, PR #303): the work orders list, status filter, open, unassigned and overdue views, counts and board follow the workflow. Batch 7 merged (#304): work order bulk status change follows the workflow. Batch 8 (`claude/build-p2a-06-mobile-statuses`, PR #305): the phone app follows the saved workflow (names, moves, offline). Batch 9 (`claude/build-p2a-06-portal-statuses`, draft PR): contractor portal and emailed link follow the saved workflow (names, moves, notes, decline and withdraw), built; P2A-06b stays unticked until this merges. Batch 10 (`claude/build-p2a-06-status-audit`, draft PR): reports, home, planned maintenance, contractor counts, SLA alerts and the job page SLA panel and calendar follow added done and cancelled states; Batch 10 merged (#308). Batch 11 (`claude/build-p2a-06-fix-target-finished`, draft PR): the fix target in the list, board and phone shows no countdown for added done or cancelled states (P2A-06b done). Batch 12 (`claude/build-p2a-06-builder-screen`, draft PR #311): workflow statuses and moves screen (06c) built (mockup admin-17). The node canvas for automation is 06d. Batch 12 merged (06c done). Batch 13 (`claude/build-p2a-06-automation-data`, draft PR): P2A-06d automation rules data, engine and API (test run, run history, loop protection) built. Batch 14 (`claude/build-p2a-06-automation-hooks`, draft PR #315): rules run on created and status changed for requests and work orders (notes, notify, set priority or assignee); next the rules screen (needs a mockup first), the `updated` and `sla_breached` triggers, Batch 14 merged (#315). Batch 15 (`claude/build-p2a-06-rule-triggers`, draft PR): the `updated` and `sla_breached` triggers built and merged (#318). Batch 16 (`claude/build-p2a-06-rules-screen`, draft PR): the automation rules screen (list, when/if/then editor, test run, run history) built; P2A-06d stays unticked until the node canvas view. Next: approvals (06e), form designer (06f). |
| P2A-08 | Claude | claude/build-p2a-08-* | 6 Dec 2026 | Batch 1 (`claude/build-p2a-08-retention`, draft PR #312): P2A-08a retention periods and legal holds built (data, API, tests). Batch 2 (`claude/build-p2a-08-purge-job`, draft PR #314): P2A-08b purge job built (object-storage file deletion left). Batch 3 (`claude/build-p2a-08-dsar`, draft PR): P2A-08c subject access export and erasure API built. Batch 3 merged (#317). Batch 4 (`claude/build-p2a-08-screens`, draft PR #319): P2A-08d screens built (P2A-08d done). Left: object-storage file deletion for the purge job (P2A-08b). |
| P2A-09 | Claude (Builder routine) | claude/build-p2a-09-* | 6 Dec 2026 | Batch 1 (`claude/build-p2a-09-api-keys`, draft PR): API keys data model, RLS, management API and key authentication in progress; then the read-only v1 endpoints, webhooks and the screens. |

## Phase checklists

### Phase 0 · Foundations

Done in PRs #3–#8, #22 and #23. Each item notes where it lives.

- [x] **P0-01** Monorepo (pnpm + Turborepo), lint/format, TypeScript strict, commit conventions. (`docs/contributing/commits.md`, plus the PR title check in CI)
- [x] **P0-02** Docker Compose local stack (Postgres, Redis, MinIO, Mailpit). (`docker-compose.yml`)
- [x] **P0-03** CI: typecheck, lint, unit, API, e2e (Playwright), build, container images; preview deploys. (`.github/workflows/`, `Dockerfile`)
  - The image is built in CI but not pushed to a registry yet.
  - Preview deploys are ready but need Railway PR environments turned on (see above).
- [x] **P0-04** Database: Prisma schema for platform + identity + config tables, RLS policies with transaction-local tenant context, separate DB roles, migration pipeline. (`packages/db`)
  - A test fails if any table with a `tenant_id` column lacks RLS.
- [x] **P0-05** Auth: global accounts + tenant memberships, login, logout, organisation picker, sessions, password reset, invite acceptance, terms acceptance, lockout, rate limiting, audit events. (`apps/api/src/modules/auth`, `people`)
- [x] **P0-06** Login page with demo credentials panel and autofill (gated by `DEMO_MODE`), demo guard rails (locked credentials, captured outbound email).
- [x] **P0-07** Tenancy: tenant resolution, tenant context middleware, platform-admin bootstrap CLI (create tenant, set plan/entitlements). (`withTenant`, `pnpm cafm`)
- [x] **P0-08** RBAC: permission registry, roles, scopes, API guards, `can()` helper in UI, no-privilege-escalation rule. (`packages/shared/src/permissions.ts`, `apps/api/src/core`)
- [x] **P0-09** Entitlements model and `feature()` gating, including plan limits on custom fields and full users. (`packages/shared/src/entitlements.ts`)
- [x] **P0-10** Config engine v1: field definitions + custom field storage/validation, numbering sequences, config versioning (every change stored as a version). (`packages/config-engine`, `/api/config`)
  - API only. The settings screens come with the Phase 1 admin console.
- [x] **P0-11** App shell: navigation, command palette, theming (light/dark), user menu, notifications bell, responsive layout, i18n framework (en-GB). (`apps/web/app/(app)/shell`)
- [x] **P0-12** Design system in code: icon sprite and the core components, matched against the screen catalogue. (`packages/ui`)
  - Uses the mockups' component stylesheet, not a Tailwind theme (ADR 0009).
  - Phase 0 built the components the shell and sign-in pages need. The rest of doc 11's components arrive with the screens that use them.
- [x] **P0-13** Audit log infrastructure; outbox + worker skeleton. (`apps/worker`)
- [x] **P0-14** Deterministic demo seed + nightly reset job. (`packages/db/src/seed.ts`, `demo-reset.ts`)
  - The reset runs once Redis exists on Railway.
- [x] **P0-15** ADRs 0001–0008 reviewed and confirmed (written during planning), plus ADR 0009. (`docs/adr/`)

**Done when** you can open the demo site, click "Super User" under demo accounts, sign in, see the app shell, and every API call is tenant-isolated and permission-checked, with automated tests proving it. **Met:** checked on the live demo on 21 Nov 2026. 121 unit and API tests and 59 e2e tests pass.

### Phase 1 · Core CAFM MVP

- [x] **P1-01** Location hierarchy + site map; UK bank holiday calendars by nation; QR codes and label printing.
  - [x] **P1-01a** Tenant-scoped location hierarchy, site access rules and API. ([API guide](locations.md))
  - [x] **P1-01b** Searchable hierarchy and site detail, with site management in the app shell.
  - [x] **P1-01c** Site business hours, jurisdiction, UK bank holidays and custom closures for SLA clocks.
  - [x] **P1-01d** Portfolio map and accessible site list with filters.
  - [x] **P1-01e** Location QR labels, printing and stable links for Helpdesk fault intake (P1-03).
- [x] **P1-02** Asset register, classes and attributes, "serves" relationships, tags, meters, warranties, attachments.
  - [x] **P1-02a** Asset classes with attribute templates, and the tenant-scoped asset hierarchy and API (location link, parent and child, plan limit, custom fields, audit). ([guide](assets.md))
  - [x] **P1-02b** Asset register and asset detail screens in the app shell (`assets-01-register`, `assets-02-detail`). ([guide](assets.md))
  - [x] **P1-02c** "Serves" relationships: the spaces and assets an asset serves, and impact lookup. ([guide](assets.md))
  - [x] **P1-02d** Tags (QR, barcode, NFC), label printing and stable scan links for Helpdesk (P1-03).
  - [x] **P1-02e** Meters and readings, with rollover handling.
  - [x] **P1-02f** Warranties with expiry alerts.
  - [x] **P1-02g** Attachments (photos and documents) on assets. ([guide](assets.md#attachment-storage))
- [x] **P1-03** Helpdesk: request catalogue, priority matrix, triage, portal, QR reporting, email-to-ticket (inbound mailboxes), queue, duplicate detection, CSAT. ([guide](helpdesk.md))
- [x] **P1-04** Reactive work orders: lifecycle, assignment (including contractors by magic link), SLA clocks and escalation, labour/parts/costs, checklists, photos, signatures, job-sheet PDFs.
  - [x] **P1-04a** Work order model and lifecycle: statuses and transitions, numbering, location and asset links, priority and SLA due dates from the request, convert a request into one or many work orders, API with audit and custom fields. ([guide](work-orders.md))
  - [x] **P1-04b** Work order list, detail and board screens in the app shell (`wo-01-list`, `wo-02-detail`, `wo-03-board`), and raising work from a Helpdesk request. ([guide](work-orders.md#screens))
  - [x] **P1-04c** Assignment to people and to contractors, with a magic link so a contractor can update the job without an account. Teams are not built yet. ([guide](work-orders.md#contractors))
  - [x] **P1-04d** SLA clocks (response, attend, fix) with pause reasons, breach alerts and escalation. Escalation chains are fixed (assignee, then supervisors) until the workflow builder. ([guide](work-orders.md#sla-targets-pauses-and-alerts))
  - [x] **P1-04e** Labour, parts and sub-contract costs, and the cost total on the job, with a not-to-exceed limit. Mark-up and charge-out follow with Finance. ([guide](work-orders.md#costs))
  - [x] **P1-04f** Checklists (templates and written out, with required steps that hold back starting and completing), before and after photos, and customer and technician sign-off. ([guide](work-orders.md#checklists))
  - [x] **P1-04g** Job-sheet PDFs (`wo-04-job-sheet`), emailed to the requester. ([guide](work-orders.md#job-sheet))
- [x] **P1-05** PPM: task library, schedules (calendar + meter), generator, 52-week planner, compliance KPI.
  - [x] **P1-05a** Task library: maintenance task templates with steps, duration, skills, criticality and safety notes. ([guide](ppm.md#the-task-library))
  - [x] **P1-05b** PPM schedules (calendar and meter-based, fixed or floating) on assets, and the generator that raises PPM work orders ahead of the due date, each with the task's checklist. ([guide](ppm.md#schedules))
  - [x] **P1-05c** 52-week planner, forecast and overdue screens, the schedule and task library screens, and the compliance KPI (`ppm-01-planner`, `ppm-02-schedule`). ([guide](ppm.md#screens))
- [x] **P1-06** Mobile PWA for technicians (offline work packs, mutation queue sync, checklists, photos, signatures, scan) with OAuth tokens.
  - [x] **P1-06a** OAuth 2.0 + PKCE access and refresh tokens for the mobile PWA, with device list and revoke.
  - [x] **P1-06b** Offline work pack and delta sync API (my jobs, assets, checklists, locations; sync tokens).
  - [x] **P1-06c** Mutation queue API with idempotency keys and conflict handling (status, notes, time, checklist, meter reading).
  - [x] **P1-06d** PWA shell: manifest, service worker, IndexedDB store, offline banner, and My jobs and job detail screens (`mobile-01-technician-jobs`).
  - [x] **P1-06e** Checklists, photos and signatures captured offline, and the complete and sync screens (`mobile-02-technician-complete`).
  - [x] **P1-06f** QR scan to open an asset or job, accept or reject, and quick job or meter reading capture.
- [x] **P1-07** Notifications (in-app, email, push) with templates. ([guide](helpdesk.md))
- [x] **P1-08** List views: filters, saved views, bulk actions, kanban and calendar views.
  - [x] **P1-08a** Saved views: data model with RLS, shared or private, and the API with audit. ([guide](views.md))
  - [x] **P1-08b** View bar on the work order, asset, request and PPM lists: filters, sort, group, column chooser, saved and shared views.
  - [x] **P1-08c** Bulk selection and bulk actions (assign, status, priority) with per-row results.
  - [x] **P1-08d** Kanban and calendar layouts.
    - [x] Work orders: board (earlier) and calendar. ([guide](views.md#calendar-layout-on-work-orders))
    - [x] Calendar on planned maintenance schedules, and a board on requests. ([guide](views.md#board-on-requests))
- [ ] **P1-09** Super User admin console v1: users and invites, username-only accounts, roles matrix, teams, scopes, delegated admin, impersonation, modules on/off, terminology, branding (logo/colours), custom fields, SLA/calendars, categories, password policy, MFA enforcement, session timeout, audit log viewer.
  - [x] **P1-09a** Admin console shell, overview (licences, seats, changes, setup checklist) and Users and licences (invite, withdraw, change role, deactivate). ([guide](admin.md))
  - [x] **P1-09b** Roles matrix screen, teams, scopes and delegated admin.
    - [x] Roles matrix screen and teams (table, API, screen). ([guide](admin.md#roles-and-permissions))
    - [x] Scopes by site, and delegated admin: site access card on the users screen; people limited to sites manage only people inside them. ([guide](admin.md#site-access-and-delegated-admin))
    - [x] Scope by team: a role can limit people, requests and work orders to the person's own records and their teammates'. ([guide](admin.md#roles-and-permissions))
  - [x] **P1-09c** Impersonation ("view as user"), modules on and off, terminology.
    - [x] Modules on and off, and terminology, with their admin screens and the menu applying them. ([guide](admin.md#modules-and-navigation))
    - [x] Impersonation ("view as user"), audited, with a visible banner, read-only and limited to an hour. ([guide](admin.md#view-as-user))
  - [ ] **P1-09d** Branding, custom fields, SLA and calendars, categories screens.
    - [x] Branding: accent colour with contrast check, applied across the app. ([guide](admin.md#branding))
    - [x] Branding: sign-in message shown on the organisation's sign-in page. ([guide](admin.md#branding))
    - [x] Branding: logo and email sender name. ([guide](admin.md#branding))
    - [ ] Branding: custom domain and own sender address (owner: DNS and domain verification).
    - [x] Custom fields screen: list, add, edit and deactivate, with the plan limit. ([guide](admin.md#custom-fields))
    - [x] SLA targets and categories: service levels screen (reads the helpdesk matrix and request types; edit in the request catalogue). ([guide](admin.md#service-levels-and-categories))
    - [x] Business calendars screen: every site's hours, bank holidays and closures, with a link to edit. ([guide](admin.md#business-calendars))
  - [x] **P1-09e** Security settings: password policy, MFA enforcement, session timeout, and the audit log viewer.
    - [x] Password minimum length, longest sign-in and the MFA-required setting, with the screen. ([guide](admin.md#security-and-sign-in))
    - [x] Audit log viewer: newest first, search by event, details. ([guide](admin.md#audit-log))
    - [x] Audit log filters by person, record and date range, and CSV export. ([guide](admin.md#audit-log))
    - [x] MFA enforced at sign-in (with P1-12).
  - [x] **P1-09f** Username-only accounts. ([guide](admin.md#username-only-accounts))
- [x] **P1-10** Standard reports + role default dashboards (fixed widgets). ([guide](reports.md))
  - Reports for contractor performance, compliance status and asset history arrive with the modules that hold their data.
- [x] **P1-11** Import/export for locations, assets, users, PPM schedules.
  - [x] **P1-11a** CSV exports for locations, assets, people and PPM schedules. ([guide](import-export.md#exports))
  - [x] **P1-11b** Location import: template, validation preview, error report, apply and rollback. ([guide](import-export.md#importing-locations))
  - [x] **P1-11c** Asset import (same flow). ([guide](import-export.md#importing-assets))
  - [x] **P1-11d** People and PPM schedule imports. ([people](import-export.md#importing-people), [PPM schedules](import-export.md#importing-ppm-schedules))
  - [x] **P1-11e** Import screens with their mockup (`admin-14-import`): upload, check, error report, recent imports and undo. ([guide](import-export.md#the-screen))
- [x] **P1-12** MFA (TOTP). ([guide](admin.md#two-step-verification))
  - Authenticator app, recovery codes and the administrator reset are built. Passkeys come in Phase 2A.
- [ ] **P1-13** First design-partner tenants live, invoiced manually.

### Phase 2A · Comply

- [x] **P2A-01** Statutory compliance register, jurisdiction-aware UK templates, certificates, remedial actions, compliance matrix.
  - [x] **P2A-01a** Data model and API: compliance types (versioned, jurisdiction-aware templates), requirements per location or asset, certificates, remedial actions, with RLS, permissions, entitlement, audit and cross-tenant tests. ([guide](compliance.md))
  - [x] **P2A-01b** Pre-built UK templates (gas, EICR, PAT, fire, legionella, asbestos, LOLER, PSSR and more) and the demo data.
  - [x] **P2A-01c** Requirement statuses (compliant, compliant with actions, due soon, overdue, not applicable), expiry alerts and work order generation ahead of due dates.
  - [x] **P2A-01d** Screens: compliance matrix, certificate detail, remedial actions (`compliance-01-matrix`, `compliance-02-certificate-ai`, `compliance-04-remedials`). AI extraction itself is P2A-11.
    - Left for later: discipline icons, region and jurisdiction filters and the bulk "Upload certificates" button on the matrix; the AI-read side of the certificate page (P2A-11).
- [x] **P2A-02** Inspections/audits builder, building rounds with checkpoints.
  - [x] **P2A-02a** Inspection forms, inspections, answers and scoring: data model, RLS and API. ([guide](inspections.md))
  - [x] **P2A-02b** Remedial actions from failed items, and scheduling inspections. ([guide](inspections.md))
  - [x] **P2A-02c** Building rounds and QR/NFC checkpoints: data model and API. ([guide](inspections.md))
  - [x] **P2A-02d** Screens: forms, carrying out an inspection, schedules, actions and rounds, including rounds on mobile (`mobile-04-inspections-contractor`). The form builder screen of `compliance-03-inspection-builder` is P2A-02e below.
  - [x] **P2A-02e** Inspection form builder as drawn in `compliance-03-inspection-builder`: a palette of question types, per-question logic (such as raising an action on a fail), scoring weights and preview on mobile. Rules raise an inspection action; raising a work order belongs to the automation rules of P2A-06. The meter reading and contractor phones of mobile-04 belong to their own items.
- [ ] **P2A-03** Contractor management, accreditations/insurance, auto-suspension, **contractor portal**, quotes/RFQ, contractor site sign-in.
  - [x] **P2A-03a** Contractor companies: directory with trades, coverage areas, rates, contacts, payment terms, preferred suppliers and permission-protected banking details; contractor users tied to a company; jobs linked to a company. Data model, RLS and API. ([guide](contractors.md))
  - [x] **P2A-03b** Accreditation and compliance: insurance (public liability, employer's liability, professional indemnity) and accreditations (CHAS, SafeContractor, Constructionline, Gas Safe, NICEIC and similar) with expiry, document requests, onboarding approval, auto-suspension on expiry and blocking new jobs for a suspended contractor. ([guide](contractors.md))
    - Left for later: contractors uploading their own certificates (the portal, P2A-03c); onboarding forms the contractor fills in.
  - [x] **P2A-03c** Contractor portal (`contractors-03-portal`): contractor users see their company's jobs, accept or decline, update status, upload photos and certificates, and see their own performance; one login across the organisations they work for.
    - [x] Jobs page: the company's jobs in four lists, accept, decline with a reason, move on, and a notice for documents running out. ([guide](contractors.md#the-contractor-portal))
    - [x] Upload certificates from the portal: sent for staff to accept, and counted only once they have. ([guide](contractors.md#the-contractor-portal))
    - [x] The performance tile on the portal. ([guide](contractors.md#scorecards))
    - [x] Photos from the portal: add before, after and other photos to an accepted job. ([guide](contractors.md#the-contractor-portal))
    - [x] Switching between organisations from inside the portal: a **Working for** row on My jobs. ([guide](contractors.md#the-contractor-portal))
  - [ ] **P2A-03d** Quotes and RFQ (`contractors-04-rfq`): ask one or several contractors to quote, quote by line with lead time and warranty, compare and award.
    - [x] Data model, RLS and API: requests, invitations, quotes by line, compare, award, and the company's own routes. ([guide](contractors.md#requests-for-quotes))
    - [x] Staff screens: request list, new request and comparison page with send, cancel and award (`contractors-04-rfq`). ([guide](contractors.md#requests-for-quotes))
    - [x] The portal quote form: a Quotes page and a form to send, replace or turn down a request. ([guide](contractors.md#requests-for-quotes))
    - [x] Emails to the companies on send and on award, and a note on the linked work order. ([guide](contractors.md#requests-for-quotes))
    - [ ] Turning an awarded quote into a purchase order (needs purchase orders, P2B-04); assigning the awarded company to the work order is done with the existing send-to-contractor action.
  - [x] **P2A-03e** Contractor site sign-in and sign-out, geo-fenced, with an induction check.
    - [x] Data model, RLS and API: site rules (geo-fence, induction), inductions, sign-in and sign-out, staff list and force sign-out. ([guide](contractors.md#site-sign-in))
    - [x] Screens: the portal sign-in page and the staff view of who is on site (`contractors-05-signin`, `contractors-06-onsite`). ([guide](contractors.md#site-sign-in))
    - [x] Screens to set a site's rule and record inductions (`contractors-07-siterules`). ([guide](contractors.md#site-sign-in))
  - [x] **P2A-03f** Performance scorecards (SLA %, first-time fix, quote accuracy, CSAT, compliance) and ranking for auto-allocation.
    - [x] Scorecard figures, overall score and ranking, worked out from the records, with the API for staff and for the contractor's own view. ([guide](contractors.md#scorecards))
    - [x] Screens: the scorecard tiles and columns on the profile and directory (`contractors-01-directory`, `contractors-02-profile`) and the performance tile in the portal. ([guide](contractors.md#scorecards))
    - Left for later: the monthly trend chart and the spend column of the mockups (no monthly history yet; spend needs P2B-04).
  - [x] **P2A-03g** Screens: contractor directory and profile with scorecard (`contractors-01-directory`, `contractors-02-profile`). ([guide](contractors.md))
    - Left for later: the scorecard, SLA, first-time fix, rating and spend columns and chart of the mockups (P2A-03f), the map view of the directory, and "Message" and "Raise job" on the profile.
    - Left for later: submitting invoices and self-billing (they need purchase orders and invoice matching, P2B-04), and the contractor marketplace (Phase 5).
- [ ] **P2A-04** **Permit to Work and RAMS** (moved forward from Phase 4: contractor work needs them).
  - [x] **P2A-04a** RAMS: risk assessments and method statements, review and approval, versions. Data model, RLS and API. ([guide](safety.md))
    - Left for later: contractors submitting from the portal and acknowledging a RAMS before a job starts (P2A-04d).
  - [x] **P2A-04b** Permit to Work: hot works, working at height, confined spaces, electrical isolation and roof access; issue, accept, suspend and close; conflict check. Data model, RLS and API. ([guide](safety.md))
    - Left for later: receivers and contractors accepting from the phone or portal (P2A-04d); permits are organisation-wide, not limited by site scope, and the conflict check matches the same location only, not its parent or child spaces.
  - [x] **P2A-04c** Lock-out/tag-out (LOTO) records on a permit. ([guide](safety.md))
  - [ ] **P2A-04d** Screens: permit to work (`safety-02-permit`), RAMS list and review, and the permit and RAMS link on a work order and in the contractor portal.
    - Built in batch 3: permit and RAMS lists, permit page and actions, request form, RAMS page and review actions, permits on a work order. Built in batch 4: writing a RAMS and editing its draft from the screen. Built in batch 5: contractor portal RAMS page and acknowledgement (data model, API, staff view of who confirmed). Built in batch 6: fire watch countdown and print view. Built in batch 7: Permits tab on the phone (list, permit page, online-only steps). Left: nothing known in P2A-04d except technician access on the phone (needs an owner decision, see the issue), then P2A-04 can be ticked.
- [ ] **P2A-05** Documents module (versions, expiry, previews, external sharing).
  - [x] **P2A-05a** Document library data model, RLS and API: folders, metadata, links to any record, document types with mandatory metadata and expiry or review dates, versions, check-in and check-out. Demo data. ([catalogue §14](plan/02-feature-catalogue.md))
  - [x] **P2A-05b** Library screens: folders and list, document page with versions, upload and check-in/out, mockup first in `design/mockups/screens/`.
  - [ ] **P2A-05c** In-browser preview (PDF, images, Office files) and expiry or review reminders.
    - Done: preview of images and PDF, and the daily expiry and review reminders (batch 3).
    - Left: Office file preview (needs a file converter service, an infrastructure choice); those files stay download-only.
  - [x] **P2A-05d** Document request workflows (ask a contractor for a certificate): request by email, upload from the portal, staff accept, overview of overdue requests and chasing.
  - [x] **P2A-05e** Secure external sharing with expiring links.
- [ ] **P2A-06** Workflow builder UI + automation rules + approvals engine; form designer. Includes configurable request and work order statuses, moved here from P1-09d because they need the workflow engine.
  - [x] **P2A-06a** Workflow definitions per record type (states, categories, moves with permissions and required fields): validation in the config engine, data model, RLS and API with versions and rollback. Batch 1.
  - [x] **P2A-06b** Configurable request and work order statuses: requests and work orders follow the saved workflow, with the current fixed statuses as the default.
  - [x] **P2A-06c** Workflow builder screen (mockup first in `design/mockups/screens/`).
  - [ ] **P2A-06d** Automation rules (when, if, then), test run, run history and loop protection.
  - [ ] **P2A-06e** Approvals engine: single, multi-stage, parallel and threshold-based, with delegation.
  - [ ] **P2A-06f** Form designer.
- [x] **P2A-07** Config history UI with diff and rollback; config export/import.
  - [x] **P2A-07a** Configuration history API: every stored version across kinds, who changed it, and what changed from the version before. ([guide](config-history.md))
  - [x] **P2A-07b** Configuration export as JSON (fields, reference numbers, workflows). ([guide](config-history.md))
  - [x] **P2A-07c** Configuration import with a preview of what would change, and rollback for reference numbers. ([guide](config-history.md))
  - [x] **P2A-07e** Rollback for asset classes and request settings (types, priorities, mailboxes, notification templates), which history shows read-only today.
  - [x] **P2A-07d** Screens: history with diff and rollback, and import and export (`admin-16-config-history`). ([guide](config-history.md))
- [ ] **P2A-08** Data retention policies, legal hold, DSAR export/erasure tools.
  - [x] **P2A-08a** Retention periods and legal holds: data model, RLS and API, with audit events. ([guide](admin.md#data-retention-and-legal-holds))
  - [ ] **P2A-08b** Purge job: delete data past its period, skip held records, audit each purge. ([guide](admin.md#data-retention-and-legal-holds)). Built: the nightly job for records, notifications and visits. Left: delete files held in object storage with their record (the worker has no storage client yet), and the audit log period is recorded but not purged because the app role can't delete audit events.
  - [x] **P2A-08c** Subject access request: export everything held about a person, and erasure with anonymisation where records must stay. ([guide](admin.md#data-retention-and-legal-holds)) API only; the screen is P2A-08d.
  - [x] **P2A-08d** Screens: retention, legal holds and subject access requests in Administration (mockup `admin-18-retention`). Known: a hold needs the record id pasted in; there is no picker.
- [ ] **P2A-09** Public REST API v1 + API keys + webhooks.
  - [ ] **P2A-09a** API keys: data model, RLS, management API, key authentication with scopes, expiry, revoking and a rate limit, and the first read endpoints (`/api/v1/me`, `/api/v1/assets`). ([guide](api.md)) Left: re-authentication and an email to Super Users when a key is made (doc 03), which needs a re-authentication step the app does not have yet.
  - [ ] **P2A-09b** Read endpoints for requests, work orders and sites, with OpenAPI 3.1 documentation.
  - [ ] **P2A-09c** Webhooks: endpoints, signing, retries with backoff, delivery log and SSRF protection.
  - [ ] **P2A-09d** Screens: API keys and webhooks in Administration (mockup first).
- [ ] **P2A-10** Passkeys (WebAuthn); SMS notifications; Teams/Slack notifications.
- [ ] **P2A-11** AI certificate reading (early AI feature, because it directly supports compliance).
- [ ] **P2A-12** **Cyber Essentials** certification.

### Phase 2B · Commercial Operations

- [x] **P2B-01** Contracts, SLAs, KPIs, performance deductions; schedule of rates.
  - [x] **P2B-01a** Contract register: client and supplier contracts, term, value, notice and break dates, covered sites, critical dates and renewal alerts. ([guide](contracts.md))
  - [x] **P2B-01b** Contract SLAs: priority matrix and clock per contract, jobs linked to the contract that covers their site. ([guide](contracts.md))
    - Left for later: a contract's own business hours (such as school hours and term dates) in place of each site's calendar.
  - [x] **P2B-01c** KPI framework and monthly scorecards, with exclusions (client-caused delay, force majeure). ([guide](contracts.md))
  - [x] **P2B-01d** Performance deductions: service credits, cap, dispute window and resolution. ([guide](contracts.md))
    - Left for later: year-to-date and quarterly scorecards, the client report PDF, and a client user who raises a dispute themselves (the FM provider edition).
  - [x] **P2B-01e** Schedule of rates: libraries (NHF, M3 or custom), items, and pricing jobs from SOR codes. ([guide](contracts.md#schedules-of-rates))
    - Left for later: quotes built from rates and charging jobs out to a client (finance, P2B-05), and comparing editions of a schedule.
  - [x] **P2B-01f** Screens: contract register and detail with the SLA editor, contract performance (`contracts-01-performance`) with the KPI scorecard and credits, and schedules of rates. ([guide](contracts.md))
    - Left for later: year-to-date and quarterly scorecards, the client report PDF, a contract's own business hours (school hours and term dates), and a search for places beyond the first 1,000 sites and buildings.
- [ ] **P2B-02** Scheduling & dispatch board, skills/qualifications, shifts/leave/on-call, timesheets.
- [ ] **P2B-03** Inventory & stores, van stock, tools and test-equipment calibration.
- [ ] **P2B-04** Procurement (requisition → PO → receipt → invoice match).
- [ ] **P2B-05** Finance: cost centres, budgets, quotes (with magic-link approval), job costing; Xero/QuickBooks/Sage connectors.
- [ ] **P2B-06** Keys register.
- [ ] **P2B-07** Configurable dashboards.
- [ ] **P2B-08** Communications: broadcast messages, announcements, knowledge base, surveys.
- [ ] **P2B-09** Requester appointment self-booking.
- [ ] **P2B-10** Basic platform admin UI (tenants, plans, overrides, support-access grants).

### Phase 3 · Workplace & Sustainability

- [ ] **P3-01** Floor plans (DWG/DXF/PDF → SVG; IFC viewer), space inventory, allocation, chargeback, occupancy analytics, stacking/blocking and scenarios, wayfinding.
- [ ] **P3-02** Room/desk/resource booking + Microsoft 365/Google calendar sync + check-in + room panels.
- [ ] **P3-03** Visitor management + kiosk + evacuation roll-call.
- [ ] **P3-04** Moves (MAC).
- [ ] **P3-05** Planned outage management (uses floor plans and "serves" relationships).
- [ ] **P3-06** Energy & sustainability: meters, readings, bills, AMR import, carbon (Scope 1–2–3), SECR/ESOS packs, waste.
- [ ] **P3-07** IoT ingestion, device registry, alert rules → auto work orders, condition-based PPM.

### Phase 4 · Enterprise Depth & Sector Packs

- [ ] **P4-01** Real estate & leases, critical dates, service charges, IFRS 16 outputs.
- [ ] **P4-02** Condition surveys → backlog → capital planning & lifecycle forecasting.
- [ ] **P4-03** Asset depth: depreciation and valuation, FMEA/RCM library, BIM/COBie import.
- [ ] **P4-04** Route optimisation for dispatch; punch-out catalogues and framework call-offs in procurement; CIS domestic reverse charge in client billing.
- [ ] **P4-05** Projects & minor works (Gantt, CDM, snagging, defects liability, handover/COBie).
- [ ] **P4-06** Health & safety: incidents, RIDDOR, investigations, CAPA, risk register, LOTO, lone worker, insurance claims.
- [ ] **P4-07** Soft services: cleaning specs & audits (NSHC 2021), on-demand cleaning, guard tours, mail room, grounds, lost property.
- [ ] **P4-08** Fleet; business continuity.
- [ ] **P4-09** **Sector packs**: housing (Awaab's Law, HHSRS, Decent Homes, voids, TSMs, resident portal), healthcare (HTM, PAM, ERIC), education (GEMS, MAT reporting), retail, commercial property, public sector.
- [ ] **P4-10** **AI suite**: triage, nameplate recognition, job summaries, Ask-the-estate, anomaly detection, predictive maintenance, invoice OCR, auto-schedule suggestions, repeat-failure insights, meter-photo checks, survey comment themes.
- [ ] **P4-11** Report builder + scheduled report packs; BI connector.
- [ ] **P4-12** Multi-client FM-provider edition: client dimension, client portal, per-client branding, client billing, contract profitability.
- [ ] **P4-13** Building Safety Act golden thread.
- [ ] **P4-14** **Cyber Essentials Plus**; first CREST penetration test before the first enterprise go-live.

### Phase 5 · Commercialise & Scale (starts during Phase 4)

- [ ] **P5-01** **Stripe billing** live: plans, seats, add-ons, metered usage, VAT, dunning, customer billing portal; migrate manually invoiced customers.
- [ ] **P5-02** **Marketing site expansion**: build on the public homepage and demo CTA with product pages, pricing, sign-up, blog/SEO, comparison pages and cookie consent (PECR).
- [ ] **P5-03** Self-serve sign-up, trial, onboarding wizard, industry template packs, personal demo clone.
- [ ] **P5-04** Platform admin console complete: health, revenue metrics, global template publishing, announcements.
- [ ] **P5-05** Customer support desk: in-app help widget/chat, help centre, feature-request voting.
- [ ] **P5-06** SSO (SAML/OIDC), SCIM, IP allow-lists, custom domains, white-label, sandbox + config promotion, data residency (UK/EU).
- [ ] **P5-07** Native mobile apps (Expo) to App Store / Play Store; remote assist video.
- [ ] **P5-08** Integration marketplace, Zapier/Make/Power Automate connectors; contractor marketplace beta.
- [ ] **P5-09** Enterprise connectors: SAP, Oracle, Dynamics 365, HR systems, access control, Autodesk (CAD/BIM), CTI telephony.
- [ ] **P5-10** Digital twin view; cross-tenant benchmarking (opt-in).
- [ ] **P5-11** Welsh-language interface (first additional language).
- [ ] **P5-12** **ISO 27001** certification (ISMS started in Phase 3); G-Cloud listing.

### Every phase

The cross-cutting work in doc 08 (accessibility audit, performance and security review, docs, demo data) is part of each item's Definition of Done, not a separate tick.
