# cfp-aguasverdes-es

Public multilingual web assets and legal disclaimers for My Fuerta Ltd's holiday rentals in Aguas Verdes, Fuerteventura (`https://aguasverdes.es/`).

## Supported Languages & Routes

| Language | Splash URL | Localized Stays URL |
| --- | --- | --- |
| Español (`es`, default) | `/` | `/alojamientos/` |
| English (`en`, `x-default`) | `/en/` | `/en/stays/` |
| Deutsch (`de`) | `/de/` | `/de/unterkuenfte/` |
| Français (`fr`) | `/fr/` | `/fr/hebergements/` |
| Italiano (`it`) | `/it/` | `/it/alloggi/` |
| Polski (`pl`) | `/pl/` | `/pl/noclegi/` |

## Updating Content or Translations

Shared site configuration and property metadata live in `src/site.json`, HTML templates live in `src/*.template.html`, and per-language copy lives in `i18n/<lang>.json`.

After editing templates, property metadata, or translations, regenerate all static HTML pages and `sitemap.xml` (zero npm dependencies, requires Node.js 18+):

```bash
node build.mjs
```

## Baselayer (Know Your Agent)

Client-side `baselayer.js` settings (`applicationId`, `browserKey`, `apiOrigin`, and `audience`) live in `src/site.json` and are rendered into every localized HTML page via `node build.mjs`.

To register the `aguasverdes.es` audience/origin and sync the Acceptance Policy (step-up verification on the 6 localized splash pages, allow on stays subpages), set `BASELAYER_API_KEY` in your shell or a gitignored `.env` file and run:

```bash
export BASELAYER_API_KEY="<your-baselayer-api-key>"
node setup-baselayer.mjs
```
