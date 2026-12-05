/** Account bans set by an admin (`POST /admin/users/{id}/ban`). */
import { prisma } from "../db/prisma";

/**
 * Whether the user is banned right now. An expired ban is lifted on the
 * spot, so the next sign-in works without an admin.
 */
export async function isBanActive(userId: string, now = new Date()) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { banned: true, banExpires: true },
  });
  if (!user?.banned) return false;
  if (user.banExpires && user.banExpires <= now) {
    await prisma.user.update({
      where: { id: userId },
      data: { banned: false, banReason: null, banExpires: null },
    });
    return false;
  }
  return true;
}
