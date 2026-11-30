# Compliance register

The statutory compliance register records what has to be checked, where, how often and by whom, and the certificates and remedial actions that evidence it. It is Phase 2A item P2A-01; this page covers the data and API (P2A-01a), the UK type library with demo data (P2A-01b), statuses and alerts (P2A-01c) and the screens (P2A-01d).

Everything is per organisation. Compliance types are copied into each organisation and edited there, never shared.

## Concepts

- **Compliance type**: a kind of check, such as gas safety or a fire risk assessment. It carries the legislation behind it, the nations it applies to (England, Wales, Scotland, Northern Ireland, or all four when none is chosen), how often it repeats in months, how many days before the date to warn, whether it applies to a place or to an asset, and which results a certificate can record.
- **Requirement**: a type applied to one location, or to one asset at it, with a person responsible, a contractor's name and a first due date. A requirement can be marked **not applicable**, with a reason that is kept as evidence.
- **Certificate**: the evidence a check was done: when it was issued, when it runs out, the result, the reference and who issued it. A certificate that finds defects creates a **remedial action** for each.
- **Remedial action**: a defect to put right, with a severity (C1 danger present, C2 potentially dangerous, C3 improvement recommended, FI further investigation), a due date and a status (open, in progress, done or cancelled). If no due date is given it is set from the severity: C1 the day of the certificate, C2 and FI in 28 days, C3 in 180 days.

## UK type library

Fifteen ready-made types cover the usual statutory checks: gas safety, EICR, PAT, fire risk assessment, fire alarm, emergency lighting, extinguishers, legionella risk assessment, asbestos re-inspection, LOLER (lifts, lifting equipment and lifting accessories), PSSR, lightning protection and the energy performance certificate. Each carries its legislation for England, Wales, Scotland and Northern Ireland, a usual interval and the results it records. The intervals are common practice, not a legal minimum in every case, so check them against your own risk assessments and edit the copy. The definitions are in `packages/shared/src/compliance-library.ts`.

The demo organisation has the library installed, with requirements at Cardiff, Bristol and Manchester that show every status.

## Status

A requirement's status is worked out each time it is read, never stored, so a certificate that runs out turns the requirement overdue with nothing having to run.

| Status | When |
|---|---|
| Compliant | The newest certificate is in date and passed, and no remedial action is open. |
| Compliant with actions | In date, but remedial actions are still open. |
| Due soon | The date is within the type's warning days, or there is no certificate yet and the first due date is still ahead. Alerts and jobs for a first check wait until its due date is within the warning days. |
| Overdue | The certificate has run out, the last check failed, or there is no certificate and the first due date has passed (or there is none). |
| Not applicable | Marked as such, with a reason. |

The newest certificate is the one with the latest issue date. A certificate runs to its own expiry date, or, when it has none, to the type's frequency after it was issued. A requirement with no certificate is never called compliant.

## API

All under `/api/compliance`. Reading needs `compliance.read`, changing needs `compliance.manage`, and every call needs the Compliance certificates feature (Starter plan and above). People limited to some sites only see and change requirements at those sites.

| Call | Does |
|---|---|
| `GET /types/library`, `POST /types/library/install` | List the UK library and copy entries into the organisation (all, or the `keys` given). Types it already has are skipped, even if renamed. |
| `GET/POST /types`, `PUT/DELETE /types/:id` | List, add, edit (with the version) and retire types. A type with active requirements can't be retired. |
| `GET/POST /requirements`, `GET/PUT/DELETE /requirements/:id` | The register. Filter the list by `locationId`, `typeId` and `status`. Removing takes it off the register and keeps its history. |
| `POST /requirements/:id/certificates` | Record a certificate, with its defects as `remedials`. |
| `POST /requirements/:id/remedials` | Add a remedial action by hand. |
| `GET /requirements/responsible-options` | Active people whose role can read compliance, for the responsible-person picker (needs `compliance.manage`). |
| `GET /remedials` | Remedial actions across the register, filtered by `state` (open or closed) and `severity`. |
| `PUT /remedials/:id` | Change a remedial action's status. |

Every change is recorded in the audit log.

## Alerts and jobs ahead of due dates

A background job runs every morning at 06:30 UK time and, for each organisation with the Compliance certificates feature, looks at every active requirement that is not marked not applicable, whose type is active and whose place is open.

- **Alerts.** A requirement that is due soon or overdue sends a notification to the person responsible. With nobody responsible, it goes to active people whose role can manage compliance and who can see the place. One notice goes out per person, requirement, due date and state, so nothing repeats each day, and a requirement that moves from due soon to overdue is announced again.
- **Jobs.** If the organisation also has work orders, a requirement that is due soon or overdue gets a work order of type compliance, with the type's name and the place or asset in its title and the legislation and contractor in its description. It is left logged for someone to assign, because the person responsible is accountable for the requirement and not always someone who does jobs. Overdue checks are raised at priority 2 and due-soon ones at priority 3, and the fix-by time is the end of the due day at the site. One job is raised per requirement and due date, and none while an earlier one is still open, so a finished job that was not followed by a certificate does not come back every day. Recording the certificate moves the due date on.

## Certificate files

A certificate can keep its scan or photo as evidence: JPEG, PNG, WebP or PDF, up to 8 MB, up to 20 files per certificate. Files use the same storage as asset documents (see [Assets](assets.md#attachment-storage)), so they are scanned for malware and, outside the demo, held in the private bucket. A file is visible to anyone who can see the requirement's place and asset. Adding one needs `compliance.manage`, and is refused (422) once the requirement has been removed from the register, as recording a certificate is. The files already kept stay readable. A file can't be removed yet. Sending the same file again does not add a second copy.

| Call | Does |
|---|---|
| `GET /certificates/:id/attachments` | The files kept with the certificate, newest first. |
| `PUT /certificates/:id/attachments` | Keep a file (multipart, field `file`). |
| `GET /certificates/:id/attachments/:fileId` | Download it. |

The requirement's certificates carry a `fileCount`. On the matrix, the **Evidence missing** tile counts requirements whose newest certificate has no file kept.

## Not built yet

Reading certificates with AI (P2A-11), which fills in the dates and results from the file. When the Documents module (P2A-05) arrives, certificate files can also be filed there.

## Screens

`/app/compliance` shows the **matrix** (sites down the side, checks across the top, the most pressing status where they meet, each cell labelled in words as well as colour), the **register** (filter by status) and **remedial actions** (open or closed). Each requirement has a page at `/app/compliance/<id>` listing its certificates and actions. Each certificate opens at `/app/compliance/<id>/certificates/<certificateId>`, with its details, the remedial actions it raised and its files. The screens read the API above, so the data scope and permission checks are the API's. Recording a certificate and closing an action are done from the requirement page.

`/app/compliance/new` adds a requirement (check, place, an asset when the check applies to assets, contractor, first due date, or "does not apply" with a reason). The pickers list the first 100 places and assets the person can see. The **Calendar** view lists requirements by the month they fall due, with overdue first. **Export evidence pack** downloads the register with each newest certificate, and how many files are kept with it, as a CSV.

`/app/compliance/<id>/edit` (managers only) changes a requirement's contractor, first due date and notes, or marks it as not applicable with a reason. The check and place stay fixed, and the person responsible is kept as it is until a picker is added. An edit made from an out-of-date page is refused with a message to reload.
