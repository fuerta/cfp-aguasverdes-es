# AGENTS.md

Repository guidelines for `cfp-aguasverdes-es` (`https://aguasverdes.es/`), the static multilingual portal for My Fuerta Ltd.'s holiday rentals in Aguas Verdes, Fuerteventura.

## Source of Truth vs. Generated Files

Cloudflare Pages deploys the repository root (`/`) directly with no remote build step. Generated HTML files and `sitemap.xml` are intentionally committed to Git, so **never edit generated files by hand**:

- **Edit these source files:**
  - `src/site.json` — shared config, GTM ID, language list, external URLs, and non-translatable property data (Airbnb room IDs, image dimensions, occupancy, coordinates, ratings).
  - `src/index.template.html` & `src/stays.template.html` — shared HTML templates.
  - `i18n/{es,en,de,fr,it,pl}.json` — per-language copy, SEO metadata, localized `stays.slug`, and `airbnbBaseUrl`.
  - `styles.css` — single shared stylesheet for all routes and locales.
- **Generated outputs (overwrite via `node build.mjs` only):**
  - `index.html`, `alojamientos/index.html`, `en/**`, `de/**`, `fr/**`, `it/**`, `pl/**`, and `sitemap.xml`.

After changing anything in `src/` or `i18n/`, always run:

```bash
node build.mjs
```

## Architecture & Asset Constraints

- **Zero dependencies, zero client-side JS frameworks:** Keep `build.mjs` dependency-free (Node.js built-ins only; do not add `package.json` or `node_modules`) and preserve pure HTML/CSS interactivity (e.g., native `<details>`).
- **Single copy of static assets:** Keep `styles.css`, `hero-bg.*`, `apple-touch-icon.png`, and `alojamientos/img/*` shared once at their canonical paths; `build.mjs` computes relative paths per route depth automatically (and wraps property images in `<picture>` automatically when a sibling `.avif` file exists).
- **Cloudflare Pages edge config:** `.assetsignore` excludes `src/`, `i18n/`, `*.mjs`, and repo docs from public CDN uploads, while `_headers` sets security headers and static asset `Cache-Control` rules.

## i18n, SEO & Legal Rules

- **Strict translation key parity:** Every `i18n/<lang>.json` file must contain the exact same key structure (`node build.mjs` validates this and throws on mismatches).
- **Adding a new property:** Add the property metadata to `properties` in `src/site.json`, place its image in `alojamientos/img/`, add matching `stays.listings.<id>` entries across all 6 `i18n/*.json` files, and run `node build.mjs`.
- **Legal entity name:** Always keep `"Comunidad de Propietarios de la Urbanización Aguas Verdes"` untranslated in Spanish inside localized footer disclaimers.
- **Routing & SEO:** Keep Spanish at `/` and `/alojamientos/`, `x-default` `hreflang` pointing to `en`, and avoid forced `Accept-Language` redirects on `/`. If you ever rename a `stays.slug`, delete the old generated folder and add a `301` redirect in a root `_redirects` file.
