import { model, Schema, type Types } from 'mongoose';
import type { DeliveryChannel, NotificationKind } from './notificationProvider.js';

export type DeliveryState = 'Queued' | 'Sent' | 'Delivered' | 'Acknowledged' | 'Failed' | 'Cancelled';
export type OutboxKind = Exclude<NotificationKind, 'invitation'>;

export interface DeliveryRecord {
  _id: Types.ObjectId;
  incidentId: Types.ObjectId;
  ownerId: Types.ObjectId;
  contactId: Types.ObjectId;
  contactLabel: string;
  channel: DeliveryChannel;
  kind: OutboxKind;
  state: DeliveryState;
  attempts: number;
  nextAttemptAt: Date;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  providerName: string | null;
  providerMessageId: string | null;
  reasonCode: string | null;
  ackTokenHash: string | null;
  encryptedAckToken: string | null;
  optOutTokenHash: string | null;
  encryptedOptOutToken: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
  acknowledgedAt: Date | null;
  failedAt: Date | null;
  cancelledAt: Date | null;
  quarantinedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProviderEventRecord {
  _id: Types.ObjectId;
  providerName: string;
  eventId: string;
  deliveryId: Types.ObjectId | null;
  status: 'sent' | 'delivered' | 'failed';
  occurredAt: Date;
  receivedAt: Date;
}

const deliverySchema = new Schema<DeliveryRecord>(
  {
    incidentId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    contactId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    contactLabel: { type: String, required: true, trim: true, maxlength: 80 },
    channel: { type: String, enum: ['email', 'sms'], required: true, immutable: true },
    kind: { type: String, enum: ['alert', 'cancellation'], required: true, immutable: true, default: 'alert' },
    state: {
      type: String,
      enum: ['Queued', 'Sent', 'Delivered', 'Acknowledged', 'Failed', 'Cancelled'],
      required: true,
      default: 'Queued',
    },
    attempts: { type: Number, required: true, default: 0, min: 0 },
    nextAttemptAt: { type: Date, required: true, default: () => new Date() },
    leaseOwner: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
    providerName: { type: String, default: null },
    providerMessageId: { type: String, default: null },
    reasonCode: { type: String, default: null, maxlength: 80 },
    ackTokenHash: { type: String, default: null },
    encryptedAckToken: { type: String, default: null },
    optOutTokenHash: { type: String, default: null },
    encryptedOptOutToken: { type: String, default: null },
    sentAt: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    acknowledgedAt: { type: Date, default: null },
    failedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    quarantinedAt: { type: Date, default: null },
  },
  { strict: 'throw', timestamps: true },
);

deliverySchema.index({ state: 1, nextAttemptAt: 1, leaseExpiresAt: 1 });
deliverySchema.index({ state: 1, createdAt: 1 });
deliverySchema.index({ incidentId: 1, contactId: 1, channel: 1, kind: 1 }, { unique: true });
deliverySchema.index(
  { providerName: 1, providerMessageId: 1 },
  { unique: true, partialFilterExpression: { providerMessageId: { $type: 'string' } } },
);
deliverySchema.index(
  { ackTokenHash: 1 },
  { unique: true, partialFilterExpression: { ackTokenHash: { $type: 'string' } } },
);
deliverySchema.index(
  { optOutTokenHash: 1 },
  { unique: true, partialFilterExpression: { optOutTokenHash: { $type: 'string' } } },
);

const providerEventSchema = new Schema<ProviderEventRecord>(
  {
    providerName: { type: String, required: true, immutable: true, maxlength: 64 },
    eventId: { type: String, required: true, immutable: true, maxlength: 128 },
    deliveryId: { type: Schema.Types.ObjectId, default: null },
    status: { type: String, enum: ['sent', 'delivered', 'failed'], required: true },
    occurredAt: { type: Date, required: true },
    receivedAt: { type: Date, required: true, default: () => new Date() },
  },
  { strict: 'throw' },
);

providerEventSchema.index({ providerName: 1, eventId: 1 }, { unique: true });

export const Delivery = model<DeliveryRecord>('Delivery', deliverySchema);
export const ProviderEvent = model<ProviderEventRecord>('ProviderEvent', providerEventSchema);
