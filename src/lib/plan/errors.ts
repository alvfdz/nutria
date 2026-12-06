/**
 * Error raised when a meal is planned against a meal template or a meal slot
 * the user does not own, or that no longer exists. Both cases look the same
 * on purpose, so another user's ids reveal nothing.
 *
 * Lives in its own module (rather than in `repository.ts`) so server actions
 * and their tests can import it without pulling in the `server-only`
 * repository and its Prisma machinery.
 */
export class PlanTargetNotFoundError extends Error {
  /** Which reference failed: the meal template or the meal slot. */
  readonly target: "meal" | "slot";

  /**
   * @param target Which reference failed.
   * @param id The id that was submitted for it.
   */
  constructor(target: "meal" | "slot", id: string) {
    super(`Unknown ${target === "meal" ? "meal" : "meal slot"}: ${id}`);
    this.name = "PlanTargetNotFoundError";
    this.target = target;
  }
}

/**
 * Error raised when a Planned meal the Owner asked to change doesn't exist or
 * isn't theirs. Both cases look the same on purpose.
 */
export class PlannedMealNotFoundError extends Error {
  /**
   * @param id The plan row id that was submitted.
   */
  constructor(id: string) {
    super(`Unknown plan meal: ${id}`);
    this.name = "PlannedMealNotFoundError";
  }
}

/**
 * Error raised when a plan change touches a day before today. Past days are
 * locked: what was planned and eaten there is history.
 */
export class PlanDayPassedError extends Error {
  /** The day that was refused, `YYYY-MM-DD`. */
  readonly date: string;

  /**
   * @param date The day that was refused, `YYYY-MM-DD`.
   */
  constructor(date: string) {
    super(`Plans can only be changed for today or later: ${date}`);
    this.name = "PlanDayPassedError";
    this.date = date;
  }
}

/**
 * Error raised when a Planned meal is ticked, unticked or swapped on any day
 * but today: a future meal can't be eaten yet, and past days are locked.
 */
export class PlannedMealNotTodayError extends Error {
  /** The day the Planned meal sits on, `YYYY-MM-DD`. */
  readonly date: string;

  /**
   * @param date The day the Planned meal sits on, `YYYY-MM-DD`.
   */
  constructor(date: string) {
    super(`Only today's planned meals can be ticked or swapped: ${date}`);
    this.name = "PlannedMealNotTodayError";
    this.date = date;
  }
}

/** Error raised when a ticked Planned meal is swapped; it must be unticked first. */
export class PlannedMealEatenError extends Error {
  /**
   * @param id The plan row id that was submitted.
   */
  constructor(id: string) {
    super(`Untick the planned meal before swapping it: ${id}`);
    this.name = "PlannedMealEatenError";
  }
}
