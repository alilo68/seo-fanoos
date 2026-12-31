export const VERSION = '0.1.0';
export const AGENT = 'seo-fanoos';
const USER_AGENT = `Mozilla/5.0 (compatible; ${AGENT}/${VERSION})`;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_HOPS = 10;

async function readText(res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size >= MAX_BYTES) break;
  }
  const bytes = Buffer.concat(chunks);
  const charset = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** Fetch once, following redirects by hand so every hop is recorded. */
async function attempt(url, { method = 'GET', timeout = 15000, accept = null } = {}) {
  const hops = [];
  let current = url;
  try {
    for (;;) {
      const res = await fetch(current, {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeout),
        headers: { 'user-agent': USER_AGENT, accept: 'text/html,application/xhtml+xml,*/*;q=0.8' },
      });
      const location = res.headers.get('location');
      if (res.status >= 300 && res.status < 400 && location) {
        await res.body?.cancel();
        hops.push({ url: current, status: res.status });
        if (hops.length > MAX_HOPS) return { url, finalUrl: current, status: 0, hops, error: 'too many redirects' };
        current = new URL(location, current).href;
        continue;
      }
      const type = res.headers.get('content-type') ?? '';
      const wanted = method === 'GET' && (!accept || accept.test(type));
      const body = wanted ? await readText(res) : '';
      if (!wanted) await res.body?.cancel();
      return { url, finalUrl: current, status: res.status, hops, type, headers: res.headers, body };
    }
  } catch (err) {
    const error = err.name === 'TimeoutError' ? 'timeout' : (err.cause?.code ?? err.message);
    return { url, finalUrl: current, status: 0, hops, error };
  }
}

const isTemporary = (res) => res.status >= 500 || (res.status === 0 && res.error !== 'ENOTFOUND' && res.error !== 'too many redirects');

/**
 * Fetch a URL. A dropped connection or server error gets a second try after a
 * pause, because one bad moment does not make a page broken.
 * Never throws: a network failure comes back as status 0 with an error.
 */
export async function request(url, { retryDelay = 1500, ...options } = {}) {
  const res = await attempt(url, options);
  if (!isTemporary(res)) return res;
  await new Promise((done) => setTimeout(done, retryDelay));
  return attempt(url, options);
}

/** Check a link cheaply with HEAD, then confirm any bad answer with GET. */
export async function checkLink(url, options) {
  const head = await attempt(url, { ...options, method: 'HEAD' });
  if (head.status >= 200 && head.status < 300) return head;
  return request(url, { ...options, accept: /^$/ });
}

/** Run `work` over `items` with at most `limit` running at once. */
export async function pool(items, limit, work) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length) await work(queue.shift());
    }),
  );
}
