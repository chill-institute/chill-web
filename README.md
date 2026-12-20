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

Edit [About](./docs/about.md), [Privacy](./docs/privacy.md) and [Help](./docs/help.md) here.
The organization maintains its [project vision](https://github.com/chill-institute/.github/blob/main/VISION.md) separately.

## Storybook

After setup, run `pnpm exec vp run storybook` and open the [catalog](http://127.0.0.1:6017/).
Use the theme toolbar and viewport controls to review changes. Copy the story URL into a task to identify the state.
For a canvas without the sidebar, open [the movie details example](http://127.0.0.1:6017/iframe.html?viewMode=story&id=pages-catalog--movie-details).

Keep story titles and export names stable. Add [stories](./stories/) beside related examples.
Use [page](./stories/page.tsx) for routes, [scenarios](./stories/scenario.ts) for API responses and `play` for interactions.
The preview uses synthetic data. No account or backend is required.

`pnpm exec vp run storybook:check` builds into `tmp/storybook` and checks every story in Chromium on desktop and mobile with external requests blocked.
