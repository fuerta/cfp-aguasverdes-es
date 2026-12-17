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

## Baselayer (Know Your Agent — Isolated Iframe Experiment)

`baselayer.js` is decoupled from the main landing and stays pages and lives solely in a static hardcoded `/baselayer-iframe.html` document, embedded via an off-screen `<iframe>` (`.baselayer-iframe`) on each page.

To inspect or sync the Baselayer Acceptance Policy, set `BASELAYER_API_KEY` in your shell or a gitignored `.env` file and run:

```bash
export BASELAYER_API_KEY="<your-baselayer-api-key>"
node setup-baselayer.mjs
```
