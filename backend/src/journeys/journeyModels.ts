import { model, Schema, type Types } from 'mongoose';

export type JourneyStatus = 'active' | 'checked_in' | 'cancelled' | 'escalated';

export interface JourneyRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  contactIds: Types.ObjectId[];
  label: string;
  dueAt: Date;
  gracePeriodSeconds: number;
  graceDeadlineAt: Date;
  status: JourneyStatus;
  escalationKey: string;
  linkedIncidentId: Types.ObjectId | null;
  checkedInAt: Date | null;
  cancelledAt: Date | null;
  escalatedAt: Date | null;
  leaseOwner: string | null;
  leaseExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const journeySchema = new Schema<JourneyRecord>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    contactIds: [{ type: Schema.Types.ObjectId, required: true }],
    label: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
    dueAt: { type: Date, required: true },
    gracePeriodSeconds: { type: Number, required: true, min: 0, max: 3600 },
    graceDeadlineAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ['active', 'checked_in', 'cancelled', 'escalated'],
      required: true,
      default: 'active',
    },
    escalationKey: { type: String, required: true, immutable: true, maxlength: 128 },
    linkedIncidentId: { type: Schema.Types.ObjectId, default: null },
    checkedInAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    escalatedAt: { type: Date, default: null },
    leaseOwner: { type: String, default: null },
    leaseExpiresAt: { type: Date, default: null },
  },
  { strict: 'throw', timestamps: true },
);

journeySchema.index({ status: 1, dueAt: 1, graceDeadlineAt: 1, leaseExpiresAt: 1 });
journeySchema.index({ escalationKey: 1 }, { unique: true });
journeySchema.index({ ownerId: 1, createdAt: -1 });

export const Journey = model<JourneyRecord>('Journey', journeySchema);
