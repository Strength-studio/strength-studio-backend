import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type {
  VerificationEmail,
  VerificationTransport,
} from '../onboarding/delivery.service';
import type { TestNotificationTransport } from '../notifications/notification.service';
import { CONFIG, Config, isSandboxEmailEnabled } from './config';

export type SandboxEmailKind =
  | 'ONBOARDING_VERIFICATION'
  | 'ACCOUNT_RECOVERY'
  | 'NOTIFICATION';

export interface SandboxCapturedEmail {
  id: string;
  kind: SandboxEmailKind;
  capturedAt: string;
  to: string;
  subject: string;
  text: string;
  url?: string;
  deduplicationKey?: string;
}

export function extractRecipientDomain(address: string): string | null {
  const trimmed = address.trim().toLowerCase();
  const at = trimmed.lastIndexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;
  const domain = trimmed.slice(at + 1);
  if (!domain || /\s/.test(domain)) return null;
  return domain;
}

export function isAllowedSandboxDomain(
  domain: string,
  allowlist: readonly string[],
): boolean {
  for (const entry of allowlist) {
    if (entry.startsWith('.')) {
      const bare = entry.slice(1);
      if (domain === bare || (domain.endsWith(entry) && domain.length > entry.length)) {
        return true;
      }
    } else if (domain === entry || domain.endsWith('.' + entry)) {
      return true;
    }
  }
  return false;
}

/**
 * Local-only sandbox email transport for staging and automated tests.
 * Structurally performs zero network I/O and refuses operation outside APP_ENV=staging.
 * Logs only redacted metadata (never verification/recovery tokens, URLs, or message bodies).
 */
@Injectable()
export class SandboxEmailTransport {
  private readonly captured: SandboxCapturedEmail[] = [];

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  isEnabled(): boolean {
    return isSandboxEmailEnabled(this.config);
  }

  captureFilePath(): string | null {
    if (!this.isEnabled() || this.config.staging?.emailSandbox.mode !== 'file') {
      return null;
    }
    const dir = this.config.staging.emailSandbox.dir;
    return dir ? join(dir, 'sandbox-emails.jsonl') : null;
  }

  messages(): readonly SandboxCapturedEmail[] {
    return this.captured.map((entry) => ({ ...entry }));
  }

  clear(): void {
    this.captured.length = 0;
  }

  readPersistedMessages(): SandboxCapturedEmail[] {
    const file = this.captureFilePath();
    if (!file) return [];
    try {
      const raw = readFileSync(file, 'utf8');
      return raw
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as SandboxCapturedEmail);
    } catch {
      return [];
    }
  }

  transport(
    kind: 'ONBOARDING_VERIFICATION' | 'ACCOUNT_RECOVERY',
  ): VerificationTransport {
    return {
      send: async (message: VerificationEmail) => {
        await this.capture({
          kind,
          to: message.to,
          subject: message.subject,
          text: message.text,
          url: message.url,
        });
      },
    };
  }

  notificationTransport(): TestNotificationTransport {
    return {
      send: async (message) => {
        await this.capture({
          kind: 'NOTIFICATION',
          to: message.to,
          subject: message.subject,
          text: message.text,
          deduplicationKey: message.deduplicationKey,
        });
      },
    };
  }

  async capture(input: {
    kind: SandboxEmailKind;
    to: string;
    subject: string;
    text: string;
    url?: string;
    deduplicationKey?: string;
  }): Promise<SandboxCapturedEmail> {
    if (this.config.appEnv === 'production' || !this.isEnabled()) {
      throw new Error('SANDBOX_EMAIL_DISABLED');
    }
    const settings = this.config.staging!.emailSandbox;
    const domain = extractRecipientDomain(input.to);
    if (!domain || !isAllowedSandboxDomain(domain, settings.allowlist)) {
      if (settings.logEvents) {
        process.stdout.write(
          JSON.stringify({
            event: 'sandbox_email_rejected',
            kind: input.kind,
            reason: 'RECIPIENT_NOT_ALLOWLISTED',
            recipientDomain: domain ?? 'invalid',
          }) + '\n',
        );
      }
      throw new Error('SANDBOX_RECIPIENT_NOT_ALLOWLISTED');
    }

    const record: SandboxCapturedEmail = {
      id: randomUUID(),
      kind: input.kind,
      capturedAt: new Date().toISOString(),
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.url !== undefined ? { url: input.url } : {}),
      ...(input.deduplicationKey !== undefined
        ? { deduplicationKey: input.deduplicationKey }
        : {}),
    };

    if (settings.mode === 'file') {
      const dir = settings.dir;
      if (!dir) throw new Error('SANDBOX_EMAIL_DIR_MISSING');
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = join(dir, 'sandbox-emails.jsonl');
      appendFileSync(file, JSON.stringify(record) + '\n', {
        encoding: 'utf8',
        mode: 0o600,
      });
      chmodSync(file, 0o600);
    }

    this.captured.push(record);
    while (this.captured.length > settings.maxMessages) {
      this.captured.shift();
    }

    if (settings.logEvents) {
      process.stdout.write(
        JSON.stringify({
          event: 'sandbox_email_captured',
          id: record.id,
          kind: record.kind,
          mode: settings.mode,
          recipientDomain: domain,
          deduplicationKey: record.deduplicationKey ?? null,
        }) + '\n',
      );
    }

    return record;
  }
}
