# chill-web

![chill.institute web](https://raw.githubusercontent.com/chill-institute/.github/main/assets/banner.png)

The React client for [chill.institute](https://chill.institute): search, movie
and TV browsing, account settings, authentication, and transfer handoff.

## Start

```bash
pnpm install --frozen-lockfile
pnpm exec vp run setup
pnpm exec vp run dev
```

## Read

- [About the institute](https://chill.institute/about)
- [Privacy](./docs/privacy.md)
- [Help](./docs/help.md)
- [Design system](./DESIGN.md)
- [Architecture](./docs/architecture.md)
- [Deployment](./docs/deployment.md)
- [Security](./SECURITY.md)

[Contributing](./CONTRIBUTING.md) · [MIT License](./LICENSE)

## Public pages

Edit Help and Privacy in `docs/`. For About, edit the organization's
[VISION.md](https://github.com/chill-institute/.github/blob/main/VISION.md),
then update `visionRevision` in [vite.config.ts](./vite.config.ts). Builds and
local development need access to raw.githubusercontent.com to load that revision.
