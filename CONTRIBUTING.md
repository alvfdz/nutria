# Contributing to Nutria

This guide covers working on Nutria's code. To run an instance, see the
[self-hosting guide](https://alvfdz.github.io/nutria/deployment/self-hosting/).

Nutria is a hobby project: read the [code of conduct](CODE_OF_CONDUCT.md)
for how to behave and what to expect from the maintainer.

Read these before you change anything:

- [`docs/vision.md`](docs/vision.md): product scope, workflow and architecture.
- [`docs/design-system.md`](docs/design-system.md): the rules for every screen.
- [`AGENTS.md`](AGENTS.md): project rules and code standards. It is written
  for coding agents, but the rules apply to everyone.

## Prerequisites

- Node.js 22.18 or newer (developed on 24.x; `.nvmrc` selects it for nvm, fnm
  and similar tools).
- Docker with Docker Compose. Podman works too, with a Compose provider:
  replace `docker compose` with `podman compose` below.

## Development setup

```bash
npm install
docker compose -f compose.dev.yaml up -d --wait   # PostgreSQL only
npm run db:deploy                                 # apply the migrations
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). A fresh database sends
you to `/setup` to create the owner account.

`--wait` blocks until the database healthcheck passes, so the migrations
cannot race it. The data lives in the `nutria-dev-postgres` volume and
survives restarts. `docker compose -f compose.dev.yaml down -v` deletes it.

### Configuration

Development needs no configuration. `next dev`, the Prisma CLI and `scripts/`
load the committed `.env.development`, which holds the development database
URL and a public development secret. Development and self-hosting are
configured separately:

|               | Development                     | Self-hosting                   |
| ------------- | ------------------------------- | ------------------------------ |
| Compose file  | `compose.dev.yaml` (database)   | `compose.yaml` (app, database) |
| Configuration | `.env.development` (committed)  | `.env` (from `.env.example`)   |
| Read by       | Next.js, Prisma CLI, `scripts/` | Compose                        |
| Overrides     | `.env.development.local`        | none                           |

To change a development value, put it in `.env.development.local`
(gitignored). A self-hosting `.env` in the same checkout is also loaded, but
`.env.development` wins over it. See the Next.js guide to
[environment variables](https://nextjs.org/docs/app/guides/environment-variables)
for the full order.

`.env.development` applies to `next dev` only. `npm run build` and
`npm start` run in production mode and skip it, so a production build run
outside the container needs `DATABASE_URL`, `BETTER_AUTH_SECRET` and
`BETTER_AUTH_URL` from the environment or a gitignored
`.env.production.local`.

### Running outside the container

The container resolves each client's address from the connection
(`scripts/serve.ts`), which the sign-in rate limit relies on. `next dev` and
`npm start` don't: in production mode every client then shares one sign-in
allowance, and the app logs a warning about it on the first sign-in.

To build the production image on its own: `docker build -t nutria .`

### AI assistants (MCP)

AI assistants reach Nutria at `/api/mcp`, an MCP endpoint that authenticates
with OAuth tokens Nutria issues itself
([ADR 0001](docs/adr/0001-agents-sign-in-with-oauth.md)). The pieces:

- `src/lib/auth/auth.ts` configures Better Auth's OAuth provider plugin:
  open client registration, one-hour access tokens and 90-day rotating
  refresh tokens, under `/api/auth/oauth2/*`.
- `src/app/.well-known/` serves the discovery metadata, and
  `src/app/(auth)/consent/` the consent screen.
- `src/app/api/mcp/route.ts` checks the token and hands the request to
  `src/lib/ai-assistants/`, where the tools live. Each tool gets the owner's
  id from the token, never from its input. Write tools validate with the same
  domain schemas as the forms, and none deletes from the Library.
- `search_foods` and the app's `/api/foodfacts/search` both call
  `src/lib/foodfacts/search.ts`, so they share one cache and one per-owner
  rate limit.

The MCP URL and the token audience come from `BETTER_AUTH_URL`, so in
development the endpoint is `http://localhost:3000/api/mcp`. To try it, add
that URL to any MCP client that supports remote servers with OAuth (an MCP
inspector, or a command-line assistant): it registers itself, opens the
consent screen in your browser and can then call the tools.

## Commands

| Command                            | What it does                                          |
| ---------------------------------- | ----------------------------------------------------- |
| `npm run dev`                      | Starts the dev server                                 |
| `npm run build`                    | Production build                                      |
| `npm test`                         | Runs the Vitest suite                                 |
| `npm run test:watch`               | Runs Vitest in watch mode                             |
| `npm run test:coverage`            | Runs the suite with coverage                          |
| `npm run test:integration`         | Runs the integration tests on PostgreSQL              |
| `npm run test:live`                | Checks that the real Open Food Facts search works     |
| `npm run test:e2e`                 | Builds the app and runs the end-to-end tests          |
| `npm run typecheck`                | Generates the route types, then runs `tsc --noEmit`   |
| `npm run lint`                     | ESLint                                                |
| `npm run format`                   | Prettier, writing in place                            |
| `npm run format:check`             | Prettier, checking only, as CI does                   |
| `npm run db:generate`              | Regenerates the Prisma client into `src/generated`    |
| `npm run db:migrate -- --name <x>` | Creates and applies a migration after a schema change |
| `npm run db:deploy`                | Applies pending migrations without prompting          |
| `npm run db:reset`                 | Drops the schema and replays every migration          |
| `npm run db:studio`                | Opens Prisma Studio at localhost:5555                 |
| `npm run auth:reset-password`      | Resets the owner account's password                   |
| `npm run desktop:start`            | Builds the desktop app and opens it                   |
| `npm run desktop:package`          | Packages the desktop app for the system it runs on    |
| `npm run desktop:flatpak`          | Builds the desktop app's Flatpak bundle               |

`prisma generate` runs on `npm install`. On a checkout where it hasn't run
yet, run `npm run db:generate` before `typecheck` or `build`: both need the
generated client.

A schema change that touches the Library, Budget or Planned meals must also
decide whether the Backup format needs a new version (see
`src/lib/backup/types.ts` and [ADR 0002](docs/adr/0002-owner-backups-are-versioned-json.md)).
A Backup made by any release must keep restoring on every later one, so a
format change bumps `BACKUP_VERSION` and ships with a step that upgrades the
previous version's files, plus a test for that step. Restoring checks values
with the same schemas as the forms, so tightening an Ingredient, Meal or Goals
schema can also refuse older Backups: handle those in an upgrade step too.

`auth:reset-password` targets the database in `.env.development` unless
`DATABASE_URL` is set. It prompts for the password without echoing it, or
reads `NUTRIA_NEW_PASSWORD`. It signs the account out everywhere and revokes
every connected AI assistant. Nutria has one account, but a development
database from before the database enforced that may hold more; pass the one to
reset: `npm run auth:reset-password -- <email>`.

## Testing

The suite mocks the Prisma client, so it needs neither a database nor a
container. Tests live in `__tests__/` next to the code they cover; shared
fixtures are in `test/factories.ts`. After opening a dialog, call
`waitForDialogFocus()` from `test/dialog.ts` before typing into it: the
dialog moves focus to its first field a moment later, which on a slow CI
runner can land mid-typing.

`npm run test:coverage` fails when statements, branches, functions or lines
drop below 99% (`coverage.thresholds` in `vitest.config.mts`). Raise the floor
as coverage grows; don't lower it to get a change through.

### Integration tests

`npm run test:integration` runs the code against a real PostgreSQL. It needs
the [development database](#development-setup) running, and nothing else: it drops
and creates its own `nutria_test` database on that server, applies the
migrations, and never touches your development data. Run it when you change a
repository, the schema or a migration; CI runs it on every pull request.

Add an integration test only when PostgreSQL decides the outcome: constraints
and the errors they map to, cascades, transactions, races, ordering, dates.
Everything else belongs in the unit tests, so the two don't repeat each other.
They live next to the unit tests as `__tests__/<name>.int.test.ts`, with
helpers in `test/integration/`, and don't count towards coverage. Every table
is emptied before each test. There is only ever one account, as in the app:
the database refuses a second.

To use another server, set `TEST_DATABASE_URL` in the shell or in
`.env.test.local` (gitignored). The database's name must end in `_test`, and
`DATABASE_URL` is ignored. Two runs can't share a database, so give a second
checkout its own.

### End-to-end tests

`npm run test:e2e` drives the app in a real browser with
[Playwright](https://playwright.dev). It makes a production build and starts
it on port 3100 the way the container does, so `npm run dev` can stay open. It
needs the [development database](#development-setup) running, where it drops
and creates its own `nutria_e2e_test` database, and Chromium, which you install
once, and again when Playwright is updated:

```bash
npx playwright install --only-shell chromium
npm run test:e2e
```

Run it when you change sign-in, `src/proxy.ts`, the security headers or a
journey it covers; CI runs it on every pull request. `npx playwright test`
skips the build and tests the last one. To see what a failed test saw, open
its trace with the command Playwright prints, or download the
`playwright-report` artifact of the CI run.

Add an end-to-end test only for a journey that needs the browser and the
server together: navigation across pages, redirects, sessions, downloads, real
layout. Validation messages and edge cases belong in the unit tests.

The tests live in `e2e/` and follow a few rules:

- Import `test` from `e2e/fixtures.ts`, not from Playwright. It also fails a
  test on a console error, an uncaught exception or anything the
  Content-Security-Policy blocks.
- Find elements by role and label, as a user would.
- `first-run.setup.ts` creates the Owner through `/setup`, and the other tests
  start with that session. Avoid signing in again: the server allows 3
  attempts per 10 seconds.
- Every test starts with the Library, the Budget and the plan empty. Store
  what it needs with the helpers in `e2e/database.ts`, and use the screens only
  for what it tests.
- Use next week for anything on the calendar: all its days are open, whatever
  day the tests run on.
- Never call Open Food Facts. Fake `/api/foodfacts/search` with `page.route`.
- Tests run on a desktop screen. `mobile.spec.ts` runs on a phone's instead, and
  `calendar.spec.ts` on both. Add to the phone's only what the narrow layout
  changes.
- Nothing is retried. Fix a flaky test instead of running it again.

With `TEST_DATABASE_URL` set (see [Integration tests](#integration-tests)), it
uses that server and the same name ending in `_e2e_test`.

### Live check

Every other test fakes Open Food Facts. `npm run test:live` runs one real
search and checks that it still maps to foods with a name and macros. It never
checks specific products or values, which anyone can edit. Run it when you
change the request or the mapping in `src/lib/foodfacts/`.

`.github/workflows/live-check.yml` runs it every Monday, or by hand, and never
on a pull request. When it fails, the name of the failed test tells why:

- **Open Food Facts is available**: the service is down, unreachable, or
  limiting or blocking requests. Run the workflow again later; if it keeps
  failing, check that the service hasn't moved.
- **the response still maps to foods with a name and macros**: the service
  answered, but not as `src/lib/foodfacts/` expects, so searching is probably
  broken for users too.

## Before you open a pull request

```bash
npm run format && npm run lint && npm run typecheck && npm test
```

Also run `npm run test:integration` or `npm run test:e2e` when you change what
they cover: see [Integration tests](#integration-tests) and
[End-to-end tests](#end-to-end-tests).

CI (`.github/workflows/ci.yml`) runs the same checks, with coverage, on every
push to and pull request against `main`. Each run's summary page
shows the coverage totals, and the full HTML report is attached as the
`coverage` artifact for 14 days. Other jobs run the
[integration tests](#integration-tests), the
[end-to-end tests](#end-to-end-tests), and the
[desktop app](#desktop-app)'s own typecheck and tests on Linux, Windows
and macOS. A PR that touches
`docs/` also builds the documentation site, which publishes from releases
only.

Work is trunk-based: branch from `main` and open a pull request back into it.
`main` only changes through pull requests. To merge, a PR needs:

- the `check`, `integration` and `e2e` CI jobs to pass, on a branch that is up
  to date with `main`. The `desktop` jobs don't block a merge, but fix them
  when they fail;
- the approval of a code owner (listed in `.github/CODEOWNERS`). Pushing again
  dismisses it;
- every review thread resolved.

A new or changed setting, command or behavior updates this guide,
`.env.example` and, when users or self-hosters see it, the documentation
site in the same change.

## Desktop app

`desktop/` holds the desktop app: the same Nutria, for people who can't
self-host. It is a package of its own, so none of its dependencies reach the
container image, and nothing under `src/` knows about it. It wraps the app
instead of changing it:

- `src/main.ts` is the Electron window. It starts `src/server.ts` in a
  background process and opens `http://127.0.0.1:<port>`.
- `src/server.ts` does what the container's start command does: it brings
  the database up to date, then starts the standalone Next.js server.
- `src/database.ts` runs the database, PostgreSQL as WebAssembly
  ([PGlite](https://pglite.dev)), and serves it over a Unix socket (a named
  pipe on Windows), so the app connects with the same `pg` driver it uses
  against a real server. It never listens on a TCP port: the database asks
  for no password.
- `src/migrate.ts` applies `prisma/migrations` without the Prisma CLI,
  recording them in Prisma's own table.
- `src/settings.ts` keeps the generated `BETTER_AUTH_SECRET` and the port in
  the app's data folder.
- `src/password.ts` backs the **Reset password…** menu item: it sets a
  generated password with the same code as `auth:reset-password`, and
  `src/password-window.html` shows it once.

It reuses code from the root's `src/`, so install the root's packages first
(`npm install` at the repository root), then the desktop's:

```bash
cd desktop
npm install
npm start              # build Nutria and open it in a window
npm run typecheck && npm test
```

`npm start` runs `next build` first; `node scripts/build.mjs --skip-next`
reuses the last one. The data of an app started this way lives in
`~/.config/Nutria` (`~/Library/Application Support/Nutria` on macOS); pass `-- --user-data-dir=<folder>` to `npm start` to use
another folder. The tests run the real migrations on PGlite, so a migration
PostgreSQL accepts but PGlite doesn't fails there.

### Building the Flatpak

You need Flatpak with the Flathub remote, and `flatpak-builder`, from your
distribution or as a Flatpak:

```bash
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
flatpak install --user flathub org.flatpak.Builder   # unless flatpak-builder is installed
```

Then, from the repository root:

```bash
npm run desktop:flatpak
flatpak install --user desktop/release/nutria-*.flatpak
flatpak run io.github.alvfdz.Nutria
```

The first build downloads the runtime, the SDK and the Electron base app the
manifest names (about 1 GB). The installed app keeps its data in
`~/.var/app/io.github.alvfdz.Nutria`.

### Building the Windows installer

On Windows, from the repository root:

```bash
npm run desktop:package
```

It makes `desktop/release/nutria-<version>-x64-setup.exe`, unsigned. The
installed app keeps its data in `%APPDATA%\Nutria`.

The installer can only be built on Windows: Nutria's server holds binaries
compiled for the system `next build` ran on. If you have no Windows machine,
open a pull request: one that touches `desktop/` builds the installer in CI
and keeps it as the `nutria-windows` artifact of the run.

### Building the macOS disk image

On a Mac, from the repository root:

```bash
npm run desktop:package
```

It makes `desktop/release/nutria-<version>-<arch>.dmg`, where `<arch>` is
the processor of the Mac it was built on: `arm64` (Apple) or `x64` (Intel).
The installed app keeps its data in `~/Library/Application Support/Nutria`.

The app is signed ad hoc: with a signature that has no certificate behind
it (`identity: "-"` in `electron-builder.yml`). A Mac with an Apple
processor calls an app with no valid signature "damaged" and offers no way
to open it, so the script checks the signature with `codesign` and fails
without one. The signature costs nothing and needs no secret, but macOS
still warns on the first launch that it can't check the app; the
[documentation site](docs/src/content/docs/desktop/macos.md) tells people
how to go on. Removing the warning takes an Apple Developer ID certificate
and notarization, which the project doesn't have.

Like the installer, the disk image can only be built on the system it is
for, and for the processor it is built on. If you have no Mac, open a pull
request: one that touches `desktop/` builds both disk images in CI and
keeps them as the `nutria-macos-arm64` and `nutria-macos-x64` artifacts of
the run.

The icon, `desktop/icons/icon.png`, is `src/app/icon.svg` rendered at
512 × 512. macOS has its own, `desktop/icons/icon-mac.png`: the same acorn
on a dark tile with the margin and rounded shape every icon has there, since
macOS adds neither itself. It is `desktop/icons/icon-mac.svg` rendered at
1024 × 1024. Render both again when the icon changes.

### How a build is put together

Each step is a script in `desktop/scripts/`:

| Script            | What it does                                                                                                                     |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `npm run build`   | `next build`, then bundles the two processes and stages the server in `dist/`                                                    |
| `npm run package` | `build`, then electron-builder packages it: `release/linux-unpacked` on Linux, the installer on Windows, the disk image on macOS |
| `npm run flatpak` | Linux only: `package`, then wraps the app with `flatpak/io.github.alvfdz.Nutria.yml`                                             |

Two things must never ship, and the build refuses to go on when it finds
either in the packaged app (`scripts/after-pack.mjs`):

- **`.env` files.** Next.js copies the checkout's into its standalone output;
  a self-hosting `.env` holds real secrets.
- **Links that lead outside the app.** Next.js links some packages inside its
  output. The build copies what they point to instead, since a link can end
  up pointing into your checkout and a Windows installer can't hold one.

`.gitattributes` keeps the migrations on Unix line endings on every system.
A migration is identified by a checksum of its file, so the same migration
checked out with Windows line endings would count as a different one.

### Releases

Releases are immutable: once a release is published, no file can be added to
it or changed. So a release starts as a draft, and
`.github/workflows/desktop-release.yml` publishes it once the Flatpak, the
Windows installer and the macOS disk images are built, with the same scripts,
and attached to it. After bumping the version and merging the bump:

```bash
gh release create vX.Y.Z --draft --target main --title vX.Y.Z --notes-file notes.md
gh workflow run desktop-release.yml -f tag=vX.Y.Z
```

The workflow builds every file from the commit the draft targets, publishes
the release, which creates its tag, and then deploys the documentation site
from that tag. It stops before building when the release isn't a draft, or
when its tag doesn't match the version in the root `package.json`, which the
app takes its version from. If a build fails, the draft stays unpublished:
fix the cause and run the workflow again. Don't publish the draft by hand, or
the release goes out without its files for good.

A pull request that touches `desktop/` builds the files too and keeps them as
the `nutria-flatpak`, `nutria-windows`, `nutria-macos-arm64` and
`nutria-macos-x64` artifacts of the run, so you can try a change on a system
you don't have. To try the builds on any other branch, run the workflow by
hand with no tag.

Bump the runtime in the manifest (`runtime-version` and `base-version`) by
hand when Flathub announces the current one's end of life.

## Documentation site

The site in `docs/` is built with Astro Starlight and published to GitHub
Pages from the latest release, built from its tag
(`.github/workflows/docs.yml`), so it always matches the version self-hosters
run. It deploys when the desktop release workflow publishes that release, or when
it is promoted from a pre-release; other releases, such as a patch on an older line, don't replace
it. Docs changes merged to `main` are built there but go live with the next
release, so an urgent fix goes out as a patch release. To redeploy the latest
release's docs (after a failed deployment, say), run the workflow by hand on
its tag. To preview it:

```bash
cd docs
npm install
npm run dev
```

Pages live in `docs/src/content/docs/`, screenshots in
`docs/src/assets/screenshots/`.

## AI agent skills

`AGENTS.md` gives coding agents the project's rules, and `.agents/skills/`
holds skills they load for specific tasks. Only skills written for this
project are committed. The third-party ones (shadcn, Vercel's React best
practices, Anthropic's frontend design) are pinned in `skills-lock.json` and
restored with:

```bash
npx skills experimental_install
```

The files in `docs/agents/` tell engineering skills how this repository handles
issues, triage labels and domain docs. The skills they mention, such as
`/triage` and `/domain-modeling`, come from
[mattpocock/skills](https://github.com/mattpocock/skills). They're optional and
aren't in `skills-lock.json`; install them yourself if you want to use them.

## Dependencies

Before adding a package, copied code or an external service, check its
license: see [Third parties](AGENTS.md#third-parties).

Dependabot (`.github/dependabot.yml`) opens a monthly batch (on the 1st) of grouped PRs
against `main`: packages that must move together (Next.js, Prisma, React, Vitest, Tailwind)
share one, the remaining minor and patch updates share another, and any other
major gets its own. New releases wait 3 days (npm majors 7) before being
proposed. Security updates wait for neither the batch nor those days. The desktop app's
packages (`desktop/package.json`) share one more monthly PR for minor and
patch updates, and get one PR per major; its `pg`, `typescript`, `vitest` and
`@types/*` are only used by its checks, so keep them on the root's versions:
a TypeScript major opens one PR for the root and one for `desktop/`, to merge
or close together. The documentation site's packages (`docs/package.json`)
share one monthly PR, majors included. Three things Dependabot doesn't handle:

- `allowScripts` in `package.json` names `prisma` and `@prisma/engines` with
  their exact versions. When they change, update their entries in the same PR,
  or npm skips their install scripts.
- Node and PostgreSQL majors are updated by hand; a rebuild picks up the
  images' minor and patch releases. A Node major moves the `Dockerfile`,
  `.nvmrc`, `engines` and `@types/node` (in the root and `desktop/`, where
  Dependabot holds its majors back) together. A PostgreSQL major moves
  `compose.yaml`, `compose.dev.yaml` and `.github/workflows/ci.yml` together,
  and needs a way to upgrade existing data.
- In `desktop/`, minors and majors of `@electric-sql/*` (PGlite) are held
  back. A PGlite minor can move to a new PostgreSQL major, which won't open
  the data folder existing installs already have: bump it by hand, together
  with a way to upgrade that data.

The actions in `.github/workflows/` get their own monthly PR.
