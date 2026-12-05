# Documents

The document library keeps the organisation's certificates, manuals, policies and drawings in one place, with their versions and the dates they need attention.

## What it does (data and API)

- **Folders** nest, and a document sits in one folder or at the top.
- **Document types** say what a document must record. A type can require an expiry date, a review date, and any of reference, issuer and description. A document that doesn't meet its type is refused with a plain message.
- **Versions** are numbered 1, 2, 3 and are kept. The latest is the current file. Files are images or PDFs up to 8 MB; each document holds up to 100 versions.
- **Check-out** stops anyone else adding a version or changing the details until the document is checked in. A person who can manage documents can release one that was left checked out, and that is audited.
- **Links** tie a document to a site, asset, contract, contractor, work order or request. One document can serve many records, and each record's page can list its documents.
- **Archive** a document to take it out of the library without losing it.

## Who can do what

- `documents.read` sees the library and downloads files. Given to Helpdesk, Planner, FM Manager, Compliance, Auditor, Administrator and Super User.
- `documents.manage` adds and changes documents, types, folders and links, and adds versions. Given to FM Manager, Compliance, Administrator and Super User.
- `documents.share` makes and withdraws external links. Given to FM Manager, Compliance, Administrator and Super User; reading the library is not enough.
- The library is for people who can see every site, like contracts, because a document can be linked to a record at any site.
- The `documents` feature must be on the plan (Starter and above).

## Screens

- **Documents** (`/app/documents`): folders on the left with counts, then a table of documents with type, folder, version and expiry or review date (amber when due within 30 days, red when passed). Search by title or reference, filter by type, show archived ones, or show only those due soon. People who can manage documents also see **Upload** and can add folders.
- **Upload** (`/app/documents/new`): title, type, folder, reference, issuer, dates, description and the first file. A type's required details are checked before saving.
- **Document page**: details, every version with a download link, what it is linked to, check out and check in, **Archive** and **Restore**, a new version upload and a form to change the details. The person who checked a document out can keep working on it; anyone else sees who holds it, and a manager can release it.

## Endpoints

All under `/api/documents`. `GET /` lists (filters `folderId`, `typeId`, `status`, `q`, `due=1`), `GET /for/:recordType/:recordId` lists the documents linked to a record, `GET /:id` is the detail, `POST /` and `PUT /:id` add and change, `PUT /:id/versions` uploads a file as a new version, `GET /:id/versions/:versionId/file` downloads it, `GET /:id/versions/:versionId/preview` shows an image or PDF in place (415 for other types), `POST /:id/check-out` and `/check-in`, `POST /:id/links` and `DELETE /:id/links/:linkId`, plus `/folders` and `/types`.

## External sharing

**Shared outside the organisation** on the document page makes a link for someone with no account. Give it a recipient (a note for the record, nothing is emailed) and a number of days (1 to 90, 7 by default). The link is shown once; only a hash of it is stored. Anyone holding it can open `/shared/<token>` and download the document's current file, so a new version is what they get next time. A document can have 20 live links. Withdrawing a link, its expiry, archiving the document, or the organisation being suspended or losing the Documents feature all stop it at once. Making and withdrawing links are audited; each download is counted on the link. Archived documents and documents with no file cannot be shared.

Endpoints: `GET`, `POST` and `DELETE /api/documents/:id/shares[/:shareId]` (staff), and the open `GET /api/shared-documents/:token` and `/:token/file`.

## Reminders

Each morning (06:55 UK time) the worker tells people whose role has `documents.manage` when an active document expires or falls due for review in 30, 14 or 7 days, and once it has. One notice per person, date and stage; changing a date starts the reminders again. Archived documents are left out.

## Still to come

Adding and removing links from the document page (the API supports it; the screens show existing links only), preview of Office files (needs a file converter, so it waits on an infrastructure decision), asking a contractor for a certificate is done from the contractor's page and tracked on **Contractors → Requests for documents** (see [contractors](contractors.md)).
