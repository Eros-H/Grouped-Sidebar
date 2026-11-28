# Paseo · Grouped Sidebar

A [Paseo](https://paseo.sh) sidebar view plugin that organizes projects into **collapsible company/group accordions** while preserving Paseo's native sidebar UX and design system.

## Features

- **Prominent company accordions:** Groups projects under collapsible company headers (`Bioflore`, `Marcelo`, `Titan`, `LookUp`, `Lacrux`, `Paseo`, `Personal`, plus any custom group) with rolled-up attention dots when collapsed.
- **Automatic grouping & clean project titles:** Groups by explicit overrides, custom rules, `Company · Project` prefixes, or repository folder paths (`.../repos/<company>/<repo>`, `paseo-*`, `lookup*`, `lacrux*`), and strips matching prefixes inside each accordion.
- **Native Paseo workspace rows:** Shows status indicators (including `CircleAlert` for `needs_input`), live GitHub PR badges (`#N` with state icon + external link on hover) and CI check status (`passed` / `failed` / `running`) directly from Paseo's workspace directory subscription, optional diff stats, hover Archive + `···` actions, and right-click context menus.
- **Native Paseo project headers:** Real uploaded project icons (swapping to collapse chevron on hover), hover `+` (New workspace) and `···` actions, and `+ New workspace` row for empty projects.
- **Native Display & Filter popover (`Settings2`):** Floating multi-page popover matching Paseo's built-in Display Preferences menu (`Sort`, `Title` vs `Branch`, `Show` — PR / Diff / Checks / Empty projects / Prefix stripping, `Projects` filter with project icons, `Status` filter, and `Clear filters`).
- **Per-device state & host-synced grouping:** Collapse state and display/filter preferences persist per device; company ordering and assignments sync across devices via **Settings → Plugins → Grouped Sidebar**.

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
