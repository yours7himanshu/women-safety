import { model, Schema, type Types } from 'mongoose';

export type IncidentStatus = 'active' | 'cancelled';

export interface IncidentRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  idempotencyKey: string;
  status: IncidentStatus;
  mode: 'rehearsal';
  recipientContactIds: Types.ObjectId[];
  note: string | null;
  cancelledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const incidentSchema = new Schema<IncidentRecord>(
  {
    ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
    idempotencyKey: { type: String, required: true, immutable: true, minlength: 8, maxlength: 128 },
    status: { type: String, enum: ['active', 'cancelled'], required: true, default: 'active' },
    mode: { type: String, enum: ['rehearsal'], required: true, default: 'rehearsal' },
    recipientContactIds: [{ type: Schema.Types.ObjectId, required: true }],
    note: { type: String, default: null, maxlength: 200 },
    cancelledAt: { type: Date, default: null },
  },
  { strict: 'throw', timestamps: true },
);

incidentSchema.index({ ownerId: 1, idempotencyKey: 1 }, { unique: true });

export const Incident = model<IncidentRecord>('Incident', incidentSchema);
