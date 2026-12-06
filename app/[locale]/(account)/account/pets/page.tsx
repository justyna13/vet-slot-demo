import { PawPrint, Plus } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { z } from "zod";

import { PetFormDialog } from "@/components/account/pet-form-dialog";
import { PetList } from "@/components/account/pet-list";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/states/empty-state";
import { Button } from "@/components/ui/button";
import { requireClientActor } from "@/lib/page-auth";
import { petSchema } from "@/server/api/schemas";
import { listOwnPets } from "@/server/pets";

export default async function PetsPage() {
  const { actor } = await requireClientActor("/account/pets");
  const [t, pets] = await Promise.all([
    getTranslations("account"),
    listOwnPets(actor).then((rows) => z.array(petSchema).parse(rows)),
  ]);
  const addButton = (
    <PetFormDialog
      trigger={
        <Button>
          <Plus aria-hidden className="size-4" />
          {t("addPet")}
        </Button>
      }
    />
  );

  return (
    <div className="space-y-8">
      <PageHeader
        actions={pets.length > 0 ? addButton : undefined}
        description={t("petsPageIntro")}
        title={t("petsPageTitle")}
      />
      {pets.length > 0 ? (
        <PetList now={new Date()} pets={pets} />
      ) : (
        <EmptyState
          action={addButton}
          description={t("petsEmptyText")}
          icon={PawPrint}
          title={t("petsEmptyTitle")}
        />
      )}
    </div>
  );
}
