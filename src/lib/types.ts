export const NUTRIENT_KEYS = [
  'calories', 'protein', 'carbs', 'sugar', 'addedSugar', 'fat', 'saturatedFat', 'transFat', 'fibre', 'sodium',
] as const;
export type NutrientKey = (typeof NUTRIENT_KEYS)[number];
/** A missing key means "unknown". It is never the same thing as 0. */
export type Nutrients = Partial<Record<NutrientKey, number>>;

export const NUTRIENTS: Record<NutrientKey, { label: string; short: string; unit: string; limit?: boolean; sub?: boolean }> = {
  calories: { label: 'Calories', short: 'Calories', unit: 'kcal' },
  protein: { label: 'Protein', short: 'Protein', unit: 'g' },
  carbs: { label: 'Carbohydrates', short: 'Carbs', unit: 'g' },
  sugar: { label: 'Total sugar', short: 'Sugar', unit: 'g', limit: true, sub: true },
  addedSugar: { label: 'Added sugar', short: 'Added sugar', unit: 'g', limit: true, sub: true },
  fat: { label: 'Total fat', short: 'Fat', unit: 'g' },
  saturatedFat: { label: 'Saturated fat', short: 'Sat. fat', unit: 'g', limit: true, sub: true },
  transFat: { label: 'Trans fat', short: 'Trans fat', unit: 'g', limit: true, sub: true },
  fibre: { label: 'Dietary fibre', short: 'Fibre', unit: 'g' },
  sodium: { label: 'Sodium', short: 'Sodium', unit: 'mg', limit: true },
};

export const BASES = ['perServing', 'per100g', 'per100ml'] as const;
export type Basis = (typeof BASES)[number];
export const BASIS_LABEL: Record<Basis, string> = { perServing: 'Per serving', per100g: 'Per 100 g', per100ml: 'Per 100 ml' };
/** The profiles are independent: each holds only what was entered or imported for that basis. */
export type Profiles = Partial<Record<Basis, Nutrients>>;

export const UNITS = ['g', 'ml', 'serving', 'piece'] as const;
export type Unit = (typeof UNITS)[number];
export const MEASUREMENTS = ['solid', 'liquid', 'countable', 'custom'] as const;
export type MeasurementType = (typeof MEASUREMENTS)[number];

export interface Serving {
  /** Together: "1 serving = `size` `unit`", e.g. 30 g, 200 ml, 4 pieces. */
  size?: number;
  unit?: 'g' | 'ml' | 'piece';
  description?: string;
  weightG?: number;
  volumeMl?: number;
  /** What one piece is called: "slice", "egg", "katori"… */
  pieceName?: string;
}

export type NutritionSource = 'user' | 'label' | 'openfoodfacts' | 'usda' | 'estimate';
export interface SourceData {
  provider: 'openfoodfacts';
  fetchedAt: string;
  nutritionDataPer?: string;
  servingSizeText?: string;
  productQuantityText?: string;
  prepared?: boolean;
  /** The nutrition fields exactly as the source returned them. */
  nutriments: Record<string, unknown>;
}

export interface Food {
  id: string;
  name: string;
  brand?: string;
  barcode?: string;
  category?: string;
  imageUrl?: string;
  measurementType: MeasurementType;
  preferredUnit: Unit;
  serving: Serving;
  productQuantity?: string;
  ingredients?: string;
  allergens?: string;
  nutritionSource: NutritionSource;
  verified: boolean;
  sourceData?: SourceData;
  createdAt: string;
  updatedAt: string;
}
export interface FoodNutrientRow { id: string; foodId: string; basis: Basis; nutrients: Nutrients; createdAt: string; updatedAt: string }
export type FoodWithNutrition = Food & { nutrition: Profiles };

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snacks'] as const;
export type Meal = (typeof MEALS)[number];
export const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snacks: 'Snacks / Others' };

export interface DiaryEntry {
  id: string;
  date: string; // local calendar day, YYYY-MM-DD
  meal: Meal;
  source: 'quick' | 'food' | 'scan' | 'recipe';
  foodId?: string;
  recipeId?: string;
  name: string;
  brand?: string;
  quantity: number;
  unit: Unit;
  measurementType: MeasurementType;
  /** Snapshots: never refreshed from the food or recipe. */
  serving: Serving;
  profiles: Profiles;
  /** null when nothing could be calculated because no nutrition was entered. */
  basisUsed: Basis | null;
  consumed: Nutrients;
  /** Consumed values the user typed over the calculated ones. */
  overrides?: Nutrients;
  /** Nutrients whose value is a partial sum because a recipe ingredient lacked data. */
  incomplete?: NutrientKey[];
  createdAt: string;
  updatedAt: string;
}

export interface Recipe {
  id: string;
  name: string;
  method: 'ingredients' | 'manual';
  finishedWeightG?: number;
  servings?: number;
  servingSizeG?: number;
  preferredUnit: 'g' | 'serving';
  /** Kept even while the ingredient method is active, and vice versa. */
  manualTotals: Nutrients;
  createdAt: string;
  updatedAt: string;
}
export interface RecipeIngredient {
  id: string;
  recipeId: string;
  foodId?: string;
  position: number;
  name: string;
  quantity: number;
  unit: Unit;
  serving: Serving;
  profiles: Profiles;
  measurementType: MeasurementType;
  consumed: Nutrients;
  snapshotAt: string;
}
export type RecipeWithIngredients = Recipe & { ingredients: RecipeIngredient[] };

export interface Settings {
  id: 'settings';
  goals: Nutrients;
  /** Calories a day that keep the weight steady. Missing: the deficit is measured against the calorie goal. */
  maintenanceCalories?: number;
  backupReminderDays: number; // 0 = off
  lastFullExportAt?: string;
  updatedAt: string;
}
export interface BackupHistory {
  id: string;
  type: 'export-full' | 'export-foods' | 'pre-restore' | 'import';
  at: string;
  filename?: string;
  counts: Record<string, number>;
  /** Only for 'pre-restore': the complete backup, so a restore can be undone. */
  payload?: string;
}
