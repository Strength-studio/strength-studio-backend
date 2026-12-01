import { isAbsolute, normalize } from 'node:path';
import { parseTrustedProxies, TrustedProxyRule } from './proxy';

export const CONFIG = Symbol('config');

export type AppEnv = 'development' | 'test' | 'staging' | 'production';
export type EmailSandboxMode = 'disabled' | 'memory' | 'file';

export interface StagingEmailSandboxConfig {
  mode: EmailSandboxMode;
  dir?: string;
  allowlist: string[];
  maxMessages: number;
  logEvents: boolean;
}

export interface StagingWorkerConfig {
  enabled: boolean;
  intervalMs: number;
  batchSize: number;
  concurrency: number;
}

export interface StagingConfig {
  attendanceEnabled: boolean;
  notificationsEnabled: boolean;
  emailSandbox: StagingEmailSandboxConfig;
  worker: StagingWorkerConfig;
}

export interface Config {
  appEnv?: AppEnv;
  // Set directly by isolated test harnesses; no environment production enable switch.
  notificationsForTesting?: true;
  onboardingKey?: Buffer;
  databaseUrl: string;
  signingKey: Buffer;
  dashboardOrigin?: string;
  host: string;
  port: number;
  socketRecheckMs: number;
  // Disposable integration instances can exercise capture before the production deadline is approved.
  attendanceCaptureForTesting?: true;
  trustedProxies?: TrustedProxyRule[];
  staging?: StagingConfig;
}

const VALID_APP_ENVS: readonly AppEnv[] = [
  'development',
  'test',
  'staging',
  'production',
];
const VALID_SANDBOX_MODES: readonly EmailSandboxMode[] = [
  'disabled',
  'memory',
  'file',
];
export const DEFAULT_SANDBOX_ALLOWLIST = [
  '.example',
  '.invalid',
  '.test',
  'staging.local',
] as const;

const DOMAIN_ENTRY = /^\.?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

function parseBooleanFlag(name: string, value: string | undefined): boolean {
  if (value === undefined || value === '') return false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`${name} must be true or false`);
}

function parseBoundedInt(
  name: string,
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value === '') return fallback;
  if (!/^\d+$/.test(value)) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return parsed;
}

function parseAllowlist(value: string | undefined): string[] {
  if (value === undefined || value.trim() === '') {
    return [...DEFAULT_SANDBOX_ALLOWLIST];
  }
  const entries = value
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  if (entries.length === 0) {
    throw new Error(
      'STAGING_EMAIL_SANDBOX_ALLOWLIST must contain at least one domain entry',
    );
  }
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!DOMAIN_ENTRY.test(entry) || entry.includes('..')) {
      throw new Error(
        `STAGING_EMAIL_SANDBOX_ALLOWLIST contains an invalid domain entry: ${entry}`,
      );
    }
    seen.add(entry);
  }
  return [...seen];
}

function resolveAppEnv(env: NodeJS.ProcessEnv): AppEnv {
  const raw = env.APP_ENV?.trim();
  if (raw) {
    if (!VALID_APP_ENVS.includes(raw as AppEnv)) {
      throw new Error(
        'APP_ENV must be one of development, test, staging, production',
      );
    }
    if (env.NODE_ENV === 'production' && raw !== 'production') {
      throw new Error(
        'NODE_ENV=production cannot be combined with non-production APP_ENV',
      );
    }
    return raw as AppEnv;
  }
  if (env.NODE_ENV === 'production') return 'production';
  if (env.NODE_ENV === 'test') return 'test';
  return 'development';
}

export function isAttendanceEnabled(config: Config): boolean {
  if (config.appEnv === 'production') return false;
  return (
    config.attendanceCaptureForTesting === true ||
    (config.appEnv === 'staging' &&
      config.staging?.attendanceEnabled === true)
  );
}

export function isNotificationDispatchEnabled(config: Config): boolean {
  if (config.appEnv === 'production') return false;
  return (
    config.notificationsForTesting === true ||
    (config.appEnv === 'staging' &&
      config.staging?.notificationsEnabled === true)
  );
}

export function isSandboxEmailEnabled(config: Config): boolean {
  if (config.appEnv !== 'staging') return false;
  const mode = config.staging?.emailSandbox.mode;
  return mode === 'memory' || mode === 'file';
}

export function isDeliveryWorkerEnabled(config: Config): boolean {
  if (config.appEnv !== 'staging') return false;
  return config.staging?.worker.enabled === true;
}

export function assertConfigSafeForRuntime(config: Config): void {
  const staging = config.staging;
  const hasStagingFlags =
    staging?.attendanceEnabled === true ||
    staging?.notificationsEnabled === true ||
    staging?.worker.enabled === true ||
    (staging?.emailSandbox.mode !== undefined &&
      staging.emailSandbox.mode !== 'disabled');

  if (config.appEnv === 'production') {
    if (
      config.attendanceCaptureForTesting ||
      config.notificationsForTesting ||
      hasStagingFlags
    ) {
      throw new Error(
        'Staging or test workflow switches cannot be enabled when APP_ENV=production',
      );
    }
    return;
  }

  if (config.appEnv !== 'staging' && hasStagingFlags) {
    throw new Error(
      'Staging workflow switches require APP_ENV=staging',
    );
  }
}

export function loadConfig(env = process.env): Config {
  const appEnv = resolveAppEnv(env);
  const isProd = appEnv === 'production' || env.NODE_ENV === 'production';

  let database: URL;
  try {
    database = new URL(env.DATABASE_URL ?? '');
  } catch {
    throw new Error('DATABASE_URL must be a PostgreSQL URL');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) {
    throw new Error('DATABASE_URL must be a PostgreSQL URL');
  }
  const connections = Number(database.searchParams.get('connection_limit') ?? 4);
  if (!Number.isInteger(connections) || connections < 1 || connections > 4) {
    throw new Error('Set connection_limit between 1 and 4');
  }
  database.searchParams.set('connection_limit', String(connections));

  const key = env.AUTH_SIGNING_KEY ?? '';
  if (!/^[\da-f]{64}$/i.test(key)) {
    throw new Error('AUTH_SIGNING_KEY must be 32 random bytes encoded as hex');
  }

  const dashboardOrigin = env.DASHBOARD_ORIGIN?.trim() || undefined;
  if (dashboardOrigin) {
    const url = new URL(dashboardOrigin);
    if (
      url.origin !== dashboardOrigin ||
      !['https:', 'http:'].includes(url.protocol) ||
      (url.protocol === 'http:' &&
        (isProd || !['localhost', '127.0.0.1'].includes(url.hostname)))
    ) {
      throw new Error(
        'DASHBOARD_ORIGIN must be an exact HTTPS origin or a local development origin',
      );
    }
  } else if (appEnv === 'staging' || appEnv === 'production') {
    throw new Error(
      'DASHBOARD_ORIGIN is required when APP_ENV is staging or production',
    );
  }

  const onboardingKey = env.ONBOARDING_DELIVERY_KEY?.trim() || undefined;
  if (onboardingKey && !/^[\da-f]{64}$/i.test(onboardingKey)) {
    throw new Error(
      'ONBOARDING_DELIVERY_KEY must be 32 random bytes in hex',
    );
  }
  if (!onboardingKey && (appEnv === 'staging' || appEnv === 'production')) {
    throw new Error(
      'ONBOARDING_DELIVERY_KEY is required when APP_ENV is staging or production',
    );
  }
  if (onboardingKey && onboardingKey.toLowerCase() === key.toLowerCase()) {
    throw new Error(
      'ONBOARDING_DELIVERY_KEY must be distinct from AUTH_SIGNING_KEY',
    );
  }

  const host = (env.API_HOST ?? '127.0.0.1').trim();
  if (!host || /[\s/\\]/.test(host) || host.length > 255) {
    throw new Error('Invalid API_HOST');
  }

  const port = Number(env.API_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid API_PORT');
  }

  const trustedProxies = parseTrustedProxies(env.TRUSTED_PROXIES);

  const emailTransport = env.EMAIL_TRANSPORT?.trim();
  if (emailTransport && !['disabled', 'sandbox'].includes(emailTransport)) {
    throw new Error(
      'Unsupported EMAIL_TRANSPORT; only disabled or sandbox is permitted',
    );
  }
  if (emailTransport === 'sandbox' && appEnv !== 'staging') {
    throw new Error(
      'EMAIL_TRANSPORT=sandbox is only allowed when APP_ENV=staging',
    );
  }

  const attendanceEnabled = parseBooleanFlag(
    'STAGING_ATTENDANCE_ENABLED',
    env.STAGING_ATTENDANCE_ENABLED,
  );
  const notificationsEnabled = parseBooleanFlag(
    'STAGING_NOTIFICATIONS_ENABLED',
    env.STAGING_NOTIFICATIONS_ENABLED,
  );
  const workerEnabled = parseBooleanFlag(
    'STAGING_WORKERS_ENABLED',
    env.STAGING_WORKERS_ENABLED,
  );

  const sandboxModeRaw =
    env.STAGING_EMAIL_SANDBOX_MODE?.trim() || 'disabled';
  if (!VALID_SANDBOX_MODES.includes(sandboxModeRaw as EmailSandboxMode)) {
    throw new Error(
      'STAGING_EMAIL_SANDBOX_MODE must be disabled, memory, or file',
    );
  }
  const sandboxMode = sandboxModeRaw as EmailSandboxMode;
  const sandboxDirRaw = env.STAGING_EMAIL_SANDBOX_DIR?.trim();

  if (appEnv !== 'staging') {
    if (attendanceEnabled) {
      throw new Error(
        'STAGING_ATTENDANCE_ENABLED is only allowed when APP_ENV=staging',
      );
    }
    if (notificationsEnabled) {
      throw new Error(
        'STAGING_NOTIFICATIONS_ENABLED is only allowed when APP_ENV=staging',
      );
    }
    if (sandboxMode !== 'disabled') {
      throw new Error(
        'STAGING_EMAIL_SANDBOX_MODE is only allowed when APP_ENV=staging',
      );
    }
    if (sandboxDirRaw) {
      throw new Error(
        'STAGING_EMAIL_SANDBOX_DIR is only allowed when APP_ENV=staging',
      );
    }
    if (workerEnabled) {
      throw new Error(
        'STAGING_WORKERS_ENABLED is only allowed when APP_ENV=staging',
      );
    }
  }

  if (emailTransport === 'sandbox' && sandboxMode === 'disabled') {
    throw new Error(
      'EMAIL_TRANSPORT=sandbox requires STAGING_EMAIL_SANDBOX_MODE to be memory or file',
    );
  }
  if (emailTransport === 'disabled' && sandboxMode !== 'disabled') {
    throw new Error(
      'EMAIL_TRANSPORT=disabled conflicts with active STAGING_EMAIL_SANDBOX_MODE',
    );
  }

  let sandboxDir: string | undefined;
  if (sandboxMode === 'file') {
    if (!sandboxDirRaw || !isAbsolute(sandboxDirRaw) || normalize(sandboxDirRaw) === '/') {
      throw new Error(
        'STAGING_EMAIL_SANDBOX_DIR must be a non-root absolute directory path when STAGING_EMAIL_SANDBOX_MODE=file',
      );
    }
    sandboxDir = normalize(sandboxDirRaw);
  } else if (sandboxDirRaw) {
    throw new Error(
      'STAGING_EMAIL_SANDBOX_DIR requires STAGING_EMAIL_SANDBOX_MODE=file',
    );
  }

  const allowlist = parseAllowlist(env.STAGING_EMAIL_SANDBOX_ALLOWLIST);
  const maxMessages = parseBoundedInt(
    'STAGING_EMAIL_SANDBOX_MAX_MESSAGES',
    env.STAGING_EMAIL_SANDBOX_MAX_MESSAGES,
    500,
    1,
    5000,
  );
  const logEvents =
    env.STAGING_EMAIL_SANDBOX_LOG_EVENTS === undefined ||
    env.STAGING_EMAIL_SANDBOX_LOG_EVENTS === ''
      ? true
      : parseBooleanFlag(
          'STAGING_EMAIL_SANDBOX_LOG_EVENTS',
          env.STAGING_EMAIL_SANDBOX_LOG_EVENTS,
        );

  const intervalMs = parseBoundedInt(
    'STAGING_WORKER_INTERVAL_MS',
    env.STAGING_WORKER_INTERVAL_MS,
    5000,
    100,
    300_000,
  );
  const batchSize = parseBoundedInt(
    'STAGING_WORKER_BATCH_SIZE',
    env.STAGING_WORKER_BATCH_SIZE,
    25,
    1,
    50,
  );
  const concurrency = parseBoundedInt(
    'STAGING_WORKER_CONCURRENCY',
    env.STAGING_WORKER_CONCURRENCY,
    2,
    1,
    4,
  );

  if (workerEnabled) {
    const canDispatchOnboardingOrRecovery =
      sandboxMode !== 'disabled' && Boolean(onboardingKey);
    if (!notificationsEnabled && !canDispatchOnboardingOrRecovery) {
      throw new Error(
        'STAGING_WORKERS_ENABLED requires STAGING_NOTIFICATIONS_ENABLED=true or an active email sandbox with ONBOARDING_DELIVERY_KEY',
      );
    }
  }

  const config: Config = {
    appEnv,
    onboardingKey: onboardingKey ? Buffer.from(onboardingKey, 'hex') : undefined,
    databaseUrl: database.href,
    signingKey: Buffer.from(key, 'hex'),
    dashboardOrigin,
    host,
    port,
    socketRecheckMs: 15_000,
    trustedProxies,
    staging: {
      attendanceEnabled,
      notificationsEnabled,
      emailSandbox: {
        mode: sandboxMode,
        dir: sandboxDir,
        allowlist,
        maxMessages,
        logEvents,
      },
      worker: {
        enabled: workerEnabled,
        intervalMs,
        batchSize,
        concurrency,
      },
    },
  };

  assertConfigSafeForRuntime(config);
  return config;
}
