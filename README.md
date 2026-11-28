# Paseo · Grouped Sidebar

A [Paseo](https://paseo.sh) sidebar view plugin that organizes projects into **collapsible company/group accordions** while preserving Paseo's native sidebar UX and design system.

## Features

- **Prominent company accordions & drag-and-drop ordering:** Groups projects under collapsible company headers (`Bioflore`, `Marcelo`, `Titan`, `LookUp`, `Lacrux`, `Paseo`, `Personal`, plus any custom group) with animated `StatusRing` / status dot rollups when collapsed. Drag companies to reorder accordions, drag projects to reorder inside a company, or drag a project onto another company to move it.
- **Automatic grouping & clean project titles:** Groups by explicit overrides, custom rules, `Company · Project` prefixes, or repository folder paths (`.../repos/<company>/<repo>`, `paseo-*`, `lookup*`, `lacrux*`), and strips matching prefixes inside each accordion.
- **Native Paseo design tokens & workspace rows:** Uses Paseo's exact typography (`14px` base / `12px` meta, `36px` row height, `16px` icons), animated blue `StatusRing` for running agents, Paseo `statusDot*` colors (`needs_input` amber `!`, `attention` green, `failed` red, `done` gray), live GitHub PR + CI check badges, smooth hover trailing fade scrim (`Archive` + `⋮`) with tooltips, and right-click context menus.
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
