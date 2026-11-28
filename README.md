# Paseo · Grouped Sidebar

A [Paseo](https://paseo.sh) sidebar view plugin that organizes projects into **collapsible company/group accordions**.

## Features

- **Two-level collapsible hierarchy:** Company accordions → Projects (with their custom Paseo icons and `+` New workspace action) → Workspaces.
- **Automatic grouping:** Groups projects from explicit overrides, custom rules, `Company · Project` prefixes, or repository folder paths (`.../repos/<company>/<repo>`, `paseo-*`, `lookup*`, `lacrux*`).
- **Clean project titles:** Automatically strips matching `<Company> · ` prefixes inside each accordion, and continues grouping by folder path if you rename projects to drop prefixes permanently.
- **Status rollups:** Collapsed company headers show a status dot when any workspace inside is `running`, `needs_input`, or `failed`.
- **Per-device collapse state & host-synced ordering:** Expanded/collapsed accordions persist per device; group ordering and display options sync via **Settings → Plugins → Grouped Sidebar**.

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
