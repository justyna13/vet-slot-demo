import { useTranslations } from "next-intl";

import { petAge } from "@/lib/pets";

type PetSummaryProps = {
  pet: { species: string; breed: string | null; birthDate: string | null };
  now: Date;
};

/** "Pies, labrador, 3 lata": species, breed and age when known. */
export function PetSummary({ pet, now }: PetSummaryProps) {
  const t = useTranslations("account");
  const parts = [t(`species.${pet.species}`)];
  if (pet.breed) parts.push(pet.breed);
  if (pet.birthDate) {
    const age = petAge(pet.birthDate, now);
    parts.push(
      "years" in age
        ? t("ageYears", { years: age.years })
        : t("ageMonths", { months: age.months }),
    );
  }
  return <>{parts.join(", ")}</>;
}
