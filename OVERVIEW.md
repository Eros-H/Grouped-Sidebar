# Grouped Sidebar

Replaces Paseo's flat project list with **collapsible company/group accordions** while preserving Paseo's native workspace rows, hover controls, right-click menus, PR + CI check badges, and Display Preferences (`Settings2`) popover.

## Features

- **Collapsible company accordions** (e.g. `Acme`, `Open Source`, `Personal`, or any custom group) with rolled-up attention dots when collapsed.
- **Automatic grouping** by display-name prefix (`Company · Project`) **and** parent repository folder (`.../repos/<company>/<repo>`), so projects stay grouped even after removing prefixes from their names. Projects that match neither land in the default group (`Personal`).
- **Drag-and-drop ordering** of accordions and of projects inside each accordion; drop a project on another accordion to move it there.
- Hover over a desktop workspace to see its name, host, branch, directory, diff stats, and available pull request and checks. Click the branch or directory to copy it.
- Choose **Select** from a workspace menu to select rows across projects. **Archive** acts on the selected workspaces. Use **Exit selection** or Escape to cancel.
- **Native Display Preferences (`Settings2`) popover:** Multi-page floating menu for `Sort`, `Title` (`Title` / `Branch`), `Show` (Pull request, Diff stats, Checks, Empty projects, Prefix stripping), `Projects`, and `Status`.

## Setup

Open **Settings → Sidebar → Sidebar view** and choose **Grouped by Company**. Accordion order, default group, and prefix stripping are configured in **Settings → Grouped Sidebar**.

## Data access

- Group order, project-to-group assignments, and project order are stored as host-scoped plugin settings in the Paseo daemon and sync across connected devices. Collapse state and display filters are stored per device.
- The daemon side reads Paseo's cached custom project icons from the Paseo home directory to show them in project headers.
- The plugin makes no network requests of its own and sends no data to agent providers.
