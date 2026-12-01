import Joi from 'joi';
import { isObjectIdOrHexString } from 'mongoose';
import { Contact } from '../contacts/contactModels.js';
import { ServiceError } from '../security/authMiddleware.js';
import { Incident } from '../incidents/incidentModels.js';
import { Delivery } from '../outbox/deliveryModels.js';
import { ShareGrant, type ShareGrantRecord } from './shareModels.js';
import { decryptText, encryptText, generateOpaqueToken, hashToken, type CryptoConfig } from '../security/crypto.js';

const DEFAULT_SHARE_TTL_MINUTES = 15;
const PURGE_RETENTION_MS = 24 * 60 * 60 * 1000;

export const positionSchema = Joi.object({
  lat: Joi.number().min(-90).max(90).required(),
  lon: Joi.number().min(-180).max(180).required(),
  accuracy: Joi.number().min(0).max(100000).required(),
  capturedAt: Joi.string().isoDate().required(),
}).unknown(false);

export const createShareSchema = Joi.object({
  contactId: Joi.string().hex().length(24).required(),
  ttlMinutes: Joi.number().integer().min(1).max(60).optional(),
  precision: Joi.string().valid('exact', 'approximate').optional(),
  position: positionSchema.optional(),
}).unknown(false);

interface PositionInput {
  lat: number;
  lon: number;
  accuracy: number;
  capturedAt: string | Date;
}

function roundApprox(value: number): number {
  return Math.round(value * 100) / 100;
}

function encodePosition(position: PositionInput, precision: 'exact' | 'approximate', key: Buffer) {
  const lat = precision === 'approximate' ? roundApprox(position.lat) : position.lat;
  const lon = precision === 'approximate' ? roundApprox(position.lon) : position.lon;
  return encryptText(JSON.stringify({ lat, lon }), key);
}

function decodePosition(share: ShareGrantRecord, key: Buffer) {
  if (!share.encryptedPosition || share.positionCapturedAt === null || share.positionAccuracyMeters === null) {
    return null;
  }
  const coords = JSON.parse(decryptText(share.encryptedPosition, key)) as { lat: number; lon: number };
  return {
    lat: coords.lat,
    lon: coords.lon,
    accuracy: share.positionAccuracyMeters,
    capturedAt: share.positionCapturedAt,
    updatedAt: share.positionUpdatedAt,
  };
}

export function createShareService(options: {
  crypto: CryptoConfig;
  nowProvider?: () => Date;
}) {
  const { crypto } = options;
  const getNow = options.nowProvider || (() => new Date());

  return {
    async createShareGrant(
      ownerId: string,
      incidentId: string,
      input: {
        contactId: string;
        ttlMinutes?: number;
        precision?: 'exact' | 'approximate';
        position?: PositionInput;
      },
    ) {
      if (!isObjectIdOrHexString(incidentId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }

      const [incident, contact] = await Promise.all([
        Incident.findOne({ _id: incidentId, ownerId }),
        Contact.findOne({ _id: input.contactId, ownerId }),
      ]);

      if (!incident) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      if (incident.cancelledAt) {
        throw new ServiceError(409, 'Cannot share location for a cancelled incident.', 'INCIDENT_CANCELLED');
      }
      if (!contact || contact.status !== 'verified' || contact.revokedAt !== null) {
        throw new ServiceError(
          400,
          'Location can only be shared with an active verified contact.',
          'CONTACT_NOT_VERIFIED',
        );
      }

      const eligibleOnIncident = incident.recipientContactIds.some(
        (id) => id.toString() === contact._id.toString(),
      );
      if (!eligibleOnIncident) {
        throw new ServiceError(
          400,
          'Selected contact is not a recipient of this incident.',
          'CONTACT_NOT_RECIPIENT',
        );
      }

      const now = getNow();
      const ttlMinutes = input.ttlMinutes ?? DEFAULT_SHARE_TTL_MINUTES;
      const precision = input.precision ?? 'exact';
      const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);
      const purgeAt = new Date(expiresAt.getTime() + PURGE_RETENTION_MS);

      const viewerTokenHash = hashToken(generateOpaqueToken());
      const encryptedPosition = input.position
        ? encodePosition(input.position, precision, crypto.encryptionKey)
        : null;

      const share = await ShareGrant.create({
        ownerId: incident.ownerId,
        incidentId: incident._id,
        contactId: contact._id,
        contactLabel: contact.label,
        viewerTokenHash,
        precision,
        expiresAt,
        purgeAt,
        revokedAt: null,
        encryptedPosition,
        positionAccuracyMeters: input.position ? input.position.accuracy : null,
        positionCapturedAt: input.position ? new Date(input.position.capturedAt) : null,
        positionUpdatedAt: input.position ? now : null,
      });

      return {
        shareId: share._id.toString(),
        incidentId: share.incidentId.toString(),
        contactId: share.contactId.toString(),
        contactLabel: share.contactLabel,
        precision: share.precision,
        expiresAt: share.expiresAt,
        revokedAt: share.revokedAt,
        position: decodePosition(share, crypto.encryptionKey),
      };
    },

    async listIncidentShares(ownerId: string, incidentId: string) {
      if (!isObjectIdOrHexString(incidentId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const incident = await Incident.findOne({ _id: incidentId, ownerId });
      if (!incident) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const now = getNow();
      const shares = await ShareGrant.find({
        ownerId,
        incidentId,
        revokedAt: null,
        expiresAt: { $gt: now },
      }).sort({ createdAt: -1 });

      return shares.map((share) => ({
        shareId: share._id.toString(),
        incidentId: share.incidentId.toString(),
        contactId: share.contactId.toString(),
        contactLabel: share.contactLabel,
        precision: share.precision,
        expiresAt: share.expiresAt,
        position: decodePosition(share, crypto.encryptionKey),
      }));
    },

    async updateSharePosition(ownerId: string, shareId: string, position: PositionInput) {
      if (!isObjectIdOrHexString(shareId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const share = await ShareGrant.findOne({ _id: shareId, ownerId });
      if (!share) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }

      const now = getNow();
      if (share.revokedAt !== null || share.expiresAt.getTime() <= now.getTime()) {
        throw new ServiceError(410, 'Location share has expired or been revoked.', 'SHARE_INACTIVE');
      }

      const [incident, contact] = await Promise.all([
        Incident.findById(share.incidentId),
        Contact.findById(share.contactId),
      ]);
      if (!incident || incident.cancelledAt || !contact || contact.status !== 'verified' || contact.revokedAt !== null) {
        throw new ServiceError(410, 'Location share is no longer active.', 'SHARE_INACTIVE');
      }

      const encryptedPosition = encodePosition(position, share.precision, crypto.encryptionKey);
      const capturedAt = new Date(position.capturedAt);

      const updated = await ShareGrant.findOneAndUpdate(
        {
          _id: share._id,
          ownerId,
          revokedAt: null,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            encryptedPosition,
            positionAccuracyMeters: position.accuracy,
            positionCapturedAt: capturedAt,
            positionUpdatedAt: now,
          },
        },
        { returnDocument: 'after' },
      );

      if (!updated) {
        throw new ServiceError(410, 'Location share has expired or been revoked.', 'SHARE_INACTIVE');
      }

      return {
        shareId: updated._id.toString(),
        incidentId: updated.incidentId.toString(),
        contactId: updated.contactId.toString(),
        precision: updated.precision,
        expiresAt: updated.expiresAt,
        position: decodePosition(updated, crypto.encryptionKey),
      };
    },

    async readShare(optionsRead: { shareId: string; ownerId?: string; recipientToken?: string }) {
      const { shareId, ownerId, recipientToken } = optionsRead;
      if (!ownerId && !recipientToken) {
        throw new ServiceError(401, 'Authorization required to view shared location.', 'UNAUTHORIZED');
      }
      if (!isObjectIdOrHexString(shareId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }

      const share = await ShareGrant.findById(shareId);
      if (!share) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }

      let authorized = false;
      if (ownerId && share.ownerId.toString() === ownerId) {
        authorized = true;
      } else if (recipientToken) {
        const tokenHash = hashToken(recipientToken);
        if (share.viewerTokenHash === tokenHash) {
          authorized = true;
        } else {
          const matchingDelivery = await Delivery.exists({
            incidentId: share.incidentId,
            contactId: share.contactId,
            kind: 'alert',
            ackTokenHash: tokenHash,
          });
          authorized = Boolean(matchingDelivery);
        }
      }

      if (!authorized) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }

      const now = getNow();
      if (share.revokedAt !== null || share.expiresAt.getTime() <= now.getTime()) {
        throw new ServiceError(410, 'Location share has expired or been revoked.', 'SHARE_INACTIVE');
      }

      const [incident, contact] = await Promise.all([
        Incident.findById(share.incidentId),
        Contact.findById(share.contactId),
      ]);
      if (!incident || incident.cancelledAt || !contact || contact.status !== 'verified' || contact.revokedAt !== null) {
        throw new ServiceError(410, 'Location share has expired or been revoked.', 'SHARE_INACTIVE');
      }

      return {
        shareId: share._id.toString(),
        incidentId: share.incidentId.toString(),
        contactId: share.contactId.toString(),
        contactLabel: share.contactLabel,
        precision: share.precision,
        expiresAt: share.expiresAt,
        position: decodePosition(share, crypto.encryptionKey),
      };
    },

    async revokeShare(ownerId: string, shareId: string) {
      if (!isObjectIdOrHexString(shareId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const now = getNow();
      const share = await ShareGrant.findOneAndUpdate(
        { _id: shareId, ownerId },
        {
          $set: {
            revokedAt: now,
            encryptedPosition: null,
            positionAccuracyMeters: null,
            positionCapturedAt: null,
          },
        },
        { returnDocument: 'after' },
      );
      if (!share) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
    },
  };
}
