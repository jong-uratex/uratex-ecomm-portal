import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateLoginThrottle,
  extractClientMeta,
  isValidIpAddress,
  isValidSessionId,
  LOGIN_LOCKOUT_MS,
  LOGIN_WINDOW_MS,
  prependBounded,
} from './securityLog';

test('isValidIpAddress validates IPv4 and IPv6 addresses safely', () => {
  assert.equal(isValidIpAddress('152.32.89.235'), true);
  assert.equal(isValidIpAddress('5.38.57.117'), true);
  assert.equal(isValidIpAddress('2001:db8::1'), true);
  assert.equal(isValidIpAddress('999.1.1.1'), false);
  assert.equal(isValidIpAddress('not-an-ip'), false);
  assert.equal(isValidIpAddress(''), false);
});

test('extractClientMeta reads Cloudflare geo headers and truncates safely', () => {
  const req = new Request('https://uratex-ecomm.pages.dev/api/auth/login', {
    method: 'POST',
    headers: {
      'CF-Connecting-IP': '152.32.89.235',
      'CF-IPCountry': 'PH',
      'CF-IPCity': 'Mandaluyong',
      'User-Agent': 'Mozilla/5.0 Chrome/159',
      Referer: 'https://uratex-ecomm.pages.dev/',
    },
  });
  const meta = extractClientMeta(req);
  assert.equal(meta.ip, '152.32.89.235');
  assert.equal(meta.country, 'PH');
  assert.equal(meta.city, 'Mandaluyong');
  assert.equal(meta.method, 'POST');
  assert.equal(meta.path, '/api/auth/login');
});

test('prependBounded places newest entry first and enforces max length', () => {
  const result = prependBounded(['b', 'c'], 'a', 2);
  assert.deepEqual(result, ['a', 'b']);
});

test('evaluateLoginThrottle locks out active windows and resets expired windows', () => {
  const now = 1_700_000_000_000;
  assert.deepEqual(evaluateLoginThrottle(undefined, now), {
    locked: false,
    retryAfterSec: 0,
    attempts: 0,
  });

  const activeLock = evaluateLoginThrottle(
    { count: 5, firstAttemptAt: now - 60_000, lockedUntil: now + LOGIN_LOCKOUT_MS - 10_000 },
    now
  );
  assert.equal(activeLock.locked, true);
  assert.equal(activeLock.attempts, 5);
  assert.ok(activeLock.retryAfterSec > 0);

  const expiredWindow = evaluateLoginThrottle(
    { count: 3, firstAttemptAt: now - LOGIN_WINDOW_MS - 1_000, lockedUntil: 0 },
    now
  );
  assert.deepEqual(expiredWindow, { locked: false, retryAfterSec: 0, attempts: 0 });
});

test('isValidSessionId only accepts 16-char lowercase hex prefixes', () => {
  assert.equal(isValidSessionId('0123456789abcdef'), true);
  assert.equal(isValidSessionId('0123456789ABCDEF'), true);
  assert.equal(isValidSessionId('0123456789abcde'), false);
  assert.equal(isValidSessionId('0123456789abcdef0'), false);
  assert.equal(isValidSessionId('zzzz456789abcdef'), false);
});

