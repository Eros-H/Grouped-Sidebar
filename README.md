# Paseo · Grouped Sidebar

A [Paseo](https://paseo.sh) sidebar view plugin that organizes projects into **collapsible company/group accordions**.

## Features

- **Two-level collapsible hierarchy:** Company accordions → Projects (with their custom Paseo icons and `+` New workspace action) → Workspaces.
- **Automatic grouping:** Groups projects from explicit overrides, custom rules, `Company · Project` prefixes, or repository folder paths (`.../repos/<company>/<repo>`, `paseo-*`, `lookup*`, `lacrux*`).
- **Clean project titles:** Automatically strips matching `<Company> · ` prefixes inside each accordion, and continues grouping by folder path if you rename projects to drop prefixes permanently.
- **Status rollups:** Collapsed company headers show a status dot when any workspace inside is `running`, `needs_input`, or `failed`.
- **Native-style right-click & `···` menus:** Right-click (or long-press on mobile) any workspace to Pin/Unpin, Rename, Copy branch/path, or Archive; right-click or click `···` on any project to create a new workspace, Move to another company, Collapse, or Hide.
- **Built-in Filter panel (`SlidersHorizontal`):** Filter by text, status (`All`, `Active`, `Needs input`, `Running`, `Failed`, `Pinned`), sort order (`Recent`, `Name`, `Created`), empty-project visibility, prefix stripping, and hidden projects.
- **Per-device collapse/filter state & host-synced ordering:** Expanded/collapsed accordions and filters persist per device; group ordering, company assignments, and display options sync via **Settings → Plugins → Grouped Sidebar**.

## Install & Activate

```bash
paseo plugin add https://github.com/Eros-H/Grouped-Sidebar.git
```

Then open **Settings → Sidebar → Sidebar view** in Paseo and select **Grouped by Company**.

## Development

```bash
npm install
npm run typecheck
npm test
```

## License

MIT
