-- Lets an account be deleted along with everything it owns. The cascade from
-- "users" reaches "ingredients" before the one from "meals" has removed the
-- "meal_items" that use them, so the foreign key that protects an ingredient
-- in use refuses the delete. ON DELETE NO ACTION wouldn't be enough: its check
-- also runs before that second cascade. This trigger deletes the meals, and so
-- their items, first. Their plans go before them, because the foreign key that
-- protects a planned meal would refuse this delete. The cascades remove the
-- rest.
--
-- Prisma does not manage triggers or functions, so later migrations generated
-- from the schema leave this in place.

CREATE FUNCTION "nutria_clear_meals_of_deleted_user"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM "plan_meals" WHERE "userId" = OLD."id";
  DELETE FROM "meals" WHERE "userId" = OLD."id";

  RETURN OLD;
END;
$$;

CREATE TRIGGER "users_clear_meals"
BEFORE DELETE ON "users"
FOR EACH ROW EXECUTE FUNCTION "nutria_clear_meals_of_deleted_user"();
