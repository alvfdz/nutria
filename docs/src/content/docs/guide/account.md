---
title: Account
description: Who you are signed in as, connected apps, password, backups, theme and the tutorial.
sidebar:
  order: 7
---

Open **Account** from the top-right of any page.

![The Account page](../../../assets/screenshots/account.png)

The top of the page shows the name and email you're signed in as. Below, each setting has its own row:

- **Connected apps**: the AI assistants you allowed to use your Nutria, with when you connected each one and when it was last used. **Revoke** cuts one off. See [Connected apps](/nutria/guide/ai-assistants/#connected-apps).
- **Change password**: enter your current password and a new one of at least 12 characters. Your other devices are signed out and every connected app is revoked.
- **Backup**: **Download a backup** saves a copy of your data, and **Restore from a backup** brings one back. See [Backup](#backup) and [Restore](#restore).
- **Tutorial**: **Replay the tutorial** opens the [welcome tutorial](/nutria/guide/first-run/#the-welcome-tutorial) again.

## Backup

![The Backup row on the Account page](../../../assets/screenshots/account-backup.png)

**Download a backup** saves a file named `nutria-backup-YYYY-MM-DD-HHmmss.json`, stamped with the date and time you made it (by the server's clock; on the desktop app, your computer's). It holds:

- your Library: every ingredient with its macros, and every meal with its ingredients, quantities and order;
- your Budget: the calorie target, the macro split and the meal slots in order;
- your plan: every planned meal, past and future, with whether you ticked it as eaten.

It holds nothing that gives access to your account: no name, email, password, session or connected app, and none of your preferences, such as the theme. It's plain JSON, so you can open it in any text editor to see what it holds.

Keep your backups somewhere other than the machine Nutria runs on, and download a fresh one [before every update](/nutria/deployment/updating/).

## Restore

**Restore from a backup** puts back everything a backup holds, on the same Nutria or another one, self-hosted or desktop. Pick the file and confirm:

![The confirmation shown before a restore](../../../assets/screenshots/account-restore.png)

:::caution[A restore replaces, it doesn't merge]
All of your current library, budget and planned meals are replaced with the backup's. If you might want them back, download a backup of them first.
:::

Past days and eaten ticks come back as they were, though the [calendar](/nutria/guide/calendar/) doesn't show weeks before the current one. Your account, password, connected apps and preferences stay as they are.

A restore is all or nothing: if anything goes wrong, your current data stays untouched and Nutria tells you why. It refuses:

- a file that isn't a Nutria backup, or is over 5 MB;
- a backup made by a newer version of Nutria: update Nutria, then restore it. Backups from older versions work;
- a backup holding something Nutria wouldn't accept, which can happen if the file was edited by hand: a value that isn't allowed, such as a negative quantity, a meal or planned meal that uses something the file doesn't hold, or two records with the same id.

When something inside the backup is wrong, Nutria names the record at fault and the problem, for example "Meal “Oatmeal bowl”, item 2: grams must be greater than 0", so you can fix the file and try again. It names one problem at a time.

## Theme

The sun/moon button in the header switches between dark and light.

## Forgot your password?

Nutria sends no email. Whoever runs the server can [reset it from the command line](/nutria/deployment/password-reset/).
