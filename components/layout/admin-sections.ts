import {
  CalendarClock,
  ClipboardList,
  DoorOpen,
  ScrollText,
  Settings,
  Stethoscope,
  UserCog,
} from "lucide-react";

import type { NavItem } from "./nav-links";

/**
 * Sections of the admin panel, shared by the navigation (client) and the
 * start page (server); so not in a "use client" module.
 */
export const adminSections = [
  { href: "/admin/doctors", label: "adminDoctors", icon: Stethoscope },
  { href: "/admin/rooms", label: "adminRooms", icon: DoorOpen },
  { href: "/admin/visit-types", label: "adminVisitTypes", icon: ClipboardList },
  { href: "/admin/schedule", label: "adminSchedule", icon: CalendarClock },
  { href: "/admin/users", label: "adminUsers", icon: UserCog },
  { href: "/admin/settings", label: "adminSettings", icon: Settings },
  { href: "/admin/audit-log", label: "adminAuditLog", icon: ScrollText },
] as const satisfies readonly NavItem[];
