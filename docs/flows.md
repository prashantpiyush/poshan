# Main flows

How the important features work, and where. Read [architecture.md](architecture.md) first.

## Calculating nutrition

`calculate(profiles, serving, quantity, unit)` in `src/lib/nutrition.ts`:

1. Express the amount in every basis that can be derived: servings, grams / 100 and ml / 100. Grams and ml are linked only through a serving whose weight and volume are both known.
2. Pick the first usable basis for the unit:

   | Unit | Order |
   | --- | --- |
   | `g` | per 100 g, per serving, per 100 ml |
   | `ml` | per 100 ml, per serving, per 100 g |
   | `serving`, `piece` | per serving, per 100 g, per 100 ml |

3. Multiply. A nutrient missing from the chosen profile is taken from another one only if that profile is convertible too.
4. If nothing is usable, return `ok: false` with what is missing and a sentence for the user.

Reference values: 10 g at 480 kcal per 100 g is 48 kcal; 150 ml at 60 kcal per 100 ml is 90 kcal; 1.5 servings at 96 kcal is 144 kcal.

A piece is a share of a serving: with "1 serving = 4 pieces", one piece is a quarter of the serving values.

## Logging food

```mermaid
flowchart TD
  M[Meal section] --> Q[Quick Add]
  M --> A[Add Food: search foods and recipes]
  M --> S[Scan barcode]
  A --> L[LogSheet: quantity, unit, meal, date]
  A -- "+" logs the usual amount --> E
  S --> P[Product page] --> L
  Q --> E[addEntry]
  L --> E
  E --> D[(food_diary snapshot)]
  Q -. optional checkbox .-> F[(foods)]
  P -- saved automatically --> F
```

**Quick Add** (`QuickAdd`) needs only a name and a quantity, and creates no food record unless the checkbox is ticked. The basis tab and the unit always move together (per 100 g with g, per 100 ml with ml, per serving with servings or pieces), so there is no serving size section. Only the active tab is used for the calculation. If it is empty while another tab has values, the form says so instead of logging nothing.

**From ingredients** in Quick Add adds up a list (`Ingredients.tsx`, the same as in recipes), divides it by the servings in the dish and logs the servings eaten. Ticking the checkbox saves it as a recipe in the same transaction. Switching between the two ways keeps what was entered in both.

**LogSheet** logs a saved food, a recipe or a scanned product, starting with its preferred unit. If the unit cannot be converted, it explains why and asks for the serving size for that entry only.

**Add Food** searches saved foods, recipes and the built-in foods as you type: recently logged first, then the user's own, then the built-in ones, each with names that start with the text on top. The + (`logNow`) logs the usual amount without a form. If nothing matches, `similar` offers the closest foods; picking one opens LogSheet with the typed name and that food's values, and saves it as a new food unless "Remember this dish" is unticked. If nothing is close, Quick Add takes over the name.

**Edit usual values** in LogSheet edits the food (a built-in one becomes the user's own version under the same ID), then returns to logging with the new values.

If Quick Add also saves the food, `addEntry` writes both in one transaction.

## Editing a diary entry

`EditEntry` works only on the entry's snapshot:

- Changing the quantity or unit recalculates from the snapshot, not from the current food.
- A nutrient typed over the calculated one is stored in `overrides`. If the amount changes later, overrides scale with it.
- Delete shows an Undo message.

## Barcode scanning

`src/pages/Scan.tsx`, `src/components/Camera.tsx`, `src/lib/scanner.ts`:

1. `createVideoScanner` reads successive frames in three different ways: wide at full resolution, centre enlarged, and centre with a looser rule. Never shrink the frame first: that destroys thin bars and was the cause of an earlier "camera does not detect" fault.
2. A clean 12 or 13 digit read from the strict pass is accepted at once. The looser passes and 8 digit codes occasionally misread, so they need a second matching read.
3. The page moves on by itself. `normalizeBarcode` gives one canonical form.
4. **Saved foods are searched first. If there is a match, no request is sent.**
5. Otherwise Open Food Facts is asked, and a product it finds is saved to `foods` straight away, marked as not checked yet. A product without a name is saved as "Product" and its barcode. Not found, offline and error each lead to adding the food by hand.
6. The product page offers Add to Diary, Edit Nutrition, Scan Nutrition Label and Get online version. After an edit it reloads the food by ID, not by barcode, because the barcode may have changed.

Photo and typed entry remain available when there is no camera.

### Product data traps

`mapProduct` in `src/lib/off.ts` handles these; the fixtures in `tests/fixtures` have the same shapes:

- Fields ending in `_100g` mean per 100 **ml** for liquids. The basis comes from the product's own units.
- Some products have only `_prepared` values. They are used with a warning.
- Sodium and salt are in grams; the app stores sodium in mg.
- Energy may be given only in kJ.
- The original nutrition fields are kept in `sourceData`.

## Nutrition label scanning

1. The photo is enlarged or reduced to about 2200 px, turned grey and stretched in contrast. Small text loses its decimal points otherwise.
2. `labelReader.worker.ts` runs two small PaddleOCR models in a worker on the device: one finds text, one reads it. The photo is never uploaded or stored. `labelReader.ts` follows the tilt of each row, looks again at the table alone if it fills only part of the photo, reads every number at several sizes, and leaves out the % RDA column.
3. `parseLabel` finds the column order from the header, then reads each row. It handles %RDA columns, kJ and kcal, "less than", salt, and `O` read for `0`.
4. Doubtful values are flagged, never changed: low confidence, impossible amounts, parts larger than their total, calories that do not fit the macros, and columns that disagree through the serving size.
5. If the basis cannot be read, the user is asked. It is never guessed.
6. The user must tick that the values were checked. If the food already has different values, `askMerge` asks whether to replace them or only fill gaps.

## Recipes

- **Ingredients:** each ingredient stores a snapshot and its calculated share; the recipe total is their sum. If a food changes later, the editor offers an update instead of changing silently.
- **Manual:** the user types totals for the whole dish.
- Per 100 g = total × 100 / finished cooked weight. Example: 1,200 kcal in 800 g is 150 kcal per 100 g, or 300 kcal for a 200 g serving.
- Per serving uses the serving weight when known, otherwise total / number of servings.
- Switching method keeps the other method's data, so it can be switched back.

## Backup and restore

The format is versioned JSON: `app` (`Poshan`; older files say `IndianFoodDiary` and still import), `description`, `backupVersion`, `scope` (`full` or `foods`), `exportedAt`, `foods`, `diaryEntries`, `recipes`, `recipeIngredients`, `settings`.

1. **Export** opens the share sheet on phones where possible, and downloads elsewhere. The reminder resets only after a full export has been handed over.
2. **Import** treats the file as untrusted: `parseBackup` checks the app, version and structure, copies only known fields of the right type, and reports duplicate and unusable records.
3. **Preview** counts new, identical and different records.
4. **Merge** adds what is missing. For records that differ, the default keeps the version on this device.
5. **Full restore** replaces the data and stores a safety copy in the same transaction. The last three safety copies are kept. A foods-only file never touches the diary or recipes.

## Trends and missing days

One point per calendar day for the last 7 or 30 days. Days without entries are gaps, not zeros, and averages count only days with data. Clicking a day opens it. A table view shows the same numbers.

**Deficit** is the first view. Its one chart, "Cumulative Deficit per day", adds up maintenance calories from Settings minus the calories eaten. 0 is always the middle: above it, in green, is a real deficit; below it, in red, more was eaten. Without maintenance calories the calorie goal is the baseline instead, and 0 only means the plan was followed. When both are set, "Versus plan" compares the total with the deficit the goal asks for. Calories burned are not measured.

`src/lib/deficit.ts` adds up finished days only. Days without calories are skipped, and today joins the total tomorrow. Goals and maintenance have no history, so every day is compared with the current values. The table also lists each day's own deficit. With a mouse, hovering shows a day's total and a click opens the day; on a touch screen a tap shows the total, and days open from the table.

## Deleting the oldest days

`oldestDaysRange` counts N **calendar days forward from the first logged day**, capped at today or the last logged day, whichever is later. The exact range and number of entries are shown, then confirmed. Only diary entries are deleted. Example: a diary that began on 24 November 2026, with 30 days, gives 24 November – 23 December 2026.
