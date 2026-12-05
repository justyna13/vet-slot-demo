/**
 * Who performs a domain action. Services take this plain object instead of
 * a request or session (plan section 14). `clientId` is the actor's own
 * client profile and is required for the `client` role.
 */
export type ActorRole = "client" | "reception" | "admin";

export type Actor = {
  userId: string;
  role: ActorRole;
  clientId?: string;
};

export function isStaff(actor: Actor): boolean {
  return actor.role === "reception" || actor.role === "admin";
}
