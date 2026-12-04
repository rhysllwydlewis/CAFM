# Health and safety: RAMS and permits to work

The Health, safety and permits plan feature (`health_safety`, Professional and above) covers risk assessments and method statements (RAMS) and, as it is built, permits to work.

## RAMS

A RAMS describes a kind of work, what could go wrong and how it is done safely. Its content lives in **versions**. Each version has an activity, a list of hazards (each with a risk of low, medium or high once the controls are in place, and the controls), the method steps in order, protective equipment, emergency arrangements and an optional date the approval lapses.

A version moves one way: **draft**, **submitted** (to review), then **approved** or **sent back**. Only a draft can be changed. To change an approved or sent-back RAMS, start a new version, which copies the last one. When a new version is approved, the earlier approved one becomes superseded. While a new version is being written or reviewed, the previously approved version stays the approved one, so work is never left without one.

- Whoever submitted a version cannot approve or send back that version. Someone else with the approve permission has to.
- Sending back needs a reason.
- A retired RAMS can no longer be changed.

### Permissions

| Permission | Who has it by default | What it allows |
|---|---|---|
| `safety.read` | Super User, Administrator, FM Manager, Compliance / H&S Officer, Auditor | See RAMS (and permits) |
| `rams.manage` | Super User, Administrator, FM Manager, Compliance / H&S Officer | Write, edit a draft, start a version, submit |
| `rams.approve` | Super User, Administrator, FM Manager, Compliance / H&S Officer | Approve, send back and retire |

### API

All under `/api/rams`: `GET /` (filters `status`, `contractorId`, `q`), `GET /:id`, `POST /`, `PUT /:id/draft`, `POST /:id/versions`, `POST /:id/submit`, `POST /:id/decision` (`{ decision: 'approve' | 'reject', note }`), `POST /:id/retire`. Every change writes an audit event (`rams.create`, `rams.edit`, `rams.new_version`, `rams.submit`, `rams.approve`, `rams.reject`, `rams.retire`).

Numbers are `RAMS-0001` onwards, set in the numbering configuration.

Demo: three RAMS for Demo Estates Ltd, one approved (two versions), one to review and one draft.
