/**
 * What a valid access token grants: who the AI assistant acts for, and which
 * Connected app it is. Every MCP tool receives the `ownerId` explicitly and
 * scopes its reads and writes by it.
 */
export type AccessGrant = {
  /** UUID of the Owner the token was issued to. */
  ownerId: string;
  /** The `client_id` of the AI assistant holding the token. */
  clientId: string;
  /** Scopes the Owner approved. */
  scopes: string[];
};

/** What the consent screen shows about the AI assistant asking for access. */
export type ConsentClient = {
  /** The `client_id` it registered under. */
  clientId: string;
  /** The name it registered with, or `null` when it gave none. */
  name: string | null;
  /** The home page it registered with, or `null` when it gave none. */
  uri: string | null;
};

/** One Meal Slot as `get_budget` reports it. */
export type AssistantMealSlot = {
  /** Display name, e.g. "Lunch". */
  name: string;
  /** Share of the daily Budget, 0–100. */
  percent: number;
  /** The slot's targets: its share of the day's kcal and grams. */
  calories: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
};

/** The Owner's Budget as `get_budget` reports it. */
export type AssistantBudget = {
  /** Daily calorie target, in kcal. */
  calories: number;
  /** The macro split, as shares of the day's calories, 0–100. */
  proteinPct: number;
  carbsPct: number;
  fatPct: number;
  /** The daily targets in grams, from the split and 4/4/9 kcal per gram. */
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  /** The day's Meal Slots, in dining order. */
  mealSlots: AssistantMealSlot[];
};
