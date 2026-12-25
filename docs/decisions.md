# Product decisions

The product rules this app was built to, and the choices made along the way. This file is the reference for intended behaviour.

## Goals, in order

1. Data integrity and correct nutrition calculations.
2. Fast logging, above all Quick Add for homemade and restaurant food.
3. A clean interface. Decoration never comes before the first two.

It has to be a working application, not a mock-up: persistent data, real scanning, real calculations.

## Privacy and data

| Decision | Reason or detail |
| --- | --- |
| No account, server, cloud database or analytics | Diary data is personal and stays on the device |
| Only Open Food Facts is contacted | It receives the barcode number and serves product pictures, nothing else |
| Label photos are read on the device | The reader is hosted with the app, not loaded from a CDN |
| IndexedDB is the primary storage everywhere | In-memory session mode is a fallback, never the default |
| Session mode is always announced | Required wording: "Session-only mode: your changes may be lost when you close or refresh this page." |
| Losing data by accident is treated as the worst fault | Updates never clear data; persistent storage is requested; reminders suggest a backup (weekly by default) |
| Local edits win | Imports and online data never overwrite them without a confirmation |

## Foods and nutrition

- Ten nutrients: calories (kcal), protein, carbohydrates, total sugar, added sugar, total fat, saturated fat, trans fat, dietary fibre (g) and sodium (mg). Any of them may be unknown.
- Nutrition per 100 g, per 100 ml and per serving is stored separately. One is never discarded because another exists.
- Every food has a preferred entry unit, stored separately from its serving size: grams for rice or almonds, ml for milk or juice, servings for biscuits, slices or pieces for bread and eggs. It can be changed for any entry.
- Food types: solid, liquid, countable, custom.
- Full precision is stored; rounding is for display only.
- Values above a goal are shown in full, never cut off.
- The food database starts empty. Common dishes, fruits and nuts are built in beside it. Dishes are clearly labelled estimates, calculated from USDA data; the app never makes up a value from a name alone.
- Starting goals are general adult figures, editable, and described as not being medical advice.

## Diary

- The diary is the landing screen: date, calories eaten, goal and remaining, protein, carbohydrates and fat.
- Four meals: Breakfast, Lunch, Dinner, Snacks / Others. Sections collapse. A food can be in several meals.
- Three separate ways to add food: Quick Add, a saved food or recipe, and a barcode scan. Scanned products are saved to the food database automatically. For Quick Add, saving is optional and off by default.
- An entry stores its name, quantity, unit, serving, basis, calculated nutrition, date, meal and creation time. The name can be changed without touching any food.
- A seven-day strip, starting on Monday, shows calories for logged days and marks empty ones. Any past date can be opened and edited.

## Scanning

- Supported codes: EAN-13, EAN-8, UPC-A, UPC-E, and typed numbers.
- Order: saved foods, then Open Food Facts, then adding by hand. Products found online are saved automatically. A saved food never causes a request.
- The scanner continues by itself as soon as it has a reliable read.
- Label values are never saved until the user confirms them.

## Interface

- White or very light background, subtle grey dividers, one green accent, rounded cards, restrained shadows, consistent icons.
- The conventions of an everyday food diary, with an original look. No other product's name, branding or assets belongs in this repository.
- Phone: one column, bottom navigation (Diary, Foods, Recipes, Trends, Settings), a prominent scan button, large touch targets.
- Desktop: left sidebar, a summary column on the diary, several columns for foods and recipes, wide charts, full keyboard use. It is not a stretched phone layout.
- Nutrition fields follow the table on a pack: one row per nutrient, sugars indented under carbohydrates, saturated and trans fat under total fat.

## Choices made during the build

| Choice | Why |
| --- | --- |
| "Delete oldest N days" counts forward from the first logged day | The requirement's example range ended today, which could be read as deleting the most recent days. Both readings agree when the diary began at the start of that range, and this one cannot delete recent entries by mistake |
| Session mode reuses the same database code on an in-memory IndexedDB | One code path, so the fallback cannot drift from the real behaviour |
| zxing-wasm for barcodes | It is maintained and runs in Safari, which has no built-in barcode reader |
| A small hash router, no routing library | Works on any static host and in subfolders |
| Relative paths, no server settings | Needed for GitHub Pages |
| Security policy as a `<meta>` tag | GitHub Pages cannot send custom headers |
| `overrides` for `glob` in `package.json` | Clears a security warning in a build tool. Remove it once `workbox-build` updates |
| MIT license, "Poshan contributors" | Chosen by the owner; names no individual |

## Changes requested after the first version

- Quick Add has no serving size section; the unit follows the basis tab.
- The new-food form has no ingredients or allergens. They still appear when editing a saved food or scanned product, so imported details can be corrected.
- Nutrition fields became indented rows instead of a grid.
- Test data is fictional.
- Every product found by a scan is saved at once; there is no "Save to Food Database" step. Each product is therefore requested only once.
- No "Discard changes?" question. Clicking outside a form, or closing it in any other way, discards it. Confirmations remain only for deleting saved data and replacing it.
- Laptop cameras cannot focus on a close barcode. After about a second without a result, a second reader compares the picture with blurred digits. Bars alone gave wrong numbers in real use, so a number is accepted only if the digits printed under the bars agree. Otherwise it keeps looking, and never shows a doubtful number.
- Values filed under the wrong heading can be moved to another basis with one tap, on the scanned product and in every nutrition form. The numbers stay as they are; nothing is converted.
- New food on the Foods page first asks: by hand, barcode or nutrition label.
- Common fruits and dry fruits are built in, with USDA averages copied by a script, never typed. They stay out of the database and backups. Editing one saves the user's own version under the same `common:` ID; deleting that brings the built-in one back.
- About 110 everyday dishes are built in, because looking up a chai or a plate of momos took longer than eating it. Values come from USDA survey foods, or are added up by a script from a typical recipe where USDA has no entry or a very different one. Only USDA data is used: it is public domain, unlike the Indian tables (copyright, or no stated licence), and the Indian Nutrient Databank counts all the frying oil as eaten.
- Dish values are stored per usual portion, so a correction means "per glass" or "per plate".
- In Add Food, + logs the usual amount at once and the message offers Change. The name opens the quantity form, where Edit usual values changes the food itself.
- A dish that is not in the list can take the values of a similar one. It is remembered under its new name unless that is unticked.
- Quick Add takes either typed values or a list of ingredients, split into servings. Typed values stay the default. The diary keeps only the totals of an ingredient list, unless it is also saved as a recipe.
- Raw basics (oil, onion, uncooked rice) are built in for this, and offered only when picking ingredients, so that they do not get in the way of logging a meal.
- Publishing is started by hand, not by a push.
- Back arrows return to the page the user came from. A finished scan is replaced in the history.
- Label reading uses PaddleOCR models instead of Tesseract, which could not read a soft photo of red text on a dark pack however the picture was prepared. The cost is a larger one-time download.
- A decimal point that cannot be read is filled in only when the value would otherwise be impossible (over 100 g per 100 g), and is always highlighted for checking.
- The scan button on Foods offers both barcode and nutrition label. Meals are four buttons with a default, not a menu.
- The app is called Poshan everywhere, with "Indian Food Diary" as its description. Only the IndexedDB name is older, and it stays, so that nobody loses a diary.
- iPhone behaviour: sheets with pull-to-dismiss, back gesture, touch targets of about 44 px, press feedback, and a one-time hint to install the app.

## Known limits

- Safari may delete a website's data after about a week without a visit. Installing the app avoids this, which is why the diary shows an install hint.
- The installed iPhone app and the Safari tab have separate storage. Use a backup to move data.
- Data belongs to the web address. Sites that share the address, such as other GitHub Pages sites of the same account, could read it.
- Backup files are not encrypted.

## Acceptance checklist

A release should still pass all of these. Items marked (device) need a real phone.

- Scan a barcode, see the product, save it, reopen the app and find it without a request. (device)
- Read a nutrition label, correct it and save it. (device)
- Log 10 g, 150 ml and 1.5 servings with correct results, and the same food in several meals.
- Quick Add without creating a food; rename the entry and edit its nutrients and quantity.
- Food edits do not change history; entry edits do not change foods.
- Create both kinds of recipe, with correct per-100 g values, and log servings of them.
- Daily totals, the seven-day strip, missing days, 7 and 30 day trends, and the cumulative deficit with and without maintenance calories.
- Open and edit any past date.
- Export everything and import it into another installation.
- Update the app without losing data; use it offline.
- Delete the oldest days after reviewing the range.
- Use session mode, and export from it before closing.
- Install from Safari to the Home Screen and use it there. (device)
