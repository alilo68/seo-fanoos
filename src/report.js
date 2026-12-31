import { ISSUES, UI } from './i18n.js';

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
const LEVELS = ['error', 'warning', 'info'];

/** Show Persian addresses as people write them, not as %D8%B3. */
function readable(url) {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
}

function limits(result, t) {
  const { pages, links, blockedByRobots } = result.notChecked;
  return [pages && t.leftPages(pages), links && t.leftLinks(links), blockedByRobots && t.leftRobots(blockedByRobots)].filter(Boolean);
}

export const toJson = (result) => JSON.stringify(result, null, 2);

export function toText(result, { lang = 'en', max = 5 } = {}) {
  const t = UI[lang];
  const out = [`${t.report}: ${readable(result.url)}`, `${t.pages}: ${result.pages}   ${t.links}: ${result.linksChecked}`];
  out.push(LEVELS.map((l) => `${t[l]}: ${result.totals[l]}`).join('   '), '');
  if (!result.issues.length) out.push(t.clean, '');
  for (const issue of result.issues) {
    const [title, , fix] = ISSUES[lang][issue.id];
    out.push(`[${t[issue.severity]}] ${title} (${issue.items.length})`, `  ${t.fix}: ${fix}`);
    for (const item of issue.items.slice(0, max)) {
      out.push(`  - ${readable(item.url)}${item.detail ? `  (${item.detail})` : ''}`);
      if (item.sources?.length) out.push(`      ${t.found}: ${readable(item.sources[0])}${item.sources.length > 1 ? ` (${t.more(item.sources.length - 1)})` : ''}`);
    }
    if (issue.items.length > max) out.push(`  ${t.more(issue.items.length - max)}`);
    out.push('');
  }
  out.push(t.ai);
  for (const b of result.bots) out.push(`  ${b.allowed ? '+' : 'x'} ${b.agent.padEnd(18)} ${b.allowed ? t.allowed : t.blocked}  (${b.owner}, ${t.uses[b.use]})`);
  out.push(`  ${t.llms(result.llmsTxt)}`);
  const left = limits(result, t);
  if (left.length) out.push('', t.limits, ...left.map((l) => `  - ${l}`));
  return out.join('\n');
}

const STYLE = `
:root{--bg:#f6f4ee;--card:#fffdf8;--ink:#1d2433;--soft:#5b6375;--line:#e2ddd0;--link:#1f5673;--error:#b3261e;--warning:#8a5a00;--info:#3b6484;--ok:#256b45;--glow:#f2b441}
@media(prefers-color-scheme:dark){:root{--bg:#12161f;--card:#1a202c;--ink:#ece8de;--soft:#a5abb8;--line:#2d3545;--link:#8cc4e0;--error:#ff8a80;--warning:#f2b441;--info:#93b9d6;--ok:#7fd1a3}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.7 system-ui,"Segoe UI",Vazirmatn,Tahoma,sans-serif}
main{max-width:60rem;margin:auto;padding:2.5rem 1.25rem 4rem}header{border-block-start:5px solid var(--glow);padding-block-start:1.25rem}
h1{font-size:1.9rem;line-height:1.35;margin:0;overflow-wrap:anywhere}h2{font-size:1.3rem;margin:2.5rem 0 .75rem}h3{font-size:1.05rem;margin:0;display:inline}
.soft,small{color:var(--soft)}.totals{display:flex;flex-wrap:wrap;gap:.75rem 2.25rem;margin:1.5rem 0 0;padding:0;list-style:none}.totals b{display:block;font-size:1.9rem;line-height:1.2}
.error{color:var(--error)}.warning{color:var(--warning)}.info{color:var(--info)}.ok{color:var(--ok)}
details{background:var(--card);border:1px solid var(--line);border-radius:.6rem;margin:.6rem 0;padding:.85rem 1.1rem}summary{cursor:pointer}summary .n{font-weight:700;margin-inline-start:.5rem}
details p{margin:.6rem 0}details ul{margin:.8rem 0 0;padding:0;list-style:none}details li{border-top:1px solid var(--line);padding:.55rem 0;overflow-wrap:anywhere}
a{color:var(--link)}bdi{unicode-bidi:isolate}.wrap{overflow-x:auto}table{border-collapse:collapse;width:100%;background:var(--card)}th,td{text-align:start;padding:.55rem .8rem;border:1px solid var(--line)}
:focus-visible{outline:3px solid var(--glow);outline-offset:2px}`;

const link = (url) => (/^https?:/i.test(url) ? `<a href="${esc(url)}" rel="nofollow noopener"><bdi dir="ltr">${esc(readable(url))}</bdi></a>` : esc(url));

function issueHtml(issue, lang, t) {
  const [title, why, fix] = ISSUES[lang][issue.id];
  const items = issue.items.map((item) => {
    const from = item.sources?.length
      ? `<br><small>${t.found}: ${item.sources.slice(0, 3).map(link).join(' , ')}${item.sources.length > 3 ? ` ${t.more(item.sources.length - 3)}` : ''}</small>`
      : '';
    return `<li>${link(item.url)}${item.detail ? `<br><small><bdi>${esc(item.detail)}</bdi></small>` : ''}${from}</li>`;
  });
  return `<details><summary><h3>${esc(title)}</h3><span class="n ${issue.severity}">${issue.items.length}</span></summary><p>${esc(why)}</p><p><strong>${t.fix}:</strong> ${esc(fix)}</p><ul>${items.join('')}</ul></details>`;
}

/** A single self-contained HTML file: no scripts, fonts or outside requests. */
export function toHtml(result, { lang = 'en' } = {}) {
  const t = UI[lang];
  const date = new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-GB', { dateStyle: 'long' }).format(new Date(result.date));
  const sections = LEVELS.map((level) => {
    const list = result.issues.filter((i) => i.severity === level);
    return list.length ? `<section><h2 class="${level}">${t[level]}</h2>${list.map((i) => issueHtml(i, lang, t)).join('')}</section>` : '';
  }).join('');
  const bots = result.bots.map((b) => `<tr><td><bdi dir="ltr">${b.agent}</bdi></td><td>${b.owner}</td><td>${t.uses[b.use]}</td><td class="${b.allowed ? 'ok' : 'error'}">${b.allowed ? t.allowed : t.blocked}</td></tr>`).join('');
  const left = limits(result, t);
  const total = (label, n, cls = '') => `<li class="${cls}"><b>${n}</b>${label}</li>`;

  return `<!doctype html>
<html lang="${lang}" dir="${t.dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${t.report}: ${esc(new URL(result.url).host)}</title><style>${STYLE}</style></head><body><main>
<header><h1>${t.report}: ${link(result.url)}</h1><p class="soft">${esc(date)}</p>
<ul class="totals">${total(t.pages, result.pages)}${total(t.links, result.linksChecked)}${LEVELS.map((l) => total(t[l], result.totals[l], l)).join('')}</ul></header>
${sections || `<p class="ok">${t.clean}</p>`}
<section><h2>${t.ai}</h2><p class="soft">${t.aiNote}</p><div class="wrap"><table><thead><tr><th>${t.bot}</th><th>${t.owner}</th><th>${t.use}</th><th>${t.state}</th></tr></thead><tbody>${bots}</tbody></table></div><p>${t.llms(result.llmsTxt)}</p></section>
${left.length ? `<section><h2>${t.limits}</h2><ul>${left.map((l) => `<li>${l}</li>`).join('')}</ul></section>` : ''}
</main></body></html>
`;
}
