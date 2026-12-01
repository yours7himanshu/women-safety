import { randomUUID } from 'node:crypto';
import Joi from 'joi';
import { isObjectIdOrHexString } from 'mongoose';
import { Contact } from '../contacts/contactModels.js';
import { ServiceError } from '../security/authMiddleware.js';
import { Journey, type JourneyRecord } from './journeyModels.js';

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

export const createJourneyBodySchema = Joi.object({
  label: Joi.string().trim().min(1).max(100).optional(),
  contactIds: Joi.array().items(Joi.string().hex().length(24)).min(1).max(20).unique().optional(),
  contactId: Joi.string().hex().length(24).optional(),
  durationMinutes: Joi.number().integer().min(1).max(720).optional(),
  dueAt: Joi.string().isoDate().optional(),
  gracePeriodSeconds: Joi.number().integer().min(0).max(3600).optional(),
}).unknown(false);

export const extendJourneyBodySchema = Joi.object({
  extraMinutes: Joi.number().integer().min(1).max(240).optional(),
  dueAt: Joi.string().isoDate().optional(),
}).unknown(false);

function formatJourneyDto(journey: JourneyRecord) {
  return {
    journeyId: journey._id.toString(),
    label: journey.label,
    contactIds: journey.contactIds.map((id) => id.toString()),
    dueAt: journey.dueAt.toISOString(),
    gracePeriodSeconds: journey.gracePeriodSeconds,
    graceDeadlineAt: journey.graceDeadlineAt.toISOString(),
    status: journey.status,
    escalationKey: journey.escalationKey,
    linkedIncidentId: journey.linkedIncidentId ? journey.linkedIncidentId.toString() : null,
    checkedInAt: journey.checkedInAt ? journey.checkedInAt.toISOString() : null,
    cancelledAt: journey.cancelledAt ? journey.cancelledAt.toISOString() : null,
    escalatedAt: journey.escalatedAt ? journey.escalatedAt.toISOString() : null,
    createdAt: journey.createdAt.toISOString(),
  };
}

export function createJourneyService(options: { nowProvider?: () => Date } = {}) {
  const getNow = options.nowProvider || (() => new Date());

  return {
    async listJourneys(ownerId: string) {
      const journeys = await Journey.find({ ownerId }).sort({ createdAt: -1 }).limit(20);
      return journeys.map(formatJourneyDto);
    },

    async getJourney(ownerId: string, journeyId: string) {
      if (!isObjectIdOrHexString(journeyId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const journey = await Journey.findOne({ _id: journeyId, ownerId });
      if (!journey) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      return formatJourneyDto(journey);
    },

    async createJourney(ownerId: string, rawBody: unknown) {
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

      const { error, value } = createJourneyBodySchema.validate(rawBody ?? {}, { convert: false });
      if (error || !value) {
        throw new ServiceError(400, 'Invalid journey parameters.', 'INVALID_JOURNEY_BODY');
      }

      const input = value as {
        label?: string;
        contactIds?: string[];
        contactId?: string;
        durationMinutes?: number;
        dueAt?: string;
        gracePeriodSeconds?: number;
      };

      const requestedIds = input.contactIds || (input.contactId ? [input.contactId] : undefined);
      const contactQuery: Record<string, unknown> = {
        ownerId,
        status: 'verified',
        revokedAt: null,
      };
      if (requestedIds) {
        contactQuery._id = { $in: requestedIds };
      }

      const contacts = await Contact.find(contactQuery).sort({ createdAt: 1 });
      if (requestedIds && contacts.length !== requestedIds.length) {
        throw new ServiceError(
          400,
          'All selected recipients must be verified contacts belonging to your account.',
          'UNVERIFIED_OR_MISSING_CONTACT',
        );
      }
      if (contacts.length === 0) {
        throw new ServiceError(
          400,
          'Verify at least one trusted contact before starting a check-in journey.',
          'NO_VERIFIED_CONTACTS',
        );
      }

      const now = getNow();
      let dueAt: Date;
      if (input.dueAt) {
        dueAt = new Date(input.dueAt);
        if (Number.isNaN(dueAt.getTime()) || dueAt.getTime() <= now.getTime()) {
          throw new ServiceError(400, 'Journey due time must be in the future.', 'INVALID_DUE_AT');
        }
      } else {
        const minutes = input.durationMinutes ?? 30;
        dueAt = new Date(now.getTime() + minutes * 60_000);
      }

      const gracePeriodSeconds = input.gracePeriodSeconds ?? 300;
      const graceDeadlineAt = new Date(dueAt.getTime() + gracePeriodSeconds * 1000);
      const escalationKey = `journey-${randomUUID()}`;

      const journey = await Journey.create({
        ownerId,
        contactIds: contacts.map((c) => c._id),
        label: input.label?.trim() || 'Safety check-in journey',
        dueAt,
        gracePeriodSeconds,
        graceDeadlineAt,
        status: 'active',
        escalationKey,
      });

      return formatJourneyDto(journey);
    },

    async checkInJourney(ownerId: string, journeyId: string) {
      if (!isObjectIdOrHexString(journeyId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const existing = await Journey.findOne({ _id: journeyId, ownerId });
      if (!existing) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      if (existing.status === 'checked_in') {
        return formatJourneyDto(existing);
      }
      if (existing.status !== 'active') {
        throw new ServiceError(
          409,
          `Journey cannot be checked in because it is already ${existing.status}.`,
          'JOURNEY_NOT_ACTIVE',
        );
      }

      const now = getNow();
      const updated = await Journey.findOneAndUpdate(
        { _id: existing._id, ownerId, status: 'active' },
        {
          $set: {
            status: 'checked_in',
            checkedInAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
          },
        },
        { returnDocument: 'after' },
      );

      if (!updated) {
        const current = await Journey.findById(existing._id);
        if (current?.status === 'checked_in') return formatJourneyDto(current);
        throw new ServiceError(409, 'Journey is no longer active.', 'JOURNEY_NOT_ACTIVE');
      }
      return formatJourneyDto(updated);
    },

    async extendJourney(ownerId: string, journeyId: string, rawBody: unknown) {
      if (!isObjectIdOrHexString(journeyId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const { error, value } = extendJourneyBodySchema.validate(rawBody ?? {}, { convert: false });
      if (error || !value) {
        throw new ServiceError(400, 'Provide valid extension minutes or dueAt.', 'INVALID_EXTEND_BODY');
      }
      const input = value as { extraMinutes?: number; dueAt?: string };

      const existing = await Journey.findOne({ _id: journeyId, ownerId });
      if (!existing) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      if (existing.status !== 'active') {
        throw new ServiceError(
          409,
          `Journey cannot be extended because it is already ${existing.status}.`,
          'JOURNEY_NOT_ACTIVE',
        );
      }

      const now = getNow();
      let nextDueAt: Date;
      if (input.dueAt) {
        nextDueAt = new Date(input.dueAt);
        if (Number.isNaN(nextDueAt.getTime()) || nextDueAt.getTime() <= now.getTime()) {
          throw new ServiceError(400, 'Extended due time must be in the future.', 'INVALID_DUE_AT');
        }
      } else {
        const extraMinutes = input.extraMinutes ?? 15;
        const baseMs = Math.max(now.getTime(), existing.dueAt.getTime());
        nextDueAt = new Date(baseMs + extraMinutes * 60_000);
      }

      const nextGraceDeadline = new Date(nextDueAt.getTime() + existing.gracePeriodSeconds * 1000);
      const updated = await Journey.findOneAndUpdate(
        { _id: existing._id, ownerId, status: 'active' },
        {
          $set: {
            dueAt: nextDueAt,
            graceDeadlineAt: nextGraceDeadline,
            leaseOwner: null,
            leaseExpiresAt: null,
          },
        },
        { returnDocument: 'after' },
      );

      if (!updated) {
        throw new ServiceError(409, 'Journey is no longer active.', 'JOURNEY_NOT_ACTIVE');
      }
      return formatJourneyDto(updated);
    },

    async cancelJourney(ownerId: string, journeyId: string) {
      if (!isObjectIdOrHexString(journeyId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const existing = await Journey.findOne({ _id: journeyId, ownerId });
      if (!existing) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      if (existing.status === 'cancelled') {
        return formatJourneyDto(existing);
      }
      if (existing.status !== 'active') {
        throw new ServiceError(
          409,
          `Journey cannot be cancelled because it is already ${existing.status}.`,
          'JOURNEY_NOT_ACTIVE',
        );
      }

      const now = getNow();
      const updated = await Journey.findOneAndUpdate(
        { _id: existing._id, ownerId, status: 'active' },
        {
          $set: {
            status: 'cancelled',
            cancelledAt: now,
            leaseOwner: null,
            leaseExpiresAt: null,
          },
        },
        { returnDocument: 'after' },
      );

      if (!updated) {
        const current = await Journey.findById(existing._id);
        if (current?.status === 'cancelled') return formatJourneyDto(current);
        throw new ServiceError(409, 'Journey is no longer active.', 'JOURNEY_NOT_ACTIVE');
      }
      return formatJourneyDto(updated);
    },
  };
}
