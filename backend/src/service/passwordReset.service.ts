import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import { prisma } from '../utils/prismaClient.js';
import { HttpError } from '../utils/httpError.js';
import { passwordPolicyMessage, passwordProblems } from '../utils/passwordPolicy.js';
import { sendPasswordResetEmail } from './email.service.js';

const BCRYPT_ROUNDS = 12;
export const RESET_TOKEN_TTL_MINUTES = 30;
// Per account: at most one email a minute and five an hour (stops email bombing).
const MIN_SECONDS_BETWEEN_EMAILS = 60;
const MAX_EMAILS_PER_HOUR = 5;

const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

const INVALID_LINK = 'This reset link is invalid or has expired. Please request a new one.';

/**
 * Emails a single-use reset link if the account exists. Callers must respond the
 * same way whether or not it does, so this never reveals which emails are registered.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, name: true, email: true },
  });
  if (!user) return;

  const now = Date.now();
  const recent = await prisma.passwordResetToken.findMany({
    where: { userId: user.id, createdAt: { gte: new Date(now - 60 * 60 * 1000) } },
    select: { createdAt: true },
    orderBy: { createdAt: 'desc' },
  });
  const latest = recent[0];
  if (
    recent.length >= MAX_EMAILS_PER_HOUR ||
    (latest && now - latest.createdAt.getTime() < MIN_SECONDS_BETWEEN_EMAILS * 1000)
  ) {
    console.warn('[passwordReset] rate limited', { userId: user.id });
    return;
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(now + RESET_TOKEN_TTL_MINUTES * 60 * 1000);

  // Only the newest link works: retire any earlier unused ones.
  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date(now) },
    }),
    prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: hashToken(token), expiresAt },
    }),
  ]);

  const appBaseUrl = (process.env.FRONTEND_URL || process.env.APP_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  // Token goes in the fragment: browsers never send it to servers, so it stays out of access logs.
  const resetLink = `${appBaseUrl}/reset-password#token=${token}`;

  await sendPasswordResetEmail(user.email, user.name, resetLink, RESET_TOKEN_TTL_MINUTES);
  console.log('[passwordReset] link issued', { userId: user.id });
}

/** Sets a new password from a valid link, and signs the user out everywhere. */
export async function resetPasswordWithToken(token: string, password: string): Promise<void> {
  const problems = passwordProblems(password);
  if (problems.length > 0) {
    throw new HttpError(400, passwordPolicyMessage(problems));
  }

  const record = await prisma.passwordResetToken.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, userId: true, usedAt: true, expiresAt: true },
  });
  if (!record || record.usedAt || record.expiresAt.getTime() < Date.now()) {
    throw new HttpError(400, INVALID_LINK);
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  await prisma.$transaction(async (tx) => {
    // Conditional update: if two requests race with the same link, only one wins.
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1) {
      throw new HttpError(400, INVALID_LINK);
    }

    await tx.user.update({
      where: { id: record.userId },
      // tokenVersion bump revokes every existing session (and any stolen cookie).
      data: { passwordHash, tokenVersion: { increment: 1 } },
    });

    await tx.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
  });

  console.log('[passwordReset] password changed', { userId: record.userId });
}
