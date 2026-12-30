# Web design

The [shared design guidelines](https://github.com/chill-institute/.github/blob/main/DESIGN.md)
cover typography, accent colors, contrast and voice. This reference maps them
to the web app.

## Colors and type

[styles.css](./src/ui/styles.css) defines semantic utilities, shadcn aliases,
type sizes, tracking, motion and the `--font-sans` and `--font-serif` fallback
stacks. Use theme tokens instead of raw palette values.

- `border-border-control` marks inputs, selects, checkboxes and default buttons.
  `border-border-strong` is decorative and falls below control contrast in dark mode.
- In light mode, `text-fg-4` meets text contrast only on `bg-surface-2`. Use
  `text-fg-3` for text on `bg-app` and `bg-surface`.
- The app uses only the two shared typefaces. Family also covers app names,
  headings and the title column header in search results.
- Gradients are limited to detail image scrims. Only dialog and drawer overlays
  and the modal close button use backdrop blur. The sticky header is opaque.

## Components

[Shared components](./src/ui/components/) include `Button`, `IconButton`,
`Tabs`, `SortRow`, `NativeSelect`, `EmptyState`, `Skeleton`, `PosterCard` and
`ResponsiveModal`. [UserErrorAlert](./src/auth/components/user-error-alert.tsx)
lives with authentication. [Primitives](./src/ui/components/ui/) and
[components.json](./components.json) define the shadcn integration.

Use variant and size props. [Lint rules](./vite.config.ts) restrict component
restyling, arbitrary values and inline styles outside `src/ui/components/`.
Lucide icons use component sizing and `data-icon` where supported. Toast icons
align with the first line. Rating stars are decorative beside the numeric value.
Tracker logos use `logoUrl` on the same light `tracker-logo` tile in both themes,
without per-indexer filters or theme-specific logo swaps.

## Layout and interaction

- Search uses a desktop table and mobile cards. Catalogs use poster grids and
  detail modals. Reserve a viewport for results so the footer stays put.
- Keep search and catalog pages free of promotional sections and decorative filler.
  Use faint surfaces for secondary panels and bordered cards for independent or
  interactive items. Modals, detail posters and drawers use `shadow-modal`,
  `shadow-poster` and `shadow-drawer` respectively.
- `shadow-press` marks default and primary buttons, popovers, tooltips, toasts,
  auth and status panels. Stamped buttons shift 1px and lose the shadow on
  press. Ghost and icon buttons scale.
- The cowboy marks the action column and no matches. The raised eyebrow means
  filters hide all results. The antenna signals search or tracker failures.
  Popcorn and television mark empty movie and TV catalogs.

## Loading transitions

- Skeletons match card geometry at each breakpoint, including metadata and actions.
- Movie and TV details scroll inside a viewport-bounded frame.
- Settings keep known controls mounted and disabled while loading. The panel
  fits its content up to the viewport limit, with errors beside the affected
  section and links and version in the footer.
