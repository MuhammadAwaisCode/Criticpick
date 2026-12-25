import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateReferralCode,
  readReferralCode,
  buildMasterReferralLink
} from '../src/services/affiliate/master-referral.mjs';

const origin = 'https://shop.criticpick.pk';

test('accepts valid referral codes', () => {
  for (const code of ['ABC123', 'abc-123', 'abc_123', 'A'.repeat(128)]) {
    assert.equal(validateReferralCode(code), code);
  }
});

test('rejects invalid referral codes', () => {
  for (const code of [
    null, undefined, 123, '', ' ', 'abc def',
    '../abc', '<script>', 'abc&ref=x',
    'abc\n', 'A'.repeat(129)
  ]) {
    assert.equal(validateReferralCode(code), null);
  }
});

test('reads one valid referral parameter', () => {
  assert.equal(
    readReferralCode(new URLSearchParams('ref=ABC123')),
    'ABC123'
  );
});

test('rejects missing, invalid and duplicate parameters', () => {
  for (const query of [
    '', 'ref=', 'ref=%20',
    'ref=ABC&ref=XYZ', 'ref=ABC&ref=ABC'
  ]) {
    assert.equal(
      readReferralCode(new URLSearchParams(query)),
      null
    );
  }
});

test('generates a trusted master referral link', () => {
  assert.equal(
    buildMasterReferralLink('ABC123', origin),
    `${origin}/signup/affiliater?ref=ABC123`
  );
});

test('rejects untrusted or malformed site URLs', () => {
  for (const site of [
    undefined,
    '',
    'invalid',
    'http://shop.criticpick.pk',
    'https://example.com',
    'https://shop.criticpick.pk.example.com',
    'https://user@shop.criticpick.pk',
    `${origin}/other`,
    `${origin}?next=other`,
    `${origin}#other`
  ]) {
    assert.equal(
      buildMasterReferralLink('ABC123', site),
      null
    );
  }
});

test('does not generate links for invalid codes', () => {
  assert.equal(buildMasterReferralLink(null, origin), null);
  assert.equal(buildMasterReferralLink('../abc', origin), null);
});
