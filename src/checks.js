import { isAllowed } from './robots.js';

/** Crawlers that AI products document publicly, and what each is used for. */
export const AI_BOTS = [
  { agent: 'OAI-SearchBot', owner: 'OpenAI', use: 'search' },
  { agent: 'ChatGPT-User', owner: 'OpenAI', use: 'user' },
  { agent: 'GPTBot', owner: 'OpenAI', use: 'training' },
  { agent: 'Claude-SearchBot', owner: 'Anthropic', use: 'search' },
  { agent: 'Claude-User', owner: 'Anthropic', use: 'user' },
  { agent: 'ClaudeBot', owner: 'Anthropic', use: 'training' },
  { agent: 'PerplexityBot', owner: 'Perplexity', use: 'search' },
  { agent: 'Perplexity-User', owner: 'Perplexity', use: 'user' },
  { agent: 'Google-Extended', owner: 'Google', use: 'training' },
];

const TITLE_MAX = 60;
const DESCRIPTION_MAX = 160;
const FEW_WORDS = 50;

// Only call a link broken on clear evidence. A dropped connection may be our
// own network or a firewall, so it goes to the "could not be verified" list.
const NO_SUCH_PAGE = new Set(['ENOTFOUND', 'too many redirects']);
const isBroken = (r) => r.status === 404 || r.status === 410 || r.status >= 500 || (r.status === 0 && NO_SUCH_PAGE.has(r.error));
const isUnclear = (r) => (r.status === 0 || r.status >= 400) && !isBroken(r);
const reason = (r) => (r.status ? String(r.status) : r.error);

function duplicates(pages, field) {
  const groups = new Map();
  for (const page of pages) {
    if (!page[field]) continue;
    const key = page[field].toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), page]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Turn crawl data into a list of issues: { id, severity, items: [{ url, detail?, sources? }] }. */
export function runChecks(site) {
  const issues = [];
  const add = (id, severity, items) => items.length && issues.push({ id, severity, items });

  // One entry per real page, even when several addresses redirect to it.
  const unique = new Map();
  for (const page of site.pages) if (page.parsed && !unique.has(page.finalUrl)) unique.set(page.finalUrl, page);
  const pages = [...unique.values()];
  const pointsAway = (p) => p.canonicals.length === 1 && p.canonicals[0] !== p.finalUrl;
  const indexable = pages.filter((p) => !p.noindex && !pointsAway(p));
  const per = (list, test, detail) => list.filter(test).map((p) => ({ url: p.finalUrl, ...(detail && { detail: detail(p) }) }));

  const sources = (url) => [...(site.linkSources.get(url) ?? [])];
  const reached = [...site.pages, ...site.links.values()];
  const linkItem = (r, detail) => ({ url: r.url, detail, sources: sources(r.url) });

  add('broken-link', 'error', reached.filter(isBroken).map((r) => linkItem(r, reason(r))));
  add('schema-invalid', 'error', per(pages, (p) => p.schemaErrors.length, (p) => p.schemaErrors[0]));
  add('canonical-conflict', 'error', per(pages, (p) => p.canonicals.length > 1, (p) => p.canonicals.join(' | ')));
  add('title-missing', 'error', per(pages, (p) => !p.title));

  add('redirected-link', 'warning', reached.filter((r) => r.hops.length && r.status >= 200 && r.status < 300 && sources(r.url).length).map((r) => linkItem(r, `${r.hops.map((h) => h.status).join(' > ')} > ${r.finalUrl}`)));
  add('title-duplicate', 'warning', duplicates(indexable, 'title').flatMap((g) => g.map((p) => ({ url: p.finalUrl, detail: p.title }))));
  add('description-missing', 'warning', per(indexable, (p) => !p.description));
  add('description-duplicate', 'warning', duplicates(indexable, 'description').flatMap((g) => g.map((p) => ({ url: p.finalUrl, detail: p.description }))));
  add('h1-missing', 'warning', per(pages, (p) => !p.h1.length));
  add('image-alt', 'warning', per(pages, (p) => p.imagesWithoutAlt.length, (p) => `${p.imagesWithoutAlt.length}: ${[...new Set(p.imagesWithoutAlt)].slice(0, 3).join(' , ')}`));
  add('noindex', 'warning', per(pages, (p) => p.noindex));
  const listed = new Set(site.sitemap.urls);
  add('sitemap-noindex', 'warning', per(pages, (p) => p.noindex && listed.has(p.url)));
  add('insecure-content', 'warning', per(pages, (p) => p.finalUrl.startsWith('https:') && p.insecure.length, (p) => p.insecure[0]));
  add('lang-missing', 'warning', per(pages, (p) => !p.lang));
  add('viewport-missing', 'warning', per(pages, (p) => !p.viewport));
  add('little-text', 'warning', per(indexable, (p) => p.words < FEW_WORDS && p.scripts > 0, (p) => String(p.words)));
  if (site.robots.unreachable) add('robots-unreachable', 'error', [{ url: `${new URL(site.home).origin}/robots.txt`, detail: String(site.robots.status || 'no answer') }]);
  if (!site.sitemap.found.length) add('sitemap-missing', 'warning', [{ url: site.home }]);

  add('title-long', 'info', per(indexable, (p) => [...p.title].length > TITLE_MAX, (p) => `${[...p.title].length}: ${p.title}`));
  add('description-long', 'info', per(indexable, (p) => [...p.description].length > DESCRIPTION_MAX, (p) => String([...p.description].length)));
  add('h1-multiple', 'info', per(pages, (p) => p.h1.length > 1, (p) => p.h1.join(' | ')));
  add('canonical-missing', 'info', per(pages, (p) => !p.canonicals.length));
  add('canonical-elsewhere', 'info', per(pages, pointsAway, (p) => p.canonicals[0]));
  add('schema-missing', 'info', per(indexable, (p) => !p.schemaTypes.length && !p.schemaErrors.length));
  add('unclear-link', 'info', reached.filter(isUnclear).map((r) => linkItem(r, reason(r))));
  if (!site.llms.found) add('llms-missing', 'info', [{ url: `${new URL(site.home).origin}/llms.txt` }]);

  const order = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    issues,
    bots: AI_BOTS.map((bot) => ({ ...bot, allowed: isAllowed(site.robots, bot.agent, site.home) })),
    pageCount: pages.length,
  };
}
