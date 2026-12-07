---
title: Connect an AI assistant
description: Let an AI assistant read your Nutria data over MCP.
sidebar:
  order: 8
---

Nutria has an [MCP](https://modelcontextprotocol.io) endpoint, so an AI assistant that supports MCP can read your data and answer questions such as "what's my budget?". Nutria runs no AI itself: you bring your own assistant.

Today an assistant can **read your Budget and Meal Slots**: your daily calorie target, its protein/carbs/fat split, and each Meal Slot's share and targets.

:::caution[Your data goes to the assistant's provider]
Whatever a connected assistant reads from Nutria is sent to the company that runs it, under that company's terms. Connect only assistants you're happy to share your nutrition data with.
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

Once allowed, the assistant stays connected without asking you to sign in again. It loses access by itself after 90 days without use. Signing out of Nutria in your browser doesn't disconnect it.

## Where it works

- **Assistants that run in the cloud** (web and mobile apps) reach your instance over the internet, so it must be on a **public HTTPS address**. An instance on your home network or on `localhost` is out of their reach. See [Reverse proxy](/nutria/deployment/reverse-proxy/) to serve it over HTTPS. Nutria ships no tunnel.
- **Assistants that run on your own computer** (command-line and desktop MCP clients) can use any address that computer can reach, `http://localhost:3000/api/mcp` included.

### Desktop app

The desktop app serves the same endpoint on its local address, `http://127.0.0.1:<port>/api/mcp`, where `<port>` is the one in the address bar of the app's window. Only assistants running on the same computer can reach it, and only while the app is open.

## Troubleshooting

- **Asked to sign in although you already are**: some assistants ask Nutria to confirm it's you. Sign in again and the connection carries on.
- **"This request has expired"** on the consent screen: the request is valid for ten minutes. Start connecting again from the assistant.
- **The assistant can't reach Nutria**: check that it can open the MCP URL. A cloud assistant needs HTTPS and a public address.
- **The assistant reports too many requests**: each account can make 120 requests a minute to the MCP URL. Wait a minute and try again.
- **The assistant says it isn't authorized**: connect it again from the assistant to go through the consent screen once more.
