import { AttendancePolicyService } from '../attendance-policy/policy.service';
import { Optional, Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { RecoveryDeliveryService } from '../accounts/recovery-delivery.service';
import { Notifications } from '../notifications/notification.service';
import { OnboardingDeliveryService } from '../onboarding/delivery.service';
import {
  CONFIG,
  Config,
  isDeliveryWorkerEnabled,
  isNotificationDispatchEnabled,
  isSandboxEmailEnabled,
  isSmtpEmailEnabled,
} from './config';
import { SandboxEmailTransport } from './sandbox-email';
import { SmtpEmailTransport } from './smtp-email';

export interface WorkerTickResult {
  notificationsProcessed: number;
  onboardingProcessed: number;
  recoveryProcessed: number;
  errors: number;
  durationMs: number;
}

export interface WorkerMetricsSnapshot {
  running: boolean;
  stopping: boolean;
  ticks: number;
  notificationsProcessed: number;
  onboardingProcessed: number;
  recoveryProcessed: number;
  errors: number;
  lastTickAt: string | null;
}

function safeErrorCode(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'getResponse' in error &&
    typeof (error as { getResponse: unknown }).getResponse === 'function'
  ) {
    const response = (
      error as { getResponse: () => unknown }
    ).getResponse();
    if (
      response &&
      typeof response === 'object' &&
      'code' in response &&
      typeof (response as { code: unknown }).code === 'string'
    ) {
      return (response as { code: string }).code;
    }
  }
  return 'DISPATCH_FAILED';
}

/**
 * Bounded, PostgreSQL-outbox-backed background delivery worker for staging.
 * Uses chained timers (never overlapping ticks), bounded batch sizes, bounded concurrency,
 * redacted structured telemetry, and graceful drain on shutdown.
 */
@Injectable()
export class DeliveryWorkerService implements OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopping = false;
  private inFlight: Promise<WorkerTickResult> | null = null;
  private ticks = 0;
  private notificationsProcessed = 0;
  private onboardingProcessed = 0;
  private recoveryProcessed = 0;
  private errors = 0;
  private lastTickAt: string | null = null;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly notifications: Notifications,
    private readonly onboardingDelivery: OnboardingDeliveryService,
    private readonly recoveryDelivery: RecoveryDeliveryService,
    private readonly sandboxEmail: SandboxEmailTransport,
    private readonly smtpEmail: SmtpEmailTransport,
    @Optional() private readonly attendancePolicy?:AttendancePolicyService,
  ) {}

  isEnabled(): boolean {
    return isDeliveryWorkerEnabled(this.config);
  }

  snapshot(): WorkerMetricsSnapshot {
    return {
      running: this.running,
      stopping: this.stopping,
      ticks: this.ticks,
      notificationsProcessed: this.notificationsProcessed,
      onboardingProcessed: this.onboardingProcessed,
      recoveryProcessed: this.recoveryProcessed,
      errors: this.errors,
      lastTickAt: this.lastTickAt,
    };
  }

  start(): void {
    if (!this.isEnabled() || this.running || this.stopping) return;
    this.running = true;
    this.scheduleNext(0);
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlight) {
      await this.inFlight;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  async runOnce(): Promise<WorkerTickResult> {
    if (this.inFlight) {
      return this.inFlight;
    }
    const task = this.executeTick();
    this.inFlight = task;
    try {
      return await task;
    } finally {
      if (this.inFlight === task) {
        this.inFlight = null;
      }
    }
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running || this.stopping) return;
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.runOnce().finally(() => {
        if (this.running && !this.stopping) {
          const workerConfig =
            this.config.appEnv === 'production'
              ? this.config.production?.worker
              : this.config.staging?.worker;
          const intervalMs = workerConfig?.intervalMs ?? 5000;
          this.scheduleNext(intervalMs);
        }
      });
    }, delayMs);
    this.timer.unref();
  }

  private async executeTick(): Promise<WorkerTickResult> {
    const started = performance.now();
    const workerConfig =
      this.config.appEnv === 'production'
        ? this.config.production?.worker
        : this.config.staging?.worker;
    const batchSize = Math.min(
      50,
      Math.max(1, workerConfig?.batchSize ?? 25),
    );
    const concurrency = Math.min(
      4,
      Math.max(1, workerConfig?.concurrency ?? 2),
    );
    const smtpActive = isSmtpEmailEnabled(this.config);
    const sandboxActive = isSandboxEmailEnabled(this.config);
    const notificationsActive = isNotificationDispatchEnabled(this.config);

    let notificationsProcessed = 0;
    let onboardingProcessed = 0;
    let recoveryProcessed = 0;
    let tickErrors = 0;

    if (!this.stopping && notificationsActive) {
      try {
        await this.attendancePolicy?.sweep(batchSize,()=>!this.stopping);
        const transport = smtpActive
          ? this.smtpEmail.notificationTransport()
          : sandboxActive
            ? this.sandboxEmail.notificationTransport()
            : undefined;
        const result = await this.notifications.dispatch(
          batchSize,
          transport,
          concurrency,
          () => !this.stopping,
        );
        notificationsProcessed = result.processed;
      } catch (error) {
        tickErrors++;
        this.logError('notifications', safeErrorCode(error));
      }
    }

    if (
      !this.stopping &&
      (smtpActive || sandboxActive) &&
      this.config.onboardingKey
    ) {
      try {
        const verificationTransport = smtpActive
          ? this.smtpEmail.transport('ONBOARDING_VERIFICATION')
          : this.sandboxEmail.transport('ONBOARDING_VERIFICATION');
        onboardingProcessed = await this.onboardingDelivery.dispatch(
          verificationTransport,
          batchSize,
          () => !this.stopping,
        );
      } catch (error) {
        tickErrors++;
        this.logError('onboarding_email', safeErrorCode(error));
      }
    }

    if (
      !this.stopping &&
      (smtpActive || sandboxActive) &&
      this.config.onboardingKey
    ) {
      try {
        const recoveryTransport = smtpActive
          ? this.smtpEmail.transport('ACCOUNT_RECOVERY')
          : this.sandboxEmail.transport('ACCOUNT_RECOVERY');
        recoveryProcessed = await this.recoveryDelivery.dispatch(
          recoveryTransport,
          batchSize,
          () => !this.stopping,
        );
      } catch (error) {
        tickErrors++;
        this.logError('recovery_email', safeErrorCode(error));
      }
    }

    const durationMs = Math.round(performance.now() - started);
    this.ticks++;
    this.notificationsProcessed += notificationsProcessed;
    this.onboardingProcessed += onboardingProcessed;
    this.recoveryProcessed += recoveryProcessed;
    this.errors += tickErrors;
    this.lastTickAt = new Date().toISOString();

    if (
      notificationsProcessed > 0 ||
      onboardingProcessed > 0 ||
      recoveryProcessed > 0
    ) {
      process.stdout.write(
        JSON.stringify({
          event: 'delivery_worker_tick',
          notificationsProcessed,
          onboardingProcessed,
          recoveryProcessed,
          errors: tickErrors,
          durationMs,
        }) + '\n',
      );
    }

    return {
      notificationsProcessed,
      onboardingProcessed,
      recoveryProcessed,
      errors: tickErrors,
      durationMs,
    };
  }

  private logError(subsystem: string, code: string): void {
    process.stdout.write(
      JSON.stringify({
        event: 'delivery_worker_error',
        subsystem,
        code,
      }) + '\n',
    );
  }
}
