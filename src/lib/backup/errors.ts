/**
 * A record in a Backup points at another record the Backup doesn't hold,
 * such as a Meal item whose Ingredient is missing. Such a Backup could
 * never be Restored, so it is neither written nor read.
 */
export class BackupReferenceError extends Error {
  /**
   * @param what Which reference is broken, e.g. "Meal item points at an
   *   Ingredient".
   */
  constructor(what: string) {
    super(`${what} outside the Backup`);
    this.name = "BackupReferenceError";
  }
}
