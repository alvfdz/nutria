import { BackupReferenceError } from "./errors";

/**
 * Translates the id a record is known by on one side, the database or the
 * file, to the other side's.
 *
 * @param ids The id → translated id lookup.
 * @param id The id referred to.
 * @param what Which reference this is, for the error message.
 * @returns The translated id.
 * @throws {BackupReferenceError} When the referred record is not in the Backup.
 */
export function resolveReference(
  ids: Map<string, string>,
  id: string,
  what: string,
): string {
  const translated = ids.get(id);
  if (translated === undefined) {
    throw new BackupReferenceError(what);
  }

  return translated;
}
