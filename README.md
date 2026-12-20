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

Edit Help and Privacy in `docs/`. For About, update the organization's
[VISION.md](https://github.com/chill-institute/.github/blob/ceae9497f73c752b08ecc6b12eb69f864236bf49/VISION.md)
first. Replace `docs/vision.md` with the exact file from the new revision and
update this pin. Vite bundles all three files into the app.
