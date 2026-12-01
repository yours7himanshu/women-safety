import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { Contact } from '../contacts/contactModels.js';
import { Incident } from '../incidents/incidentModels.js';
import { Journey, type JourneyRecord } from '../journeys/journeyModels.js';
import { createAppLogger, type AppLogger } from '../observability/logger.js';
import { Delivery, type DeliveryRecord } from '../outbox/deliveryModels.js';
import {
  createMockSmsProvider,
  createSmtpEmailProvider,
  NotificationDeliveryError,
  type ProviderRegistry,
} from '../outbox/notificationProvider.js';
import {
  decryptText,
  encryptText,
  generateOpaqueToken,
  hashToken,
  parseCryptoConfig,
  type CryptoConfig,
} from '../security/crypto.js';

export interface WorkerOptions {
  workerId?: string;
  crypto: CryptoConfig;
  providers: ProviderRegistry;
  appBaseUrl: string;
  findSenderName: (ownerId: string) => Promise<string>;
  logger?: AppLogger;
  leaseDurationMs?: number;
  maxAttempts?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  pollIntervalMs?: number;
}

export function computeBackoffDelayMs(attempt: number, baseMs: number, maxMs: number): number {
  const exponent = Math.max(0, attempt - 1);
  return Math.min(maxMs, baseMs * Math.pow(2, exponent));
}

export function createDeliveryWorker(options: WorkerOptions) {
  const workerId = options.workerId || `worker-${randomUUID()}`;
  const logger = options.logger || createAppLogger();
  const leaseDurationMs = options.leaseDurationMs ?? 30_000;
  const maxAttempts = options.maxAttempts ?? 5;
  const baseBackoffMs = options.baseBackoffMs ?? 1_000;
  const maxBackoffMs = options.maxBackoffMs ?? 60_000;
  const pollIntervalMs = options.pollIntervalMs ?? 1_000;

  let timer: NodeJS.Timeout | null = null;
  let running = false;
  let processing = false;

  async function leaseNextDelivery(now = new Date()): Promise<DeliveryRecord | null> {
    const leaseUntil = new Date(now.getTime() + leaseDurationMs);
    return Delivery.findOneAndUpdate(
      {
        state: 'Queued',
        nextAttemptAt: { $lte: now },
        $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $lte: now } }],
      },
      {
        $set: { leaseOwner: workerId, leaseExpiresAt: leaseUntil },
        $inc: { attempts: 1 },
      },
      {
        sort: { nextAttemptAt: 1, _id: 1 },
        returnDocument: 'after',
      },
    );
  }

  async function releaseCancelled(deliveryId: mongoose.Types.ObjectId, reasonCode: string) {
    await Delivery.updateOne(
      { _id: deliveryId, state: 'Queued', leaseOwner: workerId },
      {
        $set: {
          state: 'Cancelled',
          cancelledAt: new Date(),
          leaseOwner: null,
          leaseExpiresAt: null,
          encryptedAckToken: null,
          reasonCode,
        },
      },
    );
  }

  async function handleFailure(delivery: DeliveryRecord, err: unknown) {
    const now = new Date();
    const deliveryErr =
      err instanceof NotificationDeliveryError
        ? err
        : new NotificationDeliveryError('Unexpected delivery failure', 'UNEXPECTED_DELIVERY_ERROR', true);

    if (!deliveryErr.transient) {
      await Delivery.updateOne(
        { _id: delivery._id, state: 'Queued', leaseOwner: workerId },
        {
          $set: {
            state: 'Failed',
            failedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            encryptedAckToken: null,
            reasonCode: deliveryErr.code,
          },
        },
      );
      return;
    }

    if (delivery.attempts >= maxAttempts) {
      await Delivery.updateOne(
        { _id: delivery._id, state: 'Queued', leaseOwner: workerId },
        {
          $set: {
            state: 'Failed',
            failedAt: now,
            quarantinedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            encryptedAckToken: null,
            reasonCode: 'EXHAUSTED_RETRIES',
          },
        },
      );
      return;
    }

    const delayMs = computeBackoffDelayMs(delivery.attempts, baseBackoffMs, maxBackoffMs);
    await Delivery.updateOne(
      { _id: delivery._id, state: 'Queued', leaseOwner: workerId },
      {
        $set: {
          nextAttemptAt: new Date(now.getTime() + delayMs),
          leaseOwner: null,
          leaseExpiresAt: null,
          reasonCode: deliveryErr.code,
        },
      },
    );
  }

  async function processSingleDelivery(delivery: DeliveryRecord): Promise<void> {
    if (delivery.attempts > maxAttempts) {
      const now = new Date();
      await Delivery.updateOne(
        { _id: delivery._id, state: 'Queued', leaseOwner: workerId },
        {
          $set: {
            state: 'Failed',
            failedAt: now,
            quarantinedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            encryptedAckToken: null,
            reasonCode: 'EXHAUSTED_RETRIES',
          },
        },
      );
      return;
    }

    const [incident, contact] = await Promise.all([
      Incident.findById(delivery.incidentId),
      Contact.findOne({ _id: delivery.contactId, ownerId: delivery.ownerId }),
    ]);

    if (!incident || !contact) {
      await releaseCancelled(delivery._id, 'MISSING_REFERENCE');
      return;
    }

    if (delivery.kind === 'alert') {
      if (incident.cancelledAt) {
        await releaseCancelled(delivery._id, 'INCIDENT_CANCELLED');
        return;
      }
      if (contact.status !== 'verified' || contact.revokedAt !== null) {
        await releaseCancelled(delivery._id, 'CONTACT_NOT_VERIFIED');
        return;
      }
    } else if (contact.status === 'blocked') {
      await releaseCancelled(delivery._id, 'CONTACT_BLOCKED');
      return;
    }

    let destination: string;
    let ackToken: string | null = null;
    try {
      destination = decryptText(contact.encryptedAddress, options.crypto.encryptionKey);
      if (delivery.kind === 'alert') {
        if (!delivery.encryptedAckToken) {
          await handleFailure(delivery, new NotificationDeliveryError('Missing ack token', 'MISSING_ACK_TOKEN', false));
          return;
        }
        ackToken = decryptText(delivery.encryptedAckToken, options.crypto.encryptionKey);
      }
    } catch {
      await handleFailure(delivery, new NotificationDeliveryError('Invalid encrypted record', 'CRYPTO_ERROR', false));
      return;
    }

    const senderName = await options.findSenderName(delivery.ownerId.toString());
    const provider = options.providers[delivery.channel];

    // Neutral preview only: never include precise coordinates or raw sensitive details.
    const message =
      delivery.kind === 'alert'
        ? {
            clientReference: delivery._id.toString(),
            to: destination,
            channel: delivery.channel,
            kind: 'alert' as const,
            subject: 'ProtectHerZone Rehearsal: Safety check-in request',
            text:
              `${senderName} sent a safety check-in request (Rehearsal / Demo Mode). ` +
              `Open to respond: ${options.appBaseUrl}/ack/${ackToken}`,
          }
        : {
            clientReference: delivery._id.toString(),
            to: destination,
            channel: delivery.channel,
            kind: 'cancellation' as const,
            subject: 'ProtectHerZone Rehearsal: Check-in cancelled',
            text:
              `Update from ${senderName}: the earlier safety check-in request was cancelled ` +
              `(Rehearsal / Demo Mode). No action is needed.`,
          };

    try {
      const sent = await provider.send(message);
      const sentAt = new Date();
      const updateResult = await Delivery.updateOne(
        { _id: delivery._id, state: 'Queued', leaseOwner: workerId },
        {
          $set: {
            state: 'Sent',
            sentAt,
            providerName: sent.providerName,
            providerMessageId: sent.providerMessageId,
            leaseOwner: null,
            leaseExpiresAt: null,
            encryptedAckToken: null,
            reasonCode: null,
          },
        },
      );

      if (updateResult.modifiedCount === 0) {
        const current = await Delivery.findById(delivery._id);
        if (!current) return;

        // If a concurrent cancel won the DB write while provider.send was in flight,
        // record that the alert actually went out and enqueue a cancellation correction.
        if (current.state === 'Cancelled' && delivery.kind === 'alert') {
          await Delivery.updateOne(
            { _id: delivery._id },
            {
              $set: {
                state: 'Sent',
                sentAt,
                providerName: sent.providerName,
                providerMessageId: sent.providerMessageId,
                leaseOwner: null,
                leaseExpiresAt: null,
                encryptedAckToken: null,
                reasonCode: 'SENT_DURING_CANCEL',
              },
            },
          );
          await Delivery.updateOne(
            {
              incidentId: delivery.incidentId,
              contactId: delivery.contactId,
              channel: delivery.channel,
              kind: 'cancellation',
            },
            {
              $setOnInsert: {
                incidentId: delivery.incidentId,
                ownerId: delivery.ownerId,
                contactId: delivery.contactId,
                contactLabel: delivery.contactLabel,
                channel: delivery.channel,
                kind: 'cancellation',
                state: 'Queued',
                attempts: 0,
                nextAttemptAt: sentAt,
                leaseOwner: null,
                leaseExpiresAt: null,
                reasonCode: null,
              },
            },
            { upsert: true },
          );
        } else if (current.state === 'Delivered' || current.state === 'Acknowledged') {
          await Delivery.updateOne(
            { _id: delivery._id },
            {
              $set: {
                sentAt: current.sentAt || sentAt,
                providerName: current.providerName || sent.providerName,
                providerMessageId: current.providerMessageId || sent.providerMessageId,
                leaseOwner: null,
                leaseExpiresAt: null,
                encryptedAckToken: null,
              },
            },
          );
        }
      }
    } catch (err) {
      await handleFailure(delivery, err);
    }
  }

  async function leaseNextOverdueJourney(now = new Date()): Promise<JourneyRecord | null> {
    const leaseUntil = new Date(now.getTime() + leaseDurationMs);
    return Journey.findOneAndUpdate(
      {
        status: 'active',
        graceDeadlineAt: { $lte: now },
        $or: [{ leaseExpiresAt: null }, { leaseExpiresAt: { $lte: now } }],
      },
      {
        $set: { leaseOwner: workerId, leaseExpiresAt: leaseUntil },
      },
      {
        sort: { graceDeadlineAt: 1, _id: 1 },
        returnDocument: 'after',
      },
    );
  }

  async function escalateLeasedJourney(journey: JourneyRecord, now = new Date()): Promise<boolean> {
    const session = await mongoose.startSession();
    let escalated = false;
    try {
      await session.withTransaction(async () => {
        const current = await Journey.findOne(
          { _id: journey._id, status: 'active', graceDeadlineAt: { $lte: now } },
          null,
          { session },
        );
        if (!current) {
          await Journey.updateOne(
            { _id: journey._id, leaseOwner: workerId },
            { $set: { leaseOwner: null, leaseExpiresAt: null } },
            { session },
          );
          return;
        }

        const contacts = await Contact.find(
          {
            _id: { $in: current.contactIds },
            ownerId: current.ownerId,
            status: 'verified',
            revokedAt: null,
          },
          null,
          { session },
        ).sort({ createdAt: 1 });

        if (contacts.length === 0) {
          await Journey.updateOne(
            { _id: current._id, status: 'active' },
            {
              $set: {
                status: 'cancelled',
                cancelledAt: now,
                leaseOwner: null,
                leaseExpiresAt: null,
              },
            },
            { session },
          );
          return;
        }

        let incident = await Incident.findOne(
          { ownerId: current.ownerId, idempotencyKey: current.escalationKey },
          null,
          { session },
        );

        if (!incident) {
          const [createdIncident] = await Incident.create(
            [
              {
                ownerId: current.ownerId,
                idempotencyKey: current.escalationKey,
                status: 'active',
                mode: 'rehearsal',
                recipientContactIds: contacts.map((c) => c._id),
                note: `Overdue check-in escalation: ${current.label}`.slice(0, 200),
              },
            ],
            { session },
          );
          incident = createdIncident;

          const outboxDocs = contacts.map((contact) => {
            const rawAckToken = generateOpaqueToken();
            const rawOptOutToken = generateOpaqueToken();
            return {
              incidentId: incident!._id,
              ownerId: current.ownerId,
              contactId: contact._id,
              contactLabel: contact.label,
              channel: contact.channel,
              kind: 'alert' as const,
              state: 'Queued' as const,
              attempts: 0,
              nextAttemptAt: now,
              ackTokenHash: hashToken(rawAckToken),
              encryptedAckToken: encryptText(rawAckToken, options.crypto.encryptionKey),
              optOutTokenHash: hashToken(rawOptOutToken),
              encryptedOptOutToken: encryptText(rawOptOutToken, options.crypto.encryptionKey),
            };
          });
          await Delivery.create(outboxDocs, { session, ordered: true });
        }

        await Journey.updateOne(
          { _id: current._id, status: 'active' },
          {
            $set: {
              status: 'escalated',
              escalatedAt: now,
              linkedIncidentId: incident._id,
              leaseOwner: null,
              leaseExpiresAt: null,
            },
          },
          { session },
        );
        escalated = true;
      });
    } finally {
      await session.endSession();
    }
    return escalated;
  }

  async function processOverdueJourneys(limit = 25, now = new Date()): Promise<number> {
    let processed = 0;
    while (processed < limit) {
      const leased = await leaseNextOverdueJourney(now);
      if (!leased) break;
      const didEscalate = await escalateLeasedJourney(leased, now);
      if (didEscalate) {
        logger.info({ journeyId: leased._id.toString() }, 'Overdue journey escalated to outbox.');
      }
      processed += 1;
    }
    return processed;
  }

  async function processDueDeliveries(limit = 25, now = new Date()): Promise<number> {
    let processed = 0;
    while (processed < limit) {
      const leased = await leaseNextDelivery(now);
      if (!leased) break;
      await processSingleDelivery(leased);
      processed += 1;
    }
    return processed;
  }

  function scheduleNext() {
    if (!running) return;
    timer = setTimeout(async () => {
      if (!running || processing) return;
      processing = true;
      try {
        await processOverdueJourneys();
        await processDueDeliveries();
      } catch {
        logger.error({ workerId }, 'Delivery worker batch error.');
      } finally {
        processing = false;
        scheduleNext();
      }
    }, pollIntervalMs);
  }

  return {
    workerId,
    leaseNextDelivery,
    leaseNextOverdueJourney,
    processOverdueJourneys,
    processDueDeliveries,
    start() {
      if (running) return;
      running = true;
      scheduleNext();
    },
    async stop() {
      running = false;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      await options.providers.email.close?.();
      await options.providers.sms.close?.();
    },
  };
}

export function resolveAppBaseUrl(env: Record<string, string | undefined>): string {
  const raw = env.APP_BASE_URL?.trim() || (env.CORS_ORIGINS || '').split(',')[0]?.trim() || '';
  if (!raw) {
    throw new Error('Configure APP_BASE_URL or CORS_ORIGINS with an exact HTTP/HTTPS origin.');
  }
  const url = new URL(raw);
  if (raw !== url.origin || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('APP_BASE_URL must be an exact HTTP/HTTPS origin.');
  }
  return url.origin;
}

async function runStandaloneWorker() {
  const dotenv = await import('dotenv');
  dotenv.config();
  const env = process.env;
  const mongoUri = env.MONGO_URI;
  if (!mongoUri) throw new Error('MONGO_URI is required');

  const crypto = parseCryptoConfig(env);
  const appBaseUrl = resolveAppBaseUrl(env);
  const providers: ProviderRegistry = {
    email: createSmtpEmailProvider(env),
    sms: createMockSmsProvider(),
  };

  await mongoose.connect(mongoUri, {
    bufferCommands: false,
    autoIndex: false,
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 10000,
  });

  const userCollection = mongoose.connection.collection('users');
  const logger = createAppLogger();
  const worker = createDeliveryWorker({
    crypto,
    providers,
    appBaseUrl,
    logger,
    async findSenderName(ownerId: string) {
      const user = await userCollection.findOne({ _id: new mongoose.Types.ObjectId(ownerId) });
      return typeof user?.name === 'string' && user.name ? user.name : 'ProtectHerZone user';
    },
  });

  const shutdown = async () => {
    await worker.stop();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  worker.start();
}

if (typeof require !== 'undefined' && require.main === module) {
  runStandaloneWorker().catch(() => {
    createAppLogger({ level: 'error' }).error('Delivery worker startup failed.');
    process.exit(1);
  });
}
