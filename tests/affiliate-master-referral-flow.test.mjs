import test from 'node:test';
import assert from 'node:assert/strict';

import {
  validateReferralCode,
  readReferralCode,
  buildMasterReferralLink
} from '../src/services/affiliate/master-referral.mjs';

const origin = 'https://shop.criticpick.pk';

test('generated master links preserve the exact sponsor code', () => {
  for (const code of [
    'ABC123',
    'abc-123',
    'abc_123',
    'A'.repeat(128)
  ]) {
    const url = new URL(buildMasterReferralLink(code, origin));

    assert.equal(url.origin, origin);
    assert.equal(url.pathname, '/signup/affiliater');
    assert.equal(readReferralCode(url.searchParams), code);
  }
});

test('encoded invalid characters cannot become sponsor hints', () => {
  for (const query of [
    'ref=abc%0A',
    'ref=abc%0D',
    'ref=abc%00',
    'ref=abc%26def',
    'ref=%3Cscript%3E',
    'ref=abc%2Fdef',
    'ref=abc+def'
  ]) {
    assert.equal(
      readReferralCode(new URLSearchParams(query)),
      null
    );
  }
});

test('duplicate encoded referral parameters are rejected', () => {
  for (const query of [
    'ref=ABC&ref=XYZ',
    'ref=ABC&%72ef=XYZ',
    'ref=ABC&ref=',
    'ref=ABC&ref=ABC'
  ]) {
    assert.equal(
      readReferralCode(new URLSearchParams(query)),
      null
    );
  }
});

test('untrusted metadata cannot populate a valid sponsor code', () => {
  for (const value of [
    undefined,
    null,
    true,
    123,
    {},
    ['ABC123'],
    '<script>',
    'ABC 123',
    'A'.repeat(129)
  ]) {
    assert.equal(validateReferralCode(value) ?? '', '');
  }
});

test('valid sponsor hints survive metadata serialization', () => {
  const code = 'Partner_ABC-123';
  const link = new URL(buildMasterReferralLink(code, origin));
  const hint = readReferralCode(link.searchParams);

  const metadata = JSON.parse(JSON.stringify({
    registration_intent: 'affiliate',
    affiliate_sponsor_hint: hint
  }));

  assert.equal(
    validateReferralCode(metadata.affiliate_sponsor_hint),
    code
  );

  assert.equal(metadata.role, undefined);
  assert.equal(metadata.status, undefined);
  assert.equal(metadata.parent_id, undefined);
});

test('master links reject external redirect destinations', () => {
  for (const site of [
    'https://shop.criticpick.pk.evil.example',
    'https://shop.criticpick.pk@evil.example',
    'https://evil.example@shop.criticpick.pk',
    'https://shop.criticpick.pk:8443',
    'http://shop.criticpick.pk',
    'javascript:alert(1)'
  ]) {
    assert.equal(buildMasterReferralLink('ABC123', site), null);
  }
});
