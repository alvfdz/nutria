/** Longest name a label shows in full; enough for any name the forms accept. */
const MAX_LABEL_NAME_LENGTH = 80;

/**
 * Reads a property of a value that may not even be an object.
 *
 * @param value The value.
 * @param key The property's key.
 * @returns The property, or `undefined` when there is none.
 */
function property(value: unknown, key: PropertyKey): unknown {
  return (value as Record<PropertyKey, unknown> | null | undefined)?.[key];
}

/**
 * Makes a name or date from the file fit to show in a message: without
 * control characters, and cut short when it is longer than any valid one.
 *
 * @param value The name or date, of any type.
 * @returns The text to show, or `null` when there is nothing to show.
 */
function shown(value: unknown): string | null {
  if (typeof value !== "string") return null;

  const text = value.replace(/\p{Cc}/gu, "").trim();
  if (text.length <= MAX_LABEL_NAME_LENGTH) return text || null;

  return `${text.slice(0, MAX_LABEL_NAME_LENGTH)}…`;
}

/**
 * Names one of a kind of record by its name, or by its position in the file
 * when it has none to show.
 *
 * @param kind The kind, starting the label.
 * @param record The record, unchecked.
 * @param index Its index in its list.
 * @returns The label, e.g. "Meal “Shake”" or "Meal 3".
 */
function namedLabel(kind: string, record: unknown, index: number): string {
  const name = shown(property(record, "name"));

  return name ? `${kind} “${name}”` : `${kind} ${index + 1}`;
}

/**
 * Names the record a path inside a Backup leads to, the way the Owner knows
 * it, so they can find it. Works on files that failed validation: whatever
 * is missing or malformed is named by its position instead.
 *
 * @param contents The Backup's data, checked or not.
 * @param path The keys leading to the record or to anything inside it, e.g.
 *   `["meals", 0, "items", 1, "grams"]`.
 * @returns The label, e.g. "Meal “Oatmeal bowl”, item 2", "Planned meal on
 *   2026-11-03" or "Budget"; "Backup" when the path leads to no record.
 */
export function recordLabel(
  contents: unknown,
  path: readonly PropertyKey[],
): string {
  const [list, index, innerList, innerIndex] = path;

  if (list === "budget") {
    if (index !== "slots" || typeof innerList !== "number") return "Budget";

    const slots = property(property(contents, "budget"), "slots");
    return namedLabel("Meal slot", property(slots, innerList), innerList);
  }

  if (typeof index !== "number") return "Backup";

  const record = property(property(contents, list), index);

  switch (list) {
    case "ingredients":
      return namedLabel("Ingredient", record, index);
    case "meals": {
      const meal = namedLabel("Meal", record, index);
      return innerList === "items" && typeof innerIndex === "number"
        ? `${meal}, item ${innerIndex + 1}`
        : meal;
    }
    case "plannedMeals": {
      const date = shown(property(record, "date"));
      return date ? `Planned meal on ${date}` : `Planned meal ${index + 1}`;
    }
    default:
      return "Backup";
  }
}
