# Inspections and audits

Inspection forms and inspections, built in batches. This guide covers the data model and API (P2A-02a), and remedial actions and schedules (P2A-02b). Building rounds and the screens follow.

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
