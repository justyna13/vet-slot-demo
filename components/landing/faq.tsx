import { ChevronDown } from "lucide-react";

type FaqProps = { items: { question: string; answer: string }[] };

/** Native disclosure widgets: keyboard and screen reader support for free. */
export function Faq({ items }: FaqProps) {
  return (
    <div className="divide-y border-y">
      {items.map(({ question, answer }) => (
        <details className="group" key={question}>
          <summary className="hover:text-primary focus-visible:ring-ring flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-4 font-semibold outline-none focus-visible:ring-2 [&::-webkit-details-marker]:hidden">
            {question}
            <ChevronDown
              aria-hidden
              className="text-muted-foreground size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <p className="text-muted-foreground max-w-prose pb-5">{answer}</p>
        </details>
      ))}
    </div>
  );
}
