import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import * as net from 'node:net';
import * as tls from 'node:tls';
import type {
  VerificationEmail,
  VerificationTransport,
} from '../onboarding/delivery.service';
import type { TestNotificationTransport } from '../notifications/notification.service';
import { CONFIG, Config, isSmtpEmailEnabled, SmtpConfig } from './config';
import { extractRecipientDomain } from './sandbox-email';

export type SmtpEmailKind =
  | 'ONBOARDING_VERIFICATION'
  | 'ACCOUNT_RECOVERY'
  | 'NOTIFICATION';

interface SmtpResponse {
  code: number;
  lines: string[];
}

const CONTROL_CHARS = /[\r\n\0]/;
const BASIC_EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function sanitizeSingleLine(value: string, field: string): string {
  if (CONTROL_CHARS.test(value)) {
    throw new Error(`SMTP_INVALID_${field.toUpperCase()}`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`SMTP_EMPTY_${field.toUpperCase()}`);
  }
  return trimmed;
}

export function extractEnvelopeAddress(raw: string): string {
  const clean = sanitizeSingleLine(raw, 'address');
  const angleMatch = clean.match(/<([^<>]+)>$/);
  const addr = (angleMatch ? angleMatch[1] : clean).trim();
  if (!BASIC_EMAIL.test(addr) || addr.length > 320) {
    throw new Error('SMTP_INVALID_ADDRESS');
  }
  return addr;
}

function encodeRfc2047(value: string): string {
  if (/^[\x20-\x7e]+$/.test(value)) return value;
  const parts: string[] = [];
  let part = '';
  for (const char of value) {
    if (Buffer.byteLength(part + char, 'utf8') > 42) { parts.push(part); part = ''; }
    part += char;
  }
  if (part) parts.push(part);
  return parts.map(text => `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`).join('\r\n ');
}

export function formatRfc5322Message(input: {
  from: string;
  to: string;
  subject: string;
  text: string;
  messageId: string;
  date: Date;
}): string {
  const fromHeader = sanitizeSingleLine(input.from, 'from');
  const toHeader = sanitizeSingleLine(input.to, 'to');
  const subjectHeader = encodeRfc2047(sanitizeSingleLine(input.subject, 'subject'));
  const normalizedBody = input.text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Base64 MIME is 7-bit safe even when a provider does not advertise 8BITMIME.
  // Fold at 76 characters so bilingual text and long links obey SMTP line limits.
  const encodedBody = Buffer.from(normalizedBody, 'utf8').toString('base64')
    .match(/.{1,76}/g)?.join('\r\n') ?? '';

  const headers = [
    `From: ${fromHeader}`,
    `To: ${toHeader}`,
    `Subject: ${subjectHeader}`,
    `Date: ${input.date.toUTCString()}`,
    `Message-ID: <${sanitizeSingleLine(input.messageId, 'message_id')}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];

  return `${headers.join('\r\n')}\r\n\r\n${encodedBody}\r\n.\r\n`;
}

class SmtpConnection {
  private socket: net.Socket | tls.TLSSocket;
  private buffer = '';
  private pendingResolve: ((res: SmtpResponse) => void) | null = null;
  private pendingReject: ((err: Error) => void) | null = null;
  private lines: string[] = [];
  private closed = false;

  constructor(socket: net.Socket | tls.TLSSocket, timeoutMs: number) {
    this.socket = socket;
    this.attach(socket, timeoutMs);
  }

  private attach(socket: net.Socket | tls.TLSSocket, timeoutMs: number): void {
    socket.setEncoding('utf8');
    socket.setTimeout(timeoutMs);
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('timeout', this.onTimeout);
    socket.on('close', this.onClose);
  }

  private detach(socket: net.Socket | tls.TLSSocket): void {
    socket.removeListener('data', this.onData);
    socket.removeListener('error', this.onError);
    socket.removeListener('timeout', this.onTimeout);
    socket.removeListener('close', this.onClose);
  }

  private onData = (chunk: string): void => {
    if (Buffer.byteLength(this.buffer + chunk, 'utf8') > 65536 || this.lines.length > 100) {
      this.socket.destroy(new Error('SMTP_RESPONSE_TOO_LARGE'));
      return;
    }
    this.buffer += chunk;
    let idx = this.buffer.indexOf('\n');
    while (idx !== -1) {
      const line = this.buffer.slice(0, idx).replace(/\r$/, '');
      this.buffer = this.buffer.slice(idx + 1);
      if (line.length >= 3 && /^\d{3}/.test(line)) {
        this.lines.push(line);
        const separator = line[3];
        if (separator !== '-') {
          const code = Number(line.slice(0, 3));
          const collected = this.lines;
          this.lines = [];
          const resolve = this.pendingResolve;
          this.pendingResolve = null;
          this.pendingReject = null;
          if (resolve) resolve({ code, lines: collected });
        }
      }
      idx = this.buffer.indexOf('\n');
    }
  };

  private onError = (err: Error): void => {
    this.failPending(err);
  };

  private onTimeout = (): void => {
    const err = new Error('SMTP_TIMEOUT');
    this.socket.destroy(err);
    this.failPending(err);
  };

  private onClose = (): void => {
    this.closed = true;
    this.failPending(new Error('SMTP_CONNECTION_CLOSED'));
  };

  private failPending(err: Error): void {
    const reject = this.pendingReject;
    this.pendingResolve = null;
    this.pendingReject = null;
    if (reject) reject(err);
  }

  readResponse(): Promise<SmtpResponse> {
    if (this.closed) {
      return Promise.reject(new Error('SMTP_CONNECTION_CLOSED'));
    }
    return new Promise<SmtpResponse>((resolve, reject) => {
      this.pendingResolve = resolve;
      this.pendingReject = reject;
    });
  }

  async command(line: string, expectedCodes: number[]): Promise<SmtpResponse> {
    const responsePromise = this.readResponse();
    this.socket.write(`${line}\r\n`);
    const response = await responsePromise;
    if (!expectedCodes.includes(response.code)) {
      throw new Error(`SMTP_UNEXPECTED_${response.code}`);
    }
    return response;
  }

  async writeData(payload: string, expectedCodes: number[]): Promise<SmtpResponse> {
    const responsePromise = this.readResponse();
    this.socket.write(payload);
    const response = await responsePromise;
    if (!expectedCodes.includes(response.code)) {
      throw new Error(`SMTP_DATA_REJECTED_${response.code}`);
    }
    return response;
  }

  async upgradeToTls(host: string, timeoutMs: number): Promise<void> {
    if (this.buffer.length > 0 || this.lines.length > 0) {
      this.buffer = '';
      this.lines = [];
      throw new Error('SMTP_STARTTLS_UNEXPECTED_DATA');
    }
    const rawSocket = this.socket;
    this.detach(rawSocket);
    const tlsSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      let settled = false;
      const done = (err: Error | null, sock?: tls.TLSSocket) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          sock?.destroy();
          rawSocket.destroy();
          reject(err);
        } else if (sock) {
          resolve(sock);
        }
      };
      const upgraded = tls.connect(
        {
          socket: rawSocket,
          host,
          servername: net.isIP(host) ? undefined : host,
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        },
        () => done(null, upgraded),
      );
      const timer = setTimeout(() => {
        done(new Error('SMTP_TLS_HANDSHAKE_TIMEOUT'), upgraded);
      }, timeoutMs);
      upgraded.once('error', (err) => done(err, upgraded));
    });
    this.socket = tlsSocket;
    this.attach(tlsSocket, timeoutMs);
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.socket.destroy();
    }
  }
}

async function openSocket(smtp: SmtpConfig): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (err: Error | null, sock?: net.Socket | tls.TLSSocket) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) {
        sock?.destroy();
        reject(err);
      } else if (sock) {
        resolve(sock);
      }
    };

    const socket = smtp.secure
      ? tls.connect({
          host: smtp.host,
          port: smtp.port,
          servername: net.isIP(smtp.host) ? undefined : smtp.host,
          minVersion: 'TLSv1.2',
          rejectUnauthorized: true,
        })
      : net.createConnection({ host: smtp.host, port: smtp.port });

    const timer = setTimeout(() => {
      done(new Error('SMTP_CONNECT_TIMEOUT'), socket);
    }, smtp.timeoutMs);

    socket.once(smtp.secure ? 'secureConnect' : 'connect', () =>
      done(null, socket),
    );
    socket.once('error', (err) => done(err, socket));
  });
}

interface SmtpCapabilities {
  starttls: boolean;
  authMechanisms: Set<string>;
}

function parseCapabilities(lines: string[]): SmtpCapabilities {
  let starttls = false;
  const authMechanisms = new Set<string>();
  for (const line of lines.slice(1)) {
    const body = line.slice(4).trim().toUpperCase();
    if (!body) continue;
    const tokens = body.split(/\s+/);
    const keyword = tokens[0];
    if (keyword === 'STARTTLS') {
      starttls = true;
    } else if (keyword === 'AUTH') {
      for (const mech of tokens.slice(1)) {
        if (mech) authMechanisms.add(mech);
      }
    } else if (keyword.startsWith('AUTH=')) {
      for (const mech of body.slice(5).split(/[\s=]+/)) {
        if (mech) authMechanisms.add(mech);
      }
    }
  }
  return { starttls, authMechanisms };
}

/**
 * Zero-dependency RFC 5321 / 3207 / 4954 SMTP transport for production email delivery.
 * Enforces TLS (implicit SMTPS or STARTTLS with certificate validation) unless explicitly
 * configured for loopback-only local testing. Emits only redacted structured metadata.
 */
@Injectable()
export class SmtpEmailTransport {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  isEnabled(): boolean {
    return isSmtpEmailEnabled(this.config);
  }

  transport(
    kind: 'ONBOARDING_VERIFICATION' | 'ACCOUNT_RECOVERY',
  ): VerificationTransport {
    return {
      send: async (message: VerificationEmail) => {
        await this.sendMessage({
          kind,
          to: message.to,
          subject: message.subject,
          // The delivery envelope stores the capability separately from its copy.
          // Include it in the MIME body; never turn the fragment into a query.
          text: `${message.text}\n\n${this.verificationUrl(kind, message.url)}`,
          deduplicationKey: message.deliveryId,
        });
      },
    };
  }

  private verificationUrl(kind: 'ONBOARDING_VERIFICATION' | 'ACCOUNT_RECOVERY', raw: string): string {
    const url = new URL(raw);
    const path = kind === 'ONBOARDING_VERIFICATION' ? '/verify-email' : '/reset-password';
    if (url.protocol !== 'https:' || url.origin !== this.config.dashboardOrigin
      || url.pathname !== path || url.search || !/^#token=[A-Za-z0-9_-]+$/.test(url.hash)) {
      throw new Error('SMTP_INVALID_VERIFICATION_URL');
    }
    return url.href;
  }

  notificationTransport(): TestNotificationTransport {
    return {
      send: async (message) => {
        await this.sendMessage({
          kind: 'NOTIFICATION',
          to: message.to,
          subject: message.subject,
          text: message.text,
          deduplicationKey: message.deduplicationKey,
        });
      },
    };
  }

  async sendMessage(input: {
    kind: SmtpEmailKind;
    to: string;
    subject: string;
    text: string;
    deduplicationKey?: string;
  }): Promise<{ messageId: string }> {
    if (!this.isEnabled() || !this.config.production?.smtp) {
      throw new Error('SMTP_EMAIL_DISABLED');
    }
    const smtp = this.config.production.smtp;
    const envelopeFrom = extractEnvelopeAddress(smtp.from);
    const envelopeTo = extractEnvelopeAddress(input.to);
    const domain = extractRecipientDomain(envelopeTo) ?? 'invalid';
    const messageId = `${input.deduplicationKey ?? randomUUID()}@${smtp.heloDomain}`;
    const started = performance.now();

    const payload = formatRfc5322Message({
      from: smtp.from,
      to: envelopeTo,
      subject: input.subject,
      text: input.text,
      messageId,
      date: new Date(),
    });

    let conn: SmtpConnection | null = null;
    let timedOut = false;
    const deadline = setTimeout(() => { timedOut = true; conn?.close(); }, Math.min(smtp.timeoutMs, 20_000));

    try {
      const socket = await openSocket({ ...smtp, timeoutMs: Math.min(smtp.timeoutMs, 20_000) });
      if (timedOut) { socket.destroy(); throw new Error('SMTP_TIMEOUT'); }
      conn = new SmtpConnection(socket, smtp.timeoutMs);

      const greeting = await conn.readResponse();
      if (greeting.code !== 220) {
        throw new Error(`SMTP_BAD_GREETING_${greeting.code}`);
      }

      let ehlo = await conn.command(`EHLO ${smtp.heloDomain}`, [250]);
      let caps = parseCapabilities(ehlo.lines);

      if (!smtp.secure && !smtp.allowInsecureLocal) {
        if (!caps.starttls) {
          throw new Error('SMTP_STARTTLS_REQUIRED');
        }
        await conn.command('STARTTLS', [220]);
        await conn.upgradeToTls(smtp.host, smtp.timeoutMs);
        ehlo = await conn.command(`EHLO ${smtp.heloDomain}`, [250]);
        caps = parseCapabilities(ehlo.lines);
      }

      if (smtp.user && smtp.pass) {
        if (caps.authMechanisms.has('PLAIN')) {
          const authToken = Buffer.from(
            `\u0000${smtp.user}\u0000${smtp.pass}`,
            'utf8',
          ).toString('base64');
          await conn.command(`AUTH PLAIN ${authToken}`, [235]);
        } else if (caps.authMechanisms.has('LOGIN')) {
          await conn.command('AUTH LOGIN', [334]);
          await conn.command(
            Buffer.from(smtp.user, 'utf8').toString('base64'),
            [334],
          );
          await conn.command(
            Buffer.from(smtp.pass, 'utf8').toString('base64'),
            [235],
          );
        } else {
          throw new Error('SMTP_AUTH_UNSUPPORTED');
        }
      }

      await conn.command(`MAIL FROM:<${envelopeFrom}>`, [250]);
      await conn.command(`RCPT TO:<${envelopeTo}>`, [250, 251]);
      await conn.command('DATA', [354]);
      await conn.writeData(payload, [250]);
      try {
        await conn.command('QUIT', [221]);
      } catch {
        // Message already accepted (250); ignore abrupt QUIT disconnects.
      }

      if (smtp.logEvents) {
        process.stdout.write(
          JSON.stringify({
            event: 'smtp_email_sent',
            kind: input.kind,
            recipientDomain: domain,
            deduplicationKey: input.deduplicationKey ?? null,
            durationMs: Math.round(performance.now() - started),
          }) + '\n',
        );
      }

      return { messageId };
    } catch (error) {
      const code =
        error instanceof Error && error.message.startsWith('SMTP_')
          ? error.message
          : 'SMTP_DELIVERY_FAILED';
      if (smtp.logEvents) {
        process.stdout.write(
          JSON.stringify({
            event: 'smtp_email_failed',
            kind: input.kind,
            recipientDomain: domain,
            deduplicationKey: input.deduplicationKey ?? null,
            code,
            durationMs: Math.round(performance.now() - started),
          }) + '\n',
        );
      }
      throw new Error(code);
    } finally {
      clearTimeout(deadline);
      conn?.close();
    }
  }
}
