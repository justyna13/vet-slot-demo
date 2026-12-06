import { notFound } from "next/navigation";

/** Unknown paths below a locale render the localised `not-found.tsx`. */
export default function CatchAllPage() {
  notFound();
}
