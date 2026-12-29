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
