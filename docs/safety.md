# Health and safety: RAMS and permits to work

The Health, safety and permits plan feature (`health_safety`, Professional and above) covers risk assessments and method statements (RAMS) and, as it is built, permits to work.

## RAMS

A RAMS describes a kind of work, what could go wrong and how it is done safely. Its content lives in **versions**. Each version has an activity, a list of hazards (each with a risk of low, medium or high once the controls are in place, and the controls), the method steps in order, protective equipment, emergency arrangements and an optional date the approval lapses.

A version moves one way: **draft**, **submitted** (to review), then **approved** or **sent back**. Only a draft can be changed. To change an approved or sent-back RAMS, start a new version, which copies the last one. When a new version is approved, the earlier approved one becomes superseded. While a new version is being written or reviewed, the previously approved version stays the approved one, so work is never left without one.

- Whoever submitted a version cannot approve or send back that version. Someone else with the approve permission has to.
- Sending back needs a reason.
- A retired RAMS can no longer be changed.

### Contractors read and confirm

A contractor's people open **Method statements** in the portal (`/app/contractor-portal/rams`). It lists the approved RAMS written for their own company (not drafts, retired ones or another company's). Each person reads it and presses **I have read**, which records who and when for that version. Confirming twice changes nothing. A new approved version needs fresh confirmations, and a version whose approval date has passed can't be confirmed. The RAMS page shows who has confirmed the approved version. Confirmation is recorded but does not yet block a permit or job.

API: `GET /api/contractor-portal/rams` and `POST /api/contractor-portal/rams/:id/acknowledge` (permission `rams.acknowledge`, held by the Contractor role, plus the Health, safety and permits plan feature). Audit event `rams.acknowledge`.

### Permissions

| Permission | Who has it by default | What it allows |
|---|---|---|
| `rams.acknowledge` | Contractor | Confirm an approved RAMS for their own company has been read |
| `safety.read` | Super User, Administrator, FM Manager, Compliance / H&S Officer, Auditor | See RAMS (and permits) |
| `rams.manage` | Super User, Administrator, FM Manager, Compliance / H&S Officer | Write, edit a draft, start a version, submit |
| `rams.approve` | Super User, Administrator, FM Manager, Compliance / H&S Officer | Approve, send back and retire |

### API

All under `/api/rams`: `GET /` (filters `status`, `contractorId`, `q`), `GET /:id`, `POST /`, `PUT /:id/draft`, `POST /:id/versions`, `POST /:id/submit`, `POST /:id/decision` (`{ decision: 'approve' | 'reject', note }`), `POST /:id/retire`. Every change writes an audit event (`rams.create`, `rams.edit`, `rams.new_version`, `rams.submit`, `rams.approve`, `rams.reject`, `rams.retire`).

Numbers are `RAMS-0001` onwards, set in the numbering configuration.

Demo: three RAMS for Demo Estates Ltd, one approved (two versions), one to review and one draft.

## Permits to work

A permit to work is written permission to do one kind of dangerous work at one place for a limited time: **hot works**, **working at height**, **confined space**, **electrical isolation** or **roof access**. It names the work, the place, who does it (the receiver), the controls that must be in place, and when it runs. A permit runs for 24 hours at most; raise a new one for the next day.

A permit moves: **requested**, **approved**, **issued**, **accepted**, **work complete**, **closed**. It can also be **suspended** (and resumed) or **cancelled** before work starts.

- Someone other than the requester approves it, and someone other than the issuer accepts it.
- **Conflict check.** Another permit that still holds the same place (approved, issued, accepted, suspended or work complete) and overlaps in time stops a permit being issued or resumed. The check matches the same location only.
- **RAMS.** A permit for a contractor needs a linked RAMS with an approved version that is still in date when the permit ends. Any permit that names a RAMS needs it approved.
- **Fire watch.** A hot works permit has a fire watch (an hour unless set, up to eight). After work complete it can't close until the watch is over, and the permit page counts down the time left.
- **On the phone.** The phone app has a **Permits** tab for anyone who can see permits (technicians can't yet). Open a permit to read its controls, isolations and fire watch, and to take the next step. Steps need signal: a permit step is never queued to send later, because the system checks the permit's state and conflicts at that moment.
- **Print.** **Print permit** on a permit prints it without the menus and action buttons.
- **Isolations (LOTO).** Each permit can list isolations (reference, what is isolated, lock and tag numbers). They are planned, then applied once the permit is issued, and restored when the work is done. Work can't be accepted while one is only planned, and the permit can't close or be cancelled while one is still applied. An electrical isolation permit needs at least one before it can be issued.
- A live permit whose time has run out shows as expired. It can't be accepted or resumed.

### Permissions

| Permission | Who has it by default | What it allows |
|---|---|---|
| `safety.read` | Super User, Administrator, FM Manager, Compliance / H&S Officer, Auditor | See permits |
| `permit.manage` | Super User, Administrator, FM Manager, Compliance / H&S Officer | Request, issue, accept, suspend, resume, complete, close, cancel, and record isolations |
| `permit.approve` | Super User, Administrator, FM Manager, Compliance / H&S Officer | Approve a requested permit |

### API

Under `/api/permits`: `GET /` (filters `status`, `type`, `locationId`, `q`), `GET /:id`, `GET /:id/conflicts`, `POST /` (request), `POST /:id/approve`, `/issue`, `/accept`, `/suspend` (`{ note }`), `/resume`, `/complete`, `/close`, `/cancel` (`{ note }`), `POST /:id/isolations`, `POST /:id/isolations/:isolationId/apply` and `/restore`. Every change writes an audit event (`permit.request`, `permit.approve`, `permit.issue`, `permit.accept`, `permit.suspend`, `permit.resume`, `permit.complete`, `permit.close`, `permit.cancel`, `permit.isolation_add`, `permit.isolation_apply`, `permit.isolation_restore`).

Numbers are `PTW-0001` onwards, set in the numbering configuration.

Demo: three permits for Demo Estates Ltd, a hot works permit in progress with two isolations, a roof access permit to approve, and a closed electrical isolation.

## Screens

Open **Health & safety** (`/app/safety`). The Permits to work tab lists permits (filter by status) and **Request a permit** opens the form. A permit's page shows the work, controls, RAMS, conflict check, fire watch and history, with the next step as a button, and lets you add isolations and record them as isolated and restored. The RAMS tab lists method statements; a RAMS page shows every version and the review actions. **Write a RAMS** (people with `rams.manage`) opens the authoring form, and **Edit draft** on a RAMS page changes the newest version while it is still a draft. A work order's page lists the permits linked to it (`GET /api/permits?workOrderId=`).
