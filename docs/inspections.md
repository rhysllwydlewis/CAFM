# Inspections and audits

Inspection forms and inspections, built in batches. This guide covers the data model and API (P2A-02a). Remedial actions, scheduling, building rounds and the screens follow.

## Forms

An inspection form (`/api/inspections/templates`) has sections of questions. Each question has a stable `key`, a label, a kind and options:

- `pass_fail`: pass, fail or N/A.
- `yes_no`: yes, no or N/A (a yes counts as a pass when scoring).
- `number` and `text`: recorded, never scored.

A question can be required, can allow N/A, can carry a weight, and can demand a note when it fails (`evidenceOnFail`). Forms are scored one of three ways: `none`, `pass_fail` (any failed question fails the inspection) or `score` (weighted points compared with the pass mark). Editing a form never changes an inspection already started from it, because the form is copied onto the inspection when it is created. Retiring a form keeps past inspections and frees its name.

## Inspections

`/api/inspections` creates an inspection of a place (and optionally an asset in it) from a form, with an optional assignee and date. The first answer saved starts it. Completing it checks that every required question is answered and every failed question that needs evidence has a note, then records the outcome and score. A completed or cancelled inspection is read-only. Every change carries the `version` you last saw, and a stale one gets a 409.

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
