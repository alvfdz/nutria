/**
 * Renders a macro value for display, dropping the fractional part when it
 * rounds away so values do not carry a trailing ".0". Computed totals often land
 * a hair off a whole number, as with 0.1 + 0.2.
 *
 * @param value Macro quantity to format.
 * @returns The value as a string, at most one decimal place.
 */
export function formatMacro(value: number): string {
  return String(roundMacro(value));
}

/**
 * Rounds a macro value to the one decimal place the Library shows, so sums
 * of densities that land a hair off a whole number read as that number.
 *
 * @param value Macro quantity, in kcal or grams.
 * @returns The value to at most one decimal place.
 */
export function roundMacro(value: number): number {
  return Number(value.toFixed(1));
}
