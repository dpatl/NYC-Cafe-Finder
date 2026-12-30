import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// `md` is our own step of the type scale; without this, `text-md` would be
// read as a colour.
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["md"] } } });

/** Joins class names; later Tailwind classes win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
