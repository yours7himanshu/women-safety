import Joi from 'joi';
import mongoose, { isObjectIdOrHexString } from 'mongoose';
import { Contact } from '../contacts/contactModels.js';
import { ServiceError } from '../security/authMiddleware.js';
import { Delivery, ProviderEvent, type DeliveryRecord } from '../outbox/deliveryModels.js';
import { Incident, type IncidentRecord } from './incidentModels.js';
import { ShareGrant } from '../shares/shareModels.js';
import {
  encryptText,
  generateOpaqueToken,
  hashToken,
  verifyWebhookSignature,
  type CryptoConfig,
} from '../security/crypto.js';

const FORBIDDEN_RECIPIENT_KEYS = new Set([
  'to',
  'email',
  'emails',
  'phone',
  'phones',
  'address',
  'addresses',
  'destination',
  'destinations',
  'recipients',
]);

export const idempotencyKeySchema = Joi.string()
  .trim()
  .pattern(/^[A-Za-z0-9._:-]{8,128}$/)
  .required();

export const createIncidentBodySchema = Joi.object({
  contactIds: Joi.array().items(Joi.string().hex().length(24)).min(1).max(20).unique().optional(),
  note: Joi.string().trim().max(200).allow('').optional(),
}).unknown(false);

export const providerEventSchema = Joi.object({
  eventId: Joi.string().trim().min(1).max(128).required(),
  providerName: Joi.string().trim().min(1).max(64).required(),
  providerMessageId: Joi.string().trim().min(1).max(128).optional(),
  clientReference: Joi.string().hex().length(24).optional(),
  status: Joi.string().valid('sent', 'delivered', 'failed').required(),
  reasonCode: Joi.string().trim().max(80).allow('', null).optional(),
  occurredAt: Joi.string().isoDate().required(),
})
  .or('providerMessageId', 'clientReference')
  .unknown(false);

function formatIncidentDto(incident: IncidentRecord, deliveries: DeliveryRecord[]) {
  const alerts = deliveries.filter((d) => d.kind === 'alert');
  const corrections = new Map<string, DeliveryRecord>();
  for (const d of deliveries) {
    if (d.kind === 'cancellation') {
      corrections.set(`${d.contactId.toString()}:${d.channel}`, d);
    }
  }

  return {
    incidentId: incident._id.toString(),
    status: incident.status,
    mode: incident.mode,
    note: incident.note,
    createdAt: incident.createdAt,
    cancelledAt: incident.cancelledAt,
    recipients: alerts.map((d) => {
      const correction = corrections.get(`${d.contactId.toString()}:${d.channel}`);
      return {
        deliveryId: d._id.toString(),
        contactId: d.contactId.toString(),
        contactLabel: d.contactLabel,
        channel: d.channel,
        state: d.state,
        attempts: d.attempts,
        reasonCode: d.reasonCode,
        sentAt: d.sentAt,
        deliveredAt: d.deliveredAt,
        acknowledgedAt: d.acknowledgedAt,
        failedAt: d.failedAt,
        cancelledAt: d.cancelledAt,
        correctionState: correction ? correction.state : null,
        correctionSentAt: correction ? correction.sentAt : null,
      };
    }),
  };
}

export function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function createIncidentService(options: {
  crypto: CryptoConfig;
  findSenderName(ownerId: string): Promise<string>;
}) {
  const { crypto, findSenderName } = options;

  async function getIncidentForOwner(ownerId: string, incidentId: string) {
    if (!isObjectIdOrHexString(incidentId)) {
      throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
    }
    const incident = await Incident.findOne({ _id: incidentId, ownerId });
    if (!incident) {
      throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
    }
    const deliveries = await Delivery.find({ incidentId: incident._id, ownerId }).sort({ createdAt: 1, _id: 1 });
    return formatIncidentDto(incident, deliveries);
  }

  return {
    async listIncidents(ownerId: string) {
      const incidents = await Incident.find({ ownerId }).sort({ createdAt: -1 }).limit(10);
      const ids = incidents.map((i) => i._id);
      const deliveries = ids.length
        ? await Delivery.find({ incidentId: { $in: ids }, ownerId }).sort({ createdAt: 1, _id: 1 })
        : [];
      const byIncident = new Map<string, DeliveryRecord[]>();
      for (const d of deliveries) {
        const key = d.incidentId.toString();
        const list = byIncident.get(key) || [];
        list.push(d);
        byIncident.set(key, list);
      }
      return incidents.map((incident) => formatIncidentDto(incident, byIncident.get(incident._id.toString()) || []));
    },

    getIncident: getIncidentForOwner,

    async createIncident(ownerId: string, rawKey: unknown, rawBody: unknown) {
      const keyResult = idempotencyKeySchema.validate(rawKey, { convert: false });
      if (keyResult.error || !keyResult.value) {
        throw new ServiceError(400, 'A valid Idempotency-Key header is required.', 'MISSING_IDEMPOTENCY_KEY');
      }
      const idempotencyKey = keyResult.value as string;

      if (rawBody !== undefined && rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
        for (const key of Object.keys(rawBody as Record<string, unknown>)) {
          if (FORBIDDEN_RECIPIENT_KEYS.has(key)) {
            throw new ServiceError(
              400,
              'Client-supplied destination addresses are not permitted.',
              'FORBIDDEN_DESTINATION_OVERRIDE',
            );
          }
        }
      }

      const bodyResult = createIncidentBodySchema.validate(rawBody ?? {}, { convert: false });
      if (bodyResult.error || !bodyResult.value) {
        throw new ServiceError(400, 'Invalid incident request body.', 'INVALID_INCIDENT_BODY');
      }
      const { contactIds, note } = bodyResult.value as { contactIds?: string[]; note?: string };

      const existing = await Incident.findOne({ ownerId, idempotencyKey });
      if (existing) {
        const deliveries = await Delivery.find({ incidentId: existing._id, ownerId }).sort({ createdAt: 1, _id: 1 });
        return { ...formatIncidentDto(existing, deliveries), idempotentReplay: true };
      }

      const session = await mongoose.startSession();
      let createdIncident: IncidentRecord | null = null;
      let createdDeliveries: DeliveryRecord[] = [];

      try {
        await session.withTransaction(async () => {
          const replayInsideTx = await Incident.findOne({ ownerId, idempotencyKey }, null, { session });
          if (replayInsideTx) {
            createdIncident = replayInsideTx;
            createdDeliveries = await Delivery.find({ incidentId: replayInsideTx._id, ownerId }, null, {
              session,
            }).sort({ createdAt: 1, _id: 1 });
            return;
          }

          const contactQuery: Record<string, unknown> = {
            ownerId,
            status: 'verified',
            revokedAt: null,
          };
          if (contactIds && contactIds.length > 0) {
            contactQuery._id = { $in: contactIds };
          }
          const contacts = await Contact.find(contactQuery, null, { session }).sort({ createdAt: 1 });

          if (contactIds && contacts.length !== contactIds.length) {
            throw new ServiceError(
              400,
              'All selected recipients must be verified contacts belonging to your account.',
              'UNVERIFIED_OR_MISSING_CONTACT',
            );
          }
          if (contacts.length === 0) {
            throw new ServiceError(
              400,
              'Verify at least one trusted contact before sending an alert.',
              'NO_VERIFIED_CONTACTS',
            );
          }

          const now = new Date();
          const [incident] = await Incident.create(
            [
              {
                ownerId,
                idempotencyKey,
                status: 'active',
                mode: 'rehearsal',
                recipientContactIds: contacts.map((c) => c._id),
                note: note?.trim() ? note.trim() : null,
              },
            ],
            { session },
          );

          const outboxDocs = contacts.map((contact) => {
            const rawAckToken = generateOpaqueToken();
            const rawOptOutToken = generateOpaqueToken();
            return {
              incidentId: incident._id,
              ownerId,
              contactId: contact._id,
              contactLabel: contact.label,
              channel: contact.channel,
              kind: 'alert' as const,
              state: 'Queued' as const,
              attempts: 0,
              nextAttemptAt: now,
              ackTokenHash: hashToken(rawAckToken),
              encryptedAckToken: encryptText(rawAckToken, crypto.encryptionKey),
              optOutTokenHash: hashToken(rawOptOutToken),
              encryptedOptOutToken: encryptText(rawOptOutToken, crypto.encryptionKey),
            };
          });

          createdDeliveries = await Delivery.create(outboxDocs, { session, ordered: true });
          createdIncident = incident;
        });
      } catch (err: unknown) {
        if (err instanceof ServiceError) throw err;
        const mongoErr = err as { code?: number };
        if (mongoErr?.code === 11000) {
          const winner = await Incident.findOne({ ownerId, idempotencyKey });
          if (winner) {
            const deliveries = await Delivery.find({ incidentId: winner._id, ownerId }).sort({
              createdAt: 1,
              _id: 1,
            });
            return { ...formatIncidentDto(winner, deliveries), idempotentReplay: true };
          }
        }
        throw err;
      } finally {
        await session.endSession();
      }

      return { ...formatIncidentDto(createdIncident!, createdDeliveries), idempotentReplay: false };
    },

    async cancelIncident(ownerId: string, incidentId: string) {
      if (!isObjectIdOrHexString(incidentId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }

      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const incident = await Incident.findOne({ _id: incidentId, ownerId }, null, { session });
          if (!incident) {
            throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
          }
          const now = new Date();
          if (!incident.cancelledAt) {
            incident.cancelledAt = now;
            incident.status = 'cancelled';
            await incident.save({ session });
          }

          await Delivery.updateMany(
            { incidentId: incident._id, ownerId, kind: 'alert', state: 'Queued' },
            {
              $set: {
                state: 'Cancelled',
                cancelledAt: now,
                leaseOwner: null,
                leaseExpiresAt: null,
                encryptedAckToken: null,
                reasonCode: 'INCIDENT_CANCELLED',
              },
            },
            { session },
          );

          await ShareGrant.updateMany(
            { incidentId: incident._id, ownerId, revokedAt: null },
            {
              $set: {
                revokedAt: now,
                encryptedPosition: null,
                positionAccuracyMeters: null,
                positionCapturedAt: null,
              },
            },
            { session },
          );

          const notifiedAlerts = await Delivery.find(
            {
              incidentId: incident._id,
              ownerId,
              kind: 'alert',
              state: { $in: ['Sent', 'Delivered', 'Acknowledged'] },
            },
            null,
            { session },
          );

          for (const alert of notifiedAlerts) {
            await Delivery.updateOne(
              {
                incidentId: incident._id,
                contactId: alert.contactId,
                channel: alert.channel,
                kind: 'cancellation',
              },
              {
                $setOnInsert: {
                  incidentId: incident._id,
                  ownerId: alert.ownerId,
                  contactId: alert.contactId,
                  contactLabel: alert.contactLabel,
                  channel: alert.channel,
                  kind: 'cancellation',
                  state: 'Queued',
                  attempts: 0,
                  nextAttemptAt: now,
                  leaseOwner: null,
                  leaseExpiresAt: null,
                  reasonCode: null,
                },
              },
              { upsert: true, session },
            );
          }
        });
      } finally {
        await session.endSession();
      }

      return getIncidentForOwner(ownerId, incidentId);
    },

    async processProviderWebhook(optionsWebhook: {
      timestampHeader?: string;
      signatureHeader?: string;
      rawBody?: Buffer;
      body: unknown;
      nowMs?: number;
    }) {
      const validSig = verifyWebhookSignature({
        timestampHeader: optionsWebhook.timestampHeader,
        signatureHeader: optionsWebhook.signatureHeader,
        rawBody: optionsWebhook.rawBody,
        secret: crypto.webhookSecret,
        nowMs: optionsWebhook.nowMs,
      });
      if (!validSig) {
        throw new ServiceError(401, 'Invalid or expired provider webhook signature.', 'INVALID_WEBHOOK_SIGNATURE');
      }

      const { error, value } = providerEventSchema.validate(optionsWebhook.body, { convert: false });
      if (error || !value) {
        throw new ServiceError(400, 'Invalid provider webhook payload.', 'INVALID_WEBHOOK_PAYLOAD');
      }

      const payload = value as {
        eventId: string;
        providerName: string;
        providerMessageId?: string;
        clientReference?: string;
        status: 'sent' | 'delivered' | 'failed';
        reasonCode?: string | null;
        occurredAt: string | Date;
      };
      const occurredAt = new Date(payload.occurredAt);

      const session = await mongoose.startSession();
      let outcome = { deduplicated: false, matched: false, state: null as string | null };

      try {
        await session.withTransaction(async () => {
          const duplicate = await ProviderEvent.findOne(
            { providerName: payload.providerName, eventId: payload.eventId },
            null,
            { session },
          );
          if (duplicate) {
            outcome = { deduplicated: true, matched: Boolean(duplicate.deliveryId), state: null };
            return;
          }

          let delivery: DeliveryRecord | null = null;
          if (payload.clientReference && isObjectIdOrHexString(payload.clientReference)) {
            delivery = await Delivery.findById(payload.clientReference, null, { session });
          }
          if (!delivery && payload.providerMessageId) {
            delivery = await Delivery.findOne(
              { providerName: payload.providerName, providerMessageId: payload.providerMessageId },
              null,
              { session },
            );
          }

          await ProviderEvent.create(
            [
              {
                providerName: payload.providerName,
                eventId: payload.eventId,
                deliveryId: delivery ? delivery._id : null,
                status: payload.status,
                occurredAt,
              },
            ],
            { session },
          );

          if (!delivery) {
            outcome = { deduplicated: false, matched: false, state: null };
            return;
          }

          const updates: Record<string, unknown> = {};
          if (!delivery.providerName) updates.providerName = payload.providerName;
          if (payload.providerMessageId && !delivery.providerMessageId) {
            updates.providerMessageId = payload.providerMessageId;
          }

          if (payload.status === 'sent') {
            if (!delivery.sentAt) updates.sentAt = occurredAt;
            if (delivery.state === 'Queued') {
              updates.state = 'Sent';
              updates.leaseOwner = null;
              updates.leaseExpiresAt = null;
              updates.encryptedAckToken = null;
            }
          } else if (payload.status === 'delivered') {
            if (!delivery.deliveredAt) updates.deliveredAt = occurredAt;
            if (delivery.state === 'Queued' || delivery.state === 'Sent') {
              updates.state = 'Delivered';
              updates.leaseOwner = null;
              updates.leaseExpiresAt = null;
              updates.encryptedAckToken = null;
              updates.reasonCode = null;
            }
          } else if (payload.status === 'failed') {
            if (!delivery.failedAt) updates.failedAt = occurredAt;
            if (payload.reasonCode && !delivery.reasonCode) updates.reasonCode = payload.reasonCode;
            if (delivery.state === 'Queued' || delivery.state === 'Sent') {
              updates.state = 'Failed';
              updates.leaseOwner = null;
              updates.leaseExpiresAt = null;
              updates.encryptedAckToken = null;
              updates.reasonCode = payload.reasonCode || 'PROVIDER_DELIVERY_FAILED';
            }
          }

          const nextState = (updates.state as string | undefined) || delivery.state;
          if (Object.keys(updates).length > 0) {
            await Delivery.updateOne({ _id: delivery._id }, { $set: updates }, { session });
          }

          outcome = { deduplicated: false, matched: true, state: nextState };
        });
      } catch (err: unknown) {
        if (err instanceof ServiceError) throw err;
        const mongoErr = err as { code?: number };
        if (mongoErr?.code === 11000) {
          return { deduplicated: true, matched: false, state: null };
        }
        throw err;
      } finally {
        await session.endSession();
      }

      return outcome;
    },

    async inspectRecipientAck(rawToken: string) {
      if (!rawToken || rawToken.length < 16 || rawToken.length > 256) return null;
      const delivery = await Delivery.findOne({ ackTokenHash: hashToken(rawToken), kind: 'alert' });
      if (!delivery) return null;

      const [incident, contact, senderName] = await Promise.all([
        Incident.findById(delivery.incidentId),
        Contact.findById(delivery.contactId),
        findSenderName(delivery.ownerId.toString()),
      ]);

      const now = new Date();
      const contactActive = Boolean(contact && contact.status === 'verified' && contact.revokedAt === null);
      const incidentActive = Boolean(incident && !incident.cancelledAt);
      const activeShare =
        contactActive && incidentActive
          ? await ShareGrant.findOne({
              incidentId: delivery.incidentId,
              contactId: delivery.contactId,
              revokedAt: null,
              expiresAt: { $gt: now },
            }).sort({ createdAt: -1 })
          : null;

      return {
        valid: true,
        state: delivery.state,
        contactLabel: delivery.contactLabel,
        senderName,
        cancelled: Boolean(incident?.cancelledAt || delivery.state === 'Cancelled'),
        contactRevoked: !contactActive,
        alreadyAcknowledged: delivery.state === 'Acknowledged',
        acknowledgedAt: delivery.acknowledgedAt,
        deliveredAt: delivery.deliveredAt,
        activeShareId: activeShare ? activeShare._id.toString() : null,
        shareExpiresAt: activeShare ? activeShare.expiresAt : null,
      };
    },

    async confirmRecipientAck(rawToken: string) {
      if (!rawToken || rawToken.length < 16 || rawToken.length > 256) {
        throw new ServiceError(404, 'Check-in link unavailable.', 'NOT_FOUND');
      }
      const tokenHash = hashToken(rawToken);
      const delivery = await Delivery.findOne({ ackTokenHash: tokenHash, kind: 'alert' });
      if (!delivery) {
        throw new ServiceError(404, 'Check-in link unavailable.', 'NOT_FOUND');
      }

      const [incident, contact] = await Promise.all([
        Incident.findById(delivery.incidentId),
        Contact.findById(delivery.contactId),
      ]);

      if (!contact || contact.status !== 'verified' || contact.revokedAt !== null) {
        throw new ServiceError(403, 'Contact access has been revoked or blocked.', 'CONTACT_REVOKED');
      }
      if (delivery.state === 'Cancelled' || incident?.cancelledAt) {
        throw new ServiceError(409, 'This check-in request has been cancelled by the sender.', 'INCIDENT_CANCELLED');
      }

      if (delivery.state === 'Acknowledged') {
        return {
          state: 'Acknowledged' as const,
          acknowledgedAt: delivery.acknowledgedAt,
          deliveredAt: delivery.deliveredAt,
        };
      }

      const now = new Date();
      const updated = await Delivery.findOneAndUpdate(
        {
          _id: delivery._id,
          state: { $in: ['Queued', 'Sent', 'Delivered'] },
        },
        {
          $set: {
            state: 'Acknowledged',
            acknowledgedAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
            encryptedAckToken: null,
          },
        },
        { returnDocument: 'after' },
      );

      if (!updated) {
        const refreshed = await Delivery.findById(delivery._id);
        if (refreshed?.state === 'Acknowledged') {
          return {
            state: 'Acknowledged' as const,
            acknowledgedAt: refreshed.acknowledgedAt,
            deliveredAt: refreshed.deliveredAt,
          };
        }
        throw new ServiceError(409, 'This check-in request can no longer be acknowledged.', 'ACK_UNAVAILABLE');
      }

      return {
        state: 'Acknowledged' as const,
        acknowledgedAt: updated.acknowledgedAt,
        deliveredAt: updated.deliveredAt,
      };
    },
  };
}
