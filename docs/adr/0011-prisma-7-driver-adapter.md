# 0011 · Prisma 7: the database client connects through a driver adapter

## Status

Accepted (29 Nov 2026). Does not change [0002](0002-multi-tenancy-rls.md); it keeps how that decision is carried out.

## Context

Prisma 7 removed the `url` setting from the schema's datasource block and the `datasourceUrl` option from the client. The client now takes a **driver adapter** that owns the connection. Issue #161 asked for the upgrade to be done as one planned change, because tenant isolation (ADR 0002) depends on how connections are built: every request runs in a transaction that sets `app.tenant_id` with `set_config(..., true)`, the API connects as the `cafm_app` role that cannot bypass row-level security, and migrations and the seed connect as the `cafm` owner.

## Decision

- `packages/db/src/client.ts` exports `PrismaClient`, a thin subclass of the generated client that builds a node-postgres adapter (`@prisma/adapter-pg`) from `datasourceUrl` (or `DATABASE_URL`). Every `new PrismaClient({ datasourceUrl })` call in the API, worker, CLI, seed and tests is unchanged, and which role connects is still decided only by the URL passed in.
- `withTenant`, `withAccount` and the rest of `packages/db/src/index.ts` are unchanged: they still run `$transaction` and set the context inside it, so the context cannot leak to another request on a pooled connection.
- The schema's datasource block no longer has a URL. `packages/db/prisma.config.ts` supplies `DATABASE_URL` for `prisma migrate deploy` and `prisma migrate diff` (now `--from-config-datasource --to-schema`).
- The client is still generated with the `prisma-client-js` generator.

## Consequences

- Isolation is verified, not assumed: the row-level security tests (`packages/db/test/rls.test.ts`) and every cross-tenant API test pass unchanged on Prisma 7, and no test was edited to make that so.
- Code must not import `PrismaClient` from `@prisma/client` to construct one (it would have no adapter); import it from `@fmstead/db`.
- Connection pooling is now node-postgres's (default 10 connections per client) instead of Prisma's engine pool. A busy deployment should watch connection use against the database's limit.
- The two build-time advisories the Prisma CLI carried (`deepmerge-ts`, `effect`) are cleared by Prisma 7 itself, except `effect`, which still needs one override until the CLI ships 3.22.1.
