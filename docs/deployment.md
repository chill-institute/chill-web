# Deployment

[wrangler.json](../wrangler.json) owns the Worker, its asset settings, and its
custom domains; [src/lib/env.ts](../src/lib/env.ts) owns API resolution.

- `routes` lists only the two apex hosts. In CI, `wrangler deploy` takes over
  the DNS record of every listed host, so never add a host that another
  owner serves, such as `www`.
- Verify dry-runs the deploy of the built app, so config errors fail before
  merge.

## Delivery

[Delivery workflows](../.github/workflows/main.yml). Maintainers own production
credentials and manual deployments.

Deploy runs `wrangler deploy` on the tested artifact. `wrangler.json` names the
production Worker, so deploy only through the Deploy workflow, never from a
local checkout. Roll back with
`wrangler rollback <version-id>`; it restores code and assets, not routes.

After a hosted change, check the app on each host, one redirect, one SPA navigation, and one
auth-start URL. `/auth/success` stays on the app host; RSS and download links
use the API host.

## Artifact

`/security.txt` redirects to `public/.well-known/security.txt`. Artifact
uploads must keep `include-hidden-files: true`, or `.well-known/` does not
deploy.
