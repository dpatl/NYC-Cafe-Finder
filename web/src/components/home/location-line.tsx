// Task 458: the one line about the visitor's location, under the chip row. It
// is a polite live region that is always there, so that each new line is said.
// Only a failure is drawn: waiting shows on the chip, success on the map.

import type { LocationStatus } from "@/components/home/use-location";

const INSTEAD = "You can search a neighborhood instead.";

const FAILURES: Partial<Record<LocationStatus, string>> = {
  refused: "Your location was not shared.",
  unavailable: "Your location could not be found.",
  timeout: "Finding your location took too long.",
  unsupported: "This page cannot get your location here.",
  outside: "Your location is outside New York.",
};

export function LocationLine({
  status,
  centred,
}: {
  status: LocationStatus;
  /** The map is centered on the visitor. */
  centred: boolean;
}) {
  const failure = FAILURES[status];
  const said =
    status === "waiting"
      ? "Finding your location…"
      : centred
        ? "The map is centered on your location."
        : "";
  return (
    <div
      role="status"
      className="pointer-events-none fixed top-[calc(max(0.75rem,env(safe-area-inset-top))+6.5rem)] right-2.5 left-2.5 z-30 flex wide:top-18 wide:right-5 wide:left-111.5"
    >
      {failure ? (
        <p className="pointer-events-auto rounded-2xl bg-card px-4 py-2 text-sm text-card-foreground shadow-float">
          {failure} {INSTEAD}
        </p>
      ) : (
        <p className="sr-only">{said}</p>
      )}
    </div>
  );
}
