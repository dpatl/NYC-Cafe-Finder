import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Unknown shadow names would be read as shadow colours.
const twMerge = extendTailwindMerge({
  extend: { theme: { shadow: ["float", "sheet"] } },
});

/** Joins class names; later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
