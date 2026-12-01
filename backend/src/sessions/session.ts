import { createHash, randomUUID } from 'node:crypto';
import { model, Schema, Types } from 'mongoose';
import Joi from 'joi';

interface SessionRecord {
  _id: Types.ObjectId;
  ownerId: Types.ObjectId;
  refreshHash: string;
  generation: number;
  deviceLabel: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

interface Claims {
  sid: string;
  sub: string;
  generation?: number;
}

interface TokenCodec {
  sign(claims: Claims & { nonce?: string }): string;
  verify(token: string): unknown;
}

const Session = model<SessionRecord>('Session', new Schema<SessionRecord>({
  ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true, index: true },
  refreshHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  generation: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  deviceLabel: { type: String, required: true, maxlength: 80 },
  expiresAt: { type: Date, required: true, expires: 0 },
  revokedAt: { type: Date, default: null },
}, { strict: 'throw' }));

const objectId = Joi.string().hex().length(24).required();
const identity = Joi.object({ sid: objectId, sub: objectId }).unknown(true);
const rotation = identity.keys({ generation: Joi.number().integer().min(0).required() });
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSessionService(tokens: { access: TokenCodec; refresh: TokenCodec }, lifetime: number) {
  function verify(codec: TokenCodec, token: unknown, validator: Joi.ObjectSchema): Claims | null {
    if (typeof token !== 'string' || token.length > 2048) return null;
    try {
      const result = validator.validate(codec.verify(token), { convert: false });
      return result.error ? null : result.value;
    } catch {
      return null;
    }
  }

  function issue(sid: string, sub: string, generation: number) {
    return {
      access: tokens.access.sign({ sid, sub }),
      refresh: tokens.refresh.sign({ sid, sub, generation, nonce: randomUUID() }),
    };
  }

  function active(claims: Claims) {
    return { _id: claims.sid, ownerId: claims.sub, revokedAt: null, expiresAt: { $gt: new Date() } };
  }

  return {
    async create(ownerId: string, deviceLabel: string) {
      const id = new Types.ObjectId();
      const pair = issue(id.toString(), ownerId, 0);
      await Session.create({
        _id: id, ownerId, deviceLabel, generation: 0, refreshHash: hash(pair.refresh),
        expiresAt: new Date(Date.now() + lifetime * 1000),
      });
      return pair;
    },

    async authenticate(token: unknown) {
      const claims = verify(tokens.access, token, identity);
      return claims && await Session.exists(active(claims)) ? claims : null;
    },

    async rotate(token: unknown) {
      const claims = verify(tokens.refresh, token, rotation);
      if (!claims || claims.generation === undefined || typeof token !== 'string') return null;
      const generation = claims.generation + 1;
      const pair = issue(claims.sid, claims.sub, generation);
      const result = await Session.updateOne(
        { ...active(claims), generation: claims.generation, refreshHash: hash(token) },
        { $set: { generation, refreshHash: hash(pair.refresh) } },
      );
      if (result.modifiedCount) return pair;

      // A signed token from an older generation proves reuse. The whole device session is invalidated.
      await Session.updateOne(
        { ...active(claims), generation: { $gte: generation } },
        { $set: { revokedAt: new Date() } },
      );
      return null;
    },

    async logout(access: unknown, refresh: unknown) {
      const claims = verify(tokens.refresh, refresh, rotation) || verify(tokens.access, access, identity);
      if (claims) await Session.updateOne(active(claims), { $set: { revokedAt: new Date() } });
    },
  };
}

export { Session };
