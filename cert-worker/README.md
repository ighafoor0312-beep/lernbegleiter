# Lernbegleiter certificate registry (Cloudflare Worker)

Live at https://lernbegleiter-certs.ighafoor0312.workers.dev

- `POST /issue` – the app registers a claimed certificate; the server creates the ID and stores the record (KV `CERTS`). Max 10 per IP per day. The level must match the average.
- `GET /c/<id>` – public record used by `verify.html` (`status`: `valid` or `revoked`).
- `POST /revoke/<id>` – admin only.

Revoke a certificate:

```sh
curl -X POST https://lernbegleiter-certs.ighafoor0312.workers.dev/revoke/LB-A2-20261218-XXXXXX \
  -H "Authorization: Bearer $(cat ~/.config/lernbegleiter/admin-token)"
```

Deploy changes: `cd cert-worker && npx wrangler deploy`. Local test: put `ADMIN_TOKEN=...` in `.dev.vars` (git-ignored) and run `npx wrangler dev --local`.

Limits: the registry proves a certificate was issued by Lernbegleiter and is unchanged. The learning progress behind it is still recorded on the learner's device.
