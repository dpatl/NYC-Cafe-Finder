import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * A browser `<select>` styled like `Input`. Use it for plain filter menus:
 * it works from the keyboard and on touch with no extra script. `Select`
 * (Radix) is for menus that need custom content.
 */
function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      data-slot="native-select"
      className={cn(
        "h-9 w-full min-w-0 rounded-md border-2 border-input bg-background px-2 py-1 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { NativeSelect };
