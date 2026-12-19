---
title: Self-hosting
description: Run Nutria and its database with one compose file.
sidebar:
  order: 1
---

Nutria runs as two containers, the app and PostgreSQL, from the `compose.yaml` in the repository.

:::tip[No server?]
If you only want Nutria on your own computer, the desktop app for [Linux](/nutria/desktop/linux/), [Windows](/nutria/desktop/windows/) or [macOS](/nutria/desktop/macos/) needs no Docker and no configuration.
:::

## Prerequisites

- [Docker](https://docs.docker.com/get-started/get-docker/) with Docker Compose.

Nutria runs wherever Docker runs Linux containers: Linux, and macOS or Windows with Docker Desktop.

:::note[Using Podman?]
Podman works too, with a Compose provider. Replace `docker compose` with `podman compose` in every command.
:::

## 1. Get the code

Clone the repository and check out the latest release. Replace `vX.Y.Z` with the newest version on the [releases page](https://github.com/alvfdz/nutria/releases).

```bash
git clone https://github.com/alvfdz/nutria.git
cd nutria
git checkout vX.Y.Z
cp .env.example .env
```

:::caution[Run a release, not `main`]
`main` is the development branch and can hold unfinished work. Its database changes apply as soon as the app starts and can't be undone, so an instance that has run `main` may not be able to go back to a release.
:::

## 2. Configure `.env`

Three values are required. Compose refuses to start while the password or the secret is empty.

| Variable             | What it is                     | Requirements                                                                  |
| -------------------- | ------------------------------ | ----------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`  | Database password              | Any strong password without `@ / : #`                                         |
| `BETTER_AUTH_SECRET` | Signs the session cookies      | A random string of at least 32 characters                                     |
| `BETTER_AUTH_URL`    | The address you open Nutria at | The full origin, e.g. `http://localhost:3000` or `https://nutria.example.com` |

Generate the password and the secret however you like. For example, with `openssl`:

```bash
openssl rand -hex 24      # POSTGRES_PASSWORD
openssl rand -base64 32   # BETTER_AUTH_SECRET
```

:::caution

- The database password is set when the volume is first created; changing it later doesn't change it in an existing database.
- Keep the secret stable: changing it signs everyone out.

:::

Optional settings:

| Variable                       | Default | What it does                                                                                         |
| ------------------------------ | ------- | ---------------------------------------------------------------------------------------------------- |
| `APP_PORT`                     | `3000`  | Port on the host                                                                                     |
| `TZ`                           | `UTC`   | Your time zone (e.g. `Europe/Madrid`); decides when "today" starts and the time in Backup file names |
| `POSTGRES_USER`, `POSTGRES_DB` | —       | Database user and name                                                                               |
| `TRUSTED_PROXIES`              | —       | Only behind a reverse proxy; see [Reverse proxy](/nutria/deployment/reverse-proxy/)                  |

## 3. Start it

```bash
docker compose up -d --build --wait
```

Open `BETTER_AUTH_URL` (by default [http://localhost:3000](http://localhost:3000)). A fresh install takes you to the setup screen to create your account; see [First run](/nutria/guide/first-run/).

## Moving from another instance

To bring your data from another Nutria, whether the desktop app or another server:

1. On the old one, open **Account** and **Download a backup**.
2. On the new one, create your account on the setup screen. It should run the same release or a newer one.
3. Open **Account** there, choose **Restore from a backup** and pick the file.

Your library, budget and plan move with you. Your password, connected apps and preferences don't, so connect your AI assistants again. See [Restore](/nutria/guide/account/#restore).

## What runs where

- The **app** container applies any pending database migrations every time it starts, then serves Nutria.
- The app also serves an **MCP endpoint** at `/api/mcp`, on by default, so AI assistants you approve can read your data, add to your Library and change your plan; see [Connect an AI assistant](/nutria/guide/ai-assistants/). Its address comes from `BETTER_AUTH_URL`, and assistants that run in the cloud need it on a public HTTPS address.
- The **database** publishes no port: only the app can reach it, inside the compose network. Its data lives in a named volume and survives restarts and rebuilds.
- Every response carries standard security headers and a strict Content Security Policy.

## Troubleshooting

**"The server refused this request"** on the setup or login screen means Better Auth didn't trust where the request came from. Check the app's logs with `docker compose logs app`:

- `ERROR [Better Auth]: Invalid origin: https://nutria.example.com` (or `Invalid callbackURL: …`): the address in your browser doesn't match `BETTER_AUTH_URL`. Set it to exactly the address the line names (scheme, host and port) and restart with `docker compose up -d --wait`.
- `ERROR [Better Auth]: Blocked cross-site navigation login attempt`: a page on another website tried to sign in to your Nutria, and Better Auth's cross-site request forgery protection blocked it. Nutria's own screens never trigger this, so there's nothing to change.

**"The server refused this request because the browser didn't say where it came from"** means the request reached Nutria without an `Origin` header, which leaves nothing in the logs. If Nutria is behind a [reverse proxy](/nutria/deployment/reverse-proxy/), make sure it forwards the `Origin` header unchanged.

**"The server ran into a problem"** means the request reached Nutria but failed there, e.g. the database refused the new account. Check the app's logs with `docker compose logs app`.
