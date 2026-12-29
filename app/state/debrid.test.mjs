import assert from 'node:assert/strict';
import test from 'node:test';
import { createDebridHosts } from './debrid-hosts.js';

// TorBox's own answer, cut down (2026-12-27).
const LIST = JSON.stringify({ data: [
  { domains: ['vikingfile.com', 'vik1ngfile.site'], status: true, per_link_size_limit: 107374182400 },
  { domains: ['akirabox.to', 'akirabox.com'], status: true, per_link_size_limit: 21474836480 },
  { domains: ['down.example'], status: false, per_link_size_limit: 0 }
] });
const hosts = (answer = { status: 200, text: async () => LIST }) => createDebridHosts({ http: { request: async () => answer } });
const state = async (url, size, answer) => (await hosts(answer).check('torbox', url, size)).state;

test('only a source on a working host and within its limit is offered to TorBox', async () => {
  assert.equal(await state('https://vikingfile.com/f/x', 60e9), 'yes');
  assert.equal(await state('https://akirabox.com/x', 10e9), 'yes');
  assert.equal(await state('https://akirabox.com/x', 60e9), 'size');
  assert.equal(await state('https://filekeeper.net/x', 1e9), 'no');
  assert.equal(await state('https://down.example/x', 1e9), 'offline');
  assert.equal(await state('https://vikingfile.com/f/x', 1e9, { status: 503, text: async () => '' }), 'unknown');
});

test('parallel compatibility checks share a single public host-list request', async () => {
  let requests = 0;
  const service = createDebridHosts({http: {request: async () => {
    requests++;
    await new Promise(resolve => setTimeout(resolve, 5));
    return {status: 200, text: async () => LIST};
  }}});
  const results = await Promise.all(Array.from({length: 30}, () =>
    service.check('torbox', 'https://vikingfile.com/f/example', 100)));
  assert.ok(results.every(result => result.state === 'yes'));
  assert.equal(requests, 1);
});

test('the last good list is kept, used while TorBox is unreachable, and refreshed behind', async () => {
  let saved = {}, time = 0, up = true, requests = 0;
  const store = {read: () => saved, write: lists => { saved = lists; }};
  const http = {request: async () => {
    requests++;
    if (!up) throw new Error('Timeout was reached');
    return {status: 200, text: async () => LIST};
  }};
  const make = () => createDebridHosts({http, store, now: () => time});
  const first = make();
  assert.equal(first.ready('torbox'), false);
  assert.equal((await first.check('torbox', 'https://vikingfile.com/f/x', 1)).state, 'yes');
  up = false;
  const restarted = make();
  assert.equal(restarted.ready('torbox'), true);
  assert.equal((await restarted.check('torbox', 'https://vikingfile.com/f/x', 1)).state, 'yes');
  assert.equal((await restarted.check('torbox', 'https://filekeeper.net/x', 1)).state, 'no');
  await new Promise(resolve => setTimeout(resolve, 5));
  const before = requests;
  await restarted.check('torbox', 'https://vikingfile.com/f/x', 1);
  assert.equal(requests, before, 'waits before asking again');
  time = 31e3; up = true;
  await restarted.check('torbox', 'https://vikingfile.com/f/x', 1);
  assert.equal(requests, before + 1);
});

test('a list that was never read, or is damaged, is not ready', async () => {
  const http = {request: async () => { throw new Error('offline'); }};
  for (const read of [() => [], () => ({torbox: 'x'}), () => ({torbox: [null]}), () => { throw new Error('disk'); }]) {
    const service = createDebridHosts({http, store: {read, write() {}}});
    assert.equal(service.ready('torbox'), false);
    assert.equal((await service.check('torbox', 'https://vikingfile.com/f/x', 1)).state, 'unknown');
  }
});
