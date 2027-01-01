import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeAccess } from '../src/services/access.js';
import { byPrecedence, docTypeOf, issuerScope, languageOf, libraryStatuses } from '../src/services/bankRulesCore.js';
import { cityFingerprint } from '../src/services/cityFp.js';
import { hashPassword, verifyPassword } from '../src/services/password.js';
import { maskPhones, maskText } from '../src/services/phoneMask.js';

test('password hash and verify', async () => {
  const stored = await hashPassword('correct horse battery');
  assert.match(stored, /^scrypt\$16384\$[\w-]+\$[\w-]+$/);
  assert.equal(await verifyPassword('correct horse battery', stored), true);
  assert.equal(await verifyPassword('wrong horse battery', stored), false);
  assert.equal(await verifyPassword('anything', 'garbage'), false);
});

test('access table', () => {
  const officer = (status, portalStatus) =>
    computeAccess({ role: 'bank_officer', status, portalStatus });
  assert.equal(computeAccess({ role: 'admin', status: 'approved' }), 'full');
  assert.equal(officer('pending', 'approved'), 'pending');
  assert.equal(officer('pending', 'suspended'), 'pending');
  assert.equal(officer('rejected', 'approved'), 'rejected');
  assert.equal(officer('approved', 'approved'), 'full');
  assert.equal(officer('approved', 'suspended'), 'suspended');
  assert.equal(officer('approved', 'pending'), 'pending');
});

test('phone masking', () => {
  assert.equal(maskText('call 01712345678 now'), 'call *********78 now');
  assert.equal(maskText('+880 1712-345678'), '+*** ****-****78');
  assert.equal(maskText('০১৭১২৩৪৫৬৭৮'), '*********৭৮');
  assert.equal(maskText('number 4479460958123'), 'number ***********23');
  const safe = 'TX-7043816 BC-1029 85000 taka 2027-01-01T23:10:00+06:00';
  assert.equal(maskText(safe), safe);
  assert.deepEqual(maskPhones({ a: ['01812345678'], n: 5, z: null }), {
    a: ['*********78'],
    n: 5,
    z: null,
  });
});

test('city fingerprint', () => {
  const fp = cityFingerprint('http://city', 'k1');
  assert.match(fp, /^[0-9a-f]{16}$/);
  assert.equal(fp, cityFingerprint('http://city', 'k1'));
  assert.notEqual(fp, cityFingerprint('http://city', 'k2'));
});

test('bank rules: issuer scope and doc type', () => {
  assert.deepEqual(issuerScope('NEON'), { bankId: 'NEON', appliesToAll: false, inForce: true });
  assert.deepEqual(issuerScope('CITY'), { bankId: null, appliesToAll: true, inForce: true });
  assert.equal(issuerScope('Byte City Fraud Control Council').inForce, false);
  assert.equal(docTypeOf('BC-C08'), 'circular');
  assert.equal(docTypeOf('BC-M03'), 'manual');
  assert.equal(docTypeOf('CN-01'), 'notice');
  assert.equal(docTypeOf('BC-N17'), 'other');
});

test('bank rules: replaces chain', () => {
  const statuses = libraryStatuses([
    { id: 'A-M02', issuer: 'NEON', replaces: null },
    { id: 'A-M03', issuer: 'NEON', replaces: 'A-M02' },
    { id: 'A-M04', issuer: 'NEON', replaces: 'A-M03' },
    { id: 'FC-02', issuer: 'Council', replaces: 'A-M04' },
  ]);
  assert.deepEqual(Object.fromEntries(statuses), {
    'A-M02': 'replaced',
    'A-M03': 'replaced',
    'A-M04': 'current',
    'FC-02': 'off_topic',
  });
});

test('bank rules: precedence order', () => {
  const cards = [
    { documentId: 'm-old', effective: '2026-01-01', docType: 'manual' },
    { documentId: 'm', effective: '2026-06-01', docType: 'manual' },
    { documentId: 'c', effective: '2026-06-01', docType: 'circular' },
    { documentId: 'run', effective: '2025-01-01', docType: 'manual', runPk: 'x' },
  ];
  assert.deepEqual(cards.sort(byPrecedence).map((c) => c.documentId), ['run', 'c', 'm', 'm-old']);
});

test('bank rules: language', () => {
  assert.equal(languageOf('Freeze the account'), 'en');
  assert.equal(languageOf('অ্যাকাউন্ট ফ্রিজ করুন'), 'bn');
  assert.equal(languageOf('Freeze limit raised / ফ্রিজের সীমা বাড়ল'), 'mixed');
});
