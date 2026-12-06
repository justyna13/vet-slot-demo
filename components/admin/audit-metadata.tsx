import { useTranslations } from "next-intl";

type Change = { from: unknown; to: unknown };

const text = (value: unknown) =>
  value === null || value === undefined
    ? "—"
    : typeof value === "string"
      ? value
      : JSON.stringify(value);

function changesOf(metadata: unknown): [string, Change][] | null {
  const changes = (metadata as { changes?: unknown } | null)?.changes;
  if (!changes || typeof changes !== "object") return null;
  return Object.entries(changes as Record<string, Change>);
}

/**
 * Details of an audit entry: "field: before → after" for edits, otherwise
 * the stored JSON. Collapsed by default to keep the table short.
 */
export function AuditMetadata({ metadata }: { metadata: unknown }) {
  const t = useTranslations("admin.audit");
  if (
    metadata === null ||
    metadata === undefined ||
    (typeof metadata === "object" && Object.keys(metadata).length === 0)
  ) {
    return null;
  }
  const changes = changesOf(metadata);
  if (changes && changes.length === 0) {
    return (
      <span className="text-muted-foreground block text-xs">
        {t("noChanges")}
      </span>
    );
  }

  return (
    <details className="mt-1 text-xs">
      <summary className="text-primary cursor-pointer select-none">
        {t("details")}
      </summary>
      {changes ? (
        <ul className="mt-1 space-y-0.5">
          {changes.map(([field, change]) => (
            <li key={field}>
              <span className="font-mono">{field}</span>: {text(change?.from)} →{" "}
              {text(change?.to)}
            </li>
          ))}
        </ul>
      ) : (
        <pre className="bg-muted mt-1 max-w-md overflow-x-auto rounded p-2 break-all whitespace-pre-wrap">
          {JSON.stringify(metadata, null, 2)}
        </pre>
      )}
    </details>
  );
}
