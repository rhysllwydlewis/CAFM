# Contracts and service levels

Contracts the organisation holds, with a client or with a supplier, and the service levels they promise. This guide covers the contract register, the times a contract sets for jobs, and the dates to watch (P2B-01a and P2B-01b), and KPIs, monthly scorecards, exclusions and service credits (P2B-01c and P2B-01d). and schedules of rates with pricing jobs from them (P2B-01e). Needs the **Contracts and SLAs** feature (Professional plan and above).

## Who can see them

- `contracts.read` (FM Manager, Finance, Executive, Auditor, and the Administrator and Super User roles) sees contracts. `contracts.manage` (FM Manager, Administrator, Super User) adds and changes them.
- Contracts belong to the organisation, not to a place. So they are for people who can see every site: someone limited to some sites gets a refusal, because they would see, or change, a contract covering places they cannot see.
- The job page names the contract of a job only to people who may see contracts, which means holding `contracts.read` and seeing every site. Everyone else sees nothing about it.

## The register

`/api/contracts` lists contracts (filter by `kind`, `state` or `q`), `POST` adds one and `PUT /:id` changes it (with the contract's `version`, so a stale edit is refused). A contract has:

- a **number** (CON-0001), a name, the **kind** (`client` or `supplier`), the other party by name, and a reference.
- a **status**: draft, active or terminated. A draft becomes active, and an active contract can be terminated. Nothing goes back, a terminated contract can't be changed, and the kind can only be changed while it is a draft.
- the **term**: start and end dates (no end date means it runs on), an optional break date, the notice period in days, and whether it renews by itself (which needs an end date). Renewing is a reminder, not an automatic extension: the dates and alerts say "Renews", but the end date only moves when someone changes it. Once the end date passes the contract is shown as ended and its service levels stop applying to new jobs, so change the end date when it renews.
- the **value a year** in whole minor units (pence) and the currency, up to 20 million. A month's fee is a twelfth of it.
- a scope, who looks after it (an active member; one who has since left stays named until changed), and who to call when a service level is missed.
- **documents**: the signed copy, variations and letters, kept at `/api/contracts/:id/attachments` like other files (images and PDF, up to 8 MB, scanned).

Where a contract stands is worked out from its status and dates, never stored: _Draft_, _Not started_, _Active_, _Ending soon_ (inside its notice period), _Ended_ (past its end date) or _Terminated_.

## Service levels

The four priorities are called "P1 Emergency", "P2 Urgent", "P3 Routine" and "P4 Planned" until an organisation names them in its own words. Under **Administration → Terminology** (the `settings.manage` permission: Administrator and Super User) each priority has a name of its own, such as "Category A" or "Priority 1: 2 hour response", to match its policies and contracts. The names belong to the organisation, not to one contract, so they are not edited on a contract's page (the service levels page links to Terminology for people who may change them). The name is used wherever the priority shows: contract service levels, the work order and Helpdesk lists and pages, the planned maintenance forms and schedules, the reports, the requester portal and the phone app, and the job sheet and contractor emails. The page a contractor opens from an emailed link shows only the priority's number.

`PUT /api/contracts/:id/service-levels` sets the times the contract promises for each of the four priorities: respond, attend and fix, in minutes, with whether the clock runs in each site's opening hours or round the clock. Attending can't be due before responding, and a fix can't be due before attending. A priority left out is not set.

`PUT /api/contracts/:id/locations` sets the places the contract covers. Each covers everything inside it.

### How a job gets its times

When a request or a job is raised at a place, the organisation's priority matrix works out the priority. If a **client** contract that is active that day covers the place (or somewhere above it) and has a row for that priority, the contract's times are used in place of the matrix's. Otherwise nothing changes.

- Several contracts: the one covering the nearest place wins (a contract for one building beats one for the whole estate), then the one that started last.
- The contract is fixed on the request and the job when they are raised, and a job raised from a request keeps its request's times and contract. Changing or ending a contract later never rewrites jobs already raised. Changing a job's impact or urgency, or pausing it, uses the contract it already has.
- A plan that no longer includes contracts (after a downgrade) stops contracts setting times. The contracts stay on the register.
- Supplier contracts, drafts, contracts not yet started and ended ones never change a job's times. A supplier contract is for the register, its dates and (next) its performance. Matching a supplier contract to the jobs its contractor does needs contractor records, which come with P2A-03.

## Dates to watch

A contract has dates that matter: the last day to give notice (the end date less the notice period), the end of the term, a break and the last day to give notice of it, and any date added by hand (`/api/contracts/:id/dates`: a price review, an insurance renewal) until it is marked done. `GET /api/contracts/critical-dates?days=120` lists them across every contract, nearest first.

Every morning (6:45, UK time) the worker tells the person who looks after each active contract, or the people who manage contracts when nobody is named or that person can no longer see contracts, when a date is 90, 60, 30, 14 and 7 days away and once it has gone by. Only people who can see every site are told. There is one notice per person, date and stage, so a missed day is caught up and nothing is repeated.

## KPIs and monthly scorecards

A contract is held to a list of **KPIs** (`/api/contracts/:id/kpis`, up to 40). Each has a name, a target, what it measures, and optionally a credit of its own (see below). What it measures is one of:

| Measure | Worked out as |
|---|---|
| Jobs responded to in time | Of the jobs whose response was due in the month, the share answered by their time. |
| Jobs attended in time | The same for attendance. A job finished with no arrival recorded counts as attended when it was finished. |
| Jobs fixed in time | The same for the fix (completed by its time). |
| Planned maintenance done on time | Of the planned visits due in the month, the share completed by their day, plus any `graceDays`. Can be narrowed to some criticalities (such as statutory). |
| Customer satisfaction | The average rating (1 to 5) of requests rated in the month. |
| A figure typed in | For anything that cannot be worked out (calls answered, first-time fix). Typed in on the scorecard each month. |

The job measures can be narrowed to some priorities (such as only P1). A job counts only once its time has come: one not yet due and not yet done is left out. The times already include any pause for a reason that stops the SLA clock. Cancelled jobs are left out.

**Which jobs belong to a contract.** Jobs linked to it (set when they were raised, see above), and, for a client contract, other jobs (such as planned maintenance) at the places it covers that no contract has claimed, raised after it began. A supplier contract counts only jobs linked to it, because the jobs at a place are not all one supplier's. Planned, inspection and compliance jobs are not linked to a contract when they are raised, so a client contract counts them by their place.

`GET /api/contracts/:id/scorecards/2026-10` returns a month's scorecard: each KPI's target, figure, how many jobs were counted, the jobs that missed it with the reason (up to 50), how many were left out by exclusions, the trend over the last six months, and what the credits would be. An open month is worked out from the jobs as they stand every time it is read. Months whose result has been kept (finalised) feed the trend.

## Exclusions

Work can be left out of the measures, always with a reason: one job (a delay the client caused) or every job raised in a run of days (force majeure), `/api/contracts/:id/exclusions`. An excluded job is removed from the count, and the scorecard says how many were left out. Exclusions can be removed until the first month of the contract has been finalised, after which a finalised month's figures could no longer be explained without them.

## Service credits (the performance mechanism)

`PUT /api/contracts/:id/mechanism` sets the **credit for each missed KPI** and the **cap**, both as hundredths of a percent of a month's fee (45 is 0.45%), and the **dispute window** in working days (England and Wales bank holidays are skipped). A contract with no credit set has no credits. A KPI can set its own credit, or switch off credits for itself.

**Finalising a month** (`POST /api/contracts/:id/scorecards/2026-10/finalise`) is for a month that has ended. It needs every typed-in figure to be given. It keeps each KPI's figure and the jobs behind it, and proposes a credit for each missed KPI that can cost one: the KPI's own rate or the contract's, as a share of the month's fee (a twelfth of the year's value, kept with the month), in the order the KPIs are listed, never taking the month's total past the cap. Each credit carries the words that explain it. A month can't be finalised while a planned visit is still inside its grace period (the scorecard shows how many, as `pendingVisits`). Jobs with a stopped SLA clock aren't counted as late, and every matching job is counted, however many there are. A finalised month keeps each KPI as it was measured (name, target and result), so editing or retiring the KPI later doesn't change it. A finalised month is not recalculated: changing a job or the contract afterwards rewrites nothing, and its typed-in figures can't be changed.

A credit moves through **proposed**, then **agreed**, or **disputed** (with the reason, within the window) and then **upheld**, **reduced** (to an amount below the proposed credit) or **waived** (with how it was settled). A dispute after the window has closed is refused. Who disputes (the client, in practice) is recorded by the contract manager for now, because client users arrive with the FM provider edition. Every step is in the audit log.

## Screens

The contract page now carries the monthly KPI scorecard of `contracts-01-performance` for a month you choose (the last month that has ended, by default): KPIs met, credits, each KPI with its target, figure, six-month trend line and result, a "Why" list of the jobs that missed it, a box to type in manual figures, and a button to finalise the month. Under it are the service credits (with agree, dispute and resolve) and the performance mechanism. Managers edit the KPIs, the mechanism and the exclusions on their own pages. **Schedules of rates** has its own list from the contracts page, with a page for each schedule (search, add and edit a rate, import a file) and a page to choose a contract's schedule.

## Schedules of rates

A **schedule of rates** (`/api/sor/libraries`) is a list of priced work an organisation keeps: an NHF or M3 schedule, or its own. It has a name, a source (`nhf`, `m3` or `custom`, which is a label for people), an edition, a currency and notes. **No schedule content is supplied.** The NHF and M3 schedules are licensed, so an organisation imports the rates it has the right to use. The demo has a schedule of made-up prices.

Each **rate** has a code (once per schedule), a description, a unit (each, m, m2, hour), the rate for one unit in minor units (up to a million pounds), an optional trade and category, and how it is recorded on a job (`labour`, `parts` or `subcontract`, the default). A rate can be retired, not deleted, so jobs priced from it keep pointing at it.

**Importing a file.** `POST /api/sor/libraries/:id/import` reads CSV with a first row naming the columns: `code`, `description`, `unit` and `rate` (in the schedule's currency, with that currency's decimal places: 48.90 or £1,250 in pounds, 1250 in yen), and optionally `trade`, `category` and `cost_kind`. Common headings (such as `price` or `uom`) are understood. Codes are matched without regard to case (A101 and a101 are the same code, in the editor and in an import). A code already in the schedule is updated; a new one is added. Every problem is reported with its line (a missing code, a rate that is not an amount, a repeated code) and nothing is saved while there is one. With `dryRun` it says only how many would be added, changed or left alone. Up to 5,000 rows a file and 20,000 rates a schedule. Rates are listed by code.

**On a contract.** `PUT /api/contracts/:id/rates` chooses the schedule a contract prices jobs from and an **uplift or discount** (up to 50% either way, in hundredths of a percent), in the contract's own currency, which can't be changed while the contract prices from a schedule. The schedule can't be retired while an unfinished contract uses it.

**On a job.** On the costs card of a job (people who can edit it and see costs), "Price from the schedule of rates" finds a rate by code or words (`GET /api/sor/items?q=tap&jobId=…`). For a job under a contract that prices from a schedule, the search looks in that schedule and shows the contract's rate beside the schedule's. Choosing one and saying how many (`POST /api/work-orders/:id/costs/from-sor`) adds a cost for that many at the rate, with the contract's uplift or discount when the contract prices from the same schedule. The cost keeps the rate, the code and the adjustment it was priced at, so changing the schedule later rewrites nothing. The job's not-to-exceed limit applies as for any cost, and a rate in another currency than the job's is refused.

Who can use them: seeing and managing schedules is for people with `contracts.read` and `contracts.manage` who can see every site (as for contracts). Looking rates up to price a job needs `costs.read`, and adding the cost needs `work_orders.edit`. The plan has to include contracts.

## Contract screens

**Contracts & SLAs** in the side menu lists contracts with a search and filters, headline figures, and the dates to watch. A contract's page shows its term, value and monthly fee, the service levels as a matrix, the places it covers, its dates, who to call, and its documents. Managers add and edit a contract, set service levels and places on their own pages, and add, finish or remove dates. The scorecard is described above.

## Left for later

- Business hours of a contract's own (such as school hours with term dates) in place of each site's calendar. Jobs use each site's calendar for now.
- KPI results for the year to date and for a quarter (a month at a time for now), and the client report PDF.
- A contract's margin and its renewal workflow.
- Quotes built from rates, and charging jobs out to a client (finance, P2B-05). For now a rate becomes a cost entry on the job.
- Retiring or deleting a rate in bulk, and comparing two editions of a schedule.
- Removing a contract's documents from the screen. The API has it.
- Choosing places for a contract lists up to 1,000 sites and 1,000 buildings. There is no search for more yet. The list of contracts shows up to 500.
- Renewing a contract (rolling the end date on by a term) as one step.
