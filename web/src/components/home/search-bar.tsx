// Task 452: the search box floating on the home map. A plain GET form to "/",
// so it works without scripts and the search is in the address.
"use client";

import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

const CLEAR =
  "flex size-11 flex-none items-center justify-center rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function SearchBar({ q }: { q: string }) {
  const input = useRef<HTMLInputElement>(null);
  // Whether the box holds text that was typed since the search `q`.
  const [typed, setTyped] = useState({ q, any: q !== "" });
  const filled = typed.q === q ? typed.any : q !== "";

  return (
    <div className="fixed top-[max(0.75rem,env(safe-area-inset-top))] right-2.5 left-2.5 z-30 wide:top-5 wide:right-auto wide:left-5 wide:w-102">
      <form
        action="/"
        method="get"
        role="search"
        className="flex h-13 items-center gap-2.5 rounded-full bg-card pr-1 pl-4.5 text-card-foreground shadow-float has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring"
      >
        <Search aria-hidden className="size-4.5 flex-none" />
        {/* The key replaces the box when a link changes the search. */}
        <input
          key={q}
          ref={input}
          type="search"
          name="q"
          aria-label="Search cafes"
          placeholder="Search cafes"
          maxLength={200}
          defaultValue={q}
          onInput={(event) =>
            setTyped({ q, any: event.currentTarget.value !== "" })
          }
          className="h-full min-w-0 flex-1 bg-transparent text-md text-ellipsis outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
        />
        {q !== "" ? (
          <Link href="/" aria-label="Clear search" className={CLEAR}>
            <X aria-hidden className="size-4.5" />
          </Link>
        ) : filled ? (
          <button
            type="button"
            aria-label="Clear search"
            className={CLEAR}
            onClick={() => {
              input.current!.value = "";
              input.current!.focus();
              setTyped({ q, any: false });
            }}
          >
            <X aria-hidden className="size-4.5" />
          </button>
        ) : null}
      </form>
    </div>
  );
}
