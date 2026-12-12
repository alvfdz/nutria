# Owner backups are versioned JSON files, not database dumps

The Owner protects their data with a Backup: a JSON file holding their Library, Budget and Planned meals, which they download from the Account page and Restore from there on any instance. We chose this over documenting `pg_dump` because a backup has to be something every Owner can make and use, from a button in the app, whether they self-host or run the desktop app, whose embedded PGlite database has no `pg_dump` to run. The file carries its own format version, independent of the app version, so a Backup made before an upgrade can still be restored after it.

## Considered Options

- **`pg_dump` and restore, documented for operators**: copies everything exactly, but needs a terminal and database access, does nothing for desktop users, and a dump only restores onto the schema it came from, so it can't carry data across a release that changed the schema.
- **Both a dump and a Backup**: two mechanisms to document and test for the same need; operators can still run `pg_dump` themselves if they want a full copy.
- **Merging on Restore**: rejected. Deciding whether two Ingredients are the same, which Budget wins and how Planned meals collide is a different feature (sharing), and it gets in the way of the main use: getting back exactly what was saved.
- **Automatic backups on the server**: deferred. A Backup written to the instance's own volume is lost with that volume, so it only helps with a mounted target folder and retention settings; the update guide asks the Owner to download one first instead.

## Consequences

- Every release must Restore every older format: a format change ships with a step that upgrades the previous format, and a file from a newer format is refused with a message to update Nutria.
- A Restore replaces all of the Owner's Library, Budget and Planned meals in one transaction, behind a confirmation. It brings back past days and eaten ticks, skipping the rule that plans are made only for today or later, but checks every value and reference against the same schemas as the forms and restores nothing if any fails.
- A Backup holds no account, password, session or Connected app. Restoring on a new instance means creating the Owner account first, and records get new ids, since the file's ids only link its own records together.
- Backup and Restore are UI-only: AI assistants can't trigger them over MCP, because Restore wipes the Owner's data.
