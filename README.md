# poshan
Your daily "poshan" tracker

A private, offline food and nutrition diary for Indian food. It runs in the browser, installs on iPhone and desktop, and keeps all data on the device. New to the code? Read [docs/architecture.md](docs/architecture.md), then [docs/flows.md](docs/flows.md) and [docs/decisions.md](docs/decisions.md).

## Run it

Needs Node.js 22 or newer.

```sh
npm install
npm run dev        # development
npm run build      # production files in dist/
npm run preview    # serve dist/ locally
npm test           # unit tests: calculations, imports, label parsing, database, backup
npm run test:e2e   # full flows in Google Chrome, after a build (options are listed in e2e/run.mjs)
```

## Host it on GitHub Pages

`.github/workflows/pages.yml` tests, builds and publishes `main` when you start it: **Actions → Build and deploy to GitHub Pages → Run workflow**. Pushing does not publish anything. One setting is needed once: in the repository, **Settings → Pages → Build and deployment → Source: GitHub Actions**. The app then appears at `https://<user>.github.io/<repository>/`. All paths are relative, so any repository name or custom domain works.

Data belongs to the web address:

- Moving to a different address starts an empty diary. Export a backup first and import it at the new address.
- Every Pages site of one GitHub account shares the address `<user>.github.io`, so scripts on your other Pages sites could read this diary's data in your browser. Use a custom domain if you publish other sites that you do not fully trust.

## Put it on an iPhone

Open the address in Safari, then Share → Add to Home Screen. The installed app keeps its own storage, separate from the Safari tab, so start your diary in the installed app, or move it across with a backup. To scan nutrition labels without internet, open Settings → Label scanner offline once inside the installed app.

## Privacy and security

- There is no server, account, key or analytics. The only outside contact is Open Food Facts: the barcode number and product pictures.
- A Content Security Policy in the built page blocks scripts and connections to anywhere else.
- Backup files are plain JSON and are not encrypted. `.gitignore` excludes the default backup names; never commit one.
- Test products and diary entries are fictional.
- Please report a vulnerability privately through the repository's Security tab.

## How it fits together

| Path | What it does |
| --- | --- |
| `src/lib/nutrition.ts` | The only calculation engine. Missing values stay missing, and ml is never treated as g |
| `src/lib/off.ts` | Maps Open Food Facts products |
| `src/lib/ocrParse.ts`, `scanner.ts` | Reads nutrition labels and barcodes on the device |
| `src/db/db.ts` | Tables and migrations. Read the comment there before changing the schema |
| `src/db/storage.ts` | Opens IndexedDB, or falls back to session-only memory |
| `src/db/backup.ts` | JSON export, validation, merge and restore |
| `src/components`, `src/pages` | The interface |

Add `?storage=session` before the `#` in the address to try session-only mode.

## License

MIT, see `LICENSE`. Product data fetched while scanning comes from Open Food Facts and is under its own license (ODbL). Values of the built-in dishes, fruits and nuts come from [USDA FoodData Central](https://fdc.nal.usda.gov/) (public domain, CC0). Dishes are estimates for a typical portion; those USDA does not cover are added up from a typical recipe.

Label reading uses the PP-OCRv4 models from [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) (Apache License 2.0) and ONNX Runtime (MIT).
