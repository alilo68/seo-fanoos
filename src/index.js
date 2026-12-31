import { crawl } from './crawl.js';
import { runChecks } from './checks.js';

export { crawl } from './crawl.js';
export { AI_BOTS, runChecks } from './checks.js';
export { toHtml, toJson, toText } from './report.js';

/** Crawl a site and check it. This is the function most programs need. */
export async function audit(url, options = {}) {
  const site = await crawl(url, options);
  const { issues, bots, pageCount } = runChecks(site);
  const count = (severity) => issues.filter((i) => i.severity === severity).reduce((n, i) => n + i.items.length, 0);
  return {
    url: site.home,
    date: new Date().toISOString(),
    pages: pageCount,
    linksChecked: site.links.size,
    totals: { error: count('error'), warning: count('warning'), info: count('info') },
    notChecked: { ...site.leftOver, blockedByRobots: site.blocked.length },
    llmsTxt: site.llms.found,
    sitemaps: site.sitemap.found,
    bots,
    issues,
  };
}
