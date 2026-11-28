status: canonical

# Paseo · Grouped Sidebar

- Repo class: public (`https://github.com/Eros-H/Grouped-Sidebar`).
- Working branch: `main`.
- Text language for commits, PRs, UI, and docs: English.
- Author for commits: `Eros-H <ehrodm@gmail.com>`; no co-author line.
- Keep runtime boundaries strict per Paseo's plugin compiler:
  - `client/` and `index.client.tsx`: browser/React Native only (no `node:*` or `server/` imports).
  - `server/` and `index.server.ts`: daemon Node runtime only (no `client/` or React imports).
  - `shared/`: Zod schemas and pure helpers only.
- Verify changes with `npm run typecheck && npm test` before committing or updating the installed plugin.
