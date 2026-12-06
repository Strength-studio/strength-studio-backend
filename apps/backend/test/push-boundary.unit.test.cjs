const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DisabledPushBoundary } = require('../dist/notifications/push-boundary.js');
const { loadConfig } = require('../dist/platform/config.js');

test('unselected push cannot accept registrations or manufacture provider delivery evidence', async () => {
  const boundary = new DisabledPushBoundary();
  assert.deepEqual(boundary.capabilities(), {
    provider: 'UNSELECTED', registration: 'DISABLED', delivery: 'PAUSED',
    nativeSdkConfigured: false, requiredForPublicRelease: true, smsRequiredForPublicRelease: false,
  });
  assert.throws(() => boundary.register(), e => e.getStatus() === 409 && e.getResponse().code === 'PUSH_PROVIDER_UNSELECTED');
  const message = { deduplicationKey: 'same-job', recipientId: 'private-user', category: 'DISPUTE', resourceId: 'private-record' };
  for (let i = 0; i < 2; i++) {
    const result = await boundary.send(message);
    assert.deepEqual(result, { outcome: 'PAUSED', providerMessageId: null });
    assert(!JSON.stringify(result).includes('private'));
  }
  const a = boundary.capabilities(); a.provider = 'invented';
  assert.equal(boundary.capabilities().provider, 'UNSELECTED');
});

test('an environment switch cannot silently select or enable an unimplemented push provider', () => {
  const env = { DATABASE_URL: 'postgresql://localhost/strength_studio', AUTH_SIGNING_KEY: 'a1'.repeat(32) };
  assert.doesNotThrow(() => loadConfig({ ...env, PUSH_TRANSPORT: 'disabled' }));
  for (const value of ['fcm', 'apns', 'enabled']) {
    assert.throws(() => loadConfig({ ...env, PUSH_TRANSPORT: value }), /PUSH_TRANSPORT must remain disabled/);
  }
});
