// Task 413: the Wi-Fi, outlets and quiet icons of redesign v2. The drawings are
// those of option B's mockups, and this is the only file that holds them.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// Restated here: these components take no types from the data code.
type Fact = "wifi" | "outlets" | "quiet";
type Size = "row" | "sheet";

const ORDER: readonly Fact[] = ["wifi", "outlets", "quiet"];

const FACTS: Record<Fact, { name: string; glyph: ReactNode }> = {
  wifi: {
    name: "Wi-Fi",
    glyph: (
      <>
        <path
          d="M2.5 9a14 14 0 0 1 19 0M6 12.8a9 9 0 0 1 12 0M9.4 16.4a4.2 4.2 0 0 1 5.2 0"
          strokeWidth="2.6"
        />
        <circle cx="12" cy="20" r="1.6" fill="currentColor" stroke="none" />
      </>
    ),
  },
  outlets: {
    name: "Outlets",
    glyph: (
      <>
        <path d="M9 2.5V7M15 2.5V7M12 17v4.5" />
        <path d="M6 7.5h12V11a6 6 0 0 1-12 0Z" fill="currentColor" />
      </>
    ),
  },
  quiet: {
    name: "Quiet",
    glyph: (
      <path
        d="M20.5 14.5A9 9 0 0 1 9.5 3.5a9 9 0 1 0 11 11Z"
        fill="currentColor"
      />
    ),
  },
};

/** The known facts among those given, each once, in the order they are shown. */
export function knownFacts(facts: readonly Fact[]): Fact[] {
  return ORDER.filter((fact) => facts.includes(fact));
}

export function FactIcon({
  fact,
  size = "row",
}: {
  fact: Fact;
  /** 22px in a row, 28px in the cafe sheet. */
  size?: Size;
}) {
  if (!ORDER.includes(fact)) return null;
  const { name, glyph } = FACTS[fact];
  const drawn = size === "sheet" ? 16 : 14;
  return (
    <span
      data-slot="fact-icon"
      role="img"
      aria-label={name}
      title={name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground",
        size === "sheet" ? "size-7" : "size-5.5",
      )}
    >
      <svg
        width={drawn}
        height={drawn}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {glyph}
      </svg>
    </span>
  );
}

/** The icons of the facts given; nothing at all when there is none. */
export function FactIcons({
  facts,
  size,
  className,
}: {
  facts: readonly Fact[];
  size?: Size;
  className?: string;
}) {
  const known = knownFacts(facts);
  if (known.length === 0) return null;
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {known.map((fact) => (
        <FactIcon key={fact} fact={fact} size={size} />
      ))}
    </span>
  );
}
