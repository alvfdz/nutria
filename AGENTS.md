# Guide for coding agents

## Read first

- [`docs/vision.md`](docs/vision.md) before any change: keep it within the product scope and stack.
- [`docs/design-system.md`](docs/design-system.md) for any screen. Bring the parts you touch up to it, and extend it when the work needs something it doesn't cover.
- [`CONTRIBUTING.md`](CONTRIBUTING.md) to set up, run, test or migrate; the [documentation site](docs/src/content/docs/) to deploy.

## Project rules

- **Scope every query to its owner.** Repository functions take the `userId` and filter by it, on reads and writes alike. An unscoped query is a data leak. The only exceptions are lookups that establish who the owner is (such as resolving an access token) and reads of data that belongs to no owner (such as a registered OAuth client).
- **Authenticate server actions first.** Call `requireUser()` at the top, outside any `try/catch`, which would swallow its redirect.
- **Keep the domain shape.** `src/lib/<domain>/` splits into `repository.ts`, `schema.ts`, `errors.ts`, `form-state.ts` and `types.ts`. Server actions live in `src/app/(app)/<route>/actions.ts`.
- **Migrations are append-only.** Edit `prisma/schema.prisma`, then `npm run db:migrate -- --name <change>`. Never edit a committed migration, or `src/generated/`.
- **The desktop app wraps, never forks.** Everything specific to it lives in `desktop/`, a package of its own. Nothing under `src/` imports from it or branches on it, and self-hosting stays the primary way to run Nutria.
- **Docs move with the code.** A new or changed setting, command or behavior updates `.env.example` in the same change, `CONTRIBUTING.md` when developers see it, and the documentation site in `docs/src/content/docs/` when users or self-hosters see it (screenshots included). The README stays a short overview.
- **AI tooling stays vendor-neutral.** Rules live here and in `.agents/skills/`; tool-specific configuration stays local.

## Code standards

- **TSDoc on every export**: purpose, parameters, return value and thrown errors.
- **Tests ship with the code**, covering the happy path and the edge cases. They live in `__tests__/` next to the code; fixtures are in `test/factories.ts`. End-to-end tests are the exception: they cover journeys across the app, so they live in `e2e/`.

## Before you finish

```bash
npm run format && npm run lint && npm run typecheck && npm test
```

After changing a repository, the schema or a migration, also run `npm run test:integration` (needs the development database). When to add an integration test: [`CONTRIBUTING.md`](CONTRIBUTING.md#integration-tests).

After changing sign-in, `src/proxy.ts`, the security headers or a journey in `e2e/`, also run `npm run test:e2e` (needs the development database and Playwright's Chromium). When to add an end-to-end test: [`CONTRIBUTING.md`](CONTRIBUTING.md#end-to-end-tests).

## Third parties

Nutria is MIT-licensed. Check the license and terms before adding a package, copied code or assets, or an external service or data source.

- **Stop and ask** before adding anything copyleft or non-commercial (GPL, AGPL, SSPL, CC BY-NC…), unlicensed, or with terms you can't confirm.
- **Copied code, assets and external data sources** get an entry in `THIRD_PARTY_NOTICES.md` in the same change. External services and data also need the attribution their terms require, in the README's License section and, where users see the data, in the UI.
- **No third-party logos or brand names** without permission.

## Working style

- Keep output clear and to the point.
- Split independent tasks so they can run in parallel.
- **Never commit on your own.** Commit only when asked.
- **Use [Conventional Commits](https://www.conventionalcommits.org/)** for commit messages and pull request titles: `type(scope): summary`, with an optional scope, such as `fix(calendar): keep the selected week`.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `alvfdz/nutria`, managed with the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, each label named after its role: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root, created as terms and decisions settle. See `docs/agents/domain.md`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
