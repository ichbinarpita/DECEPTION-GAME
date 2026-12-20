import { randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';

export interface GuestTokenPayload {
  sub: string;
  displayName: string;
  isGuest: boolean;
  kind: 'guest';
}

export interface ReconnectTokenPayload {
  sub: string;
  roomCode: string;
  displayName: string;
  kind: 'reconnect';
}

const DEFAULT_DEV_SECRET = randomBytes(32).toString('hex');

export function resolveJwtSecret(explicit?: string): string {
  if (explicit && explicit.length >= 16) return explicit;
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return process.env.JWT_SECRET;
  }
  return DEFAULT_DEV_SECRET;
}

export function signGuestToken(
  userId: string,
  displayName: string,
  secret: string
): string {
  const payload: GuestTokenPayload = {
    sub: userId,
    displayName,
    isGuest: true,
    kind: 'guest',
  };
  return jwt.sign(payload, secret, { expiresIn: '24h' });
}

export function verifyGuestToken(token: string, secret: string): GuestTokenPayload {
  const decoded = jwt.verify(token, secret) as Partial<GuestTokenPayload>;
  if (decoded.kind !== 'guest' || !decoded.sub || !decoded.displayName) {
    throw new Error('Invalid guest JWT payload');
  }
  return decoded as GuestTokenPayload;
}

export function signReconnectToken(
  userId: string,
  roomCode: string,
  displayName: string,
  secret: string
): string {
  const payload: ReconnectTokenPayload = {
    sub: userId,
    roomCode: roomCode.toUpperCase(),
    displayName,
    kind: 'reconnect',
  };
  return jwt.sign(payload, secret, { expiresIn: '2h' });
}

export function verifyReconnectToken(
  token: string,
  secret: string
): ReconnectTokenPayload {
  const decoded = jwt.verify(token, secret) as Partial<ReconnectTokenPayload>;
  if (decoded.kind !== 'reconnect' || !decoded.sub || !decoded.roomCode || !decoded.displayName) {
    throw new Error('Invalid reconnect JWT payload');
  }
  return decoded as ReconnectTokenPayload;
}
