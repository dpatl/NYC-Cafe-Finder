// Task 452: the search box floating on the home map. A plain GET form to "/",
// so it works without scripts and the search is in the address. With scripts
// the page takes the search itself and loads nothing (task 455).
"use client";

import { Search, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import {
  homeStateHref,
  readHomeState,
  type HomeState,
} from "@/lib/home/home-state";

const CLEAR =
  "flex size-11 flex-none items-center justify-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** The round face behind the cross, as in the b-search mockup. */
const CLEAR_FACE =
  "flex size-6 items-center justify-center rounded-full bg-muted";

interface SearchBarProps {
  /** The search of the address. */
  q: string;
  /** The chips turned on by tapping, which a search keeps. */
  tapped: HomeState["with"];
  /** Goes up when the box is to lose its text, also with the same search. */
  cleared: number;
  onSearch: (text: string) => void;
}

export function SearchBar({ q, tapped, cleared, onSearch }: SearchBarProps) {
  const input = useRef<HTMLInputElement>(null);
  // Whether the box holds text that was typed since the search `q`.
  const [typed, setTyped] = useState({ q, cleared, any: q !== "" });
  if (typed.q !== q || typed.cleared !== cleared) {
    setTyped({ q, cleared, any: q !== "" });
  }

  // The box is kept, so that it keeps the focus; only its text follows.
  useLayoutEffect(() => {
    if (input.current) input.current.value = q;
  }, [q, cleared]);

  return (
    <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-2.5 left-2.5 z-30 wide:top-5 wide:right-auto wide:left-5 wide:w-102">
      <form
        action="/"
        method="get"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          const box = input.current!;
          const text = box.value;
          // As it is read, also when that is the search of now.
          box.value = readHomeState({ q: text }).q;
          onSearch(text);
        }}
        className="flex h-13 items-center gap-2.5 rounded-full bg-card pr-1 pl-4.5 text-card-foreground shadow-float has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring"
      >
        <Search aria-hidden className="size-4.5 flex-none" />
        <input
          ref={input}
          type="search"
          name="q"
          aria-label="Search cafes"
          placeholder="Search cafes"
          maxLength={200}
          defaultValue={q}
          onInput={(event) =>
            setTyped({ q, cleared, any: event.currentTarget.value !== "" })
          }
          className="h-full min-w-0 flex-1 bg-transparent text-md text-ellipsis outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
        />
        {/* Without scripts a search keeps the chips of the address too. */}
        {tapped.length > 0 && (
          <input type="hidden" name="with" value={tapped.join(",")} />
        )}
        {q !== "" ? (
          <a
            href={homeStateHref({ q: "", with: tapped })}
            aria-label="Clear search"
            className={CLEAR}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              input.current!.focus();
              onSearch("");
            }}
          >
            <span className={CLEAR_FACE}>
              <X aria-hidden className="size-3.5" />
            </span>
          </a>
        ) : typed.any ? (
          <button
            type="button"
            aria-label="Clear search"
            className={CLEAR}
            onClick={() => {
              input.current!.value = "";
              input.current!.focus();
              setTyped({ q, cleared, any: false });
            }}
          >
            <span className={CLEAR_FACE}>
              <X aria-hidden className="size-3.5" />
            </span>
          </button>
        ) : null}
      </form>
    </div>
  );
}
