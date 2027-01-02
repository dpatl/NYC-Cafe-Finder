// Task 458: asks the browser where the visitor is, on a press only. The place
// is handed to the caller and kept nowhere here: coordinates stay in the tab's
// memory, never in the address, a storage, a cookie, a log or a request.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { inNewYork } from "@/lib/home/near";

export type LocationFailure =
  "refused" | "unavailable" | "timeout" | "unsupported" | "outside";

export type LocationStatus = "idle" | "waiting" | LocationFailure;

/** Ours as well as the browser's, whose clock stands while its question is open. */
const GIVE_UP_AFTER = 10_000;

export function useLocation(onFound: (place: [number, number]) => void) {
  const [status, setStatus] = useState<LocationStatus>("idle");
  /** The last request that ended failed; only a success clears it. */
  const [failed, setFailed] = useState(false);
  /** The request waited for; an answer to any other changes nothing. */
  const waiting = useRef<{ timer: number } | null>(null);
  const found = useRef(onFound);
  useEffect(() => {
    found.current = onFound;
  }, [onFound]);

  /** Forgets the request waited for. */
  const drop = useCallback(() => {
    if (waiting.current === null) return;
    window.clearTimeout(waiting.current.timer);
    waiting.current = null;
  }, []);

  // A page that is left hears no more.
  useEffect(() => drop, [drop]);

  const locate = useCallback(() => {
    if (waiting.current !== null) return;
    if (window.isSecureContext === false || !navigator.geolocation) {
      setStatus("unsupported");
      setFailed(true);
      return;
    }
    const request = { timer: 0 };
    const answer = (next: LocationStatus): boolean => {
      if (waiting.current !== request) return false;
      drop();
      setStatus(next);
      setFailed(next !== "idle");
      return true;
    };
    request.timer = window.setTimeout(() => answer("timeout"), GIVE_UP_AFTER);
    waiting.current = request;
    setStatus("waiting");
    try {
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          const place: [number, number] = [coords.longitude, coords.latitude];
          if (!place.every(Number.isFinite)) answer("unavailable");
          else if (!inNewYork(place)) answer("outside");
          else if (answer("idle")) found.current(place);
        },
        ({ code }) =>
          answer(
            code === 1 ? "refused" : code === 3 ? "timeout" : "unavailable",
          ),
        { timeout: GIVE_UP_AFTER },
      );
    } catch {
      answer("unavailable");
    }
  }, [drop]);

  /** Gives up the request and takes the line away. */
  const stop = useCallback(() => {
    drop();
    setStatus("idle");
  }, [drop]);

  /** Takes a failure's line away; a request goes on. */
  const dismiss = useCallback(() => {
    if (waiting.current === null) setStatus("idle");
  }, []);

  return { status, failed, locate, stop, dismiss };
}
