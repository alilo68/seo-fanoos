import { AGENT, checkLink, pool, request } from './http.js';
import { normalize, parsePage, parseSitemap } from './parse.js';
import { isAllowed, parseRobots } from './robots.js';

const HTML = /html/i;
const NOT_A_PAGE = /\.(?:jpe?g|png|gif|webp|avif|svg|ico|css|js|mjs|json|xml|pdf|zip|gz|rar|mp[34]|webm|mov|woff2?|ttf|docx?|xlsx?|pptx?)$/i;
const MAX_SITEMAPS = 20;

const host = (url) => new URL(url).host.replace(/^www\./, '');

async function loadRobots(origin, options) {
  const res = await request(`${origin}/robots.txt`, options);
  if (res.status === 200 && !/html/i.test(res.type)) {
    return { status: 200, found: true, ...parseRobots(res.body) };
  }
  // RFC 9309: a missing file allows everything, a server failure allows nothing.
  const unreachable = res.status === 0 || res.status >= 500;
  const groups = unreachable ? [{ agents: ['*'], rules: [{ allow: false, path: '/' }] }] : [];
  return { status: res.status, found: false, unreachable, groups, sitemaps: [] };
}

async function loadSitemaps(origin, robots, options) {
  const declared = robots.sitemaps.map((s) => normalize(s, origin)).filter(Boolean);
  const guesses = ['/sitemap.xml', '/sitemap_index.xml', '/wp-sitemap.xml'].map((p) => origin + p);
  const queue = declared.length ? declared : guesses;
  const seen = new Set();
  const found = [];
  const urls = new Set();
  while (queue.length && seen.size < MAX_SITEMAPS) {
    const url = queue.shift();
    if (seen.has(url)) continue;
    seen.add(url);
    const res = await request(url, options);
    if (res.status !== 200 || !/<(?:\w+:)?(?:urlset|sitemapindex)/i.test(res.body)) continue;
    found.push(url);
    const map = parseSitemap(res.body);
    queue.push(...map.sitemaps.map((s) => normalize(s, url)).filter(Boolean));
    map.urls.forEach((u) => {
      const page = normalize(u, url);
      if (page) urls.add(page);
    });
    if (!declared.length && !map.sitemaps.length) break;
  }
  return { found, urls: [...urls], truncated: queue.some((u) => !seen.has(u)) && seen.size >= MAX_SITEMAPS };
}

/**
 * Crawl one site. Returns pages, link checks and site files; judges nothing.
 */
export async function crawl(start, options = {}) {
  const { maxPages = 100, maxLinks = 300, concurrency = 4, external = false, timeout = 15000, retryDelay = 1500, onProgress = () => {} } = options;
  const http = { timeout, retryDelay };

  const first = await request(start, http);
  if (first.status === 0) throw new Error(`Could not open ${start} (${first.error})`);
  if (first.status >= 400) throw new Error(`${first.finalUrl} answered with status ${first.status}, so the site cannot be checked`);

  const home = normalize(first.finalUrl);
  const { origin } = new URL(home);
  const sameSite = (url) => host(url) === host(home);

  const robots = await loadRobots(origin, http);
  const [sitemap, llms] = await Promise.all([
    loadSitemaps(origin, robots, http),
    request(`${origin}/llms.txt`, http),
  ]);

  const pages = new Map();
  const linkSources = new Map();
  const blocked = new Set();
  const seen = new Set([home]);
  const queue = [home];
  const spare = sitemap.urls.filter((u) => sameSite(u) && !NOT_A_PAGE.test(new URL(u).pathname));
  let fetched = 0;

  const enqueue = (url) => {
    if (seen.has(url) || !sameSite(url) || NOT_A_PAGE.test(new URL(url).pathname)) return;
    seen.add(url);
    queue.push(url);
  };

  async function visit(url) {
    if (!isAllowed(robots, AGENT, url)) {
      blocked.add(url);
      return;
    }
    fetched++;
    const res = await request(url, { ...http, accept: HTML });
    const page = { url, finalUrl: normalize(res.finalUrl) ?? url, status: res.status, error: res.error, hops: res.hops, html: HTML.test(res.type ?? '') };
    if (res.status === 200 && page.html && sameSite(page.finalUrl)) {
      Object.assign(page, parsePage(res.body, page.finalUrl, res.headers));
      page.parsed = true;
      for (const link of page.links) {
        if (!linkSources.has(link)) linkSources.set(link, new Set());
        linkSources.get(link).add(url);
        enqueue(link);
      }
    }
    pages.set(url, page);
    onProgress({ phase: 'pages', done: pages.size, max: maxPages });
  }

  while (fetched < maxPages) {
    // Links found on pages come first; the sitemap then fills in orphans.
    while (!queue.length && spare.length) enqueue(spare.shift());
    if (!queue.length) break;
    await pool(queue.splice(0, Math.min(concurrency, maxPages - fetched)), concurrency, visit);
  }

  const unchecked = [...linkSources.keys()].filter((u) => !pages.has(u) && !blocked.has(u) && (external || sameSite(u)));
  const allowed = unchecked.filter((u) => !sameSite(u) || isAllowed(robots, AGENT, u));
  const toCheck = allowed.slice(0, maxLinks);
  const links = new Map();
  await pool(toCheck, concurrency, async (url) => {
    const res = await checkLink(url, http);
    links.set(url, { url, finalUrl: normalize(res.finalUrl) ?? url, status: res.status, error: res.error, hops: res.hops });
    onProgress({ phase: 'links', done: links.size, max: toCheck.length });
  });

  return {
    start,
    home,
    robots,
    sitemap,
    llms: { found: llms.status === 200 && !HTML.test(llms.type) && llms.body.trim().length > 0, status: llms.status },
    pages: [...pages.values()],
    links,
    linkSources,
    blocked: [...blocked],
    leftOver: {
      pages: queue.length + spare.filter((u) => !seen.has(u)).length,
      links: allowed.length - toCheck.length,
    },
  };
}
