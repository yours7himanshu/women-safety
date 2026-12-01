import { randomUUID } from 'node:crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import type SMTPTransport from 'nodemailer/lib/smtp-transport';

export type DeliveryChannel = 'email' | 'sms';
export type NotificationKind = 'alert' | 'cancellation' | 'invitation';

export interface NotificationMessage {
  clientReference: string;
  to: string;
  channel: DeliveryChannel;
  kind: NotificationKind;
  subject: string;
  text: string;
}

export interface SendResult {
  providerName: string;
  providerMessageId: string;
}

export class NotificationDeliveryError extends Error {
  public readonly code: string;
  public readonly transient: boolean;

  constructor(message: string, code: string, transient: boolean) {
    super(message);
    this.name = 'NotificationDeliveryError';
    this.code = code;
    this.transient = transient;
  }
}

export interface NotificationProvider {
  readonly name: string;
  readonly channel: DeliveryChannel;
  send(message: NotificationMessage): Promise<SendResult>;
  close?(): Promise<void>;
}

export interface ProviderRegistry {
  email: NotificationProvider;
  sms: NotificationProvider;
}

export interface SmtpEnvConfig {
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
  SMTP_IGNORE_TLS?: string;
}

function classifySmtpError(err: unknown): NotificationDeliveryError {
  if (err instanceof NotificationDeliveryError) return err;
  const e = err as { code?: string; responseCode?: number; message?: string };
  const code = e?.code || '';
  const responseCode = typeof e?.responseCode === 'number' ? e.responseCode : 0;

  if (
    responseCode >= 400 && responseCode < 500 ||
    ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNRESET', 'ECONNREFUSED', 'EDNS', 'ETLS'].includes(code)
  ) {
    return new NotificationDeliveryError('Transient SMTP failure', code || `SMTP_${responseCode || 'TRANSIENT'}`, true);
  }
  return new NotificationDeliveryError('Permanent SMTP rejection', code || `SMTP_${responseCode || 'REJECTED'}`, false);
}

export function createSmtpEmailProvider(env: SmtpEnvConfig): NotificationProvider {
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();

  if (host && !from) {
    throw new Error('SMTP_FROM is required when SMTP_HOST is configured.');
  }

  let transporter: Transporter<SMTPTransport.SentMessageInfo> | null = null;
  if (host && from) {
    const port = Number(env.SMTP_PORT || 587);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid SMTP_PORT.');
    }
    const secure = env.SMTP_SECURE === 'true' || port === 465;
    const auth = env.SMTP_USER?.trim()
      ? { user: env.SMTP_USER.trim(), pass: env.SMTP_PASS || '' }
      : undefined;

    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      pool: true,
      maxConnections: 3,
      connectionTimeout: 5000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      ignoreTLS: env.SMTP_IGNORE_TLS === 'true',
      ...(auth ? { auth } : {}),
    });
  }

  return {
    name: 'smtp-email',
    channel: 'email',
    async send(message: NotificationMessage): Promise<SendResult> {
      if (!transporter || !from) {
        throw new NotificationDeliveryError('SMTP transport is not configured', 'SMTP_NOT_CONFIGURED', false);
      }
      try {
        const info = await transporter.sendMail({
          from,
          to: message.to,
          subject: message.subject,
          text: message.text,
          headers: {
            'X-ProtectHerZone-Ref': message.clientReference,
            'X-Auto-Response-Suppress': 'All',
          },
        });
        return {
          providerName: 'smtp-email',
          providerMessageId: info.messageId || `smtp_${randomUUID()}`,
        };
      } catch (err) {
        throw classifySmtpError(err);
      }
    },
    async close(): Promise<void> {
      if (transporter) {
        transporter.close();
        transporter = null;
      }
    },
  };
}

export interface RecordedSmsDispatch {
  clientReference: string;
  to: string;
  kind: NotificationKind;
  subject: string;
  text: string;
  providerMessageId: string;
  dispatchedAt: Date;
}

export interface MockSmsProvider extends NotificationProvider {
  readonly dispatches: RecordedSmsDispatch[];
}

export function createMockSmsProvider(): MockSmsProvider {
  const dispatches: RecordedSmsDispatch[] = [];
  return {
    name: 'mock-sms-india',
    channel: 'sms',
    dispatches,
    async send(message: NotificationMessage): Promise<SendResult> {
      if (!/^\+[1-9]\d{7,14}$/.test(message.to)) {
        throw new NotificationDeliveryError('Invalid SMS recipient format', 'INVALID_SMS_NUMBER', false);
      }
      const providerMessageId = `sms_${randomUUID()}`;
      dispatches.push({
        clientReference: message.clientReference,
        to: message.to,
        kind: message.kind,
        subject: message.subject,
        text: message.text,
        providerMessageId,
        dispatchedAt: new Date(),
      });
      return {
        providerName: 'mock-sms-india',
        providerMessageId,
      };
    },
  };
}
