import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePage, parseSitemap } from '../src/parse.js';

test('reads a page, ignoring titles in SVG and hidden text', () => {
  const page = parsePage(
    '<html lang="fa"><head><title> سلام\n دنیا </title><base href="/dir/"></head><body><svg><title>icon</title></svg><h1><img alt="Logo"></h1><a href="a?x=1&amp;y=2#z">a</a><a href="javascript:void(0)">j</a><p>one two</p><script>var x = 1</script><img src="http://x.test/a.png"><img alt="" src="b"></body></html>',
    'https://x.test/',
  );
  assert.equal(page.title, 'سلام دنیا');
  assert.deepEqual(page.h1, ['Logo']);
  assert.deepEqual(page.links, ['https://x.test/dir/a?x=1&y=2']);
  assert.equal(page.imagesWithoutAlt.length, 1);
  assert.equal(page.insecure.length, 1);
  assert.equal(page.words, 5);
});

test('noindex is read from the header too', () => {
  assert.equal(parsePage('<p>x', 'https://x.test/', new Headers({ 'x-robots-tag': 'noindex, nofollow' })).noindex, true);
});

test('a very deeply nested page does not crash or hang', { timeout: 20000 }, () => {
  const page = parsePage(`${'<div>'.repeat(20000)}deep text`, 'https://x.test/');
  assert.equal(page.words, 2);
});

test('sitemaps: index, CDATA, entities, and image addresses left out', () => {
  assert.deepEqual(parseSitemap('<sitemapindex><sitemap><loc> https://x.test/a.xml </loc></sitemap></sitemapindex>').sitemaps, ['https://x.test/a.xml']);
  const xml = '<urlset><url><loc><![CDATA[https://x.test/1]]></loc><image:image><image:loc>https://x.test/i.png</image:loc></image:image></url><url><loc>https://x.test/?a=1&amp;b=2</loc></url></urlset>';
  assert.deepEqual(parseSitemap(xml).urls, ['https://x.test/1', 'https://x.test/?a=1&b=2']);
});

test('content inside <template> is not on the page', () => {
  assert.deepEqual(parsePage('<h1>Real</h1><template><h1>Unused</h1></template>', 'https://x.test/').h1, ['Real']);
});
