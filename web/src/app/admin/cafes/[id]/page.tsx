import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { EvidenceBySource } from "@/components/cafes/evidence-by-source";
import { EvidenceList } from "@/components/cafes/EvidenceList";
import { MarkBadges } from "@/components/cafes/mark-badges";
import { MentionMatchInfo } from "@/components/cafes/MentionMatchInfo";
import { ShowOnMapLink } from "@/components/cafes/show-on-map-link";
import { ConflictsPanel } from "@/components/conflicts/conflicts-panel";
import { DataSourceProblem } from "@/components/data-source-problem";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import {
  evidenceBySource,
  parseEvidenceView,
  type EvidenceView,
} from "@/lib/cafes/by-source";
import {
  attributeLabel,
  cafeDetail,
  parseCafeId,
  type CafeDetail,
} from "@/lib/cafes/detail";
import { computeConflicts } from "@/lib/conflicts";
import { getDataset } from "@/lib/data";
import { evidenceRows } from "@/lib/data/derive";
import type { Dataset } from "@/lib/data/types";

// Rendered on each request, never at build time, as `/cafes` is: the data
// must come from the running server's CAFE_DATA_SOURCE.
export const dynamic = "force-dynamic";

/**
 * The dataset, or the message of a data source problem. The check is on
 * `name`, as in `error.tsx`. Any other failure is not caught.
 */
async function loadDataset(): Promise<Dataset | { problem: string }> {
  try {
    return await getDataset();
  } catch (error) {
    if (error instanceof Error && error.name === "DataSourceError") {
      return { problem: error.message };
    }
    throw error;
  }
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

/** One mark of the header: its name, then the badge and what explains it. */
function Mark({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <dt className="text-sm font-semibold">{label} </dt>
      <dd className="flex flex-col items-start gap-2 text-sm">{children}</dd>
    </div>
  );
}

/** The three marks, each with the note that says where it comes from. */
function MarksHeader({ detail }: { detail: CafeDetail }) {
  const { cafe, sections } = detail;
  const workQuotes = sections.work_friendly.evidence.length;
  const reason = (sections.match_exclude.reason ?? "").trim();
  return (
    <Card>
      <CardContent>
        <dl className="grid gap-6 md:grid-cols-3">
          <Mark label="Category">
            <span className="flex flex-wrap items-center gap-2">
              <MarkBadges cafe={cafe} mark="category" />{" "}
              <span className="text-muted-foreground">
                {cafe.category === null
                  ? `no category in place data (${sections.category.source})`
                  : `no recorded evidence; from place data (${sections.category.source})`}
              </span>
            </span>
          </Mark>
          <Mark label="Work friendly">
            <MarkBadges cafe={cafe} mark="work_friendly" />{" "}
            <span className="text-muted-foreground">
              {workQuotes === 0
                ? "no quotes about working here"
                : `${plural(workQuotes, "quote", "quotes")} about working here, below`}
            </span>
          </Mark>
          <Mark label="Match exclude">
            <MarkBadges cafe={cafe} mark="match_exclude" />{" "}
            {cafe.match_exclude === null ? null : reason === "" ? (
              <span className="text-muted-foreground">no reason recorded</span>
            ) : (
              <span>{reason}</span>
            )}
          </Mark>
        </dl>
      </CardContent>
    </Card>
  );
}

/** A titled block of the page; `aside` sits beside the heading. */
function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="text-xl">{title}</h2>
        {aside === undefined ? null : (
          <p className="text-sm text-muted-foreground">{aside}</p>
        )}
      </div>
      {children}
    </section>
  );
}

/** The evidence by attribute: the work-friendly quotes, then the rest. */
function AttributeSections({ detail }: { detail: CafeDetail }) {
  const { sections } = detail;
  const work = sections.work_friendly.evidence;
  return (
    <>
      <Section
        title="Why work friendly"
        aside="What sources say about working here"
      >
        <Card className="border-success">
          <CardContent>
            {work.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No source says anything about working here.
              </p>
            ) : (
              <EvidenceList rows={work} />
            )}
          </CardContent>
        </Card>
      </Section>
      {sections.other.length === 0 ? null : (
        <Section
          title="Other attributes"
          aside="Everything else sources say, by attribute"
        >
          <div className="grid gap-6 lg:grid-cols-2">
            {sections.other.map((group) => (
              <Card key={group.attribute}>
                <CardHeader>
                  <h3 className="font-heading text-lg leading-none font-medium">
                    {attributeLabel(group.attribute)}
                  </h3>
                </CardHeader>
                <CardContent>
                  <EvidenceList rows={group.evidence} />
                </CardContent>
              </Card>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

const TOGGLE_LINK =
  "rounded-sm px-3 py-1 text-sm font-bold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground";

/**
 * How the evidence is laid out: plain links that keep the choice in the URL.
 * "By attribute" is the page without `view`; "By source" adds `view=source`.
 */
function ViewToggle({ cafeId, view }: { cafeId: number; view: EvidenceView }) {
  const options = [
    {
      label: "By attribute",
      href: `/admin/cafes/${cafeId}`,
      value: "attribute",
    },
    {
      label: "By source",
      href: `/admin/cafes/${cafeId}?view=source`,
      value: "source",
    },
  ] as const;
  return (
    <nav aria-label="Evidence layout">
      <ul className="flex w-fit gap-1 rounded-lg border border-border p-1">
        {options.map((option) => (
          <li key={option.value}>
            <Link
              href={option.href}
              aria-current={option.value === view ? "page" : undefined}
              className={TOGGLE_LINK}
            >
              {option.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Evidence({
  detail,
  dataset,
  view,
}: {
  detail: CafeDetail;
  dataset: Dataset;
  view: EvidenceView;
}) {
  const { mentions, sections } = detail;
  const work = sections.work_friendly.evidence;

  if (mentions.length === 0) {
    return (
      <Card className="max-w-3xl">
        <CardContent>
          <p className="text-base font-bold">
            No evidence collected for this cafe yet
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            No source mentions this cafe, so there are no quotes or links behind
            its marks.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      {work.length === 0 && sections.other.length === 0 ? (
        <Card className="max-w-3xl">
          <CardContent>
            <p className="text-base font-bold">No quotes to show</p>
            <p className="mt-2 text-sm text-muted-foreground">
              {mentions.length === 1
                ? "The source that mentions this cafe says"
                : "The sources that mention this cafe say"}{" "}
              nothing specific about it. How each mention was matched is below.
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <ViewToggle cafeId={detail.cafe.id} view={view} />
          {view === "source" ? (
            <Section
              title="Evidence by source"
              aside="Each source once, with what it says"
            >
              <EvidenceBySource
                cards={evidenceBySource(evidenceRows({ ...dataset, mentions }))}
              />
            </Section>
          ) : (
            <AttributeSections detail={detail} />
          )}
        </>
      )}
      <Section
        title="Mentions"
        aside={`${plural(mentions.length, "source mention", "source mentions")} matched to this cafe`}
      >
        <ul className="flex flex-col gap-4">
          {mentions.map((mention) => (
            <li key={mention.id}>
              <Card>
                <CardContent>
                  <MentionMatchInfo mention={mention} />
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

interface CafeDetailPageProps {
  params: Promise<{ id: string }>;
  /** Missing (as in tests that pass only `params`) means the attribute view. */
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CafeDetailPage({
  params,
  searchParams,
}: CafeDetailPageProps) {
  const { id: segment } = await params;
  const view = parseEvidenceView((await searchParams)?.view);
  const id = parseCafeId(segment);
  if (id === null) notFound();

  const dataset = await loadDataset();
  if ("problem" in dataset) {
    return <DataSourceProblem message={dataset.problem} />;
  }

  const detail = cafeDetail(dataset, id);
  if (detail === null) notFound();

  const { cafe } = detail;
  const conflicts = computeConflicts(dataset).byCafe.get(id);
  const place = [cafe.address, cafe.borough, cafe.zipcode]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .join(", ");

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <Link
          href="/cafes"
          className="inline-flex w-fit items-center gap-1 rounded-sm text-sm font-bold underline underline-offset-4 hover:text-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          All cafes
        </Link>
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl">{cafe.name}</h1>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="min-w-0 text-sm break-words text-muted-foreground">
              {place === "" ? "no address recorded" : place}
            </p>
            <ShowOnMapLink cafe={cafe} />
          </div>
        </div>
        <MarksHeader detail={detail} />
      </div>
      {conflicts === undefined ? null : (
        <ConflictsPanel conflicts={conflicts} mentions={detail.mentions} />
      )}
      <Evidence detail={detail} dataset={dataset} view={view} />
    </div>
  );
}
