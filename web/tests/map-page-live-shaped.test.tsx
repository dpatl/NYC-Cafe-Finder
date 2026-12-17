// @vitest-environment jsdom
//
// Task 174: the local `/map` page on live-shaped and adversarial data.
// `getDataset()` is replaced by a fake that returns made-up rows, so these
// tests decide nothing about where the data comes from (see
// `map-page.test.tsx` for that); they check counts, formatting and the panel
// against inputs the fixture does not hold.
//
// Real data (read-only selects on live `cafes` and `cafe_mentions`,
// 2026-12-17): 4,458 eligible cafes with coordinates, 269 of them
// work-friendly (the spec's "272" predates later loads); 207 of the 211 cafes
// with a confirmed live mention are not work-friendly; names up to 76
// characters, 119 non-ASCII names; 2,921 websites are bare domains
// ("starbucks.com"); mention evidence up to 212 characters.
// `liveShapedDataset()` rebuilds those counts with made-up names; no row was
// copied.
//
// Adversarial inputs: HTML in names and quotes, accents, CJK, emoji, zero-width
// and combining characters, bare-domain and javascript: websites and source
// URLs, more quotes than the panel shows, the same quote under two attributes.
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Dataset } from "@/lib/data/types";
import { toPublicDataset } from "@/lib/public/data";
import { publicCafeProfile } from "@/lib/public/profile";
import {
  bodyText,
  hrefs,
  lastMapProps,
  mapElement,
  resetMapRecord,
  toggleLink,
  type SearchParams,
} from "./helpers/map-page";
import {
  cafeRow,
  creatorRow,
  documentRow,
  entry,
  loadFixture,
  mentionRow,
} from "./helpers/rows";

vi.mock("server-only", () => ({}));
vi.mock(
  "next/dynamic",
  async () => (await import("./helpers/map-page")).dynamicModule,
);
vi.mock(
  "@/components/map/public-map",
  async () => (await import("./helpers/map-page")).publicMapModule,
);
vi.mock("maplibre-gl", () => ({}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const data = vi.hoisted(() => ({
  current: null as unknown,
  error: null as unknown,
}));

vi.mock("@/lib/data", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    getDataset: vi.fn(async () => {
      if (data.error !== null) throw data.error;
      return data.current;
    }),
  };
});

vi.mock("next/navigation", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
  return {
    ...actual,
    useRouter: () => router,
    usePathname: () => "/map",
    useSearchParams: () => new URLSearchParams(),
  };
});

function withCafes(
  cafes: Dataset["cafes"],
  rest: Partial<Dataset> = {},
): Dataset {
  return {
    meta: loadFixture().meta,
    cafes,
    mentions: [],
    documents: [],
    creators: [],
    matchReviews: [],
    ...rest,
  };
}

/** 4,458 eligible with coordinates (269 work-friendly), plus noise. */
function liveShapedDataset(): Dataset {
  const cafes: Dataset["cafes"] = [];
  let id = 1;
  const at = (i: number) => ({
    latitude: 40.51 + ((i * 37) % 400) / 1000,
    longitude: -74.25 + ((i * 53) % 550) / 1000,
  });
  for (let i = 0; i < 269; i++)
    cafes.push(
      cafeRow({ id: id++, name: `WF ${i}`, work_friendly: true, ...at(i) }),
    );
  for (let i = 0; i < 4189; i++)
    cafes.push(cafeRow({ id: id++, name: `Cafe ${i}`, ...at(i) }));
  // Eligible without coordinates (3 work-friendly), and excluded with both.
  for (let i = 0; i < 3; i++)
    cafes.push(cafeRow({ id: id++, work_friendly: true }));
  for (let i = 0; i < 39; i++) cafes.push(cafeRow({ id: id++ }));
  for (let i = 0; i < 148; i++)
    cafes.push(
      cafeRow({
        id: id++,
        work_friendly: true,
        match_exclude: i % 2 === 0 ? "generic_name" : "not_a_cafe",
        ...at(i),
      }),
    );
  // Shuffle deterministically: the page must not rely on input order.
  return withCafes(
    cafes.sort((a, b) => ((a.id * 7919) % 4651) - ((b.id * 7919) % 4651)),
  );
}

async function open(params: SearchParams = {}): Promise<string> {
  cleanup();
  resetMapRecord();
  render(await mapElement(params));
  return bodyText();
}

beforeEach(() => {
  data.current = null;
  data.error = null;
  resetMapRecord();
});

afterEach(() => {
  cleanup();
});

describe("criteria 1 and 2 at live size", () => {
  it('default: "269 work-friendly cafes", 269 features, "Show all 4,458 cafes"', async () => {
    data.current = liveShapedDataset();
    const text = await open();
    expect(text).toMatch(/(^|\D)269 work-friendly cafes\b/i);
    expect(lastMapProps()!.geojson.features).toHaveLength(269);
    expect(toggleLink().textContent?.replace(/\s+/g, " ")).toMatch(
      /show all 4,458 cafes/i,
    );
  });

  it("show=all: 4,458 features, sorted by id, none excluded", async () => {
    const dataset = liveShapedDataset();
    data.current = dataset;
    const text = await open({ show: "all" });
    const ids = lastMapProps()!.geojson.features.map((f) => f.properties.id);
    expect(ids).toHaveLength(4458);
    expect([...ids].sort((a, b) => a - b)).toEqual(ids);
    const excluded = new Set(
      dataset.cafes.filter((c) => c.match_exclude !== null).map((c) => c.id),
    );
    expect(ids.filter((i) => excluded.has(i))).toEqual([]);
    expect(text).toMatch(/4,458 cafes/);
  });

  it('one work-friendly cafe: the count line is not "1 work-friendly cafes"', async () => {
    data.current = withCafes([
      cafeRow({ id: 1, work_friendly: true, latitude: 40.7, longitude: -73.9 }),
      cafeRow({ id: 2, latitude: 40.71, longitude: -73.91 }),
    ]);
    const text = await open();
    expect(lastMapProps()!.geojson.features).toHaveLength(1);
    expect(text).toMatch(/(^|\D)1 work-friendly cafe\b/i);
    expect(text).not.toMatch(/(^|\D)1 work-friendly cafes\b/i);
  });

  it("no work-friendly cafe: 0 features and a count of 0, still a toggle", async () => {
    data.current = withCafes([
      cafeRow({ id: 1, latitude: 40.7, longitude: -73.9 }),
    ]);
    const text = await open();
    expect(lastMapProps()!.geojson.features).toHaveLength(0);
    expect(text).toMatch(/(^|\D)0 work-friendly cafes\b/i);
    expect(toggleLink().getAttribute("href")).toBe("/map?show=all");
  });
});

// ------------------------------------------------- adversarial panel data

const NAME = "Café Ñandú 咖啡 ☕ <b>bold</b> <script>window.__x=1</script>";
const QUOTE_ZW = "fast wi\u200bfi and cafe\u0301 seating";

function panelDataset(): Dataset {
  const docs = [
    documentRow({
      id: 1,
      url: "https://example.test/a",
      published_at: "2026-11-01T10:00:00+00:00",
    }),
    documentRow({
      id: 2,
      url: "https://example.test/b",
      published_at: "2026-11-02T10:00:00+00:00",
    }),
    documentRow({
      id: 3,
      url: "https://example.test/c",
      published_at: "2026-11-03T10:00:00+00:00",
    }),
    documentRow({
      id: 4,
      url: "https://example.test/d",
      published_at: "2026-11-04T10:00:00+00:00",
    }),
    documentRow({
      id: 5,
      url: "javascript:alert(1)",
      published_at: "2026-11-05T10:00:00+00:00",
    }),
    documentRow({
      id: 6,
      url: "https://example.test/f",
      published_at: null,
      creator_id: 100,
    }),
  ];
  const m = (
    id: number,
    doc: number,
    attributes: Record<string, ReturnType<typeof entry>>,
    extra = {},
  ) => mentionRow({ id, document_id: doc, cafe_id: 1, attributes, ...extra });
  return withCafes(
    [
      cafeRow({
        id: 1,
        name: NAME,
        address: "1 ÜBER STRAẞE",
        borough: "Brooklyn",
        website: "starbucks.com",
        latitude: 40.7,
        longitude: -73.9,
      }),
      cafeRow({
        id: 2,
        name: "Plain",
        website: "javascript:alert(1)",
        latitude: 40.71,
        longitude: -73.91,
      }),
      cafeRow({
        id: 3,
        name: "Has Site",
        website: "https://example.test/site",
        latitude: 40.72,
        longitude: -73.92,
      }),
    ],
    {
      documents: docs,
      creators: [creatorRow({ id: 100, name: "Zoë 🎥" })],
      mentions: [
        m(10, 1, { wifi: entry(true, "oldest wifi quote") }),
        m(11, 2, { wifi: entry(true, "second wifi quote") }),
        m(12, 3, { wifi: entry(true, "third wifi quote") }),
        m(13, 4, {
          wifi: entry(true, "newest wifi quote"),
          outlets: entry(true, "newest wifi quote"),
        }),
        m(14, 5, { seating: entry("plenty", "quote behind a javascript url") }),
        m(15, 6, { vibe: entry("calm", QUOTE_ZW) }),
        m(
          16,
          1,
          { laptop_friendly: entry(true, "unconfirmed quote") },
          { needs_review: true },
        ),
        m(17, 2, { noise: entry("quiet", "<img src=x onerror=alert(1)>") }),
      ],
    },
  );
}

describe("criterion 3 on adversarial data", () => {
  it("the panel matches publicCafeProfile exactly: shown quotes in, the 4th wifi quote out", async () => {
    const dataset = panelDataset();
    data.current = dataset;
    const text = await open({ show: "all", cafe: "1" });
    const profile = publicCafeProfile(toPublicDataset(dataset), 1)!;
    for (const attribute of profile.attributes) {
      expect(text).toContain(attribute.label);
      for (const quote of attribute.quotes) {
        expect(text).toContain(quote.text);
        expect(hrefs()).toContain(quote.sourceUrl);
      }
    }
    expect(text).not.toContain("oldest wifi quote");
    expect(text).not.toContain("unconfirmed quote");
    expect(text).not.toContain("quote behind a javascript url");
  });

  it("names and quotes are text, never HTML: no script, b or img element is created", async () => {
    data.current = panelDataset();
    const text = await open({ show: "all", cafe: "1" });
    expect(text).toContain(NAME);
    expect(text).toContain("<img src=x onerror=alert(1)>");
    expect(document.querySelector("main script, body script")).toBeNull();
    expect(document.body.innerHTML).not.toContain("<b>bold</b>");
    expect(document.querySelector("img")).toBeNull();
    expect((globalThis as Record<string, unknown>).__x).toBeUndefined();
  });

  it("zero-width and combining characters in a quote are kept as stored", async () => {
    data.current = panelDataset();
    await open({ show: "all", cafe: "1" });
    expect(document.body.textContent).toContain(QUOTE_ZW);
  });

  it("an undated quote shows no invalid date", async () => {
    data.current = panelDataset();
    const text = await open({ show: "all", cafe: "1" });
    expect(text).not.toMatch(/invalid date|NaN/i);
  });

  it("a bare-domain or javascript: website is not a link; an https one is", async () => {
    data.current = panelDataset();
    await open({ show: "all", cafe: "1" });
    expect(hrefs().some((h) => h.includes("starbucks.com"))).toBe(false);
    await open({ show: "all", cafe: "2" });
    expect(hrefs().some((h) => /^javascript:/i.test(h))).toBe(false);
    await open({ show: "all", cafe: "3" });
    expect(hrefs()).toContain("https://example.test/site");
  });

  it("sweep: no link on any panel is javascript:, or a relative link outside /map", async () => {
    data.current = panelDataset();
    const bad: string[] = [];
    for (const id of [1, 2, 3]) {
      await open({ show: "all", cafe: String(id) });
      for (const h of hrefs()) {
        if (!/^\/map(\?|$)/.test(h) && !/^https?:\/\//i.test(h))
          bad.push(`${id}: ${h}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("criterion 6: errors", () => {
  it("a DataSourceError renders an alert with its message and no map", async () => {
    const error = new Error(
      'CAFE_DATA_SOURCE is "x", which is not a known source.',
    );
    error.name = "DataSourceError";
    data.error = error;
    const text = await open();
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    expect(text).toContain("which is not a known source");
    expect(lastMapProps()).toBeUndefined();
  });

  it("any other error is not swallowed (it reaches error.tsx)", async () => {
    data.error = new TypeError("boom");
    await expect(mapElement({})).rejects.toThrow("boom");
  });
});
