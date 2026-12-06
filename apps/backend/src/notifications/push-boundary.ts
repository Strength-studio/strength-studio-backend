import { failure } from '../platform/http';

export interface PushMessage {
  deduplicationKey: string;
  recipientId: string;
  category: string;
  resourceId: string;
}
export interface PushAcceptance {
  outcome: 'PAUSED' | 'PROVIDER_ACCEPTED';
  providerMessageId: string | null;
}
export interface PushTransport {
  send(message: PushMessage): Promise<PushAcceptance>;
}

// The studio deliberately has not selected a provider. This is the only production implementation.
// Provider acceptance must be evidenced separately from device delivery when an adapter is commissioned.
export class DisabledPushBoundary implements PushTransport {
  capabilities() {
    return {
      provider: 'UNSELECTED' as const,
      registration: 'DISABLED' as const,
      delivery: 'PAUSED' as const,
      nativeSdkConfigured: false,
      requiredForPublicRelease: true,
      smsRequiredForPublicRelease: false,
    };
  }
  register(): never {
    throw failure(409, 'PUSH_PROVIDER_UNSELECTED');
  }
  async send(_message: PushMessage): Promise<PushAcceptance> {
    return { outcome: 'PAUSED', providerMessageId: null };
  }
}
