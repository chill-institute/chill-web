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

Main still verifies documentation pushes. Automatic deployment skips changes
limited to root Markdown, skill Markdown, `docs/architecture.md` and this file.
The [push comparison](../.github/workflows/_verify-app.yml) covers the full push.
Mixed pushes and bundled pages (`about.md`, `help.md`, `privacy.md`) still deploy.

Deploy runs `wrangler deploy` on the tested artifact. `wrangler.json` names the
production Worker, so deploy only through the Deploy workflow, never from a
local checkout. Roll back with
`wrangler rollback <version-id>`; it restores code and assets, not routes.

Immediately after Wrangler publishes, [Chromium](../scripts/ci/smoke.ts) opens `/`
and `/movies` on both hosts in fresh signed-out contexts. Each page must load the
tested entry script and show an enabled sign-in button. A healthy older build
gets up to four more checks at ten-second intervals. Broken assets or a blank
page fail the job even if a later visit would work. A failed check does not
undo publication. Inspect the failing URL and asset in the deploy log and
recheck both hosts before deciding whether to roll back.

Check one redirect and one auth-start URL manually. `/auth/success` stays on
the app host; RSS and download links use the API host.

## Artifact

`/security.txt` redirects to `public/.well-known/security.txt`. Artifact
uploads must keep `include-hidden-files: true`, or `.well-known/` does not
deploy.
