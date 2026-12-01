const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const {
  loadConfig,
  assertConfigSafeForRuntime,
  isAttendanceEnabled,
  isNotificationDispatchEnabled,
  isSandboxEmailEnabled,
  isDeliveryWorkerEnabled,
} = require('../dist/platform/config.js');
const { SandboxEmailTransport } = require('../dist/platform/sandbox-email.js');
const {
  DeliveryWorkerService,
} = require('../dist/platform/delivery-worker.service.js');

const baseEnv = {
  DATABASE_URL: 'postgresql://studio_api:local@127.0.0.1:5434/strength_studio?connection_limit=4',
  AUTH_SIGNING_KEY: 'a1'.repeat(32),
  DASHBOARD_ORIGIN: 'http://127.0.0.1:3001',
};

const deliveryKeyHex = 'b2'.repeat(32);

function captureStdout(fn) {
  const chunks = [];
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = (chunk, ...rest) => {
    chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  };
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      process.stdout.write = original;
    })
    .then((result) => ({ result, output: chunks.join('') }));
}

test('default configuration keeps all staging workflows and workers closed', () => {
  const cfg = loadConfig({ ...baseEnv });
  assert.equal(cfg.appEnv, 'development');
  assert.equal(isAttendanceEnabled(cfg), false);
  assert.equal(isNotificationDispatchEnabled(cfg), false);
  assert.equal(isSandboxEmailEnabled(cfg), false);
  assert.equal(isDeliveryWorkerEnabled(cfg), false);
});

test('staging environment still requires explicit per-workflow opt-in', () => {
  const cfg = loadConfig({ ...baseEnv, APP_ENV: 'staging' });
  assert.equal(cfg.appEnv, 'staging');
  assert.equal(isAttendanceEnabled(cfg), false);
  assert.equal(isNotificationDispatchEnabled(cfg), false);
  assert.equal(isSandboxEmailEnabled(cfg), false);
  assert.equal(isDeliveryWorkerEnabled(cfg), false);
});

test('staging environment enables workflows and bounded worker only when explicitly configured', () => {
  const cfg = loadConfig({
    ...baseEnv,
    APP_ENV: 'staging',
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
    EMAIL_TRANSPORT: 'sandbox',
    STAGING_ATTENDANCE_ENABLED: 'true',
    STAGING_NOTIFICATIONS_ENABLED: 'true',
    STAGING_EMAIL_SANDBOX_MODE: 'memory',
    STAGING_WORKERS_ENABLED: 'true',
    STAGING_WORKER_INTERVAL_MS: '250',
    STAGING_WORKER_BATCH_SIZE: '15',
    STAGING_WORKER_CONCURRENCY: '3',
  });
  assert.equal(cfg.appEnv, 'staging');
  assert.equal(isAttendanceEnabled(cfg), true);
  assert.equal(isNotificationDispatchEnabled(cfg), true);
  assert.equal(isSandboxEmailEnabled(cfg), true);
  assert.equal(isDeliveryWorkerEnabled(cfg), true);
  assert.equal(cfg.staging.worker.intervalMs, 250);
  assert.equal(cfg.staging.worker.batchSize, 15);
  assert.equal(cfg.staging.worker.concurrency, 3);
});

test('production rejects every staging workflow, sandbox email, and test flag', () => {
  const prodHttps = {
    ...baseEnv,
    NODE_ENV: 'production',
    APP_ENV: 'production',
    DASHBOARD_ORIGIN: 'https://studio.example',
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
  };
  assert.equal(loadConfig(prodHttps).appEnv, 'production');

  assert.throws(
    () => loadConfig({ ...baseEnv, NODE_ENV: 'production', APP_ENV: 'staging' }),
    /NODE_ENV=production/,
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, APP_ENV: 'production', DASHBOARD_ORIGIN: 'http://localhost:3001' }),
    /DASHBOARD_ORIGIN/,
  );
  for (const overrides of [
    { STAGING_ATTENDANCE_ENABLED: 'true' },
    { STAGING_NOTIFICATIONS_ENABLED: 'true' },
    { STAGING_EMAIL_SANDBOX_MODE: 'memory' },
    { STAGING_EMAIL_SANDBOX_MODE: 'file', STAGING_EMAIL_SANDBOX_DIR: '/tmp/studio-prod-test' },
    { STAGING_EMAIL_SANDBOX_DIR: '/tmp/studio-prod-test' },
    { EMAIL_TRANSPORT: 'sandbox', STAGING_EMAIL_SANDBOX_MODE: 'memory' },
    { STAGING_WORKERS_ENABLED: 'true' },
  ]) {
    assert.throws(
      () => loadConfig({ ...prodHttps, ...overrides }),
      /APP_ENV=staging/,
      `Expected production to reject ${JSON.stringify(overrides)}`,
    );
  }

  const prodConfig = loadConfig(prodHttps);
  assert.throws(
    () => assertConfigSafeForRuntime({ ...prodConfig, attendanceCaptureForTesting: true }),
    /APP_ENV=production/,
  );
  assert.throws(
    () => assertConfigSafeForRuntime({ ...prodConfig, notificationsForTesting: true }),
    /APP_ENV=production/,
  );
  assert.throws(
    () =>
      assertConfigSafeForRuntime({
        ...prodConfig,
        staging: { ...prodConfig.staging, attendanceEnabled: true },
      }),
    /APP_ENV=production/,
  );
  assert.equal(
    isAttendanceEnabled({ ...prodConfig, attendanceCaptureForTesting: true }),
    false,
  );
  assert.equal(
    isNotificationDispatchEnabled({ ...prodConfig, notificationsForTesting: true }),
    false,
  );
});

test('development and test environments reject staging flags and invalid config values', () => {
  for (const appEnv of ['development', 'test']) {
    assert.throws(
      () => loadConfig({ ...baseEnv, APP_ENV: appEnv, STAGING_ATTENDANCE_ENABLED: 'true' }),
      /APP_ENV=staging/,
    );
    assert.throws(
      () => loadConfig({ ...baseEnv, APP_ENV: appEnv, STAGING_NOTIFICATIONS_ENABLED: 'true' }),
      /APP_ENV=staging/,
    );
    assert.throws(
      () => loadConfig({ ...baseEnv, APP_ENV: appEnv, STAGING_EMAIL_SANDBOX_MODE: 'memory' }),
      /APP_ENV=staging/,
    );
    assert.throws(
      () => loadConfig({ ...baseEnv, APP_ENV: appEnv, STAGING_WORKERS_ENABLED: 'true' }),
      /APP_ENV=staging/,
    );
  }

  assert.throws(() => loadConfig({ ...baseEnv, APP_ENV: 'canary' }), /APP_ENV/);
  assert.throws(
    () => loadConfig({ ...baseEnv, APP_ENV: 'staging', STAGING_ATTENDANCE_ENABLED: 'yes' }),
    /true or false/,
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, APP_ENV: 'staging', EMAIL_TRANSPORT: 'smtp' }),
    /EMAIL_TRANSPORT/,
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, APP_ENV: 'staging', EMAIL_TRANSPORT: 'sandbox' }),
    /STAGING_EMAIL_SANDBOX_MODE/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        EMAIL_TRANSPORT: 'disabled',
        STAGING_EMAIL_SANDBOX_MODE: 'memory',
      }),
    /conflicts/,
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, APP_ENV: 'staging', STAGING_EMAIL_SANDBOX_MODE: 'file' }),
    /STAGING_EMAIL_SANDBOX_DIR/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_EMAIL_SANDBOX_MODE: 'file',
        STAGING_EMAIL_SANDBOX_DIR: 'relative/path',
      }),
    /absolute/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_EMAIL_SANDBOX_MODE: 'file',
        STAGING_EMAIL_SANDBOX_DIR: '/',
      }),
    /non-root/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_EMAIL_SANDBOX_MODE: 'memory',
        STAGING_EMAIL_SANDBOX_DIR: '/tmp/unused',
      }),
    /requires STAGING_EMAIL_SANDBOX_MODE=file/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_EMAIL_SANDBOX_ALLOWLIST: '*.example',
      }),
    /invalid domain entry/,
  );
  assert.throws(
    () => loadConfig({ ...baseEnv, APP_ENV: 'staging', STAGING_WORKERS_ENABLED: 'true' }),
    /STAGING_WORKERS_ENABLED requires/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_NOTIFICATIONS_ENABLED: 'true',
        STAGING_WORKERS_ENABLED: 'true',
        STAGING_WORKER_INTERVAL_MS: '50',
      }),
    /STAGING_WORKER_INTERVAL_MS/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_NOTIFICATIONS_ENABLED: 'true',
        STAGING_WORKERS_ENABLED: 'true',
        STAGING_WORKER_BATCH_SIZE: '51',
      }),
    /STAGING_WORKER_BATCH_SIZE/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...baseEnv,
        APP_ENV: 'staging',
        STAGING_NOTIFICATIONS_ENABLED: 'true',
        STAGING_WORKERS_ENABLED: 'true',
        STAGING_WORKER_CONCURRENCY: '5',
      }),
    /STAGING_WORKER_CONCURRENCY/,
  );
});

test('sandbox email transport captures safely in memory and file modes without logging secrets or delivering to real domains', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-sandbox-mail-'));
  try {
    const cfg = loadConfig({
      ...baseEnv,
      APP_ENV: 'staging',
      STAGING_EMAIL_SANDBOX_MODE: 'file',
      STAGING_EMAIL_SANDBOX_DIR: dir,
      STAGING_EMAIL_SANDBOX_MAX_MESSAGES: '2',
    });
    const transport = new SandboxEmailTransport(cfg);

    const secretToken = 'very-secret-verification-token-998877';
    const verifyUrl = `http://127.0.0.1:3001/verify-email#token=${secretToken}`;

    const { output } = await captureStdout(async () => {
      await transport.transport('ONBOARDING_VERIFICATION').send({
        to: 'member@client.example',
        url: verifyUrl,
        subject: 'Verify email',
        text: 'Single-use link',
      });
      await transport.transport('ACCOUNT_RECOVERY').send({
        to: 'admin@staging.local',
        url: 'http://127.0.0.1:3001/reset-password#token=recovery-secret-112233',
        subject: 'Recover account',
        text: 'Reset link',
      });
      await transport.notificationTransport().send({
        deduplicationKey: 'job-123',
        to: 'coach@demo.invalid',
        subject: 'Schedule update',
        text: 'Check schedule',
      });
    });

    // Bounded in-memory ring holds only the latest 2 messages while file holds all 3
    assert.equal(transport.messages().length, 2);
    assert.equal(transport.messages()[0].kind, 'ACCOUNT_RECOVERY');
    assert.equal(transport.messages()[1].kind, 'NOTIFICATION');

    const persisted = transport.readPersistedMessages();
    assert.equal(persisted.length, 3);
    assert.equal(persisted[0].url, verifyUrl);
    assert.equal(persisted[2].deduplicationKey, 'job-123');
    const mode = statSync(transport.captureFilePath()).mode & 0o777;
    assert.equal(mode, 0o600);

    // Logs must never include verification/recovery tokens, URLs, full emails, or body text
    assert.match(output, /sandbox_email_captured/);
    for (const forbidden of [
      secretToken,
      'recovery-secret-112233',
      'verify-email',
      'reset-password',
      'member@client.example',
      'Single-use link',
    ]) {
      assert.equal(output.includes(forbidden), false, `Stdout leaked: ${forbidden}`);
    }

    // Real/external recipient domains are strictly refused
    await assert.rejects(
      () =>
        transport.transport('ONBOARDING_VERIFICATION').send({
          to: 'real.person@gmail.com',
          url: verifyUrl,
          subject: 'Blocked',
          text: 'Blocked',
        }),
      /SANDBOX_RECIPIENT_NOT_ALLOWLISTED/,
    );
    await assert.rejects(
      () =>
        transport.transport('ONBOARDING_VERIFICATION').send({
          to: 'spoof@example.attacker.org',
          url: verifyUrl,
          subject: 'Blocked',
          text: 'Blocked',
        }),
      /SANDBOX_RECIPIENT_NOT_ALLOWLISTED/,
    );

    // Disabled / production transport refuses capture
    const disabledTransport = new SandboxEmailTransport(loadConfig({ ...baseEnv }));
    await assert.rejects(
      () =>
        disabledTransport.transport('ONBOARDING_VERIFICATION').send({
          to: 'member@client.example',
          url: verifyUrl,
          subject: 'Blocked',
          text: 'Blocked',
        }),
      /SANDBOX_EMAIL_DISABLED/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('DeliveryWorkerService enforces bounds, non-overlapping ticks, redacted error handling, and graceful shutdown', async () => {
  const cfg = loadConfig({
    ...baseEnv,
    APP_ENV: 'staging',
    ONBOARDING_DELIVERY_KEY: deliveryKeyHex,
    STAGING_NOTIFICATIONS_ENABLED: 'true',
    STAGING_EMAIL_SANDBOX_MODE: 'memory',
    STAGING_WORKERS_ENABLED: 'true',
    STAGING_WORKER_INTERVAL_MS: '100',
    STAGING_WORKER_BATCH_SIZE: '12',
    STAGING_WORKER_CONCURRENCY: '3',
  });

  const calls = [];
  let releaseTick;
  const inTick = new Promise((resolve) => {
    releaseTick = resolve;
  });

  const notifications = {
    async dispatch(limit, transport, concurrency) {
      calls.push({ subsystem: 'notifications', limit, hasTransport: !!transport, concurrency });
      await inTick;
      return { processed: 4 };
    },
  };
  const onboarding = {
    async dispatch(_transport, limit) {
      calls.push({ subsystem: 'onboarding', limit });
      throw new Error('smtp auth secret-provider-password-999');
    },
  };
  const recovery = {
    async dispatch(_transport, limit) {
      calls.push({ subsystem: 'recovery', limit });
      return 2;
    },
  };
  const sandbox = new SandboxEmailTransport(cfg);
  const worker = new DeliveryWorkerService(cfg, notifications, onboarding, recovery, sandbox);

  const { result, output } = await captureStdout(async () => {
    const first = worker.runOnce();
    const overlapping = worker.runOnce();
    releaseTick();
    const [firstResult, overlappingResult] = await Promise.all([
      first,
      overlapping,
    ]);
    assert.deepEqual(overlappingResult, firstResult);
    return firstResult;
  });

  assert.equal(worker.snapshot().ticks, 1);
  assert.equal(result.notificationsProcessed, 4);
  assert.equal(result.onboardingProcessed, 0);
  assert.equal(result.recoveryProcessed, 2);
  assert.equal(result.errors, 1);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[0], {
    subsystem: 'notifications',
    limit: 12,
    hasTransport: true,
    concurrency: 3,
  });
  assert.equal(calls[1].limit, 12);
  assert.equal(calls[2].limit, 12);
  assert.match(output, /delivery_worker_error/);
  assert.match(output, /DISPATCH_FAILED/);
  assert.equal(output.includes('secret-provider-password-999'), false);

  // Graceful start and stop
  worker.start();
  assert.equal(worker.snapshot().running, true);
  await worker.stop();
  assert.equal(worker.snapshot().running, false);
  assert.equal(worker.snapshot().stopping, true);
});
