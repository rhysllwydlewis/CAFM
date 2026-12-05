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
- The library is for people who can see every site, like contracts, because a document can be linked to a record at any site.
- The `documents` feature must be on the plan (Starter and above).

## Endpoints

All under `/api/documents`. `GET /` lists (filters `folderId`, `typeId`, `status`, `q`, `due=1`), `GET /for/:recordType/:recordId` lists the documents linked to a record, `GET /:id` is the detail, `POST /` and `PUT /:id` add and change, `PUT /:id/versions` uploads a file as a new version, `GET /:id/versions/:versionId/file` downloads it, `POST /:id/check-out` and `/check-in`, `POST /:id/links` and `DELETE /:id/links/:linkId`, plus `/folders` and `/types`.

## Still to come

Screens (P2A-05b), in-browser preview of PDFs, images and Office files and expiry reminders (P2A-05c), document requests to contractors (P2A-05d) and expiring external links (P2A-05e).
