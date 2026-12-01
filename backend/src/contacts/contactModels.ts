import { model, Schema, type Types } from 'mongoose';
import type { DeliveryChannel } from '../outbox/notificationProvider.js';

export type ContactStatus = 'pending' | 'verified' | 'blocked' | 'revoked';

export interface ContactRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  label: string;
  channel: DeliveryChannel;
  encryptedAddress: string;
  maskedAddress: string;
  channelDigest: string;
  status: ContactStatus;
  verifiedAt: Date | null;
  blockedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContactInvitationRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  contactId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  declinedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const contactSchema = new Schema<ContactRecord>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
    channel: { type: String, enum: ['email', 'sms'], required: true, immutable: true },
    encryptedAddress: { type: String, required: true },
    maskedAddress: { type: String, required: true, maxlength: 260 },
    channelDigest: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    status: {
      type: String,
      enum: ['pending', 'verified', 'blocked', 'revoked'],
      required: true,
      default: 'pending',
    },
    verifiedAt: { type: Date, default: null },
    blockedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { strict: 'throw', timestamps: true },
);

contactSchema.index({ ownerId: 1, channelDigest: 1 }, { unique: true });
contactSchema.index({ ownerId: 1, status: 1, revokedAt: 1 });

const contactInvitationSchema = new Schema<ContactInvitationRecord>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    contactId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    tokenHash: { type: String, required: true, unique: true, match: /^[a-f0-9]{64}$/ },
    expiresAt: { type: Date, required: true },
    acceptedAt: { type: Date, default: null },
    declinedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
  },
  { strict: 'throw', timestamps: true },
);

contactInvitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export const Contact = model<ContactRecord>('Contact', contactSchema);
export const ContactInvitation = model<ContactInvitationRecord>('ContactInvitation', contactInvitationSchema);
