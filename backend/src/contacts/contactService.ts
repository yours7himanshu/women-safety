import Joi from 'joi';
import mongoose, { isObjectIdOrHexString } from 'mongoose';
import { Contact, ContactInvitation, type ContactRecord } from './contactModels.js';
import { Delivery } from '../outbox/deliveryModels.js';
import { ShareGrant } from '../shares/shareModels.js';
import {
  computeLookupDigest,
  encryptText,
  generateOpaqueToken,
  hashToken,
  type CryptoConfig,
} from '../security/crypto.js';
import { ServiceError } from '../security/authMiddleware.js';
import type { DeliveryChannel, ProviderRegistry } from '../outbox/notificationProvider.js';

const INVITATION_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVE_CONTACTS_PER_OWNER = 20;

const labelSchema = Joi.string().trim().min(1).max(80).required();
const channelSchema = Joi.string().valid('email', 'sms').required();
const emailSchema = Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required();

export const createContactBodySchema = Joi.object({
  label: labelSchema,
  channel: channelSchema,
  address: Joi.string().trim().min(3).max(254).required(),
}).unknown(false);

export const tokenBodySchema = Joi.object({
  token: Joi.string().trim().min(16).max(256).required(),
}).unknown(false);

export function normalizeAndMaskContact(
  channel: DeliveryChannel,
  rawAddress: string,
): { normalized: string; maskedAddress: string } | null {
  if (channel === 'email') {
    const { error, value } = emailSchema.validate(rawAddress);
    if (error || typeof value !== 'string') return null;
    const atIdx = value.indexOf('@');
    const local = value.slice(0, atIdx);
    const domain = value.slice(atIdx + 1);
    const maskedLocal =
      local.length <= 2 ? `${local[0]}***` : `${local[0]}***${local[local.length - 1]}`;
    return { normalized: value, maskedAddress: `${maskedLocal}@${domain}` };
  }

  const compact = rawAddress.trim().replace(/[\s()-]/g, '');
  let normalized = compact;
  if (/^[6-9]\d{9}$/.test(compact)) {
    normalized = `+91${compact}`;
  } else if (/^0[6-9]\d{9}$/.test(compact)) {
    normalized = `+91${compact.slice(1)}`;
  } else if (/^91[6-9]\d{9}$/.test(compact)) {
    normalized = `+${compact}`;
  }

  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) return null;
  return {
    normalized,
    maskedAddress: `******${normalized.slice(-4)}`,
  };
}

export function formatContactDto(contact: ContactRecord) {
  return {
    id: contact._id.toString(),
    label: contact.label,
    channel: contact.channel,
    maskedAddress: contact.maskedAddress,
    status: contact.status,
    verifiedAt: contact.verifiedAt,
    blockedAt: contact.blockedAt,
    createdAt: contact.createdAt,
  };
}

async function revokeContactAccessInSession(
  ownerId: mongoose.Types.ObjectId,
  contactId: mongoose.Types.ObjectId,
  now: Date,
  reasonCode: string,
  session: mongoose.ClientSession,
) {
  await ContactInvitation.updateMany(
    { ownerId, contactId, acceptedAt: null, declinedAt: null, revokedAt: null },
    { $set: { revokedAt: now } },
    { session },
  );
  await ShareGrant.updateMany(
    { ownerId, contactId, revokedAt: null },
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
  await Delivery.updateMany(
    { ownerId, contactId, state: 'Queued' },
    {
      $set: {
        state: 'Cancelled',
        cancelledAt: now,
        leaseOwner: null,
        leaseExpiresAt: null,
        reasonCode,
      },
    },
    { session },
  );
}

export function createContactService(options: {
  crypto: CryptoConfig;
  providers: ProviderRegistry;
  appBaseUrl: string;
}) {
  const { crypto, providers, appBaseUrl } = options;

  return {
    async listContacts(ownerId: string) {
      const contacts = await Contact.find({
        ownerId,
        revokedAt: null,
        status: { $in: ['pending', 'verified', 'blocked'] },
      }).sort({ createdAt: 1 });
      return contacts.map(formatContactDto);
    },

    async createContact(
      ownerId: string,
      input: { label: string; channel: DeliveryChannel; address: string },
    ) {
      const parsed = normalizeAndMaskContact(input.channel, input.address);
      if (!parsed) {
        throw new ServiceError(
          400,
          input.channel === 'email'
            ? 'Enter a valid email address.'
            : 'Enter a valid Indian mobile number or E.164 phone number.',
          'INVALID_CONTACT_ADDRESS',
        );
      }

      const channelDigest = computeLookupDigest(`${input.channel}:${parsed.normalized}`, crypto.digestKey);
      const encryptedAddress = encryptText(parsed.normalized, crypto.encryptionKey);
      const rawInviteToken = generateOpaqueToken();
      const tokenHash = hashToken(rawInviteToken);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + INVITATION_TTL_MS);

      const session = await mongoose.startSession();
      let savedContact: ContactRecord | null = null;
      let createdInvitationId: mongoose.Types.ObjectId | null = null;
      let createdFreshContact = false;

      try {
        await session.withTransaction(async () => {
          const activeCount = await Contact.countDocuments(
            { ownerId, revokedAt: null, status: { $in: ['pending', 'verified', 'blocked'] } },
            { session },
          );
          const existing = await Contact.findOne({ ownerId, channelDigest }, null, { session });

          if (existing) {
            if (existing.status === 'blocked') {
              throw new ServiceError(409, 'Invitations to this contact are blocked.', 'CONTACT_BLOCKED');
            }
            if (existing.revokedAt === null && (existing.status === 'pending' || existing.status === 'verified')) {
              throw new ServiceError(409, 'This contact already exists.', 'CONTACT_EXISTS');
            }
            if (activeCount >= MAX_ACTIVE_CONTACTS_PER_OWNER) {
              throw new ServiceError(400, 'Maximum trusted contact limit reached.', 'CONTACT_LIMIT_REACHED');
            }
            existing.label = input.label;
            existing.encryptedAddress = encryptedAddress;
            existing.maskedAddress = parsed.maskedAddress;
            existing.status = 'pending';
            existing.verifiedAt = null;
            existing.blockedAt = null;
            existing.revokedAt = null;
            await existing.save({ session });
            savedContact = existing;
          } else {
            if (activeCount >= MAX_ACTIVE_CONTACTS_PER_OWNER) {
              throw new ServiceError(400, 'Maximum trusted contact limit reached.', 'CONTACT_LIMIT_REACHED');
            }
            const [created] = await Contact.create(
              [
                {
                  ownerId,
                  label: input.label,
                  channel: input.channel,
                  encryptedAddress,
                  maskedAddress: parsed.maskedAddress,
                  channelDigest,
                  status: 'pending',
                },
              ],
              { session },
            );
            savedContact = created;
            createdFreshContact = true;
          }

          await ContactInvitation.updateMany(
            { ownerId, contactId: savedContact!._id, acceptedAt: null, declinedAt: null, revokedAt: null },
            { $set: { revokedAt: now } },
            { session },
          );

          const [invitation] = await ContactInvitation.create(
            [
              {
                ownerId,
                contactId: savedContact!._id,
                tokenHash,
                expiresAt,
              },
            ],
            { session },
          );
          createdInvitationId = invitation._id;
        });
      } catch (err: unknown) {
        if (err instanceof ServiceError) throw err;
        const mongoErr = err as { code?: number };
        if (mongoErr?.code === 11000) {
          throw new ServiceError(409, 'This contact already exists.', 'CONTACT_EXISTS');
        }
        throw err;
      } finally {
        await session.endSession();
      }

      const contactDoc = savedContact!;
      const inviteUrl = `${appBaseUrl}/invite/${rawInviteToken}`;

      try {
        await providers[input.channel].send({
          clientReference: createdInvitationId!.toString(),
          to: parsed.normalized,
          channel: input.channel,
          kind: 'invitation',
          subject: 'ProtectHerZone Rehearsal: Trusted contact invitation',
          text:
            `You were listed under "${contactDoc.label}" as a trusted contact in ProtectHerZone (Rehearsal / Demo Mode). ` +
            `No alerts or location data are shared unless you accept within 24 hours. Review or block: ${inviteUrl}`,
        });
      } catch {
        // Compensate if initial invitation dispatch failed so un-notified pending invites do not linger.
        const rollbackSession = await mongoose.startSession();
        try {
          await rollbackSession.withTransaction(async () => {
            await ContactInvitation.updateOne(
              { _id: createdInvitationId },
              { $set: { revokedAt: new Date() } },
              { session: rollbackSession },
            );
            if (createdFreshContact) {
              await Contact.deleteOne({ _id: contactDoc._id, status: 'pending' }, { session: rollbackSession });
            } else {
              await Contact.updateOne(
                { _id: contactDoc._id, status: 'pending' },
                { $set: { status: 'revoked', revokedAt: new Date() } },
                { session: rollbackSession },
              );
            }
          });
        } finally {
          await rollbackSession.endSession();
        }
        throw new ServiceError(
          502,
          'Could not send the contact invitation on that channel.',
          'INVITATION_DISPATCH_FAILED',
        );
      }

      return {
        contact: formatContactDto(contactDoc),
        invitation: {
          expiresAt,
          dispatched: true,
        },
      };
    },

    async revokeContact(ownerId: string, contactId: string) {
      if (!isObjectIdOrHexString(contactId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const contact = await Contact.findOne({ _id: contactId, ownerId, revokedAt: null }, null, { session });
          if (!contact) {
            throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
          }
          const now = new Date();
          if (contact.status !== 'blocked') {
            contact.status = 'revoked';
          }
          contact.revokedAt = now;
          await contact.save({ session });
          await revokeContactAccessInSession(contact.ownerId, contact._id, now, 'CONTACT_REVOKED', session);
        });
      } finally {
        await session.endSession();
      }
    },

    async blockContactByOwner(ownerId: string, contactId: string) {
      if (!isObjectIdOrHexString(contactId)) {
        throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
      }
      const session = await mongoose.startSession();
      let updatedContact: ContactRecord | null = null;
      try {
        await session.withTransaction(async () => {
          const contact = await Contact.findOne({ _id: contactId, ownerId, revokedAt: null }, null, { session });
          if (!contact) {
            throw new ServiceError(404, 'Resource unavailable', 'NOT_FOUND');
          }
          const now = new Date();
          contact.status = 'blocked';
          contact.blockedAt = contact.blockedAt || now;
          await contact.save({ session });
          await revokeContactAccessInSession(contact.ownerId, contact._id, now, 'CONTACT_BLOCKED', session);
          updatedContact = contact;
        });
      } finally {
        await session.endSession();
      }
      return formatContactDto(updatedContact!);
    },

    async inspectInvitation(rawToken: string) {
      const tokenHash = hashToken(rawToken);
      const invitation = await ContactInvitation.findOne({ tokenHash });
      if (!invitation) {
        return { valid: false, expired: false, used: false };
      }
      const now = new Date();
      const expired = invitation.expiresAt.getTime() <= now.getTime();
      const used = Boolean(invitation.acceptedAt || invitation.declinedAt || invitation.revokedAt);
      const contact = await Contact.findOne({ _id: invitation.contactId, ownerId: invitation.ownerId });
      if (!contact || contact.revokedAt !== null || contact.status !== 'pending') {
        return { valid: false, expired, used: true };
      }
      return {
        valid: !expired && !used,
        expired,
        used,
        contactLabel: contact.label,
        channel: contact.channel,
        expiresAt: invitation.expiresAt,
      };
    },

    async acceptInvitation(rawToken: string) {
      const tokenHash = hashToken(rawToken);
      const now = new Date();
      const session = await mongoose.startSession();
      let result: { status: 'verified'; contactLabel: string; verifiedAt: Date } | null = null;
      try {
        await session.withTransaction(async () => {
          const invitation = await ContactInvitation.findOneAndUpdate(
            {
              tokenHash,
              acceptedAt: null,
              declinedAt: null,
              revokedAt: null,
              expiresAt: { $gt: now },
            },
            { $set: { acceptedAt: now } },
            { session, returnDocument: 'after' },
          );
          if (!invitation) {
            throw new ServiceError(400, 'Invitation is invalid, already used, or expired.', 'INVALID_INVITATION');
          }
          const contact = await Contact.findOneAndUpdate(
            { _id: invitation.contactId, ownerId: invitation.ownerId, status: 'pending', revokedAt: null },
            { $set: { status: 'verified', verifiedAt: now } },
            { session, returnDocument: 'after' },
          );
          if (!contact) {
            throw new ServiceError(400, 'Invitation is no longer valid.', 'INVALID_INVITATION');
          }
          result = {
            status: 'verified',
            contactLabel: contact.label,
            verifiedAt: now,
          };
        });
      } finally {
        await session.endSession();
      }
      return result!;
    },

    async blockInvitation(rawToken: string) {
      const tokenHash = hashToken(rawToken);
      const now = new Date();
      const session = await mongoose.startSession();
      let result: { status: 'blocked'; contactLabel: string } | null = null;
      try {
        await session.withTransaction(async () => {
          const invitation = await ContactInvitation.findOneAndUpdate(
            {
              tokenHash,
              acceptedAt: null,
              declinedAt: null,
              revokedAt: null,
              expiresAt: { $gt: now },
            },
            { $set: { declinedAt: now } },
            { session, returnDocument: 'after' },
          );
          if (!invitation) {
            throw new ServiceError(400, 'Invitation is invalid, already used, or expired.', 'INVALID_INVITATION');
          }
          const contact = await Contact.findOneAndUpdate(
            { _id: invitation.contactId, ownerId: invitation.ownerId },
            { $set: { status: 'blocked', blockedAt: now, revokedAt: null } },
            { session, returnDocument: 'after' },
          );
          if (!contact) {
            throw new ServiceError(400, 'Contact unavailable.', 'INVALID_INVITATION');
          }
          await revokeContactAccessInSession(contact.ownerId, contact._id, now, 'CONTACT_BLOCKED', session);
          result = {
            status: 'blocked',
            contactLabel: contact.label,
          };
        });
      } finally {
        await session.endSession();
      }
      return result!;
    },

    async optOutByToken(rawToken: string) {
      const tokenHash = hashToken(rawToken);
      const now = new Date();
      const session = await mongoose.startSession();
      let result: { status: 'blocked'; contactLabel: string } | null = null;

      try {
        await session.withTransaction(async () => {
          let ownerId: mongoose.Types.ObjectId | null = null;
          let contactId: mongoose.Types.ObjectId | null = null;

          const delivery = await Delivery.findOne(
            { $or: [{ optOutTokenHash: tokenHash }, { ackTokenHash: tokenHash }] },
            null,
            { session },
          );
          if (delivery) {
            ownerId = delivery.ownerId;
            contactId = delivery.contactId;
          } else {
            const invitation = await ContactInvitation.findOne(
              { tokenHash, revokedAt: null, expiresAt: { $gt: now } },
              null,
              { session },
            );
            if (invitation) {
              ownerId = invitation.ownerId;
              contactId = invitation.contactId;
              if (!invitation.acceptedAt && !invitation.declinedAt) {
                invitation.declinedAt = now;
                await invitation.save({ session });
              }
            }
          }

          if (!ownerId || !contactId) {
            throw new ServiceError(400, 'Opt-out link is invalid or expired.', 'INVALID_OPT_OUT');
          }

          const contact = await Contact.findOneAndUpdate(
            { _id: contactId, ownerId },
            { $set: { status: 'blocked', blockedAt: now, revokedAt: null } },
            { session, returnDocument: 'after' },
          );
          if (!contact) {
            throw new ServiceError(400, 'Opt-out link is invalid.', 'INVALID_OPT_OUT');
          }
          await revokeContactAccessInSession(ownerId, contactId, now, 'CONTACT_OPT_OUT', session);
          result = { status: 'blocked', contactLabel: contact.label };
        });
      } finally {
        await session.endSession();
      }
      return result!;
    },
  };
}
