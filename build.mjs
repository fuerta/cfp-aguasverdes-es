#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(ROOT_DIR, 'src');
const I18N_DIR = path.join(ROOT_DIR, 'i18n');

const site = JSON.parse(fs.readFileSync(path.join(SRC_DIR, 'site.json'), 'utf8'));
const indexTemplate = fs.readFileSync(path.join(SRC_DIR, 'index.template.html'), 'utf8');
const staysTemplate = fs.readFileSync(path.join(SRC_DIR, 'stays.template.html'), 'utf8');

function fileContentHash(relPath) {
  const buf = fs.readFileSync(path.join(ROOT_DIR, relPath));
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 8);
}

function assertMiafAvif(relPath) {
  const header = fs.readFileSync(path.join(ROOT_DIR, relPath)).subarray(0, 64);
  if (!header.includes(Buffer.from('miaf'))) {
    throw new Error(
      `Invalid AVIF container in "${relPath}": missing "miaf" brand (ensure even pixel width & height when encoding AVIF).`
    );
  }
}

assertMiafAvif('hero-bg.avif');
assertMiafAvif('hero-bg-960.avif');
const cssHash = fileContentHash('styles.css');
const iconHash = fileContentHash('apple-touch-icon.png');

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function relDirHref(fromDirPath, toDirPath) {
  const rel = path.posix.relative(fromDirPath, toDirPath);
  if (!rel) return './';
  return rel.startsWith('.') ? `${rel}/` : `./${rel}/`;
}

function relFileHref(fromDirPath, toFilePath) {
  const rel = path.posix.relative(fromDirPath, toFilePath);
  return rel.startsWith('.') ? rel : `./${rel}`;
}

function renderTemplate(template, vars, rawKeys = new Set()) {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!(key in vars)) {
      throw new Error(`Missing template variable: {{${key}}}`);
    }
    return rawKeys.has(key) ? String(vars[key]) : escapeHtml(vars[key]);
  });
}

function formatJsonLd(data, indentSpaces = 4) {
  const pad = ' '.repeat(indentSpaces);
  return JSON.stringify(data, null, 2)
    .replaceAll('</', '<\\/')
    .split('\n')
    .map((line) => `${pad}${line}`)
    .join('\n');
}

function getKeyPaths(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...getKeyPaths(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

// 1. Load and validate all locale dictionaries
const locales = new Map();
let referenceKeys = null;

for (const lang of site.languages) {
  const filePath = path.join(I18N_DIR, `${lang}.json`);
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));

  if (data.lang !== lang) {
    throw new Error(`Locale mismatch in ${filePath}: expected "${lang}", got "${data.lang}"`);
  }
  if (!/^[a-z0-9-]+$/.test(data.stays.slug)) {
    throw new Error(`Invalid URL slug "${data.stays.slug}" in ${filePath}`);
  }

  const keys = getKeyPaths(data);
  if (!referenceKeys) {
    referenceKeys = keys;
  } else {
    const missing = referenceKeys.filter((k) => !keys.includes(k));
    const extra = keys.filter((k) => !referenceKeys.includes(k));
    if (missing.length || extra.length) {
      throw new Error(
        `Schema mismatch in ${lang}.json. Missing: [${missing.join(', ')}], Extra: [${extra.join(', ')}]`
      );
    }
  }

  const splashPath = lang === site.defaultLang ? '/' : `/${lang}/`;
  const staysPath =
    lang === site.defaultLang ? `/${data.stays.slug}/` : `/${lang}/${data.stays.slug}/`;

  locales.set(lang, {
    ...data,
    splashPath,
    staysPath,
  });
}

// 2. Helpers for SEO tags & language switcher
function buildHreflangHtml(pageType) {
  const pathKey = pageType === 'splash' ? 'splashPath' : 'staysPath';
  const lines = [];

  for (const lang of site.languages) {
    const loc = locales.get(lang);
    lines.push(
      `    <link rel="alternate" hreflang="${lang}" href="${site.baseUrl}${loc[pathKey]}">`
    );
  }

  const xDefaultLoc = locales.get(site.xDefaultLang);
  lines.push(
    `    <link rel="alternate" hreflang="x-default" href="${site.baseUrl}${xDefaultLoc[pathKey]}">`
  );

  return lines.join('\n');
}

function buildOgAlternateLocales(activeLang) {
  return site.languages
    .filter((lang) => lang !== activeLang)
    .map((lang) => `    <meta property="og:locale:alternate" content="${locales.get(lang).ogLocale}">`)
    .join('\n');
}

function buildLangSwitcher(activeLang, currentPath, pageType) {
  const pathKey = pageType === 'splash' ? 'splashPath' : 'staysPath';
  const activeLoc = locales.get(activeLang);

  const items = site.languages.map((lang) => {
    const loc = locales.get(lang);
    const href = relDirHref(currentPath, loc[pathKey]);
    const isActive = lang === activeLang;
    const activeClass = isActive ? ' is-active' : '';
    const ariaCurrent = isActive ? ' aria-current="page"' : '';
    const ariaLabel = `${loc.label} (${loc.nativeName})`;

    return `            <a class="lang-option${activeClass}" href="${href}" lang="${lang}" hreflang="${lang}" aria-label="${escapeHtml(ariaLabel)}" title="${escapeHtml(loc.nativeName)}"${ariaCurrent}>${escapeHtml(loc.label)}</a>`;
  });

  return [
    `        <nav class="lang-switcher" aria-label="${escapeHtml(activeLoc.common.langNavAriaLabel)}">`,
    ...items,
    `        </nav>`,
  ].join('\n');
}

function writePage(urlPath, html) {
  const relDir = urlPath.replace(/^\/|\/$/g, '');
  const outDir = relDir ? path.join(ROOT_DIR, relDir) : ROOT_DIR;
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'index.html');
  fs.writeFileSync(outFile, html, 'utf8');
}

const RAW_HTML_KEYS = new Set([
  'hreflangLinks',
  'ogAlternateLocales',
  'jsonLd',
  'langSwitcher',
  'listingCards',
]);

// 3. Render Splash & Stays pages for every language
const splashHreflang = buildHreflangHtml('splash');
const staysHreflang = buildHreflangHtml('stays');

for (const lang of site.languages) {
  const loc = locales.get(lang);
  const extLinks = { ...site.externalLinks, ...(loc.externalLinks || {}) };

  // --- A. Splash Page ---
  const splashCanonical = `${site.baseUrl}${loc.splashPath}`;
  const splashSchema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        name: loc.common.ogSiteName,
        url: splashCanonical,
        inLanguage: lang,
      },
      {
        '@type': 'Organization',
        name: 'My Fuerta Ltd.',
        url: `${site.baseUrl}/`,
      },
    ],
  };

  const splashHtml = renderTemplate(
    indexTemplate,
    {
      lang,
      gtmId: site.gtmId,
      baseUrl: site.baseUrl,
      title: loc.splash.title,
      description: loc.splash.description,
      canonicalUrl: splashCanonical,
      hreflangLinks: splashHreflang,
      rootPrefix: relDirHref(loc.splashPath, '/'),
      cssHash,
      iconHash,
      ogLocale: loc.ogLocale,
      ogAlternateLocales: buildOgAlternateLocales(lang),
      ogSiteName: loc.common.ogSiteName,
      ogTitle: loc.splash.ogTitle,
      ogDescription: loc.splash.ogDescription,
      ogImageAlt: loc.common.ogImageAlt,
      jsonLd: formatJsonLd(splashSchema, 4),
      langSwitcher: buildLangSwitcher(lang, loc.splashPath, 'splash'),
      heroHeading: loc.splash.heroHeading,
      heroSubtitle: loc.splash.heroSubtitle,
      exploreTrigger: loc.splash.exploreTrigger,
      exploreAriaLabel: loc.splash.exploreAriaLabel,
      staysRelHref: relDirHref(loc.splashPath, loc.staysPath),
      linkStaysTitle: loc.splash.links.stays.title,
      linkStaysDesc: loc.splash.links.stays.desc,
      restaurantUrl: extLinks.restaurant,
      linkEatTitle: loc.splash.links.eat.title,
      linkEatDesc: loc.splash.links.eat.desc,
      poolsUrl: extLinks.pools,
      linkPoolsTitle: loc.splash.links.pools.title,
      linkPoolsDesc: loc.splash.links.pools.desc,
      complexUrl: extLinks.complex,
      linkComplexTitle: loc.splash.links.complex.title,
      linkComplexDesc: loc.splash.links.complex.desc,
      opensInNewTab: loc.common.opensInNewTab,
      disclaimerText: loc.common.disclaimer,
      companyText: loc.common.company,
      wikiUrl: extLinks.wiki,
      wikiLinkLabel: loc.common.wikiLabel,
    },
    RAW_HTML_KEYS
  );

  writePage(loc.splashPath, splashHtml);

  // --- B. Stays Subpage ---
  const staysCanonical = `${site.baseUrl}${loc.staysPath}`;

  const schemaItems = [];
  const cardBlocks = [];

  site.properties.forEach((prop, index) => {
    const propCopy = loc.stays.listings[prop.id];
    if (!propCopy) {
      throw new Error(`Missing listing translation for "${prop.id}" in ${lang}.json`);
    }

    const airbnbUrl = `${loc.airbnbBaseUrl}/${prop.airbnbRoomId}`;
    const formattedRating = new Intl.NumberFormat(lang, {
      minimumFractionDigits: prop.ratingMinDecimals,
      maximumFractionDigits: 2,
    }).format(prop.ratingValue);

    const ratingAria = loc.stays.ratingAriaPattern
      .replace('{rating}', formattedRating)
      .replace('{count}', String(prop.ratingCount));

    const imgHash = fileContentHash(prop.image);
    const imgRelSrc = `${relFileHref(loc.staysPath, `/${prop.image}`)}?v=${imgHash}`;
    const avifPath = prop.image.replace(/\.(jpe?g|png)$/i, '.avif');
    const hasAvif = avifPath !== prop.image && fs.existsSync(path.join(ROOT_DIR, avifPath));
    if (hasAvif) {
      assertMiafAvif(avifPath);
    }
    const avifRelSrc = hasAvif
      ? `${relFileHref(loc.staysPath, `/${avifPath}`)}?v=${fileContentHash(avifPath)}`
      : null;
    const fetchPriorityAttr = index === 0 ? ' fetchpriority="high"' : '';

    schemaItems.push({
      '@type': 'ListItem',
      position: index + 1,
      item: {
        '@type': 'VacationRental',
        identifier: prop.airbnbRoomId,
        name: prop.name,
        description: propCopy.description,
        inLanguage: lang,
        image: `${site.baseUrl}/${prop.image}`,
        url: airbnbUrl,
        containsPlace: {
          '@type': 'Accommodation',
          numberOfBedrooms: prop.bedrooms,
          numberOfBathroomsTotal: prop.baths,
          bed: {
            '@type': 'BedDetails',
            numberOfBeds: prop.beds,
          },
          occupancy: {
            '@type': 'QuantitativeValue',
            value: prop.guests,
          },
        },
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Betancuria',
          addressRegion: 'Fuerteventura',
          addressCountry: 'ES',
        },
        latitude: prop.latitude,
        longitude: prop.longitude,
        aggregateRating: {
          '@type': 'AggregateRating',
          ratingValue: prop.ratingValue,
          ratingCount: prop.ratingCount,
        },
      },
    });

    const imgTag = `<img src="${escapeHtml(imgRelSrc)}" alt="${escapeHtml(propCopy.imgAlt)}" width="${prop.imageWidth}" height="${prop.imageHeight}" loading="eager"${fetchPriorityAttr} decoding="async">`;
    const mediaMarkup = hasAvif
      ? [
          `                        <picture>`,
          `                            <source srcset="${escapeHtml(avifRelSrc)}" type="image/avif">`,
          `                            ${imgTag}`,
          `                        </picture>`,
        ].join('\n')
      : `                        ${imgTag}`;

    cardBlocks.push(
      [
        `                <article class="listing-card">`,
        `                    <div class="listing-media">`,
        mediaMarkup,
        `                    </div>`,
        `                    <div class="listing-body">`,
        `                        <div class="listing-header">`,
        `                            <h2>${escapeHtml(prop.name)}</h2>`,
        `                            <span class="listing-rating" aria-label="${escapeHtml(ratingAria)}">&#9733; ${escapeHtml(formattedRating)} (${prop.ratingCount})</span>`,
        `                        </div>`,
        `                        <p class="listing-specs">${escapeHtml(propCopy.specs)}</p>`,
        `                        <p class="listing-desc">`,
        `                            ${escapeHtml(propCopy.description)}`,
        `                        </p>`,
        `                        <a class="listing-cta" href="${escapeHtml(airbnbUrl)}" target="_blank" rel="noopener noreferrer">`,
        `                            ${escapeHtml(loc.stays.ctaLabel)}<span class="sr-only"> ${escapeHtml(loc.common.opensInNewTab)}</span> <span aria-hidden="true">&#8599;</span>`,
        `                        </a>`,
        `                    </div>`,
        `                </article>`,
      ].join('\n')
    );
  });

  const staysSchema = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: loc.stays.breadcrumbHome,
            item: splashCanonical,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: loc.stays.breadcrumbStays,
            item: staysCanonical,
          },
        ],
      },
      {
        '@type': 'ItemList',
        name: loc.stays.itemListName,
        inLanguage: lang,
        itemListElement: schemaItems,
      },
    ],
  };

  const staysHtml = renderTemplate(
    staysTemplate,
    {
      lang,
      gtmId: site.gtmId,
      baseUrl: site.baseUrl,
      title: loc.stays.title,
      description: loc.stays.description,
      canonicalUrl: staysCanonical,
      hreflangLinks: staysHreflang,
      rootPrefix: relDirHref(loc.staysPath, '/'),
      cssHash,
      iconHash,
      ogLocale: loc.ogLocale,
      ogAlternateLocales: buildOgAlternateLocales(lang),
      ogSiteName: loc.common.ogSiteName,
      ogTitle: loc.stays.ogTitle,
      ogDescription: loc.stays.ogDescription,
      ogImageAlt: loc.common.ogImageAlt,
      jsonLd: formatJsonLd(staysSchema, 4),
      langSwitcher: buildLangSwitcher(lang, loc.staysPath, 'stays'),
      homeRelHref: relDirHref(loc.staysPath, loc.splashPath),
      backLink: loc.stays.backLink,
      heading: loc.stays.heading,
      subtitle: loc.stays.subtitle,
      gridAriaLabel: loc.stays.gridAriaLabel,
      listingCards: cardBlocks.join('\n\n'),
      opensInNewTab: loc.common.opensInNewTab,
      disclaimerText: loc.common.disclaimer,
      companyText: loc.common.company,
      wikiUrl: extLinks.wiki,
      wikiLinkLabel: loc.common.wikiLabel,
    },
    RAW_HTML_KEYS
  );

  writePage(loc.staysPath, staysHtml);
}

// 4. Generate multilingual sitemap.xml with xhtml:link alternates
function computeSourceLastmod() {
  const sourceFiles = [
    path.join(ROOT_DIR, 'build.mjs'),
    path.join(ROOT_DIR, 'styles.css'),
    ...fs.readdirSync(SRC_DIR).map((f) => path.join(SRC_DIR, f)),
    ...fs.readdirSync(I18N_DIR).map((f) => path.join(I18N_DIR, f)),
  ];
  const latestMs = Math.max(...sourceFiles.map((f) => fs.statSync(f).mtimeMs));
  return new Date(latestMs).toISOString().slice(0, 10);
}

const lastmod = computeSourceLastmod();

function buildSitemapAlternates(pageType) {
  const pathKey = pageType === 'splash' ? 'splashPath' : 'staysPath';
  const lines = site.languages.map((lang) => {
    const loc = locales.get(lang);
    return `    <xhtml:link rel="alternate" hreflang="${lang}" href="${site.baseUrl}${loc[pathKey]}"/>`;
  });
  const xDefaultLoc = locales.get(site.xDefaultLang);
  lines.push(
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${site.baseUrl}${xDefaultLoc[pathKey]}"/>`
  );
  return lines.join('\n');
}

const sitemapSplashAlts = buildSitemapAlternates('splash');
const sitemapStaysAlts = buildSitemapAlternates('stays');

const sitemapEntries = [];
for (const lang of site.languages) {
  const loc = locales.get(lang);
  sitemapEntries.push(
    [
      `  <url>`,
      `    <loc>${site.baseUrl}${loc.splashPath}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      sitemapSplashAlts,
      `  </url>`,
    ].join('\n')
  );
  sitemapEntries.push(
    [
      `  <url>`,
      `    <loc>${site.baseUrl}${loc.staysPath}</loc>`,
      `    <lastmod>${lastmod}</lastmod>`,
      sitemapStaysAlts,
      `  </url>`,
    ].join('\n')
  );
}

const sitemapXml = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">`,
  ...sitemapEntries,
  `</urlset>`,
  ``,
].join('\n');

fs.writeFileSync(path.join(ROOT_DIR, 'sitemap.xml'), sitemapXml, 'utf8');

console.log(
  `Built ${site.languages.length * 2} localized HTML pages (${site.languages.join(', ')}) and sitemap.xml.`
);
