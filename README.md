# seo-fanoos

*Fanoos* (فانوس) is Persian for lantern. This command-line tool crawls a website and explains what it finds in plain English or Persian: what is wrong, why it matters and how to fix it.

[راهنمای فارسی](README.fa.md)

## Use it

You need Node.js 20.18.1 or newer.

```sh
git clone https://github.com/alilo68/seo-fanoos.git
cd seo-fanoos
npm install
node bin/seo-fanoos.js example.com --html report.html
```

For a Persian, right-to-left report add `--lang fa`.

| Option | What it does |
|---|---|
| `--lang en\|fa` | Report language |
| `--html <file>` | Save an HTML report (one file, no scripts or outside requests) |
| `--json <file>` | Save the raw results |
| `--max <n>` | Most pages to read, default 100 |
| `--max-links <n>` | Most other links to check, default 300 |
| `--concurrency <n>` | Requests at the same time, 1 to 10, default 4 |
| `--external` | Also check links to other websites |
| `--fail-on error\|warning` | Exit with code 1, useful in CI |

## What it checks

- **Links:** broken links and links that go through a redirect, with the pages they appear on
- **Page basics:** titles, meta descriptions, H1, language, mobile viewport, image alt text
- **Indexing:** canonical tags, noindex, sitemap, robots.txt
- **Structured data:** JSON-LD that cannot be parsed, or is missing
- **AI access:** which OpenAI, Anthropic, Perplexity and Google bots robots.txt allows, whether there is an llms.txt, and pages with almost no text unless JavaScript runs

## Use it in code

```js
import { audit, toHtml } from 'seo-fanoos';

const result = await audit('https://example.com', { maxPages: 50 });
console.log(result.totals);
```

## Limits

- It does not run JavaScript. Pages built in the browser look almost empty to it, and the report says so.
- It obeys robots.txt under the name `seo-fanoos`. Blocked addresses are counted, not opened.
- JSON-LD is checked for syntax only, not against Google's rich result rules.
- It gives no overall score, because search engines do not publish one.
- AI access is read from robots.txt. A firewall may still block a bot.

Only check websites you own or have permission to test.

## Tests

```sh
npm test
```

## License

MIT
