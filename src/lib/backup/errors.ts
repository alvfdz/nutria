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
 * Something in a Backup can't be Restored, so none of it is. Says which record is at fault and what is wrong with it, in words the
 * Owner can be shown.
 */
export class BackupInvalidError extends Error {
  /** The record at fault, e.g. "Meal “Oatmeal bowl”, item 2". */
  readonly record: string;

  /** What is wrong with it, e.g. "grams must be greater than 0". */
  readonly problem: string;

  /**
   * @param record The record at fault, as `recordLabel` names it.
   * @param problem What is wrong with it, continuing the sentence the record
   *   starts, with no final period.
   * @param options.cause The validation failure, for the logs.
   */
  constructor(record: string, problem: string, options?: { cause?: unknown }) {
    super(`${record}: ${problem}`, options);
    this.name = "BackupInvalidError";
    this.record = record;
    this.problem = problem;
  }
}

/** The kinds of record a Backup links by id, as the Owner reads them. */
export type BackupLinkedKind = "ingredient" | "meal" | "meal slot";

/**
 * A record in a Backup points at another record the Backup doesn't hold,
 * such as a Meal item whose Ingredient is missing. Such a Backup could
 * never be Restored, so it is neither written nor read.
 */
export class BackupReferenceError extends BackupInvalidError {
  /**
   * @param record The record whose reference is broken; just its kind, e.g.
   *   "Meal item", when the Backup is being written or was already checked.
   * @param missing The kind of record it points at.
   */
  constructor(record: string, missing: BackupLinkedKind) {
    super(record, `its ${missing} is not in this backup`);
    this.name = "BackupReferenceError";
  }
}

/**
 * Two records of one kind in a Backup share an id, so what points at it is
 * ambiguous.
 */
export class BackupDuplicateIdError extends BackupInvalidError {
  /**
   * @param record The second record to use the id.
   * @param kind The kind of both records.
   */
  constructor(record: string, kind: BackupLinkedKind) {
    super(record, `another ${kind} has the same id`);
    this.name = "BackupDuplicateIdError";
  }
}
