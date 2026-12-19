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

/**
 * The file picked for a Restore is not a Nutria Backup: it isn't JSON, it
 * lacks the Backup marker, or it has no usable format version.
 */
export class BackupFormatError extends Error {
  /** @param reason What gave it away, for the logs. */
  constructor(reason: string) {
    super(`Not a Nutria Backup: ${reason}`);
    this.name = "BackupFormatError";
  }
}

/** The Backup was made by a newer Nutria, in a format this one can't read. */
export class BackupVersionError extends Error {
  /** The file's format version. */
  readonly version: number;

  /** @param version The file's format version. */
  constructor(version: number) {
    super(`Backup format version ${version} is newer than this Nutria reads`);
    this.name = "BackupVersionError";
    this.version = version;
  }
}

/**
 * The file is a Backup, but holds a value the Library, Budget or plan would
 * not accept, so none of it is Restored.
 */
export class BackupInvalidError extends Error {
  /** @param options.cause The validation failure, for the logs. */
  constructor(options?: { cause?: unknown }) {
    super("The Backup holds an invalid value", options);
    this.name = "BackupInvalidError";
  }
}
