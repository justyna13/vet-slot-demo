import { ChevronRight, PawPrint } from "lucide-react";

import { Link } from "@/i18n/navigation";

import { PetSummary } from "./pet-summary";

type PetListProps = {
  pets: {
    id: string;
    name: string;
    species: string;
    breed: string | null;
    birthDate: string | null;
  }[];
  now: Date;
  /** Where a row links to; the client area by default. */
  basePath?: string;
};

/** Pets as one list of links; the whole row opens the pet. */
export function PetList({
  pets,
  now,
  basePath = "/account/pets",
}: PetListProps) {
  return (
    <ul className="divide-y rounded-xl border">
      {pets.map((pet) => (
        <li key={pet.id}>
          <Link
            className="hover:bg-accent/60 focus-visible:ring-ring flex items-center gap-4 px-4 py-3 outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:ring-2 focus-visible:ring-inset"
            href={`${basePath}/${pet.id}`}
          >
            <span className="bg-secondary text-secondary-foreground rounded-full p-2">
              <PawPrint aria-hidden className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{pet.name}</span>
              <span className="text-muted-foreground block truncate text-sm">
                <PetSummary now={now} pet={pet} />
              </span>
            </span>
            <ChevronRight
              aria-hidden
              className="text-muted-foreground size-5"
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}
