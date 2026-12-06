import { getTranslations } from "next-intl/server";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Placeholder for a page that is loading: a heading bar and `rows` cards.
 * Screen readers hear one "loading" message instead of the skeletons.
 */
export async function PageSkeleton({ rows = 3 }: { rows?: number }) {
  const t = await getTranslations("common");

  return (
    <div aria-busy="true" className="space-y-6">
      <span className="sr-only" role="status">
        {t("loading")}
      </span>
      <div aria-hidden className="space-y-3">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <div aria-hidden className="space-y-3">
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton className="h-20 w-full" key={index} />
        ))}
      </div>
    </div>
  );
}
