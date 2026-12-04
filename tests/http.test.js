import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { send } from '../src/http.js';
import { AuthError } from '../src/errors.js';

const URL1 = 'https://login.example.invalid/secret-path?token=query-secret';

function failingFetch(error) {
  return async () => { throw error; };
}

function assertHostOnly(err) {
  assert.ok(err instanceof AuthError);
  assert.ok(!err.message.includes('secret-path'), err.message);
  assert.ok(!err.message.includes('query-secret'), err.message);
}

test('send gives fetch a 30-second timeout signal and keeps the rest of init', async () => {
  const signal = new AbortController().signal;
  const timeout = mock.method(AbortSignal, 'timeout', () => signal);
  try {
    let seen;
    const fetch = async (url, init) => { seen = init; return new Response('{}'); };
    await send(fetch, URL1, { method: 'POST', body: 'x' }, 'The sign-in');
    assert.deepEqual(timeout.mock.calls.map((c) => c.arguments), [[30_000]]);
    assert.equal(seen.signal, signal);
    assert.equal(seen.method, 'POST');
    assert.equal(seen.body, 'x');
  } finally {
    timeout.mock.restore();
  }
});

test('a network failure names the host and the cause code, never the path or query', async () => {
  const error = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }) });
  await assert.rejects(send(failingFetch(error), URL1, {}, 'The sign-in'), (err) => {
    assertHostOnly(err);
    assert.equal(err.message, 'The sign-in could not reach login.example.invalid (ENOTFOUND).');
    return true;
  });
});

test('a timeout says it timed out after 30s', async () => {
  const error = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  await assert.rejects(send(failingFetch(error), URL1, {}, 'The sign-in'), (err) => {
    assertHostOnly(err);
    assert.equal(err.message, 'The sign-in could not reach login.example.invalid (timed out after 30s).');
    return true;
  });
});

test('a failure with no cause code names only the host', async () => {
  await assert.rejects(send(failingFetch(new TypeError('fetch failed')), URL1, {}, 'The sign-in'), (err) => {
    assertHostOnly(err);
    assert.equal(err.message, 'The sign-in could not reach login.example.invalid.');
    return true;
  });
});
