// Until the public cafe page is built, /cafes/<id> sends visitors on to the
// owner's page (task 307). The redirect is temporary (307), so no browser keeps
// it once the public page takes this address. It does not look the cafe up.
import { notFound, redirect } from "next/navigation";
import { parseEvidenceView } from "@/lib/cafes/by-source";
import { parseCafeId } from "@/lib/cafes/detail";

interface CafeRedirectProps {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CafeRedirect({
  params,
  searchParams,
}: CafeRedirectProps) {
  const id = parseCafeId((await params).id);
  if (id === null) notFound();
  const view = parseEvidenceView((await searchParams)?.view);
  redirect(`/admin/cafes/${id}${view === "source" ? "?view=source" : ""}`);
}
