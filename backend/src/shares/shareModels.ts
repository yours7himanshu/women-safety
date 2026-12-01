import { model, Schema, type Types } from 'mongoose';

export type SharePrecision = 'exact' | 'approximate';

export interface ShareGrantRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  incidentId: Types.ObjectId;
  contactId: Types.ObjectId;
  contactLabel: string;
  viewerTokenHash: string;
  precision: SharePrecision;
  expiresAt: Date;
  purgeAt: Date;
  revokedAt: Date | null;
  encryptedPosition: string | null;
  positionAccuracyMeters: number | null;
  positionCapturedAt: Date | null;
  positionUpdatedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const shareGrantSchema = new Schema<ShareGrantRecord>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    incidentId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    contactId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    contactLabel: { type: String, required: true, trim: true, maxlength: 80 },
    viewerTokenHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    precision: { type: String, enum: ['exact', 'approximate'], required: true, default: 'exact' },
    expiresAt: { type: Date, required: true },
    purgeAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    encryptedPosition: { type: String, default: null },
    positionAccuracyMeters: { type: Number, default: null, min: 0 },
    positionCapturedAt: { type: Date, default: null },
    positionUpdatedAt: { type: Date, default: null },
  },
  { strict: 'throw', timestamps: true },
);

shareGrantSchema.index({ ownerId: 1, incidentId: 1, contactId: 1 });
shareGrantSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

export const ShareGrant = model<ShareGrantRecord>('ShareGrant', shareGrantSchema);
