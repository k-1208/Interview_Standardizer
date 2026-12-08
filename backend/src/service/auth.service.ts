import bcrypt from 'bcryptjs';
import { prisma } from '../utils/prismaClient.js';
import { HttpError } from '../utils/httpError.js';

import { signAuthToken } from '../config/auth.js';
import { passwordPolicyMessage, passwordProblems } from '../utils/passwordPolicy.js';

const BCRYPT_ROUNDS = 12;
// Compared against when the email doesn't exist, so login takes the same time
// whether or not an account exists (no user enumeration via timing).
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('timing-equaliser-not-a-real-password', BCRYPT_ROUNDS);

const assertPasswordPolicy = (password: string) => {
  const problems = passwordProblems(password);
  if (problems.length > 0) {
    throw new HttpError(400, passwordPolicyMessage(problems));
  }
};

// ─── Login ────────────────────────────────────────────────────────────────────

export async function loginUser(email: string, password: string) {
  const normalizedEmail = (email || '').toLowerCase().trim();
  const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  const valid = await bcrypt.compare(String(password ?? ''), user?.passwordHash ?? DUMMY_PASSWORD_HASH);
  if (!user || !valid) {
    throw new HttpError(401, 'Invalid credentials');
  }

  const token = signAuthToken({ userId: user.id, email: user.email, tv: user.tokenVersion });

  // Strip secrets before returning
  const { passwordHash: _removed, tokenVersion: _tv, ...safeUser } = user;
  return { user: safeUser, token };
}

// ─── Get current user ─────────────────────────────────────────────────────────

export async function getMe(userId: number) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      createdAt: true,
      workspaces: {
        select: {
          role: true,
          joinedAt: true,
          workspace: {
            select: { id: true, name: true, slug: true },
          },
        },
      },
    },
  });

  if (!user) {
    throw new HttpError(404, 'User not found');
  }

  return user;
}

// ─── Logout: revoke every token issued so far ────────────────────────────────

export async function revokeUserTokens(userId: number, tokenVersion: number) {
  // Only bump if the presented token is still current (idempotent for stale tokens).
  await prisma.user.updateMany({
    where: { id: userId, tokenVersion },
    data: { tokenVersion: { increment: 1 } },
  });
}
