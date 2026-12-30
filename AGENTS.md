# Web

`chill-web` is the React SPA for `chill.institute`, deployed to Cloudflare
Workers with wrangler. Product behavior stays in the hosted API.

<!-- intent-skills:start -->

## Skill Loading

Use the repository’s installed Intent. If it is unavailable, report the missing dependency instead of downloading a replacement.
Before editing files for a substantial task:

- Run `pnpm exec intent list` from the workspace root to see available local skills.
- If a listed skill matches the task, run `pnpm exec intent load <package>#<skill>` before changing files.
- Use the loaded `SKILL.md` guidance while making the change.
- Monorepos: when working across packages, run the skill check from the workspace root and prefer the local skill for the package being changed.
- Multiple matches: prefer the most specific local skill for the package or concern you are changing; load additional skills only when the task spans multiple packages or concerns.

<!-- intent-skills:end -->

- React diagnostics and post-change checks: `react-doctor`.
- Component composition and registries: `shadcn`.
- Query caching, mutations and invalidation: `tanstack-query`.
- UI review: [Storybook](./README.md#storybook).

## Work

```bash
pnpm install --frozen-lockfile
pnpm exec vp run setup
pnpm exec vp run dev
pnpm exec vp run verify
```

`vp run verify` replays cached results when inputs are unchanged;
`pnpm exec vp run --no-cache verify` forces a full run.

## Rules

- Use the local Vite+ CLI through `pnpm exec vp`.
- Before UI work or a shadcn add, read [DESIGN.md](./DESIGN.md): tokens,
  components, and the shadcn class mapping.
- `src/ui/` must not import auth or API code; directory owners are in
  [architecture](./docs/architecture.md#ownership).
- Keep API resolution in `src/lib/env.ts`, auth route behavior in
  `src/auth/route-options/`, and hook behavior in `.vite-hooks/`.
- Delivery: [main.yml](./.github/workflows/main.yml).

## Proof map

Pre-deploy browser tests use mocked API responses and leave `playwright-report/`.
The [production smoke check](./docs/deployment.md#delivery) runs after publishing.

| Change             | Check                                                                         | CI                                                                  |
| ------------------ | ----------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Docs, copy, config | `pnpm exec vp run verify`                                                     | [verify](./.github/workflows/_verify-app.yml): PRs, `main`          |
| Pure logic         | `pnpm exec vp test`                                                           | inside verify                                                       |
| User workflows     | `pnpm exec vp run e2e`                                                        | [e2e](./.github/workflows/_e2e.yml): PRs, before deploy             |
| UI, tokens, layout | `pnpm exec vp run visual`; `visual:update` for intended baselines             | [visual](./.github/workflows/visual.yml)                            |
| PWA metadata       | `PLAYWRIGHT_PORT=58320 pnpm exec vp exec playwright test e2e/pwa.spec.ts`     | [PWA](./.github/workflows/pwa-installability.yml)                   |
| Android install    | [Maestro flow](./.maestro/android-pwa-add-to-home-screen.yaml) on an emulator | [PWA](./.github/workflows/pwa-installability.yml): dispatch, weekly |
| Workflows          | shared Actionlint and Zizmor scan                                             | [Main](./.github/workflows/main.yml): `main` push, before deploy    |

Redirect and auth-start checks remain manual. The smoke check never signs in.
