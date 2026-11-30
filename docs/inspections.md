# Inspections and audits

Inspection forms and inspections, built in batches. This guide covers the data model and API (P2A-02a), and remedial actions and schedules (P2A-02b), and building rounds with checkpoints (P2A-02c). The screens (forms, starting and carrying out an inspection, schedules, actions, rounds and the phone walk) are described under Screens.

## Forms

An inspection form (`/api/inspections/templates`) has sections of questions. Each question has a stable `key`, a label, a kind and options:

- `pass_fail`: pass, fail or N/A.
- `yes_no`: yes, no or N/A (a yes counts as a pass when scoring).
- `number` and `text`: recorded, never scored.

A question can be required, can allow N/A, can carry a weight, and can demand a note when it fails (`evidenceOnFail`). Forms are scored one of three ways: `none`, `pass_fail` (any failed question fails the inspection) or `score` (weighted points compared with the pass mark). Editing a form never changes an inspection already started from it, because the form is copied onto the inspection when it is created. Retiring a form keeps past inspections and frees its name.

## Inspections

`/api/inspections` creates an inspection of a place (and optionally an asset in it) from a form, with an optional assignee and date. The first answer saved starts it. Completing it checks that every required question is answered and every failed question that needs evidence has a note, then records the outcome and score. A completed or cancelled inspection is read-only. Every change carries the `version` you last saw, and a stale one gets a 409.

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
- `/app/inspections/[id]` shows the questions. Someone who can carry out inspections answers them (pass, fail, yes, no, not applicable, a number or a note), saves, and completes. Completing saves first, says which required questions are missing, and lists the actions raised for failed questions. A manager can cancel it. A completed or cancelled inspection is read-only.
- `/app/inspections/forms` lists forms. `/app/inspections/forms/new` and `/app/inspections/forms/[id]` (managers) design one: sections of questions, each with an answer type, whether it is required, whether not applicable is allowed, and whether a fail needs a note, and how the form is marked. A question's key is made from its wording when it is first saved and never changes. A form can be retired from its page.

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

The inspection form builder is a form with sections and questions. The three-pane builder in `compliance-03-inspection-builder` (a palette of question types, per-question logic such as "on fail raise a job", scoring weights, preview on mobile) is tracked as P2A-02e and needs the form designer of P2A-06, and meter readings and the contractor app in the mobile-04 mockup belong to the meter and contractor items.
