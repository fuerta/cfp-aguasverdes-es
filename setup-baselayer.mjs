#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const site = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'src', 'site.json'), 'utf8'));
const baselayer = site.baselayer || {
  applicationId: 'e1235333-eb8a-4484-9eac-3b09fb95cb12',
  apiOrigin: 'https://api.baselayer.com',
  audience: 'aguasverdes.es',
};

function parseArgs(argv) {
  const opts = {
    dryRun: false,
    status: false,
    allowLocalhost: false,
    mode: 'enforce',
    field: 'email',
  };

  for (const arg of argv) {
    if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--status') {
      opts.status = true;
    } else if (arg === '--allow-localhost') {
      opts.allowLocalhost = true;
    } else if (arg.startsWith('--mode=')) {
      const value = arg.slice('--mode='.length);
      if (value !== 'enforce' && value !== 'monitor') {
        throw new Error(`Invalid --mode="${value}". Expected "enforce" or "monitor".`);
      }
      opts.mode = value;
    } else if (arg.startsWith('--field=')) {
      const value = arg.slice('--field='.length);
      if (value !== 'email' && value !== 'phone_number') {
        throw new Error(`Invalid --field="${value}". Expected "email" or "phone_number".`);
      }
      opts.field = value;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: node setup-baselayer.mjs [options]',
          '',
          'Reads BASELAYER_API_KEY from the environment (or a local gitignored .env file)',
          'and configures Baselayer KYA domains and acceptance policy for aguasverdes.es.',
          '',
          'Options:',
          '  --dry-run             Print desired domains & policy JSON without API calls',
          '  --status              Read current Baselayer domains, policy, and recent visits',
          '  --mode=enforce        Step-up mode on splash pages: "enforce" (default) or "monitor"',
          '  --field=email         Verified person field to request: "email" (default) or "phone_number"',
          '  --allow-localhost     Also allow http://localhost:8080 and http://127.0.0.1:8080 origins',
        ].join('\n')
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${arg} (run with --help for usage)`);
    }
  }

  return opts;
}

function readApiKeyFromEnv() {
  const fromEnv = process.env.BASELAYER_API_KEY?.trim();
  if (fromEnv) return fromEnv;

  const envPath = path.join(ROOT_DIR, '.env');
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = line.slice(0, eqIdx).trim();
      if (key !== 'BASELAYER_API_KEY') continue;
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1).trim();
      }
      if (val) return val;
    }
  }

  return null;
}

function buildSplashPaths() {
  const nonDefaultPaths = site.languages
    .filter((lang) => lang !== site.defaultLang)
    .map((lang) => `/${lang}`)
    .sort();
  return ['/', ...nonDefaultPaths];
}

function buildDesiredDomains(existing = { audiences: [], allowed_origins: [] }, allowLocalhost = false) {
  const siteOrigin = new URL(site.baseUrl).origin;
  const extraOrigins = allowLocalhost ? ['http://127.0.0.1:8080', 'http://localhost:8080'] : [];

  const audiences = Array.from(
    new Set([...(existing.audiences || []), baselayer.audience])
  ).sort();
  const allowed_origins = Array.from(
    new Set([...(existing.allowed_origins || []), siteOrigin, ...extraOrigins])
  ).sort();

  return { audiences, allowed_origins };
}

function buildDesiredPolicy({ mode, field }) {
  const splashPaths = buildSplashPaths();

  return {
    scopes: [
      {
        name: 'default',
        purpose: `Verify the person behind an AI agent visiting ${baselayer.audience}.`,
        fields: [field],
      },
    ],
    steps: [
      {
        name: 'splash',
        match: {
          paths: splashPaths,
          methods: [],
          mcp_tools: [],
          ucp_operations: [],
        },
        enforcement_mode: mode,
        rules: [
          {
            name: 'allow-verified-crawlers',
            when: {
              visitor_type: ['crawler'],
              trust_level: ['signed', 'declared'],
            },
            outcome: 'allow',
          },
          {
            name: 'block-spoofed-claims',
            when: {
              visitor_type: ['agent', 'crawler'],
              claim: ['spoofed'],
            },
            outcome: 'block',
          },
          {
            name: 'verify-person-behind-agent',
            when: {
              visitor_type: ['agent', 'automation'],
            },
            outcome: 'step_up',
            requirement: {
              scope: 'default',
            },
          },
        ],
        fallback: {
          agent: { outcome: 'allow' },
          crawler: { outcome: 'allow' },
          automation: { outcome: 'allow' },
          unknown: { outcome: 'allow' },
        },
      },
      {
        name: 'browse',
        match: {
          paths: ['/**'],
          methods: [],
          mcp_tools: [],
          ucp_operations: [],
        },
        enforcement_mode: 'enforce',
        rules: [],
        fallback: {
          agent: { outcome: 'allow' },
          crawler: { outcome: 'allow' },
          automation: { outcome: 'allow' },
          unknown: { outcome: 'allow' },
        },
      },
    ],
  };
}

async function apiRequest(apiKey, endpointPath, { method = 'GET', headers = {}, body } = {}) {
  const url = `${baselayer.apiOrigin}${endpointPath}`;
  const res = await fetch(url, {
    method,
    headers: {
      'X-API-Key': apiKey,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const text = await res.text();
  let json = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
  }

  return {
    ok: res.ok,
    status: res.status,
    etag: res.headers.get('etag'),
    data: json,
  };
}

function sameSortedList(a = [], b = []) {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  const desiredPolicy = buildDesiredPolicy(opts);

  if (opts.dryRun) {
    const previewDomains = buildDesiredDomains(undefined, opts.allowLocalhost);
    console.log('=== Dry Run: PUT /acceptance/domains ===');
    console.log(JSON.stringify(previewDomains, null, 2));
    console.log('\n=== Dry Run: PUT /acceptance/policy ===');
    console.log(JSON.stringify(desiredPolicy, null, 2));
    return;
  }

  const apiKey = readApiKeyFromEnv();
  if (!apiKey) {
    console.error(
      [
        'Missing BASELAYER_API_KEY environment variable.',
        '',
        'Set it in your terminal (or in a local .env file) and re-run:',
        '  export BASELAYER_API_KEY="<your-baselayer-api-key>"',
        '  node setup-baselayer.mjs',
      ].join('\n')
    );
    process.exit(1);
  }

  if (opts.status) {
    const domainsRes = await apiRequest(apiKey, '/acceptance/domains');
    if (!domainsRes.ok) {
      throw new Error(
        `GET /acceptance/domains failed (${domainsRes.status}): ${JSON.stringify(domainsRes.data)}`
      );
    }
    const policyRes = await apiRequest(apiKey, '/acceptance/policy');
    if (!policyRes.ok) {
      throw new Error(
        `GET /acceptance/policy failed (${policyRes.status}): ${JSON.stringify(policyRes.data)}`
      );
    }

    console.log('=== Baselayer Acceptance Status ===');
    console.log(`Environment:     ${policyRes.data.environment}`);
    console.log(`Policy version:  v${policyRes.data.version_number} (${policyRes.data.policy_version_id})`);
    console.log(`Audiences:       ${JSON.stringify(domainsRes.data.audiences)}`);
    console.log(`Allowed origins: ${JSON.stringify(domainsRes.data.allowed_origins)}`);
    console.log(
      `Steps:           ${policyRes.data.policy.steps
        .map((s) => `${s.name} [${s.enforcement_mode}] (${s.match.paths.join(', ')})`)
        .join(' -> ')}`
    );

    const visitsRes = await apiRequest(apiKey, '/acceptance/visits?limit=5');
    if (visitsRes.ok && Array.isArray(visitsRes.data)) {
      console.log(`Recent visits:   ${visitsRes.data.length} returned`);
      for (const v of visitsRes.data) {
        console.log(
          `  - ${v.started_at} | ${v.identity?.visitor_type}/${v.identity?.trust_level} | step=${v.first_step}->${v.last_step}`
        );
      }
    }
    return;
  }

  // 1. Ensure audience ("aguasverdes.es") and allowed origin ("https://aguasverdes.es") are registered
  const currentDomains = await apiRequest(apiKey, '/acceptance/domains');
  if (!currentDomains.ok) {
    throw new Error(
      `GET /acceptance/domains failed (${currentDomains.status}): ${JSON.stringify(currentDomains.data)}`
    );
  }

  const nextDomains = buildDesiredDomains(currentDomains.data, opts.allowLocalhost);
  const domainsUnchanged =
    sameSortedList(currentDomains.data.audiences, nextDomains.audiences) &&
    sameSortedList(currentDomains.data.allowed_origins, nextDomains.allowed_origins);

  if (domainsUnchanged) {
    console.log(
      `Domains already configured: audiences=${JSON.stringify(nextDomains.audiences)}, allowed_origins=${JSON.stringify(nextDomains.allowed_origins)}`
    );
  } else {
    const putDomains = await apiRequest(apiKey, '/acceptance/domains', {
      method: 'PUT',
      headers: { 'If-Match': currentDomains.etag },
      body: nextDomains,
    });

    if (putDomains.status === 403) {
      console.warn(
        [
          'Warning: PUT /acceptance/domains returned 403 Forbidden.',
          'Updating allowed_origins requires an Organization Admin API key (acceptance_origins:update + acceptance_audiences:update).',
          `Verify in the Baselayer Console that audience "${baselayer.audience}" and allowed origin "${new URL(site.baseUrl).origin}" are registered.`,
        ].join('\n')
      );
    } else if (!putDomains.ok) {
      throw new Error(
        `PUT /acceptance/domains failed (${putDomains.status}): ${JSON.stringify(putDomains.data)}`
      );
    } else {
      console.log(
        `Updated domains: audiences=${JSON.stringify(putDomains.data.audiences)}, allowed_origins=${JSON.stringify(putDomains.data.allowed_origins)}`
      );
      if (putDomains.data.warnings?.length) {
        console.warn('Domain warnings:', JSON.stringify(putDomains.data.warnings, null, 2));
      }
    }
  }

  // 2. Read current policy ETag and replace with splash step-up + browse allow policy
  const currentPolicy = await apiRequest(apiKey, '/acceptance/policy');
  if (!currentPolicy.ok) {
    throw new Error(
      `GET /acceptance/policy failed (${currentPolicy.status}): ${JSON.stringify(currentPolicy.data)}`
    );
  }

  const putPolicy = await apiRequest(apiKey, '/acceptance/policy', {
    method: 'PUT',
    headers: { 'If-Match': currentPolicy.etag },
    body: desiredPolicy,
  });

  if (!putPolicy.ok) {
    throw new Error(
      `PUT /acceptance/policy failed (${putPolicy.status}): ${JSON.stringify(putPolicy.data)}`
    );
  }

  console.log(
    [
      `Updated Baselayer acceptance policy to v${putPolicy.data.version_number} (${putPolicy.data.environment}):`,
      `  - splash (${desiredPolicy.steps[0].match.paths.join(', ')}) -> step_up (${opts.mode}, scope="default", fields=[${opts.field}])`,
      `  - browse (/**) -> allow`,
    ].join('\n')
  );

  if (putPolicy.data.warnings?.length) {
    console.warn('Policy warnings:', JSON.stringify(putPolicy.data.warnings, null, 2));
  }
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
