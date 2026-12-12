# Nutria

A self-hosted nutrition planner: an owner sets a daily budget, builds a library of ingredients and meals, and plans which meals to eat on which days.

## Language

### Budget

**Budget**:
The owner's daily calorie target and its protein/carbs/fat split, together with its Meal Slots.
_Avoid_: Goals (except as the name of the screen), targets

**Meal Slot**:
One of the day's eating occasions, taking a fixed share of the Budget (e.g. Lunch, 35%).
_Avoid_: Slot alone when ambiguous, meal time

### Library

**Library**:
The owner's collection of Ingredients and Meals.

**Ingredient**:
A raw food with its macros per 100 g, typed by the owner or saved from Open Food Facts.
_Avoid_: Food, product, item

**Meal**:
A reusable, named combination of Ingredients with quantities, kept in the Library.
_Avoid_: Meal Template, recipe

### Plan

**Planned meal**:
A Meal placed in a Meal Slot on a given date; it counts as eaten only once ticked.
It can be planned, moved or removed only for today or later, and only today's can be ticked, unticked or swapped.
_Avoid_: Meal (when the calendar entry is meant), plan entry, scheduled meal

### Backup

**Backup**:
A file holding the Owner's Library, Budget and Planned meals at one moment, which any Nutria instance of the same or a newer release can Restore.
_Avoid_: Export, dump, snapshot

**Restore**:
Replacing all of the Owner's Library, Budget and Planned meals with what a Backup holds, past days and eaten ticks included.
_Avoid_: Import, load, merge

### Access

**Owner**:
The single person who has an account on a Nutria instance.
_Avoid_: User (outside code), customer

**AI assistant**:
An LLM client (ChatGPT, Claude, Codex…) acting in Nutria on the Owner's behalf.
_Avoid_: Agent, bot, integration

**Connected app**:
An AI assistant the Owner has approved to act on their behalf, until they revoke it.
_Avoid_: API token, integration, OAuth client
