# Architecture

Start here, then read [flows.md](flows.md) for how the main features work step by step, and [decisions.md](decisions.md) for the product rules and why things are the way they are. `README.md` covers running and hosting.

## What this is

A local-first food and nutrition diary for people in India. It is a static web app (PWA) with no backend: all data lives in the browser's IndexedDB. The main target is an iPhone with the app on the Home Screen; laptop browsers get a proper desktop layout.

Stack: React, TypeScript, Vite, Tailwind CSS 4, Dexie (IndexedDB), zxing-wasm (barcodes), ONNX Runtime Web with PaddleOCR models (label text), Recharts, Lucide icons, vite-plugin-pwa (Workbox).

## Layers

```
src/pages, src/components   screens and forms
        |
src/db/repo.ts, backup.ts   every read and write of stored data
        |
src/db/storage.ts           persistent IndexedDB, or in-memory fallback
        |
src/db/db.ts                Dexie schema and migrations

src/lib/*                   pure logic: no React, no database
```

Keep `src/lib` free of React and database imports. That is what makes it cheap to test.

| File | Responsibility |
| --- | --- |
| `src/lib/types.ts` | All data types, nutrient keys and labels |
| `src/lib/nutrition.ts` | The only calculation engine: `calculate`, `sumNutrients`, `recipeNutrition`, `amountRatio` |
| `src/lib/format.ts` | Number parsing and display. Rounding happens only here |
| `src/lib/date.ts` | Calendar days as `YYYY-MM-DD` strings in local time; week and range helpers |
| `src/lib/barcode.ts` | Check digits, UPC-E expansion, one canonical barcode form |
| `src/lib/commonFoods.ts` | Built-in dishes, fruits, dry fruits and raw cooking ingredients, from `src/data/common*.json` (made by `scripts/make-common-*.mjs`; do not edit the JSON by hand) |
| `src/lib/search.ts` | Matching and ordering food names, and finding similar dishes |
| `src/lib/off.ts` | Open Food Facts request and field mapping |
| `src/lib/softBarcode.ts` | Reads barcodes too blurred for the normal reader, as with laptop cameras |
| `src/lib/labelReader.ts`, `labelReader.worker.ts` | Finds and reads the text of a label photo, on the device |
| `src/lib/ocrParse.ts` | Text lines from a label to nutrient values, with doubtful values flagged |
| `src/lib/scanner.ts` | Camera, barcode decoding, image preparation, running the text recogniser |
| `src/lib/sheets.ts` | Back button and edge-swipe handling for open sheets |
| `src/lib/route.ts` | Small hash router (`#/diary?date=...`) |
| `src/db/storage.ts` | Chooses the storage mode; `write()` wraps every write |
| `src/db/repo.ts` | Foods, diary, recipes, settings |
| `src/db/backup.ts` | Export, validation, preview, merge, restore |
| `src/components/ui.tsx` | Buttons, fields, `Sheet`, confirmations, toasts, `useLive` |
| `src/components/NutritionFields.tsx` | The nutrition form shared by every screen that edits nutrition |
| `src/components/diaryForms.tsx` | `QuickAdd`, `LogSheet` (log a saved item), `EditEntry` |
| `src/components/Ingredients.tsx` | The ingredient list shared by the recipe form and Quick Add |
| `src/components/FoodPicker.tsx` | Search lists and the Add Food sheet |
| `src/components/FoodEditor.tsx`, `LabelScanner.tsx`, `Camera.tsx`, `Status.tsx` | Food form, label scanning, camera view, banners and export |

## Data model

Seven tables, defined in `src/db/db.ts`:

| Table | Holds |
| --- | --- |
| `foods` | Food details, serving, preferred unit, source, verified flag |
| `food_nutrients` | One row per food and basis (`per100g`, `per100ml`, `perServing`) |
| `food_diary` | Entries with complete snapshots |
| `recipes` | Method (`ingredients` or `manual`), cooked weight, servings, typed totals |
| `recipe_ingredients` | Ingredients with their own nutrition snapshots |
| `user_settings` | One row: goals, optional maintenance calories, reminder interval, last full export |
| `data_backup_history` | Exports, imports, and the safety copy made before a restore |

IDs are UUIDs and every record has timestamps. In code, a food is normally handled as `FoodWithNutrition`, which joins its nutrient rows into `nutrition`.

### Rules that must not be broken

1. **Missing is not zero.** An unknown nutrient is an absent key, never `0`. Sums report which nutrients are incomplete, and the interface shows `–` or `*`.
2. **The three nutrition profiles are independent.** Store only what was entered or imported. Never write a calculated profile over, or into, a stored one.
3. **Never assume 1 ml weighs 1 g**, and never invent a serving size. The built-in dishes are the one exception: their usual portions are typical sizes, shown as estimates. If a conversion is impossible, `calculate` returns a reason to show the user.
4. **Diary entries are snapshots.** Editing or deleting a food or recipe must not change them. Editing an entry must not change the food.
5. **All nutrition maths goes through `src/lib/nutrition.ts`.** Do not multiply nutrients anywhere else.
6. **All writes go through `write()`** in `src/db/storage.ts`, and each callback is a single transaction, because `write()` may run it again.
7. **Never clear or delete the database** in an upgrade or deployment.

### Changing the schema

Add `this.version(n + 1)` in `src/db/db.ts`; never edit a version that has shipped. List only tables whose indexes change and convert rows in `.upgrade()`. If the exported shape changes too, raise `BACKUP_VERSION` in `src/db/backup.ts` and keep reading older versions. A test in `tests/db.test.ts` checks that an upgrade keeps data.

Imports copy only known fields, so **a new stored field must also be added to `parseBackup`**, or it is silently lost on restore.

## Storage modes

`initStorage()` opens IndexedDB and proves that a write works. If that fails, the same Dexie classes run on an in-memory IndexedDB (`fake-indexeddb`, loaded only then), so features need no special cases. A banner warns that data may be lost. If writing fails later, `write()` reopens the database and retries, then copies what it can read into memory and continues in session mode.

To try session mode, put `?storage=session` before the `#` in the address.

## Interface conventions

- Read data with `useLive(fn, deps)`. It refreshes when data changes, in any tab, and when the storage mode switches.
- Forms open as sheets: `useUI().open((close) => <MySheet close={close} />)`. They are native `<dialog>` elements that slide up on phones and are centred on larger screens. Closing one in any way (outside click, Escape, pull down, back gesture, Close) discards what was typed, without asking. Do not add a confirmation.
- `src/lib/sheets.ts` keeps one extra history entry while a sheet is open, so Back closes the sheet and not the page. Change pages with `go()`, which knows about that entry, and use `goBack(fallback)` for back arrows.
- Sheets follow `visualViewport`. With the iPhone keyboard open, the buttons move to the end of the form and the whole form scrolls, because pinned buttons left too little room.
- On phones only `<main>` scrolls, never the page, so the tab bar stays still. Scroll `main`, not `window`.
- Form fields hold text, and `''` means unknown. Convert with `toForm` and `fromForm`; parse with `parseNum`, which also accepts `1/2` and `1,5`.
- Colours and shared styles are in `src/index.css`. Inputs stay at 16px or larger, or iOS zooms in on focus.
- The desktop layout starts at Tailwind's `lg`: sidebar instead of bottom navigation, and a summary column on the diary.

## PWA, security and hosting

- The service worker precaches the app. The label reader (about 20 MB) is cached on first use or from Settings.
- `scripts/copy-ocr.mjs` copies the label reader into `public/ocr` on every `dev` and `build`. That folder is generated and not committed.
- Updates wait for the user to accept them, so a half-filled form is not lost.
- The Content Security Policy is in `vite.config.ts` and is added to production builds only. **A new outside host must be added there**, and needs a good reason: see the privacy rules in [decisions.md](decisions.md).
- All paths are relative, so the app works in a subfolder. `.github/workflows/pages.yml` tests, builds and publishes `main` to GitHub Pages, only when started by hand from the Actions tab. Pull requests are tested but not published.
- App icons come from `public/favicon.svg` through `scripts/make-icons.mjs`.

## Testing

| Command | Covers |
| --- | --- |
| `npm test` | Calculations, dates, barcodes, product mapping, label parsing, database, backup |
| `npm run build` | Type checking and the production build |
| `npm run test:e2e` | Full user flows on the production build, so build first |

The end-to-end suite (`e2e/run.mjs`) runs independent parts side by side. Options are listed at the top of that file: one part only, Safari's engine (WebKit), screenshots, or a real product lookup. It feeds the camera a deliberately poor barcode picture, because a perfect one hid a real scanner fault.

Chrome sometimes stalls on startup when several copies launch together, before the app is opened. The runner retries once and stops any part after 60 seconds.

`tests/fixtures/label-dark-pack.jpg` is a real, difficult label photo, cropped so that no brand or person is visible. Test products are fictional and use barcodes starting with `2`, which are reserved for in-store use. Keep it that way: no real products, people or diary data in this repository.

GitHub Actions runs the unit tests and the build. It does not run the end-to-end suite, so run that locally before merging.

## Not verified yet

- Behaviour on a physical iPhone: camera focus, zoom, light, share sheet and Home Screen installation. Only Safari's engine on a desktop has been tested.
- Label reading on many real packs. One difficult real photo is in the tests; others may still fail.
