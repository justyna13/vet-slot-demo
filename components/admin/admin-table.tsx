import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type AdminTableProps = {
  /** Visible caption for screen readers (the page heading names it too). */
  caption: string;
  columns: { label: string; className?: string }[];
  children: ReactNode;
};

/** A plain data table that scrolls sideways on narrow screens. */
export function AdminTable({ caption, columns, children }: AdminTableProps) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/50 text-muted-foreground text-left">
          <tr>
            {columns.map((column) => (
              <th
                className={cn("px-4 py-2.5 font-medium", column.className)}
                key={column.label}
                scope="col"
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">{children}</tbody>
      </table>
    </div>
  );
}

/** Table cell with the table's padding. */
export function Cell({
  children,
  className,
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <td className={cn("px-4 py-2.5 align-middle", className)}>{children}</td>
  );
}
