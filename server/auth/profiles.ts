import { writeAudit } from "../audit";
import { prisma } from "../db/prisma";

/**
 * Creates the `client_profiles` row for a self-registered client.
 * Registration requires accepting the privacy policy, so the acceptance time
 * is the creation time. Staff-created accounts (plan 7.9) write their own
 * profile in the same transaction; `createMany` + `skipDuplicates` keeps this
 * idempotent against that path and against retries.
 */
export async function ensureClientProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });

  if (user?.role !== "client") {
    return;
  }

  await prisma.clientProfile.createMany({
    data: [{ userId, privacyAcceptedAt: new Date() }],
    skipDuplicates: true,
  });
}

/**
 * Runs when a social account (Google, verified e-mail only) is linked to an
 * existing user whose e-mail was never verified. Google has just proven
 * ownership of the mailbox, so any password or session created before that
 * may belong to someone who registered this address without owning it
 * (pre-account-takeover). They are removed; the owner can set a password
 * later through "forgot password". Better Auth marks the e-mail verified
 * right after linking.
 */
export async function claimUnverifiedAccount(
  userId: string,
  providerId: string,
) {
  if (providerId === "credential") {
    return;
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { emailVerified: true },
  });

  if (!user || user.emailVerified) {
    return;
  }

  await prisma.$transaction(async (transaction) => {
    const removed = await transaction.account.deleteMany({
      where: { userId, providerId: "credential" },
    });
    await transaction.session.deleteMany({ where: { userId } });
    await writeAudit(transaction, {
      actorId: userId,
      action: "auth.unverified_account_claimed",
      entity: "user",
      entityId: userId,
      metadata: { providerId, removedPasswords: removed.count },
    });
  });
}
