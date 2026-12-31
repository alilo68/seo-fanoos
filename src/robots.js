// robots.txt parsing and matching, following RFC 9309.

export function parseRobots(text) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let readingAgents = false;

  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();

    if (key === 'sitemap') {
      if (value) sitemaps.push(value);
    } else if (key === 'user-agent') {
      if (!readingAgents) {
        current = { agents: [], rules: [] };
        groups.push(current);
        readingAgents = true;
      }
      current.agents.push(value.toLowerCase());
    } else if (key === 'allow' || key === 'disallow') {
      readingAgents = false;
      // An empty Disallow means "nothing is disallowed", so it adds no rule.
      if (current && value) current.rules.push({ allow: key === 'allow', path: value });
    }
  }
  return { groups, sitemaps };
}

function rulesFor(robots, agent) {
  const name = agent.toLowerCase();
  const own = robots.groups.filter((g) => g.agents.includes(name));
  const chosen = own.length ? own : robots.groups.filter((g) => g.agents.includes('*'));
  return chosen.flatMap((g) => g.rules);
}

function matches(pattern, path) {
  const anchored = pattern.endsWith('$');
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split('*');
  if (!path.startsWith(parts[0])) return false;
  let pos = parts[0].length;
  for (let i = 1; i < parts.length; i++) {
    if (anchored && i === parts.length - 1) {
      return path.length - parts[i].length >= pos && path.endsWith(parts[i]);
    }
    const found = path.indexOf(parts[i], pos);
    if (found < 0) return false;
    pos = found + parts[i].length;
  }
  return !anchored || pos === path.length;
}

/** The longest matching rule wins; on a tie, Allow wins. */
export function isAllowed(robots, agent, url) {
  const { pathname, search } = new URL(url);
  const path = pathname + search;
  if (path === '/robots.txt') return true;
  let best = null;
  for (const rule of rulesFor(robots, agent)) {
    if (!matches(rule.path, path)) continue;
    const longer = !best || rule.path.length > best.path.length;
    const tie = best && rule.path.length === best.path.length && rule.allow;
    if (longer || tie) best = rule;
  }
  return best ? best.allow : true;
}
