/**
 * Mock client authentication.
 *
 * THIS IS NOT SECURITY. The demo credentials are in the bundle, so anyone can
 * read them. It exists so the portal's screens can be built and shown before
 * the backend is wired. Nothing real sits behind it.
 *
 * To go live, replace the bodies of `authenticate` and `restore` with calls to
 * NorthStar's existing portal auth (apps/api/src/routes/portalAuth.ts:
 * ClientContact login, httpOnly refresh cookie, must-change-password on first
 * sign-in). The session shape below already matches what the screens need.
 */

import { contacts } from "../mock/people";
import { userFromContact } from "../services/portalApi";
import type { PortalUser } from "../types";

export interface PortalSession {
  user: PortalUser;
  /** Opaque token. Mock: not a secret. Real: keep it in an httpOnly cookie, not storage. */
  token: string;
  activeClientId: string;
  expiresAt: number;
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthError";
  }
}

const SESSION_HOURS = 8;
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function authenticate(email: string, password: string): Promise<PortalSession> {
  await delay(700); // feel of a network round trip
  const contact = contacts.find((c) => c.email.toLowerCase() === email.trim().toLowerCase());
  // One message for both cases, so the form doesn't reveal which emails exist.
  if (!contact || contact.password !== password) {
    throw new AuthError("That email and password don't match a client account.");
  }
  return {
    user: userFromContact(contact),
    token: `mock.${contact.id}.${Date.now().toString(36)}`,
    activeClientId: contact.clientIds[0]!,
    expiresAt: Date.now() + SESSION_HOURS * 3_600_000,
  };
}

/** Rebuild a session from storage. Real version: GET /portal/me with the cookie. */
export function restore(stored: { contactId: string; activeClientId: string; expiresAt: number; token: string }): PortalSession | null {
  if (stored.expiresAt < Date.now()) return null;
  const contact = contacts.find((c) => c.id === stored.contactId);
  if (!contact) return null;
  const activeClientId = contact.clientIds.includes(stored.activeClientId) ? stored.activeClientId : contact.clientIds[0]!;
  return { user: userFromContact(contact), token: stored.token, activeClientId, expiresAt: stored.expiresAt };
}

/** Shown on the login screen. Demo accounts only. */
export const DEMO_ACCOUNTS = contacts.map((c) => ({
  email: c.email,
  password: c.password,
  name: c.name,
  company: c.company,
  brands: c.clientIds.length,
}));
