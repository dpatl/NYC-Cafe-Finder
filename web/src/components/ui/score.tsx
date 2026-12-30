// Task 413: a cafe's score out of 10. It shows the number it is given and
// computes none; anything but a whole number from 1 to 10 draws nothing.

/** True for a number that is shown: a whole one from 1 to 10. */
export function isScore(value: number | null): value is number {
  return value !== null && Number.isInteger(value) && value >= 1 && value <= 10;
}

export function Score({ value }: { value: number | null }) {
  if (!isScore(value)) return null;
  return (
    <span
      data-slot="score"
      role="img"
      aria-label={`Score ${value} out of 10`}
      className="inline-flex min-w-12 shrink-0 items-baseline justify-center rounded-md bg-secondary px-2 py-1.5 text-xs font-semibold text-secondary-foreground"
    >
      <span className="text-[21px] leading-[1.2]">{value}</span>/10
    </span>
  );
}
