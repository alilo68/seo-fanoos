import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { ISSUES } from '../src/i18n.js';
import { audit, toHtml, toText } from '../src/index.js';

const words = 'word '.repeat(80);
const page = (head, body, lang = ' lang="en"') => `<!doctype html><html${lang}><head><meta name="viewport" content="width=device-width">${head}</head><body>${body}</body></html>`;
let origin;
let server;
const asked = [];

const routes = () => ({
  '/': page(`<title>Home</title><meta name="description" content="Home page"><link rel="canonical" href="${origin}/"><script type="application/ld+json">{"@graph":[{"@type":"WebSite"}]}</script>`,
    `<h1>Home</h1>${words}<a href="/good#part">g</a><a href="/bad">b</a><a href="/old">o</a><a href="/gone">x</a><a href="/secret/a">s</a><a href="/locked">l</a><a href="/flaky">fl</a><a href="/dropped">d</a><a href="/file.pdf">f</a><a href="mailto:a@b.c">m</a><img src="a.png" alt="">`),
  '/good': page('<title>Same</title><meta name="description" content="Good page">', `<h1>Good</h1>${words}`),
  '/bad': page('<title>Same</title><script type="application/ld+json">{bad</script><link rel="canonical" href="/one"><link rel="canonical" href="/two">', `<img src="b.png"><p>${words}</p><a href="/<script>alert(1)</script>">odd</a>`, ''),
  '/hidden': page('<title>Hidden</title><meta name="robots" content="noindex">', `<h1>Hidden</h1>${words}`),
  '/flaky': page('<title>Flaky</title><meta name="description" content="Flaky page">', `<h1>Flaky</h1>${words}`),
  '/robots.txt': `User-agent: *\nDisallow: /secret/\n\nUser-agent: GPTBot\nDisallow: /\n\nSitemap: ${origin}/map.xml`,
  '/map.xml': `<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${origin}/hidden</loc></url></urlset>`,
});

before(async () => {
  server = createServer((req, res) => {
    asked.push(req.url);
    const firstTry = asked.filter((u) => u === req.url).length === 1;
    if (req.url === '/dropped' || (req.url === '/flaky' && firstTry)) return req.socket.destroy();
    const send = (status, type, body = '') => res.writeHead(status, { 'content-type': type }).end(body);
    if (req.url === '/old') return res.writeHead(301, { location: '/good' }).end();
    if (req.url === '/locked') return send(403, 'text/html');
    if (req.url === '/file.pdf') return send(200, 'application/pdf');
    const body = routes()[req.url];
    return body ? send(200, /robots/.test(req.url) ? 'text/plain' : /xml/.test(req.url) ? 'application/xml' : 'text/html; charset=utf-8', body) : send(404, 'text/html');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('finds the planted problems and nothing in their place', async () => {
  const result = await audit(origin, { retryDelay: 10 });
  const urls = (id) => (result.issues.find((i) => i.id === id)?.items ?? []).map((i) => i.url.replace(origin, '')).sort();

  assert.deepEqual(urls('broken-link'), ['/%3Cscript%3Ealert(1)%3C/script%3E', '/gone']);
  assert.deepEqual(urls('unclear-link'), ['/dropped', '/locked']);
  assert.deepEqual(urls('redirected-link'), ['/old']);
  assert.deepEqual(urls('title-duplicate'), ['/bad', '/good']);
  assert.deepEqual(urls('schema-invalid'), ['/bad']);
  assert.deepEqual(urls('canonical-conflict'), ['/bad']);
  assert.deepEqual(urls('h1-missing'), ['/bad']);
  assert.deepEqual(urls('lang-missing'), ['/bad']);
  assert.deepEqual(urls('image-alt'), ['/bad']);
  assert.deepEqual(urls('sitemap-noindex'), ['/hidden']);
  assert.deepEqual(urls('description-missing'), ['/bad']);

  assert.equal(result.pages, 5);
  assert.equal(result.notChecked.blockedByRobots, 1);
  assert.ok(!asked.some((u) => u.startsWith('/secret')), 'robots.txt was ignored');
  assert.equal(result.bots.find((b) => b.agent === 'GPTBot').allowed, false);
  assert.equal(result.bots.find((b) => b.agent === 'ClaudeBot').allowed, true);

  const gone = result.issues.find((i) => i.id === 'broken-link').items.find((i) => i.url.endsWith('/gone'));
  assert.deepEqual(gone.sources, [`${origin}/`]);
});

test('page limit is respected and reported', async () => {
  const result = await audit(origin, { maxPages: 2 });
  assert.equal(result.pages, 2);
  assert.ok(result.notChecked.pages > 0);
});

test('a site that does not answer gives a clear error', async () => {
  await assert.rejects(audit(`${origin}/gone`), /status 404/);
});

test('reports work in both languages and escape page content', async () => {
  const result = await audit(origin, { retryDelay: 10 });
  result.issues[0].items[0].detail = '<img src=x onerror=alert(1)>';
  for (const lang of ['en', 'fa']) {
    const html = toHtml(result, { lang });
    assert.ok(!html.includes('<script') && !html.includes('<img'));
    assert.ok(html.includes(`dir="${lang === 'fa' ? 'rtl' : 'ltr'}"`));
    assert.ok(toText(result, { lang }).includes(ISSUES[lang]['broken-link'][0]));
  }
});

test('every issue has text in both languages', () => {
  assert.deepEqual(Object.keys(ISSUES.fa).sort(), Object.keys(ISSUES.en).sort());
  for (const texts of [...Object.values(ISSUES.en), ...Object.values(ISSUES.fa)]) assert.equal(texts.filter(Boolean).length, 3);
});
