# Helpdesk and requester portal

Open **Helpdesk** to see open requests, assigned work, unassigned work and requests whose response targets are at risk. An operator can use **Log request** to capture a phone report or report on someone’s behalf. The form uses the same catalogue and triage rules as the requester portal. Operators can change the type, impact and urgency of an open request. SLA targets recalculate from the original report time.

Open **My requests** to report a fault or service request, follow its progress, add a comment or rate a completed request. A Locations QR label opens the report form with the location already selected. Scan links carry the location through sign-in and organisation selection. An asset QR or NFC scan, a barcode lookup or a report started from an asset record also preselects that asset. Choose **Find an asset tag** in the portal to use a barcode reader or enter the code by hand. Add a photo to a new report or from **Photos** on an open request. Photos can be JPEG, PNG or WebP up to 8 MB. If a photo upload fails after sending the report, open the saved request to retry. The requester and staff who can see the request can download its photos. After merging duplicates, Helpdesk staff can follow links from the primary request to photos on linked reports they can access.

A Super User or administrator can open **Request catalogue** from the queue. Set the category, problem code, questions, initial impact and urgency for each request type. The priority matrix maps impact and urgency to response, attendance and fix targets. The site’s opening hours, time zone, bank holidays and closure dates determine business-time deadlines. If a site has no calendar, Helpdesk uses the default weekday hours. A calendar with no opening windows has no calculated due date for a business-hours target.

Duplicate candidates share a category and location within the request type’s time window. An operator can link a duplicate to the main request. The original reports retain their references and receive status updates from the main request. Each requester can rate their own report when the main request is completed. Internal notes are visible to authorised queue users.

## Email intake

Create an inbound mailbox with a recipient address, default reportable location and a request type. The trusted mail connector posts normalised JSON to `POST /api/helpdesk/inbound/{organisation-slug}/{mailbox-id}` with an `Authorization: Bearer …` header. Set the connector and FM Stead to the same `HELPDESK_INBOUND_TOKEN` of at least 32 characters.

The connector passes `to`, `from`, `messageId`, optional `inReplyTo`, `subject` and plain `text`. Configure the connector to pass authenticated inbound sender identities. FM Stead routes to the matching enabled mailbox, deduplicates delivery by mailbox, sender and message ID, and threads a matching sender’s reply while the request accepts comments. Incoming messages go to triage. Outbound email uses the existing SMTP settings and demo email is captured.

The connector should also set `autoSubmitted: true` on auto-replies and bounces (any `Auto-Submitted` header other than `no`, or a message with an empty return path). FM Stead ignores those, and mail sent from the mailbox’s own address, so two systems can’t answer each other in a loop. Email sent by FM Stead carries `Auto-Submitted: auto-generated` so well-behaved auto-responders leave it alone.

## Notifications

The bell opens the signed-in user’s inbox. Helpdesk administrators can configure titles, messages and email and browser-push delivery by event. A notification may use `{number}`, `{title}` and `{status}` to include request details. Demo email is captured, and demo inbox notifications can be viewed directly.

To offer browser push on a non-demo tenant, set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY` and `WEB_PUSH_SUBJECT` on the application and worker. Members can enable or turn off push for their membership on the current browser from the inbox. Push messages use generic lock-screen text and open the signed-in request view.

## API and integration

- `/api/helpdesk/catalogue` and `/api/helpdesk/locations` supply scoped request form options. The asset context endpoint returns only reportable asset and location labels.
- `POST /api/helpdesk/requests` accepts a client submission ID. A retry with the same data returns the same record.
- Use `/api/helpdesk/requests` for the queue and staff actions, or `/api/helpdesk/mine` for the requester’s own cases. Changes to status, assignment and duplicate links use record versions.
- Requesters list or upload photos at `/api/helpdesk/mine/:id/attachments`, through `GET` or multipart `PUT`. Staff list and download photos through `/api/helpdesk/requests/:id/attachments` and its `/:fileId` route.
- Notifications are written with the request transaction. An outbox job attempts configured email and push independently and retries a failed channel without resending a channel already recorded as delivered. SMTP message IDs are stable on retries. A provider timeout can leave the delivery result uncertain.
- Request-to-work-order conversion and technician lifecycle events connect to the Reactive Work Orders PR. See [Assets](assets.md#tags-and-labels) for issuing and printing the tags.

## Request workflow

On plans with workflows, an administrator can save a request workflow (`PUT /api/config/workflows/request`). Until one is saved, the built-in statuses above apply.

With a saved workflow:

- A new request starts in the workflow's starting state, and assigning someone doesn't change its status.
- `moves` on the request are the workflow's moves from its current state, and `statusLabel` is the state's name. A move with no permissions listed needs `requests.manage`; otherwise the person needs one of the listed permissions. A move can require a note, and a move into a cancelled-category state always does.
- A state the organisation adds behaves as the built-in status its category matches: open as New, active and paused as In progress, done as Completed (it can be rated, and leaves the open queue) and cancelled as Rejected.
- Jobs raised from a request move it to the first active state, and finishing every job moves it to its done state.
- Requests saved before the workflow, or in a state it has dropped, keep the built-in moves so they are never stuck.

Not yet following the workflow: bulk status changes, queue counts, the web status buttons and the phone app.
