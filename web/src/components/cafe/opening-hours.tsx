// Task 312: the public cafe page's opening hours, the stored lines as they are.
// Day names and "open now" belong to opportunity 88, which replaces this.

export function OpeningHours({ lines }: { lines: string[] }) {
  return (
    <section className="flex min-w-0 flex-col gap-4">
      <h2 className="text-xl">Hours</h2>
      <ul className="flex flex-col gap-1">
        {lines.map((line, index) => (
          // The same line may be stored twice.
          <li key={index} className="wrap-anywhere">
            {line}
          </li>
        ))}
      </ul>
    </section>
  );
}
