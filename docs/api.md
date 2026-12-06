# Public API and API keys

The public API lets an organisation's own tools read its data. Version 1 is read-only. It needs the **API and webhooks** feature (Professional plan and above).

## API keys

Administrators with the `api.manage` permission make keys in the API (`/api/admin/api-keys`). A key:

- belongs to the organisation, not to a person, so it keeps working when the person who made it leaves;
- carries scopes that say what it can read (`requests:read`, `work_orders:read`, `assets:read`, `locations:read`);
- starts with `fms_`, lasts 365 days unless you choose another time (1 to 730 days, or never), and an organisation can have 25 live keys at once;
- is shown **once**, when it is made. Only a hash is stored, so a lost key is revoked and replaced, never recovered.

Making and revoking a key are in the audit log. The log names the key and its scopes, never the key itself. In the demo, nobody can make or revoke keys (doc 06).

A key stops working at once when it is revoked or expires, when the organisation is suspended, or when its plan no longer includes the API. Every refusal gives the same `invalid_api_key` answer, so nobody can tell a wrong key from a revoked one.

## Calling the API

Send the key as `Authorization: Bearer fms_…` or in an `X-API-Key` header. Browser sessions do not work on `/api/v1`.

| Endpoint | Scope | What it returns |
| --- | --- | --- |
| `GET /api/v1/me` | any | The organisation, the key's name and its scopes |
| `GET /api/v1/assets` | `assets:read` | Assets, 100 at a time (`limit` 1 to 100, `after` for the next page) |

Lists answer `{ "data": [...], "next": "<id or null>" }`. Pass `next` as `after` to get the following page. Each key can make 600 requests a minute; more is refused with 429.
