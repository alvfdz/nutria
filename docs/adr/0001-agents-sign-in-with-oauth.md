# AI assistants sign in with OAuth, not personal tokens

AI assistants reach Nutria through a single MCP endpoint, and authenticate with OAuth 2.1 (authorization code + PKCE) issued by Nutria itself, rather than with personal tokens the Owner generates and pastes. ChatGPT's and Claude.ai's MCP connectors accept only OAuth or no authentication, never a static key or custom header, and nearly every client that does accept a bearer token also supports OAuth, so one mechanism covers them all.

## Considered Options

- **Personal tokens only**: simplest, but locks out ChatGPT and Claude.ai, the main targets.
- **Both**: a second credential type to secure and document with no client that needs it today; can still be added later for headless scripts.
- **A REST API alongside MCP**: rejected; a second surface to scope and document with no client asking for it.

## Consequences

- Remote AI assistants need the instance on a public HTTPS URL; Nutria ships no tunnelling. The desktop app serves the same endpoint on `127.0.0.1`, so it works only with local clients.
- Client registration is open (dynamic client registration): registering grants nothing until the Owner signs in and consents, and ChatGPT and Claude.ai cannot connect without it.
