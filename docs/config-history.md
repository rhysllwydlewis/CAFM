# Configuration history and export

Every change to configuration is stored as a numbered version, so an administrator can see who changed what and put an earlier version back. All of it needs the `settings.manage` permission and works on every plan.

## History

- `GET /api/config/history` lists the latest versions across all configuration, newest first. Add `?kind=` to see one kind (`field_definition`, `workflow_definition`, `number_sequence`, `asset_class`, `request_type`, `request_priority`, `request_mailbox`, `notification_template`) and `?limit=` (1 to 100, default 50).
- `GET /api/config/history/:kind/:entityId` lists every version of one record, newest first. Each version has `changes`, the paths that differ from the version before (`path`, `before`, `after`), and `data`, the full snapshot. `rollbackPath` is the endpoint that puts a version back (`POST` with `{ "version": n }`), or `null` when the kind has no rollback yet. Custom fields, workflows, reference number formats, asset classes and the request settings (types, priority rules, mailboxes, notification templates) can be rolled back. A rollback is itself a new version.

## Rollback

All rollbacks take `{ "version": n }` and need `settings.manage`. They answer 404 for a version or record that isn't in your organisation, and 422 (`invalid_version`) when the old version no longer passes today's rules.

- `POST /api/asset-classes/:id/rollback` restores name, heading, attributes, position and whether the class is retired. The scheme and code never change.
- `POST /api/helpdesk/settings/rollback/:kind/:id`, where `kind` is `request_type`, `request_priority`, `request_mailbox` or `notification_template`. It needs the Helpdesk plan feature. A site-restricted administrator can roll back only the mailboxes at their own locations. Each is audited as `<kind>.rolled_back` (`asset_class.rolled_back` for classes).

## Export

`GET /api/config/export` returns a JSON file (`format: "fmstead-config-1"`) with the active custom fields, the reference number formats and, on plans with workflows, the saved workflows. It holds settings only, never records, people or secrets. Each export is audited as `config.exported`.

## Import

Import reads an export file (`format: "fmstead-config-1"`) and brings its custom fields, reference number formats and workflows into the organisation. It needs `settings.manage`. Always preview first.

- `POST /api/config/import/preview` with `{ "config": <file> }` changes nothing. It returns `items` (each with `kind`, `name`, `action` of `create`, `update`, `reactivate` or `unchanged`, and the `changes` path by path), a `summary`, `problems`, and `canApply`.
- `POST /api/config/import` with the same body applies it, all or nothing. If there are any `problems` it answers 422 (`invalid_import`) and writes nothing. Each change is a new version in the history, so it can be rolled back, and the import is audited as `config.imported`.

A field is matched by record type and key. Its type can't change, and a deactivated field in the file is brought back, taking a slot on the plan. A file is refused if it would go over the plan's custom field limit, or holds workflows on a plan without them. Nothing is ever deleted: fields and workflows that aren't in the file stay as they are.

## The screen

Administration, Configuration history (`/app/admin/config-history`, needs `settings.manage`). Filter the changes by kind, choose View changes to see each version and what it changed, and roll an earlier version back with a confirmation. Below it, download your configuration file, or choose a file and read what it would change before importing. It is drawn in `admin-16-config-history`.
