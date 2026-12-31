import { parse } from 'parse5';

const HIDDEN_TEXT = new Set(['script', 'style', 'noscript', 'template']);
const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();

export function normalize(href, base) {
  try {
    const url = new URL(href, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

/** Every node below `root` in page order. Uses a stack, so deep nesting is safe. */
function* walk(root, skip = new Set()) {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    yield node;
    if (skip.has(node.nodeName)) continue;
    const children = node.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) stack.push(children[i]);
  }
}

const attr = (el, name) => el.attrs.find((a) => a.name === name)?.value;

function textOf(root, skip) {
  const parts = [];
  for (const node of walk(root, skip)) if (node.nodeName === '#text' && !skip?.has(node.parentNode.nodeName)) parts.push(node.value);
  return parts;
}

function schemaTypesIn(data) {
  const types = new Set();
  const stack = [data];
  while (stack.length) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    for (const type of [node['@type']].flat()) if (typeof type === 'string') types.add(type);
    for (const value of Object.values(node)) stack.push(value);
  }
  return types;
}

export function parsePage(html, url, headers) {
  const byTag = new Map();
  for (const node of walk(parse(html))) {
    if (!node.attrs) continue;
    if (!byTag.has(node.tagName)) byTag.set(node.tagName, []);
    byTag.get(node.tagName).push(node);
  }
  const all = (...tags) => tags.flatMap((tag) => byTag.get(tag) ?? []);
  const relIs = (el, rel) => (attr(el, 'rel') ?? '').toLowerCase().split(/\s+/).includes(rel);

  const baseHref = all('base').map((el) => attr(el, 'href')).find(Boolean);
  const base = normalize(baseHref ?? url, url) ?? url;
  const meta = (name) => all('meta').filter((el) => (attr(el, 'name') ?? '').toLowerCase() === name).map((el) => attr(el, 'content') ?? '');
  const robots = [...meta('robots'), headers?.get('x-robots-tag') ?? ''].join(',').toLowerCase();

  const links = all('a', 'area').map((el) => attr(el, 'href')).filter((href) => href !== undefined).map((href) => normalize(href.trim(), base)).filter(Boolean);
  const canonicals = all('link').filter((el) => relIs(el, 'canonical')).map((el) => normalize(attr(el, 'href') ?? '', base)).filter(Boolean);

  const imagesWithoutAlt = all('img')
    .filter((el) => attr(el, 'alt') === undefined && attr(el, 'aria-hidden') !== 'true' && attr(el, 'role') !== 'presentation')
    .map((el) => attr(el, 'src') || attr(el, 'data-src') || '(no src)')
    .map((src) => (src.startsWith('data:') ? '(inline image)' : src));

  const insecure = [
    ...all('img', 'script', 'iframe').map((el) => attr(el, 'src')),
    ...all('link').filter((el) => relIs(el, 'stylesheet')).map((el) => attr(el, 'href')),
  ].filter((src) => src?.trim().toLowerCase().startsWith('http://'));

  const schemaTypes = new Set();
  const schemaErrors = [];
  for (const el of all('script').filter((s) => (attr(s, 'type') ?? '').trim().toLowerCase() === 'application/ld+json')) {
    try {
      schemaTypesIn(JSON.parse(textOf(el).join(''))).forEach((type) => schemaTypes.add(type));
    } catch (err) {
      schemaErrors.push(err.message);
    }
  }

  const headingText = (el) => clean([...walk(el)].map((n) => (n.nodeName === '#text' ? n.value : n.nodeName === 'img' ? (attr(n, 'alt') ?? '') : '')).join(''));
  const title = all('title').find((el) => el.parentNode.nodeName === 'head');
  const body = all('body')[0];

  return {
    title: title ? clean(textOf(title).join('')) : '',
    description: clean(meta('description')[0]),
    h1: all('h1').map(headingText).filter(Boolean),
    lang: clean(attr(all('html')[0], 'lang')),
    viewport: meta('viewport').length > 0,
    canonicals: [...new Set(canonicals)],
    noindex: /\b(noindex|none)\b/.test(robots),
    links: [...new Set(links)],
    imagesWithoutAlt,
    insecure,
    schemaTypes: [...schemaTypes],
    schemaErrors,
    scripts: all('script').filter((el) => attr(el, 'src')).length,
    words: body ? clean(textOf(body, HIDDEN_TEXT).join(' ')).split(' ').filter(Boolean).length : 0,
  };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (text) =>
  text.replace(/<!\[CDATA\[(.*?)\]\]>/gs, '$1').replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]).trim();

/** Pull page addresses out of a sitemap, or child sitemaps out of an index. */
export function parseSitemap(xml) {
  const isIndex = /<(?:\w+:)?sitemapindex[\s>]/i.test(xml);
  // Unprefixed <loc> only: <image:loc> and <video:...> are not pages.
  const locs = [...xml.matchAll(/<loc>([^]*?)<\/loc>/gi)].map((m) => unescapeXml(m[1])).filter(Boolean);
  return isIndex ? { sitemaps: locs, urls: [] } : { sitemaps: [], urls: locs };
}
