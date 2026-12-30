import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getLastManila11pmUtc,
  getNextManila11pmUtc,
  shouldAutoRenewShopifyToken,
} from './tokenSchedule';

test('getLastManila11pmUtc and getNextManila11pmUtc compute exact 15:00 UTC boundaries', () => {
  // 2026-12-29 10:00 UTC = 2026-12-29 6:00 PM Manila
  const before = new Date('2026-12-29T10:00:00.000Z');
  assert.equal(getLastManila11pmUtc(before).toISOString(), '2026-12-28T15:00:00.000Z');
  assert.equal(getNextManila11pmUtc(before).toISOString(), '2026-12-29T15:00:00.000Z');

  // 2026-12-29 16:00 UTC = 2026-12-30 12:00 AM Manila (just after 11 PM)
  const after = new Date('2026-12-29T16:00:00.000Z');
  assert.equal(getLastManila11pmUtc(after).toISOString(), '2026-12-29T15:00:00.000Z');
  assert.equal(getNextManila11pmUtc(after).toISOString(), '2026-12-30T15:00:00.000Z');
});

test('shouldAutoRenewShopifyToken detects missing token, expiring token, and missed 11 PM Manila window', () => {
  const baseCreds = {
    storeUrl: 'uratex-philippines.myshopify.com',
    clientId: 'cid-123',
    clientSecret: 'csec-456',
  };

  const now = new Date('2026-12-29T16:00:00.000Z'); // 12:00 AM Manila on Dec 30

  // Missing token
  assert.equal(shouldAutoRenewShopifyToken({ ...baseCreds, accessToken: '' }, now).renew, true);

  // Generated at 4:17 PM Manila (08:17 UTC) — before the 11:00 PM Manila (15:00 UTC) window
  const beforeWindow = shouldAutoRenewShopifyToken(
    {
      ...baseCreds,
      accessToken: 'shpat_old',
      tokenGeneratedAt: '2026-12-29T08:17:00.000Z',
      tokenExpiresAt: '2026-12-30T08:17:00.000Z',
    },
    now
  );
  assert.equal(beforeWindow.renew, true);
  assert.equal(beforeWindow.reason, 'past_daily_11pm_manila_window');

  // Generated at 11:00 PM Manila (15:00:10 UTC) — fresh!
  const fresh = shouldAutoRenewShopifyToken(
    {
      ...baseCreds,
      accessToken: 'shpat_fresh',
      tokenGeneratedAt: '2026-12-29T15:00:10.000Z',
      tokenExpiresAt: '2026-12-30T15:00:10.000Z',
    },
    now
  );
  assert.equal(fresh.renew, false);
  assert.equal(fresh.reason, 'fresh');

  // Expiring in 10 minutes
  const expiring = shouldAutoRenewShopifyToken(
    {
      ...baseCreds,
      accessToken: 'shpat_expiring',
      tokenGeneratedAt: '2026-12-29T15:00:10.000Z',
      tokenExpiresAt: '2026-12-29T16:10:00.000Z',
    },
    now
  );
  assert.equal(expiring.renew, true);
  assert.equal(expiring.reason, 'expiring_soon');

  // No client credentials saved -> never attempt renewal
  assert.equal(
    shouldAutoRenewShopifyToken({ storeUrl: baseCreds.storeUrl, accessToken: 'shpat_env' }, now).renew,
    false
  );
});
