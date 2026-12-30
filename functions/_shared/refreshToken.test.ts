import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPublicRefreshTokenFields,
  generatePortalRefreshToken,
  hashRefreshToken,
  verifyStoredRefreshToken,
} from './refreshToken';

test('generatePortalRefreshToken creates unique urx_rt_ tokens with prefix and last4', () => {
  const a = generatePortalRefreshToken();
  const b = generatePortalRefreshToken();
  assert.ok(a.raw.startsWith('urx_rt_'));
  assert.equal(a.prefix, 'urx_rt_');
  assert.equal(a.last4, a.raw.slice(-4));
  assert.notEqual(a.raw, b.raw);
});

test('hashRefreshToken and verifyStoredRefreshToken match valid tokens and reject wrong ones', async () => {
  const generated = generatePortalRefreshToken();
  const hash = await hashRefreshToken(generated.raw);
  const record = {
    source: 'portal' as const,
    tokenHash: hash,
    encryptedShopifyRefreshToken: '',
    tokenPrefix: generated.prefix,
    tokenLast4: generated.last4,
    issuedAt: '2026-12-29T15:00:00.000Z',
    lastRefreshedAt: null,
    refreshCount: 0,
    schedule: 'daily_2300_manila' as const,
  };

  assert.equal(await verifyStoredRefreshToken(generated.raw, record), true);
  assert.equal(await verifyStoredRefreshToken('urx_rt_wrong', record), false);
  assert.equal(await verifyStoredRefreshToken(generated.raw, null), false);
});

test('buildPublicRefreshTokenFields masks secrets and omits tokenHash completely', () => {
  const empty = buildPublicRefreshTokenFields(null);
  assert.equal(empty.hasRefreshToken, false);
  assert.equal(empty.refreshTokenSource, 'none');

  const masked = buildPublicRefreshTokenFields({
    source: 'portal',
    tokenHash: 'secret-hash-should-never-leak',
    encryptedShopifyRefreshToken: 'encrypted-should-never-leak',
    tokenPrefix: 'urx_rt_',
    tokenLast4: '9f2a',
    issuedAt: '2026-12-29T15:00:00.000Z',
    lastRefreshedAt: '2026-12-30T15:00:00.000Z',
    refreshCount: 3,
    schedule: 'daily_2300_manila',
  });

  assert.equal(masked.hasRefreshToken, true);
  assert.equal(masked.refreshTokenLast4, '9f2a');
  assert.equal(masked.refreshCount, 3);
  assert.equal('tokenHash' in masked, false);
  assert.equal('encryptedShopifyRefreshToken' in masked, false);
});
