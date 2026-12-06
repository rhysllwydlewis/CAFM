# Configuration history and export

Every change to configuration is stored as a numbered version, so an administrator can see who changed what and put an earlier version back. All of it needs the `settings.manage` permission and works on every plan.

## History

- `GET /api/config/history` lists the latest versions across all configuration, newest first. Add `?kind=` to see one kind (`field_definition`, `workflow_definition`, `number_sequence`, `asset_class`, `request_type`, `request_priority`, `request_mailbox`, `notification_template`) and `?limit=` (1 to 100, default 50).
- `GET /api/config/history/:kind/:entityId` lists every version of one record, newest first. Each version has `changes`, the paths that differ from the version before (`path`, `before`, `after`), and `data`, the full snapshot. `rollbackPath` is the endpoint that puts a version back (`POST` with `{ "version": n }`), or `null` when the kind has no rollback yet. Custom fields and workflows can be rolled back today. A rollback is itself a new version.

## Export

`GET /api/config/export` returns a JSON file (`format: "fmstead-config-1"`) with the active custom fields, the reference number formats and, on plans with workflows, the saved workflows. It holds settings only, never records, people or secrets. Each export is audited as `config.exported`.

Import, and history and import screens, are still to come (P2A-07c, P2A-07d).
