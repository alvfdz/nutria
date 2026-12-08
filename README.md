<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/nutria-dark.svg">
    <img src="docs/brand/nutria.svg" alt="Nutria, an otter holding an acorn" width="160">
  </picture>
</p>

<h1 align="center">Nutria</h1>

<p align="center">
  <a href="https://github.com/alvfdz/nutria/releases/latest"><img src="https://img.shields.io/github/v/release/alvfdz/nutria" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/alvfdz/nutria" alt="License: MIT"></a>
  <a href="https://github.com/alvfdz/nutria/actions/workflows/ci.yml?query=branch%3Amain"><img src="https://github.com/alvfdz/nutria/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="https://alvfdz.github.io/nutria/"><img src="https://github.com/alvfdz/nutria/actions/workflows/docs.yml/badge.svg?event=workflow_dispatch" alt="Docs"></a>
</p>

Plan what you eat, not just log it. Nutria is a self-hosted macro tracker and
meal planner, free and open source.

![The Today page: the day's meals and what's left of the budget](docs/src/assets/screenshots/today.png)

- **Set your budget**: daily calories and a protein/carbs/fat split, divided
  across your meals.
- **Build your library**: ingredients, by hand or imported from Open Food
  Facts, combined into reusable meals.
- **Plan your week**: put meals on a calendar and see each slot's budget
  before you eat.
- **Tick off today**: mark what you ate, swap what changed, see what's left.
- **Plan by chat**: connect your AI assistant over MCP and ask it what's left
  for today, to build a meal from what's in your fridge, or to plan your week.

> [!IMPORTANT]
> Nutria is a planning tool, not medical advice, and neither are suggestions
> from an AI assistant connected to it. If you manage your diet for a health
> condition, follow your doctor or dietitian.

**[Documentation](https://alvfdz.github.io/nutria/)**:
[deploy it](https://alvfdz.github.io/nutria/deployment/self-hosting/) ·
[desktop app](https://alvfdz.github.io/nutria/desktop/linux/) ·
[user guide](https://alvfdz.github.io/nutria/guide/first-run/) ·
[AI assistants](https://alvfdz.github.io/nutria/guide/ai-assistants/)

## Quick start

With Docker and Docker Compose:

```bash
git clone https://github.com/alvfdz/nutria.git
cd nutria
git checkout vX.Y.Z    # the latest release: github.com/alvfdz/nutria/releases
cp .env.example .env   # set POSTGRES_PASSWORD, BETTER_AUTH_SECRET and BETTER_AUTH_URL
docker compose up -d --build --wait
```

Then open [http://localhost:3000](http://localhost:3000). The
[self-hosting guide](https://alvfdz.github.io/nutria/deployment/self-hosting/)
explains each setting, reverse proxies and updates.

No server? Nutria also comes as a desktop app for
[Linux](https://alvfdz.github.io/nutria/desktop/linux/),
[Windows](https://alvfdz.github.io/nutria/desktop/windows/) and
[macOS](https://alvfdz.github.io/nutria/desktop/macos/), with nothing to
configure. Self-hosting remains the main, best-supported way to
run it.

## Contributing

Built with Next.js, TypeScript, Tailwind CSS, shadcn/ui and PostgreSQL via
Prisma; the desktop app wraps the same server in Electron. [`CONTRIBUTING.md`](CONTRIBUTING.md) covers the development setup and
workflow, and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) what to expect from
a hobby project. [`docs/vision.md`](docs/vision.md) sets the product direction, and
[`docs/design-system.md`](docs/design-system.md) sets the look of every screen.

## License

Nutria's code is released under the [MIT License](LICENSE). It is provided "as
is", with no warranty and no support of any kind.

Third-party code copied into this repository, and the fonts bundled at build
time, keep their own licenses: see
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

### Food data

The MIT License does not cover food data. Food search results, in the app and
through a connected AI assistant, come from
[Open Food Facts](https://world.openfoodfacts.org) contributors. The database is
available under the Open Database License, its individual contents under the
Database Contents License, and product images under Creative Commons
Attribution-ShareAlike. See their
[terms of use](https://world.openfoodfacts.org/terms-of-use).

This data may contain errors and must not be used for medical purposes. Nutria
is not medical advice.
