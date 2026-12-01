# Contracts and service levels

Contracts the organisation holds, with a client or with a supplier, and the service levels they promise. This guide covers the contract register, the times a contract sets for jobs, and the dates to watch (P2B-01a and P2B-01b). KPIs and scorecards, deductions, and schedules of rates follow in the same item. Needs the **Contracts and SLAs** feature (Professional plan and above).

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

## Screens

**Contracts & SLAs** in the side menu lists contracts with a search and filters, headline figures, and the dates to watch. A contract's page shows its term, value and monthly fee, the service levels as a matrix, the places it covers, its dates, who to call, and its documents. Managers add and edit a contract, set service levels and places on their own pages, and add, finish or remove dates. The page follows the layout of `contracts-01-performance`, apart from the KPI scorecard, which arrives with KPIs.

## Left for later

- Business hours of a contract's own (such as school hours with term dates) in place of each site's calendar. Jobs use each site's calendar for now.
- Removing a contract's documents from the screen. The API has it.
- Choosing places for a contract lists up to 1,000 sites and 1,000 buildings. There is no search for more yet. The list of contracts shows up to 500.
- Renewing a contract (rolling the end date on by a term) as one step.
