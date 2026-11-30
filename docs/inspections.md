# Inspections and audits

Inspection forms and inspections, built in batches. This guide covers the data model and API (P2A-02a), and remedial actions and schedules (P2A-02b), and building rounds with checkpoints (P2A-02c). The screens (forms, starting and carrying out an inspection, schedules, actions, rounds and the phone walk) are described under Screens.

## Forms

An inspection form (`/api/inspections/templates`) has sections of questions. Each question has a stable `key`, a label and a kind:

| Kind | Answered with | Scored |
|---|---|---|
| `pass_fail` | pass, fail or N/A | yes, a pass earns the question's weight |
| `yes_no` | yes, no or N/A | yes, a yes counts as a pass |
| `choice` | one of the question's `options` (2 to 20) | no |
| `number` | a number, with an optional expected range (`min`, `max`) and `unit` | no |
| `temperature` | a number, as above (a unit such as °C) | no |
| `text` | a note | no |
| `date` | a real date, stored as `YYYY-MM-DD` | no |
| `asset_scan` | the code read from an asset's label, kept as the note | no |
| `photo` | one or more photos | no |
| `signature` | a drawn signature, kept as a photo | no |

A question can be required, can allow N/A, can carry a weight, can demand a note when it fails (`evidenceOnFail`), and can carry `guidance`, the help text shown to the person answering. Forms are scored one of three ways: `none`, `pass_fail` (any failed question fails the inspection) or `score` (weighted points compared with the pass mark).

### Show-if and rules

- **Show-if.** `showIf: { key, equals }` shows a question only while an earlier pass or fail, yes or no, or multiple choice question has that answer. A hidden question is skipped: it is never required, scored or counted, whatever was recorded for it before.
- **Rules.** A question can have up to eight `rules`, each for one answer (`when`: the answer, one of the options, or `out_of_range` for a reading outside its range). A rule can ask for a photo (`requirePhoto`) or a note (`requireNote`) before the inspection can be completed, raise an action (`raise: { priority, category }`), and tell the people who manage inspections (`notify`). A rule has to do at least one of these, and a form with a rule for an answer its question can't have is refused.
- A reading outside its range is allowed and recorded, so a real fault is never blocked. It only sets off its rule.
- **Actions.** Completing raises an action for each failed question (medium priority, as before) and for each answer whose rule says to raise one, at that rule's priority and due after that priority's days (urgent 1, high 7, medium 14, low 30). The category goes at the start of the description.
- **Notifying.** `notify` makes a notification for each active member whose role can manage inspections and who can see the place, except the person who completed it. It is made once per question and person.

### Drafts and versions

`PUT /templates/:id/draft` saves an edit without publishing it (against the published form's `version`, so it can't be saved over a form published since). The published form, and every inspection started from it, is unchanged. Only people who manage inspections see the draft. `POST /templates/:id/publish` (with the `version`) makes the draft the published form as the next version, checks it again, and clears the draft. `DELETE /templates/:id/draft` discards it. Editing a form with `PUT /templates/:id` publishes straight away and replaces any draft. Inspections already started keep the copy of the form they were started from.

### Photos and signatures

Files for a question are kept with the inspection at `/api/inspections/:id/items/:key/attachments` (list, `PUT` to add, `GET /:fileId` to download, `DELETE /:fileId`). Reading needs `inspections.read`. Adding and removing need `inspections.perform`, and only the assignee or a manager, and only until the inspection is completed or cancelled. They are JPEG, PNG or WebP, up to 8 MB, up to 20 for a question, scanned and stored like other attachments. A `photo` or `signature` question counts as answered once it has a file. `GET /api/inspections/:id` returns the files of each question as `files`.

## Inspections

`/api/inspections` creates an inspection of a place (and optionally an asset in it) from a form, with an optional assignee and date. The first answer saved starts it. Completing it checks that every required (and shown) question is answered, every photo or note a rule asks for is there, and every failed question that needs evidence has a note, then records the outcome and score. A completed or cancelled inspection is read-only. Every change carries the `version` you last saw, and a stale one gets a 409.

## Actions

Completing an inspection raises an action for each failed question (`/api/inspections/actions`). It is titled "Put right: <question>", carries the inspector's note, has a medium priority and is due 14 days later. Raising is safe to repeat: a question has at most one action per inspection. A manager can also add an action by hand (`POST /api/inspections/actions`, optionally tied to a question), choose its priority (low, medium, high, urgent, due in 30, 14, 7 or 1 days unless a day is given), give it to someone who can carry out inspections, and reopen it.

An action is open, in progress, done or cancelled. The person it is given to, or the assignee of its inspection, can move it along and write a closing note. Only a manager can change its title, priority, due day or owner. Closed actions are read-only for everyone but a manager, and no action can be added to a cancelled inspection. Actions also come back with an inspection's detail.

## Schedules

A schedule (`/api/inspections/schedules`) repeats a form at a place, and optionally an asset, every number of days, weeks, months or years from a start date, with an optional end date and a lead time (0 to 90 days, 7 by default). The worker runs hourly and raises an inspection for every due day that falls from today to the end of the lead time, with the schedule's assignee if they are still active and their role can carry out inspections. Creating or editing a schedule raises what is already within the lead time, so the work shows at once.

- Due days are worked out from the start date, so a late run never moves them, and a schedule that started on the 31st falls on the last day of shorter months.
- A due day is raised once. A cancelled or finished inspection is not raised again, and past days are not raised.
- One run raises at most 12 days for a schedule, which stops a daily schedule with a long lead flooding the list.
- Switching a schedule off (edit with `active: false`) or retiring its form stops new inspections. Existing ones stay, and a schedule can still be switched off after its form is retired.
- Changing a schedule's dates does not remove inspections already raised for the old days. Cancel those by hand.

The start and schedule forms offer an optional asset and an optional person. The asset list follows the chosen place and shows only assets in that exact place (the assets list also returns those in places below it, which the API refuses for an inspection).

## Building rounds

A building round (`/api/inspections/rounds`) is a route of checkpoints at a place, such as an evening walk of a site. Each checkpoint has a label, optional instructions, an optional place or asset, and whether it must be scanned (`required`). Managers (`inspections.manage`) design rounds and are the only people shown a checkpoint's **code**, which is what its printed QR label or NFC tag carries. The label holds `fmstead:chk:<code>`, and the prefix is optional when a code is sent.

- Editing a round keeps a checkpoint's code if the edit sends its `id`, so printed labels keep working. A checkpoint left out of an edit is retired (it stays on record with its scans), and one without an `id` is new. The order sent is the walking order.
- `GET /api/inspections/rounds/assignees` (`inspections.manage`) lists the people a round can be given to, for the picker on the round forms.
- A round can be given to someone who can carry out inspections. Then only they, or a manager, can walk it. A round can be switched off with `active: false`, and then it cannot be started.

### Walking a round

`POST /api/inspections/rounds/:id/runs` starts a walk (`inspections.perform`). The checkpoints are copied onto the walk, so editing the round never changes a walk in progress. Starting again while a walk is open returns that walk, so a retry is safe.

`POST /api/inspections/rounds/runs/:runId/scans` records a stop with a `method` of `qr`, `nfc` or `manual`, and an `outcome` of `ok` or `issue`. A scan names the checkpoint by its `code`. A label that will not read can be entered by hand (`manual`) by naming the `checkpointId` and writing a note. An `issue` needs a note. A checkpoint is scanned once in a walk, so a repeat changes nothing, except that an `issue` sent after a clean scan is kept so a problem is never lost. A code from another round or another organisation is refused.

`POST .../complete` finishes the walk once every required checkpoint is scanned, and answers 422 with the missing ones otherwise. `POST .../abandon` stops a walk that will not be finished. The scans made stay on record either way. Both take the walk's `version`.

People limited to their own records see only the walks they made, and only the walker (or a manager) can add scans or finish a walk. Starting, finishing and abandoning a walk, and any scan that is an issue or typed in by hand, are written to the audit log. Ordinary scans are not, because there are many.

## Who can do what

- `inspections.read`: see forms and inspections in the sites you can access.
- `inspections.perform`: record answers and complete an inspection (the assignee, or a manager).
- `inspections.manage`: design forms, create, and cancel inspections.

FM managers and Compliance officers manage; planners and technicians perform; auditors read. The feature needs the Professional plan or above (`compliance`).

## Choices made

- Pass or fail scoring fails the whole inspection on any failed question. Scored forms use weights against the pass mark (default 80%).
- Inspections can only be created in places the person can access.
- An inspection can only be assigned to someone whose role allows inspections and who has access to its location.
- Each question can appear once in a single save of answers.
- Failed questions raise a medium-priority action due in 14 days. Managers can change the priority.
- Schedules are switched off, never deleted, so the inspections they raised keep their link.
- A checkpoint's code is shown to managers only, because anyone who holds it could prove a visit from elsewhere. Checkpoints are retired, never deleted.
- A hand-typed checkpoint needs a note, so a visit proved without a scan is visible as such.
- A scan is recorded at the time the server receives it. Offline scanning with the phone's own clock comes with the mobile screens.

## Screens

Under **Inspections & audits** in the side menu (Professional plan and above, needs `inspections.read`):

- `/app/inspections` lists inspections, filtered by status or "Assigned to me". Each row opens the inspection.
- `/app/inspections/new` (managers) starts an inspection from a form and a place, with an optional date. The form is copied onto it.
- `/app/inspections/[id]` shows the questions. Someone who can carry out inspections answers them (pass, fail, yes, no, not applicable, a choice, a number or temperature with its expected range, a note, a date, a scanned asset code, photos, or a drawn signature), saves, and completes. A question with a show-if appears only once the answer it depends on is given. When an answer sets off a rule, a line says what it needs ("This answer needs a photo and a note. An action will be raised (high)."), and the photo box or note box appears. Completing is refused until the photos, notes and signatures the form needs are there, and the message names the questions still missing something. Completing saves first, says which required questions are missing, and lists the actions raised for failed questions. A manager can cancel it. A completed or cancelled inspection is read-only.
- `/app/inspections/forms` lists forms. `/app/inspections/forms/new` and `/app/inspections/forms/[id]` (managers) open the form builder, in three panes as drawn in `compliance-03-inspection-builder`:
  - **Question types** (left): add a pass or fail, yes or no, multiple choice, number, temperature, text, photo, signature, asset scan or date question, or a section. A new question goes after the chosen one.
  - **The form** (middle): the sections and their questions. Each shows its type and what its show-if and rules do ("On fail: photo required + raise high action (Fire doors) + notify managers"). Move a question up or down, remove it, add a question to a section, or add a section. The form's name, discipline and how it is marked (not marked, fails if any question fails, or scored against a pass mark) are at the top.
  - **Question settings** (right, stays in view while you scroll): the wording, response type, choices, expected range and unit, whether it is required, whether not applicable is allowed, whether a fail needs a note, the scoring weight, **Show only if** (an earlier pass or fail, yes or no, or multiple choice answer), **Logic** (rules: when the answer is X, require a photo, require a note, raise an action at a priority with a category, notify the people who manage inspections), and help text for the inspector. A new rule starts on the failing answer. If a choice a rule looks for is renamed or removed, the rule is kept and shown as "no longer available" (not quietly deleted), and saving says so until it is pointed at an answer the question has. A reading outside its expected range is recorded and only sets off its rule.
  - **Preview on mobile** opens the form as it looks on a phone. Try answers to see show-if and the hints a rule gives. Nothing is saved, and photos and signatures are not kept in the preview.
  - **Save draft** (for a form that exists) keeps the edit without changing what inspections use. A banner says a draft is being edited and when it was saved, and **Discard draft** drops it. **Publish v<next>** makes it the next version (a new form is made with **Create form**). **Retire form** takes a form out of use. Everything is checked on the server, so a form with a rule for an answer its question can't have is refused with the reason.
  - Closing or reloading the page with edits that were not saved asks first.
  - A question's key is given when the question is added and never changes, whatever the wording becomes.

- `/app/inspections/actions` lists the things to put right, filtered by status or "Given to me". Someone who can carry out inspections moves an action along from the Status list and can add a closing note when closing it.
- `/app/inspections/schedules` lists recurring inspections with the next due day. Managers add one and switch one on or off.

- `/app/inspections/rounds` lists building rounds, with your walks in progress. Managers add a round at `/app/inspections/rounds/new` by naming its stops, one per line, in walking order. `/app/inspections/rounds/[id]` shows the stops (managers also see each stop's label code) and starts a walk.
- `/app/inspections/rounds/walks/[runId]` is the walk. Record a stop by typing or scanning its label code, or, when a label will not read, choose the stop and say why. Mark a problem with a note. Finish the walk once every required stop is scanned, or stop it.

A manager opens **Edit round** from a round to rename it, change its place, switch it off, and add, remove, reorder or mark stops optional. A stop that stays keeps its label code.

Without signal, a stop recorded on the walk is saved on the phone (in the `cafm-mobile` store, so signing out deletes it) and sent when the connection returns. The walk lists how many are waiting, and Finish walk stays off until they are sent. Sending a scan twice is safe, because the server ignores a stop it already has. A scan the server refuses is dropped and the reason shown. The time recorded is when the scan is sent, not when it was made.

### On the phone

The phone app at `/m` has a **Rounds** tab for anyone who can see inspections (hidden when the plan has no Inspections feature). It follows the `mobile-04-inspections-contractor` mockup.

- `/m/rounds` lists the walks you have open (tap to carry on) and the active rounds you can start. A round given to someone else is only offered to them and to managers. Starting one opens it straight away, or returns to the walk already open.
- `/m/rounds/[runId]` is the walk in the phone layout: the place and "n of m checkpoints" above the round's name, a progress bar, a card for each stop (a tick and the time once recorded, a problem marked, "Not yet" otherwise) and the same Record a stop form as the desktop walk, with the bottom tabs underneath.
- Stops recorded without signal are kept on the phone and sent later, as on the desktop walk. The two pages themselves need a connection to open: only the scans are kept offline.

The desktop walk at `/app/inspections/rounds/walks/[runId]` is unchanged.

### Left for later

Meter readings and the contractor app in the `mobile-04-inspections-contractor` mockup belong to the meter and contractor items. A rule raises an inspection action, not a work order: raising work orders from answers belongs to the automation rules of P2A-06.
