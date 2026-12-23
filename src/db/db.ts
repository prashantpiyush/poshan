import Dexie, { type EntityTable } from 'dexie';
import type { BackupHistory, DiaryEntry, Food, FoodNutrientRow, Recipe, RecipeIngredient, Settings } from '../lib/types';

/** Older than the app's name. Never shown; changing it would leave existing diaries behind. */
export const DB_NAME = 'indian-food-diary';

export class DiaryDB extends Dexie {
  foods!: EntityTable<Food, 'id'>;
  food_nutrients!: EntityTable<FoodNutrientRow, 'id'>;
  food_diary!: EntityTable<DiaryEntry, 'id'>;
  recipes!: EntityTable<Recipe, 'id'>;
  recipe_ingredients!: EntityTable<RecipeIngredient, 'id'>;
  user_settings!: EntityTable<Settings, 'id'>;
  data_backup_history!: EntityTable<BackupHistory, 'id'>;

  constructor(name = DB_NAME, options?: ConstructorParameters<typeof Dexie>[1]) {
    super(name, options);
    /*
     * Migrations. Users' only copy of their data lives here, so:
     *  - never edit or remove a version that has shipped; add `this.version(n + 1)` below it;
     *  - list only the tables whose indexes change, and convert rows in `.upgrade()`;
     *  - never delete the database or clear a table in an upgrade.
     */
    this.version(1).stores({
      foods: 'id, name, barcode, category, updatedAt',
      food_nutrients: 'id, foodId, &[foodId+basis]',
      food_diary: 'id, date, [date+meal], foodId, recipeId, createdAt',
      recipes: 'id, name, updatedAt',
      recipe_ingredients: 'id, recipeId, foodId',
      user_settings: 'id',
      data_backup_history: 'id, at, type',
    });
  }
}
