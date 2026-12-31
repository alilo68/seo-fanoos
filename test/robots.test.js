import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isAllowed, parseRobots } from '../src/robots.js';

const can = (text, agent, path) => isAllowed(parseRobots(text), agent, `https://x.test${path}`);

test('the longest rule wins and Allow wins a tie', () => {
  const txt = 'User-agent: *\nDisallow: /a/\nAllow: /a/b\nDisallow: /same\nAllow: /same';
  assert.equal(can(txt, 'bot', '/a/x'), false);
  assert.equal(can(txt, 'bot', '/a/b/c'), true);
  assert.equal(can(txt, 'bot', '/same'), true);
});

test('a named group replaces the * group', () => {
  const txt = 'User-agent: *\nDisallow: /\n\nUser-agent: GPTBot\nUser-agent: ClaudeBot\nDisallow: /private';
  assert.equal(can(txt, 'ClaudeBot', '/'), true);
  assert.equal(can(txt, 'gptbot', '/private/x'), false);
  assert.equal(can(txt, 'other', '/'), false);
});

test('wildcards and end anchors', () => {
  const txt = 'User-agent: *\nDisallow: /*.pdf$\nDisallow: /*?s=\nDisallow: /exact$';
  assert.equal(can(txt, 'b', '/f/a.pdf'), false);
  assert.equal(can(txt, 'b', '/f/a.pdf?x=1'), true);
  assert.equal(can(txt, 'b', '/?s=hi'), false);
  assert.equal(can(txt, 'b', '/exact'), false);
  assert.equal(can(txt, 'b', '/exactly'), true);
});

test('empty Disallow, comments, BOM and sitemaps', () => {
  const robots = parseRobots('\uFEFFUser-agent: * # all\r\nDisallow:\r\nSitemap: https://x.test/s.xml');
  assert.equal(isAllowed(robots, 'b', 'https://x.test/any'), true);
  assert.deepEqual(robots.sitemaps, ['https://x.test/s.xml']);
});
