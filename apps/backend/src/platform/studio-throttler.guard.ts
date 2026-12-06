import { Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  type ThrottlerModuleOptions,
  type ThrottlerStorage,
} from '@nestjs/throttler';
import { Sessions } from '../identity/session.service';
import { CONFIG, Config } from './config';
import { resolveClientIp } from './proxy';

const IP_ONLY_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/register',
  '/api/v1/auth/request-password-reset',
  '/api/v1/auth/reset-password',
  '/api/v1/auth/accept-invitation',
  '/api/v1/auth/verify-email',
  '/api/v1/auth/setup-password',
  '/api/v1/auth/resend-verification',
]);

/**
 * Proxy-aware, identity-aware rate-limiting guard.
 * - Authenticated API calls with a cryptographically verified, non-expired Bearer access JWT
 *   are tracked per server-validated userId (`user:<uuid>`), isolating users sharing a BFF or NAT.
 * - Public credential/onboarding/recovery endpoints and all unauthenticated or invalid-JWT requests
 *   are tracked strictly by proxy-validated client IP (`ip:<addr>`).
 * - Client-supplied identity headers (e.g. X-Studio-Actor) are never trusted for throttling.
 */
@Injectable()
export class StudioThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly sessions: Sessions,
    @Inject(CONFIG) private readonly config: Config,
  ) {
    super(options, storageService, reflector);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const rawUrl =
      typeof req.originalUrl === 'string'
        ? req.originalUrl
        : typeof req.url === 'string'
          ? req.url
          : '';
    const path = rawUrl.split('?', 1)[0];
    const ip = resolveClientIp(req as any, this.config.trustedProxies);

    if (!IP_ONLY_PATHS.has(path)) {
      const authHeader = req.headers?.authorization;
      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        try {
          const access = this.sessions.parseAccess(authHeader);
          return `user:${access.userId}`;
        } catch {
          // Forged, malformed, or expired Bearer token falls back strictly to IP bucket.
        }
      }
    }

    return `ip:${ip}`;
  }
}
