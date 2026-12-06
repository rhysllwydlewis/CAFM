# Contractors

The directory of outside companies an organisation uses to do work, their insurance and accreditations, and the checks that keep a contractor who is out of date from being given jobs. This guide covers contractor companies, their documents, approval and suspension, and sending a job to a company from the directory. The contractor portal's jobs page is built. Certificate upload from the portal, quotes, site sign-in and scorecards are covered below.

## Who can see them

- `contractors.read` (FM Manager, Finance, Executive, Auditor, and the Administrator and Super User roles) sees contractors. `contractors.manage` (FM Manager, Administrator, Super User) adds and changes them, approves and suspends them, manages their documents and people.
- `contractors.banking` (Finance, Administrator, Super User) sees and changes bank details. Nobody else is sent them, and the contractor's own record only says whether details are held. The profile doesn't load them until someone chooses "Show bank details". Every view and every change is written to the audit log, and the details themselves never are. They are encrypted with `MFA_ENCRYPTION_KEY` (the same key as two-step secrets), so changing that key means entering them again; a set that can no longer be read says so.
- The plan needs the `contractors` feature (Professional and above). A lower plan gets a refusal that names the feature.
- Contractors belong to the organisation, so one organisation never sees another's.

## The directory

A contractor has a number (`CTR-0001`), a name (each name once, ignoring case), trades and areas covered, a contact (name, email, phone), an address, company and VAT numbers, hourly rates (ordinary and out of hours, in whole minor units of its currency), payment terms in days, a preferred-supplier flag and notes. `GET /api/contractors` lists them with filters for words in the name, the number or a trade (any part of it, ignoring case), status, trade, area and preferred, with the trades and areas in use so the filters can offer them, and the number of contractors in each status.

A contractor's page (`/app/contractors/:id`) shows its jobs only to people who may see jobs (`work_orders.read`), and only the ones at sites they may see; the Auditor and Executive roles see none, and the job counts follow the same rule. It shows its standing, its recent jobs, the company details, its documents, its people and, for people who may see them, its bank details.

## Approval, suspension and retirement

A contractor is **onboarding**, **approved**, **suspended** or **inactive**. Only an approved contractor can be given a new job.

- **Approve** (`POST /api/contractors/:id/approve`): from onboarding or inactive. It needs a current copy of every document the contractor must hold (below).
- **Suspend**: from approved, by a person. It stays suspended until a person reinstates it.
- **Reinstate**: from suspended. It also needs the documents to be current.
- **Retire**: from any other status. The contractor stays on record with its jobs.

Each change says why, is checked against the contractor's version, and is written to the audit log.

## Insurance and accreditation

A contractor holds **documents**: insurance (public liability, employer's liability, professional indemnity) and accreditation (CHAS, SafeContractor, Constructionline, Gas Safe, NICEIC, NAPIT, REFCOM, LEIA, BAFE, or one of your own named "other"). Each has a reference, an issue date, a date it runs out (or none, for one that doesn't), the cover for an insurance, notes and the scan of the certificate (`/api/contractor-documents/:id/attachments`). Whether a document is current, expiring (within 30 days) or expired is worked out from its date.

Each contractor has a list of the kinds of document it **must hold**, in date. It starts as public liability and employer's liability, and is changed on the contractor's details.

- A contractor can't be approved or reinstated while a required kind is missing or has only expired documents. The refusal says which.
- **Auto-suspension.** When an approved contractor has no current copy of a required kind, it is suspended at once (when a document is removed or its date changes) or at the daily check (about 06:50 UK time), for "insurance" if an insurance is missing and otherwise for "accreditation". Its open jobs carry on. New jobs can't be sent to it.
- **Reinstatement.** When a contractor suspended this way has a current copy of everything it must hold, it is approved again. A contractor suspended by a person is never reinstated by a new document.
- The latest document of a kind counts, so an old expired certificate doesn't matter once a renewal is on file.
- The people who manage contractors are told when a contractor is suspended or reinstated (whether by a document change or by the daily check), and when a required document will run out in 30, 14 and 7 days, and once it has. One notice per person, document and stage.
- A **request for a document** (`POST /api/contractors/:id/requests`) emails the contractor's contact and stays open until a document of that kind is added. It needs a contact email.
- **Requests for documents** (`/app/contractors/document-requests`, `GET /api/document-requests`, `contractors.read`) lists every request across the contractors: overdue first, then open, then answered, with filters. **Chase** (`POST /api/document-requests/:id/remind`, `contractors.manage`) emails the contact again and is audited as `contractor.document_request_remind`; a request can be chased once in 24 hours, and an answered one can't be chased.

## People

The people who work for a contractor are members of the organisation with the contractor role, and each is with one company (`PUT /api/contractors/:id/users`). They are invited from People like anyone else. The contractor portal that they will use is a later part of this item.

## Sending a job to a contractor

The job page's contractor section offers the approved contractors from the directory. Choosing one needs the contractors feature and `contractors.read`. It uses its contact email (another address can be given) and links the job to the company, which then shows on the job and counts in the contractor's open jobs. A contractor who isn't approved is refused. Sending a job to a name and email address, with no company, works as before. Taking the job back, or giving it to a person, clears the link.

## The contractor portal

A person with the contractor role who is listed under a company (see People) sees **My jobs** in the menu (`/app/contractor-portal`). It shows only jobs that are with their company, in four lists: New (sent, not yet answered), Accepted (accepted, on the way or on site), Awaiting info (paused) and Completed. Each job shows its site and, when it is in a room or building, where in the site, with how to get in (the access notes of the site and of the place), any not-to-exceed limit and when a reply or fix is due.

- **Accept** (`POST /api/contractor-portal/jobs/:id/accept`) takes a new job. **Decline** (`.../decline`, with a reason) hands a job that nobody has started back to the team: it returns to the queue, its emailed link stops working, and the people who can assign work are told. A started job can't be declined.
- **Status** (`.../status`) moves an accepted job on (on my way, started, paused with a reason, complete), with the same checklist and SLA rules as the emailed link. Each change is written to the job's timeline and the audit log, marked as made through the portal.
- Jobs still to do (new, accepted and awaiting info) are always all listed. Of the finished ones the 50 most recent are listed, and the Completed count is of every finished job, so a long history never hides work.
- Required checklist steps still have to be answered before a job is started or completed, and the portal doesn't show or answer them yet: the contractor is told how many are outstanding and to answer them from the link in the job's email. A checklist step in the portal is a later part of P2A-03c.
- A job that is with another company, or another organisation, doesn't exist for them (a 404). Someone without a company, such as a member of staff, is refused (403). The portal needs the contractors feature and the contractor's own `work_orders.read` and `work_orders.close`.
- **Photos** (`GET` and `PUT /api/contractor-portal/jobs/:id/photos`, `GET .../photos/:fileId`) let the company add before, after and other photos to a job it holds, with an optional caption (JPEG, PNG or WebP, up to 8 MB; 42 files a job, shared with signatures). The **Photos** button on an accepted or waiting job opens the list and a small form. Staff see the same photos on the work order. A job that is finished or cancelled takes no new photos, and a job with another company, or in another organisation, doesn't exist for them. Removing a photo stays with staff.
- A notice appears when the company's latest insurance or accreditation is running out or has run out.
- **Send a certificate** (`POST /api/contractor-portal/documents`, then the scan with `PUT /api/contractor-portal/documents/:id/attachments`): the form under the job lists takes the kind, reference, dates and a PDF or photo up to 8 MB. The portal also lists what the organisation has asked for and what is waiting to be checked. A company may have 20 waiting at once.
- A certificate sent this way is marked **sent by the contractor, to check**. It doesn't count towards the documents the company must hold, doesn't stop an expiry notice and can't lift a suspension, because the contractor typed its dates. Staff with `contractors.manage` are told, open it on the contractor's page, check the scan and dates, and accept it (`POST /api/contractors/:id/documents/:documentId/accept`), which answers any open request for that kind of document and rechecks the company. To refuse one, remove it. Until it is accepted, only the company's own people can add scans to it.
- **Working for** (top of **My jobs**, shown only to someone with more than one organisation): one button per organisation, the current one marked. Choosing another renews the session for that organisation (the same call as the sign-in picker) and opens its start page. People with a single organisation see no row.
- Not built yet: invoices (they need purchase orders, P2B-04).

## Statuses and your workflow

When an administrator has saved a work order workflow, contractors see your status names and moves, in the portal and on the emailed link. They are offered only the steps of doing the work (accepting, starting, pausing, finishing) that your workflow allows from the job's current state and that need no more than the permission to close jobs, so sign-off and cancelling stay with staff. A move can ask for a note. A state you added counts by its category: an active state sits on the Accepted tab, a paused one on Awaiting info and a done one on Completed. A job a contractor declines, or staff take back, returns to the workflow's starting state. A job sitting in an open state you added while with a contractor does not show in the portal until it moves on.

## Requests for quotes

Ask several approved contractors to price a piece of work, compare what comes back and award it to one. Managers (`rfq.manage`) raise a request: a title, what is wanted, an optional work order and closing time, and the companies to ask (up to 10; only approved companies). A request starts as a draft. **Open** it and the companies see it in their portal.

A company quotes by line (description, quantity, price in minor units) with a lead time in days, a warranty in months and how long the price holds. The total is worked out from the lines. It can send the quote again to replace it while the request is open, or turn the request down with a note. It sees only its own quote, never the other companies or their prices.

Staff compare the quotes side by side: the lowest total, the shortest lead time and the longest warranty are marked. **Award** one and the others are marked not awarded. A company that has been suspended since can't be awarded the work. Raising, opening, quoting, declining and awarding are all audited. Opening a request emails each company asked (to the contact email in the directory; a company with none is skipped). Awarding emails every company that quoted: the winner is told its quote was accepted, the others that the work went elsewhere. If the request is linked to a work order, a private note on the work order records the award. The award does not assign the company to the work order: use **Send to contractor** on the work order, which also checks the company is still approved.

Screens: **Contractors → Requests for quote** lists them (`/app/contractors/rfqs`, filter by status). A draft is made at `/app/contractors/rfqs/new`. A request's page shows the scope, one card per company (price, lead time, warranty, lowest, fastest, longest warranty, or awaiting or declined) and a line-by-line table. Managers send, cancel or award from it; the award button names the lowest quote, and asks for an optional reason first. Turning an award into a purchase order waits for purchase orders (P2B-04).

**In the contractor portal,** people who work for a company see **Quotes** in the menu (`/app/contractor-portal/quotes`). It lists the requests the company was asked about, with whether it has quoted, and shows its own total. A request's page shows the scope and a form: one row per line (description, quantity, price each), the days until the company can start, the warranty in months, how long the price holds and a note. The total updates as lines change and is worked out again by the API. The company can replace its quote while the request is open, or turn the request down with a reason until it has quoted. A draft request, or one the company wasn't asked about, doesn't exist for it.

API: `GET/POST /api/rfqs`, `GET /api/rfqs/:id`, `POST /api/rfqs/:id/open|cancel|award`; for the company, `GET /api/contractor-portal/rfqs`, `GET .../:id`, `PUT .../:id/quote`, `POST .../:id/decline`. Plan-gated by `contractors`; the company's own routes need `quotes.submit`, which the Contractor role has.

## Scorecards

A scorecard measures a company over the last twelve months and is worked out from the records each time it is asked for. Nothing is stored. Five figures, each shown only once there is something to measure:

- **Attendance:** jobs with an attend target that was met (arrived in time). A job whose target has passed and nobody has attended counts as missed; one not yet due is left out.
- **First-time fix:** finished jobs with no later job for the same asset with the same company within 14 days. A job with no asset counts as fixed first time.
- **Quote accuracy:** for finished jobs with an awarded quote, how close the costs recorded on the job came to the quote (100% when they match, 0% when the gap equals the quote), averaged. Jobs in a different currency to the quote, or with no costs yet, are left out.
- **Requester CSAT:** the mean of the 1 to 5 ratings requesters gave the jobs.
- **Compliance:** the share of the company's required documents that are current.

The score is the mean of the figures that exist (a rating counts as a fifth of 100 per point). Targets are the same for every organisation for now: attendance 95%, first-time fix 85%, quote accuracy 90%, CSAT 4 out of 5. Cancelled jobs are never counted, and a person sees only the jobs their sites allow.

- `GET /api/contractors/:id/scorecard` for one company (needs **See contractors**).
- `GET /api/contractors/scorecards?status=approved` for the ranking, best first, then preferred suppliers, then name. Companies with no score yet are last and have no rank. This is the order automatic allocation will use when it is built (P2A-06).
- `GET /api/contractor-portal/performance` is the contractor's own scorecard.

On screen, the scorecard shows at the top of each contractor's page and of the contractor portal's **My jobs** page, with each figure's target, how it compares in words (on target, close to target, below target) and how many jobs or ratings it rests on. The directory adds rank, attendance, first-time fix and rating columns. There is no trend chart or spend column yet: scorecards are worked out fresh and keep no monthly history, and spend needs purchase orders (P2B-04).

## Site sign-in

Contractor people sign in to a site when they arrive and out when they leave, and staff see who is on site.

- **A site's rule** (`PUT /api/site-visits/rules/:locationId`, `contractors.manage`; read with `contractors.read`) sets the geo-fence (a point, and a radius of 10 to 5,000 metres, 200 by default), whether an induction is needed, and how many days an induction lasts (none means it doesn't run out). Only a location of kind site can have one. A site with no rule takes sign-ins with no location or induction check. `DELETE` on the same path removes the rule.
- **Inductions** (`POST /api/site-visits/inductions`, `contractors.manage`) record that a person from a contractor company has done a site's induction, dated now or earlier. It runs out after the days the rule sets, counted from the date it was done. `GET /api/site-visits/inductions` lists them and `DELETE .../inductions/:id` removes one.
- **Signing in** (`POST /api/contractor-portal/site-visits/sign-in`, needs `site_visits.record`, which the Contractor role has) takes the site and the phone's position. At a site with a rule it is refused when no position is sent, when the position is outside the fence (the answer says how far away it is), or when the person has no current induction. A company that isn't approved can't sign in. A person can be signed in to one site at a time.
- **Signing out** (`.../sign-out`) is never refused for being away from the site. If a position is sent, the distance is kept. Staff with `contractors.manage` can sign someone out who left without doing it (`POST /api/site-visits/:id/sign-out`).
- `GET /api/site-visits` lists visits, newest first, filtered by site, company or `open=true` (people on site now). `GET /api/contractor-portal/site-visits` gives a contractor where they are signed in now, the sites they can sign in to and their recent visits. The sites are those with a rule and those the company has jobs at.
- Recording a rule, an induction, a sign-in or a sign-out is written to the audit log. The position itself isn't kept, only the distance from the site.
- **Screens.** Contractors use **Site sign-in** in the portal menu (`/app/contractor-portal/site-sign-in`): it shows where you are signed in, the sites you can sign in to (those with a rule and those you have jobs at) and your recent visits. The button asks your device for its position once and sends it with the request; if you say no, a site with a fence refuses the sign-in and says why. Staff open **On site now** from the Contractors page (`/app/contractors/on-site`, `contractors.read`): who is signed in, and recent visits. Staff with `contractors.manage` can sign someone out. Staff open **Site rules** from the Contractors page (`/app/contractors/site-rules`): pick a site to set or remove its fence (latitude, longitude, radius) and whether an induction is needed and for how many days, record an induction for a contractor person, and remove one. Setting, recording and removing need `contractors.manage`; people with only `contractors.read` can see them.
- Not built yet: setting rules and recording inductions from the screens, jobs at a building or room counting towards their site, and tying a sign-in to a permit to work.

## The demo

The demo organisation has ten contractors: eight approved with their insurance and accreditations (Liftcare's public liability runs out in six days), Valley Plumbing suspended for expired insurance, and Northgate Lighting still onboarding. Cardiff HQ checks contractors in (a 250 metre fence and a year-long induction). Cara Lloyd, the contractor persona, works for Sparks Electrical, has done that induction and has one finished visit, and has three new jobs to answer and one on site in the portal. Bank details aren't seeded, because they are kept encrypted by the API.

The demo also has two requests for quotes: RFQ-0001 (open, with Sparks Electrical's quote in) and RFQ-0002 (awarded to Severn Gas).
