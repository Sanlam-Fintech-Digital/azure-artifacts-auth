import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact } from '../src/redact.js';

test('redacts a secret and its base64 form', () => {
  assert.equal(redact('token abc and YWJj', ['abc']), 'token *** and ***');
});

test('ignores empty secrets', () => {
  assert.equal(redact('nothing here', ['', undefined]), 'nothing here');
});

test('treats regex metacharacters literally', () => {
  assert.equal(redact('a.b and axb', ['a.b']), '*** and axb');
});

test('redacts every occurrence', () => {
  assert.equal(redact('abc abc', ['abc']), '*** ***');
});
