#!/usr/bin/env node
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { audit, toHtml, toJson, toText } from '../src/index.js';
import { VERSION } from '../src/http.js';

const HELP = `seo-fanoos ${VERSION}
Check a website for SEO problems and AI readiness.

Usage: seo-fanoos <url> [options]

  --lang en|fa          Report language (default: en)
  --html <file>         Save an HTML report
  --json <file>         Save the raw results as JSON
  --max <n>             Most pages to read (default: 100)
  --max-links <n>       Most other links to check (default: 300)
  --concurrency <n>     Requests at the same time, 1 to 10 (default: 4)
  --external            Also check links to other websites
  --fail-on <level>     Exit with code 1 on: error, warning
  -h, --help            Show this help
  -v, --version         Show the version`;

function fail(message) {
  console.error(message);
  process.exit(2);
}

function number(value, name, min, max) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name} must be a whole number from ${min} to ${max}`);
  return n;
}

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      lang: { type: 'string', default: 'en' },
      html: { type: 'string' },
      json: { type: 'string' },
      max: { type: 'string', default: '100' },
      'max-links': { type: 'string', default: '300' },
      concurrency: { type: 'string', default: '4' },
      external: { type: 'boolean', default: false },
      'fail-on': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
} catch (err) {
  fail(err.message);
}
const { values, positionals } = args;

if (values.version) {
  console.log(VERSION);
  process.exit(0);
}
if (values.help || positionals.length !== 1) {
  console.log(HELP);
  process.exit(values.help ? 0 : 2);
}
if (!['en', 'fa'].includes(values.lang)) fail('--lang must be en or fa');
if (values['fail-on'] && !['error', 'warning'].includes(values['fail-on'])) fail('--fail-on must be error or warning');

const input = /^https?:\/\//i.test(positionals[0]) ? positionals[0] : `https://${positionals[0]}`;
if (!URL.canParse(input)) fail(`Not a valid address: ${positionals[0]}`);

const live = process.stderr.isTTY;
try {
  const result = await audit(input, {
    maxPages: number(values.max, 'max', 1, 100000),
    maxLinks: number(values['max-links'], 'max-links', 0, 100000),
    concurrency: number(values.concurrency, 'concurrency', 1, 10),
    external: values.external,
    onProgress: ({ phase, done, max }) => live && process.stderr.write(`\r${phase}: ${done}/${max}   `),
  });
  if (live) process.stderr.write('\r                              \r');
  console.log(toText(result, { lang: values.lang }));
  if (values.html) await writeFile(values.html, toHtml(result, { lang: values.lang }));
  if (values.json) await writeFile(values.json, toJson(result));
  const { error, warning } = result.totals;
  if (values['fail-on'] && (error || (values['fail-on'] === 'warning' && warning))) process.exitCode = 1;
} catch (err) {
  fail(err.message);
}
