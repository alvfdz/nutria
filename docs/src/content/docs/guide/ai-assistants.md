---
title: Connect an AI assistant
description: Let an AI assistant read your Nutria data, build your Library and change your plan over MCP.
sidebar:
  order: 8
---

Nutria has an [MCP](https://modelcontextprotocol.io) endpoint, so an AI assistant that supports MCP can read your data and answer questions such as "what do I still need to eat today?" or "what's on my plan this week?". It can also build your Library for you ("suggest a meal with these four ingredients and create it") and change your plan when you ask it to "schedule my week" or tell it "I ate lunch". Nutria runs no AI itself: you bring your own assistant.

## What an assistant can read

A connected assistant can read:

- **Your Budget**: your daily calorie target, its protein/carbs/fat split, and each Meal Slot's share and targets.
- **Any day of your plan**: the Planned meals in each Meal Slot, which ones you've ticked as eaten, and what's left of the day's and each Meal Slot's budget, counted two ways:
  - **after what you've eaten**: only meals you've ticked count, as in the kcal left on the [Today](/nutria/guide/today/) page;
  - **after everything planned**: every Planned meal counts, ticked or not, so it's the room left for more food.
- **Your plan over a range of days**, up to 31 days at a time, such as a week.
- **Your Meals**, with their Ingredients, grams and macros. It can search them by name or by Ingredient.
- **Your Ingredients**, with their macros per 100 g. It can search them by name.
- **[Open Food Facts](https://world.openfoodfacts.org)**, the same food search as on the [Ingredients](/nutria/guide/ingredients/) page, so it can look up accurate macros rather than guess them.

## What an assistant can add to your Library

A connected assistant can add, but never delete or edit:

- **Ingredients**, either a product it found on Open Food Facts or one you describe with its macros per 100 g. If you already have one with a similar name, the assistant is told, so it can check with you before you end up with a duplicate.
- **Meals**, from Ingredients already in your Library and their grams.

The same rules as the forms in the app apply, such as a name of at most 80 characters and no negative macros. When something breaks a rule, the assistant is told why, so it can fix it or ask you. Assistants are asked to check your Library before adding anything. It can't change your Budget or your Meal Slots.

## What an assistant can change in your plan

A connected assistant can change your plan, under the same rules as the [Calendar](/nutria/guide/calendar/) and [Today](/nutria/guide/today/) pages:

- **Plan a Meal** from your Library into a Meal Slot, on today or a later day ("schedule my week").
- **Move a Planned meal** to another day or Meal Slot ("move Thursday's dinner to Friday"). The day it leaves and the day it lands on must both be today or later. A meal moved off today is unticked.
- **Remove a Planned meal** from today or a later day. The Meal stays in your Library. Removing is marked as a destructive action, so assistants that support it ask you before they go ahead.
- **Tick or untick one of today's Planned meals** ("I ate lunch"). Only ticked meals count as eaten.
- **Swap a meal** ("I had pasta instead"): the assistant removes the Planned meal and plans the other Meal in its place, then ticks it if you've eaten it.

Days before today are locked, whoever is asking.

"Today" is the date on the computer that runs Nutria, the same as in the app, even when your assistant is somewhere else in the world.

:::caution[Your data goes to the assistant's provider]
Whatever a connected assistant reads from Nutria, and whatever you tell it to add, is sent to the company that runs it, under that company's terms. Connect only assistants you're happy to share your nutrition data with.
:::

## The MCP URL

Your instance's MCP URL is its address followed by `/api/mcp`:

```txt
https://nutria.example.com/api/mcp
```

It is on by default, with no setting to change. It is built from `BETTER_AUTH_URL`, so use exactly that address.

## Connect

1. In your assistant, add a remote MCP server (often called a custom connector or integration) and paste the MCP URL. You don't create or copy any key: the assistant registers itself with Nutria.
2. The assistant opens Nutria in your browser. Sign in if you aren't already.
3. The consent screen names the assistant and lists what it will be able to do. Choose **Allow** to connect it, or **Deny** to refuse.

![The consent screen](../../../assets/screenshots/consent.png)

The name on the consent screen is whatever the assistant registered with, and Nutria can't check it. Allow only an assistant you're connecting at that moment, and check that the address it sends you back to is the one you expect.

Once allowed, the assistant stays connected without asking you to sign in again, even after you sign out of Nutria in your browser. It loses access by itself after 90 days without use. To disconnect it, revoke it from [Connected apps](#connected-apps).

This relies on the assistant asking to stay signed in (the `offline_access` permission), which Nutria offers and most assistants request. One that doesn't has to come back to Nutria about once an hour, and as soon as you sign out. If you're signed in, it gets through without showing you anything; if not, you're asked to sign in again.

### Steps by assistant

Assistants rename their menus often, so if a step doesn't match what you see, look in the assistant's own help for adding a remote MCP server. Replace `https://nutria.example.com/api/mcp` with your [MCP URL](#the-mcp-url).

- **ChatGPT**: in **Settings → Apps**, add a custom MCP server or app. Some plans first need **Developer mode**, under **Advanced settings**. Paste the MCP URL and choose **OAuth** as the authentication. It runs in the cloud, so your instance needs a [public HTTPS address](#where-it-works).
- **Claude.ai** (and the Claude desktop and mobile apps): under **Connectors**, choose **Add custom connector**, paste the MCP URL, then **Connect**. On Team and Enterprise plans an organization owner adds the connector first. It runs in the cloud, so your instance needs a [public HTTPS address](#where-it-works).
- **Claude Code**: add the server, then run `/mcp` inside Claude Code and choose it to sign in:

  ```bash
  claude mcp add --transport http nutria https://nutria.example.com/api/mcp
  ```

- **Codex** (command line): add the server, then sign in:

  ```bash
  codex mcp add nutria --url https://nutria.example.com/api/mcp
  codex mcp login nutria
  ```

- **Any other MCP client**: add a remote server using Streamable HTTP (sometimes just called HTTP) at the MCP URL, with OAuth sign-in. Nutria doesn't speak the older SSE transport.

## Connected apps

Every assistant you allowed is listed under **Connected apps** on the [Account](/nutria/guide/account/) page, with when you connected it and when it was last used. "Last used" is accurate to within an hour.

![Connected apps on the Account page](../../../assets/screenshots/account.png)

- **Revoke** an assistant to cut it off at once. Nutria asks you to confirm first. Its next request is refused, and to use it again you connect it from the assistant and go through the consent screen once more.
- **Changing your password** revokes every connected app in one step, as does a [password reset](/nutria/deployment/password-reset/). Use it if you think someone else may have connected one.
- With no assistant connected, the card says so and links back to this guide.

![Confirming a revocation](../../../assets/screenshots/connected-app-revoke.png)

Only assistants you allowed appear. An assistant that registered with Nutria but was never allowed, for example because you chose **Deny** or closed the consent screen, isn't listed and can do nothing. Nutria deletes such registrations a day later.

## Where it works

- **Assistants that run in the cloud** (web and mobile apps) reach your instance over the internet, so it must be on a **public HTTPS address**. An instance on your home network or on `localhost` is out of their reach. See [Reverse proxy](/nutria/deployment/reverse-proxy/) to serve it over HTTPS. The MCP endpoint needs no proxy setting of its own, not even to turn off response buffering. Nutria ships no tunnel.
- **Assistants that run on your own computer** (command-line and desktop MCP clients) can use any address that computer can reach, `http://localhost:3000/api/mcp` included.

### Desktop app

The desktop app serves the same endpoint on its local address, `http://127.0.0.1:<port>/api/mcp`, where `<port>` is the one in the address bar of the app's window. Only assistants running on the same computer can reach it, and only while the app is open.

## Troubleshooting

- **Asked to sign in although you already are**: some assistants ask Nutria to confirm it's you. Sign in again and the connection carries on.
- **"This request has expired"** on the consent screen: the request is valid for ten minutes. Start connecting again from the assistant.
- **The assistant can't reach Nutria**: check that it can open the MCP URL. A cloud assistant needs HTTPS and a public address.
- **The assistant reports too many requests**: each account can make 120 requests a minute to the MCP URL, and 30 Open Food Facts searches a minute, shared with the app's search. Wait a minute and try again.
- **The assistant can't save a product it found**: it can save a product by its code only within an hour of finding it, and only while Nutria keeps running. Ask it to search again.
- **The assistant says it isn't authorized**: it was revoked, your password changed, or it went unused for 90 days. Connect it again from the assistant to go through the consent screen once more.
