// @vitest-environment node
//
// Task 308: the public cafe page model, acceptance criteria 1 to 8. No network.
//
// Surface assumed (spec): `web/src/lib/public/cafe-page.ts` exports
// `publicCafePage(data, id)`. It is imported by path so the type-check passes
// before the file exists. `server-only` is deliberately NOT mocked: the real
// package throws here, so these tests also fail if the module (or anything it
// imports) pulls in the server-only data file. That is why the fixture is
// passed as loaded (it holds every public column) and not through
// `toPublicDataset`, which is server-only.
//
// Left open by the spec, so not decided here: the text of a `subject` (only
// that the same five names are used by `facts` and `noInfoOn`, each naming its
// topic), the name of the function exported from search.ts, the name of the
// pure wording file, and whether a default port (":443") counts as a port.
//
// Real data: the fixture; `liveSample()` (real rows from task 281); and the
// websites and readings of `tests/helpers/cafe-page-sample.ts`.
//
// Writes: none, the module is pure. "Same load twice" becomes: two calls on a
// deep-frozen input give equal results.
import { existsSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  REAL_BAD_WEBSITE,
  REAL_READINGS,
  REAL_WEBSITES,
} from "../../../tests/helpers/cafe-page-sample";
import { readWeb, webPath } from "../../../tests/helpers/repo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "../../../tests/helpers/search-cafes";
import type { Wish } from "../search/parse";
import { searchCafes, type Verdict } from "../search/search";
import type { PublicDataset } from "./data";

const PAGE_MODULE = "src/lib/public/cafe-page.ts";

type Tone = "yes" | "partly" | "no" | "varies";

interface Page {
  id: number;
  name: string;
  place: { address?: string; borough?: string; zipcode?: string };
  website: { href: string; label: string } | null;
  location: { latitude: number; longitude: number } | null;
  facts: Array<{ subject: string; label: string; tone: Tone }>;
  noInfoOn: string[];
}

type PublicCafePage = (data: PublicDataset, id: number) => Page | null;

let publicCafePage: PublicCafePage;

beforeAll(async () => {
  const file = webPath(PAGE_MODULE);
  const loaded: Record<string, unknown> = existsSync(file)
    ? ((await import(/* @vite-ignore */ file)) as Record<string, unknown>)
    : {};
  publicCafePage = (...args) => {
    if (typeof loaded.publicCafePage !== "function") {
      throw new Error(`Expected web/${PAGE_MODULE} to export publicCafePage`);
    }
    return (loaded.publicCafePage as PublicCafePage)(...args);
  };
});

const fixture = (): PublicDataset => loadFixture();

function pageOf(data: PublicDataset, id: number): Page {
  const page = publicCafePage(data, id);
  if (page === null) throw new Error(`cafe ${id} gave null`);
  return page;
}

const labels = (page: Page) => page.facts.map((fact) => fact.label);

type Values = Parameters<typeof searchMention>[1];

/** The page of cafe 1 with these confirmed mentions. */
function pageWith(cafe: Partial<SearchCafe>, ...confirmed: Values[]): Page {
  return pageOf(
    dataset(
      [searchCafe(cafe)],
      confirmed.map((values) => searchMention(1, values)),
    ),
    1,
  );
}

const websiteOf = (website: string | null) => pageWith({ website }).website;

/** The five subjects in order, as named for a cafe nothing is known about. */
const allSubjects = (): string[] => pageWith({}).noInfoOn;

/** The search's wishes in the order of the page's subjects. */
const WISHES: readonly Wish[] = [
  "laptop",
  "wifi",
  "outlets",
  "quiet",
  "seating",
];

/** What the search says of every eligible cafe. */
function searchVerdicts(data: PublicDataset) {
  const pages = searchCafes(data, "", 1).pageCount;
  return Array.from({ length: pages }, (_, i) =>
    searchCafes(data, "", i + 1),
  ).flatMap(({ results }) => results);
}

const toneOf = (verdict: Verdict) =>
  verdict.varies ? "varies" : verdict.verdict;

/** Properties that hold for the page of any cafe. */
function expectConsistent(page: Page): void {
  const subjects = allSubjects();
  const told = new Set(page.facts.map((fact) => fact.subject));
  expect(page.noInfoOn).toEqual(subjects.filter((name) => !told.has(name)));
  const order = page.facts.map((fact) => subjects.indexOf(fact.subject));
  expect(order).not.toContain(-1);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(new Set(labels(page)).size).toBe(page.facts.length);
  // One verdict per subject; only working here may have two.
  for (const name of subjects.slice(1)) {
    const count = page.facts.filter((fact) => fact.subject === name).length;
    expect(count, name).toBeLessThanOrEqual(1);
  }
}

describe("criterion 1: fixture facts, as labels in order", () => {
  it.each([
    [611, ["Work friendly", "Plenty of outlets"]],
    [2562, ["Work friendly", "Good Wi-Fi"]],
    [287, ["No Wi-Fi", "No outlets"]],
    [417, ["Laptop friendly", "Wi-Fi", "Plenty of outlets", "Plenty of seats"]],
    [739, ["Wi-Fi", "Reports vary on outlets"]],
    [
      1049,
      [
        "Laptop friendly",
        "Wi-Fi on weekdays only",
        "Plenty of outlets",
        "Plenty of seats",
      ],
    ],
    [1599, ["Laptops limited"]],
  ])("cafe %i", (id, expected) => {
    expect(labels(pageOf(fixture(), id))).toEqual(expected);
  });

  it("the result has the spec's keys only, with the cafe's id and name", () => {
    const page = pageOf(fixture(), 2562);
    expect(Object.keys(page).sort()).toEqual(
      [
        "id",
        "name",
        "place",
        "website",
        "location",
        "facts",
        "noInfoOn",
        // Task 312, tested in cafe-page-hours-photo.test.ts.
        "hours",
        "photo",
      ].sort(),
    );
    expect(page.id).toBe(2562);
    expect(page.name).toBe("Café Miguel");
    for (const fact of page.facts)
      expect(Object.keys(fact).sort()).toEqual(["label", "subject", "tone"]);
  });

  it.each<[string, Values, string, Tone]>([
    ["wifi available", { wifi: "available" }, "Wi-Fi", "yes"],
    ["wifi good", { wifi: "good" }, "Good Wi-Fi", "yes"],
    [
      "wifi weekdays_only",
      { wifi: "weekdays_only" },
      "Wi-Fi on weekdays only",
      "partly",
    ],
    ["wifi unreliable", { wifi: "unreliable" }, "Unreliable Wi-Fi", "partly"],
    ["wifi none", { wifi: "none" }, "No Wi-Fi", "no"],
    ["outlets many", { outlets: "many" }, "Plenty of outlets", "yes"],
    ["outlets some", { outlets: "some" }, "Some outlets", "yes"],
    ["outlets few", { outlets: "few" }, "Few outlets", "partly"],
    ["outlets none", { outlets: "none" }, "No outlets", "no"],
    ["noise quiet", { noise: "quiet" }, "Quiet", "yes"],
    ["noise moderate", { noise: "moderate" }, "Moderate noise", "partly"],
    ["noise loud", { noise: "loud" }, "Loud", "no"],
    ["seating ample", { seating: "ample" }, "Plenty of seats", "yes"],
    ["seating limited", { seating: "limited" }, "Limited seating", "partly"],
    [
      "seating very_limited",
      { seating: "very_limited" },
      "Very few seats",
      "no",
    ],
    ["laptop yes", { laptop_friendly: "yes" }, "Laptop friendly", "yes"],
    ["laptop true", { laptop_friendly: true }, "Laptop friendly", "yes"],
    [
      "laptop limited",
      { laptop_friendly: "limited" },
      "Laptops limited",
      "partly",
    ],
    ["laptop no", { laptop_friendly: "no" }, "No laptops", "no"],
    ["laptop false", { laptop_friendly: false }, "No laptops", "no"],
    ["policy allowed", { laptop_policy: "allowed" }, "Laptop friendly", "yes"],
    [
      "policy weekends",
      { laptop_policy: "weekends_no_laptops" },
      "No laptops on weekends",
      "partly",
    ],
    [
      "policy time_limit",
      { laptop_policy: "time_limit" },
      "Laptop time limit",
      "partly",
    ],
    ["policy no_laptops", { laptop_policy: "no_laptops" }, "No laptops", "no"],
  ])("every listed value: %s", (_name, values, label, tone) => {
    const { facts } = pageWith({}, values);
    expect(facts).toEqual([{ subject: expect.any(String), label, tone }]);
  });
});

describe("criterion 1: sources that disagree", () => {
  it.each(REAL_READINGS.map((row) => [row.id, row] as const))(
    "real readings of live cafe %i",
    (_id, { work_friendly, readings, labels: expected }) => {
      const page = pageWith({ work_friendly }, ...readings);
      expect(labels(page)).toEqual(expected);
      expectConsistent(page);
    },
  );

  it("the order of the mentions does not matter", () => {
    for (const { work_friendly, readings, labels: expected } of REAL_READINGS) {
      const page = pageWith({ work_friendly }, ...[...readings].reverse());
      expect(labels(page)).toEqual(expected);
    }
  });

  it("a conflict has tone varies, never yes or no, and says so once", () => {
    const { facts } = pageWith(
      {},
      { wifi: "good", noise: "quiet" },
      { wifi: "none", noise: "loud" },
    );
    expect(facts.map(({ label, tone }) => [label, tone])).toEqual([
      ["Reports vary on Wi-Fi", "varies"],
      ["Reports vary on noise", "varies"],
    ]);
  });

  it("one report against many still varies: there is no majority vote", () => {
    const yes = Array.from({ length: 9 }, () => ({ outlets: "many" }));
    expect(labels(pageWith({}, ...yes, { outlets: "none" }))).toEqual([
      "Reports vary on outlets",
    ]);
  });

  it("different values of one class use the plain label, equal ones the finer", () => {
    expect(
      labels(pageWith({}, { outlets: "many" }, { outlets: "some" })),
    ).toEqual(["Outlets"]);
    expect(
      labels(pageWith({}, { wifi: "weekdays_only" }, { wifi: "unreliable" })),
    ).toEqual(["Limited Wi-Fi"]);
    expect(labels(pageWith({}, { wifi: "good" }, { wifi: "good" }))).toEqual([
      "Good Wi-Fi",
    ]);
  });

  it("laptop_friendly against laptop_policy in one mention varies", () => {
    const { facts } = pageWith(
      {},
      { laptop_friendly: "yes", laptop_policy: "no_laptops" },
    );
    expect(facts.map(({ label, tone }) => [label, tone])).toEqual([
      ["Reports vary on laptops", "varies"],
    ]);
  });

  it("an unconfirmed mention neither adds a fact nor causes a conflict", () => {
    const data = dataset(
      [searchCafe()],
      [
        searchMention(1, { wifi: "good" }),
        searchMention(1, { wifi: "none", noise: "loud" }, true),
      ],
    );
    expect(labels(pageOf(data, 1))).toEqual(["Good Wi-Fi"]);
  });

  it("another cafe's mentions, and mentions of no cafe, are not used", () => {
    const data = dataset(
      [searchCafe(), searchCafe({ id: 11 })],
      [
        searchMention(11, { wifi: "none" }),
        { ...searchMention(1, { wifi: "none" }), cafe_id: null },
        searchMention(1, { wifi: "good" }),
      ],
    );
    expect(labels(pageOf(data, 1))).toEqual(["Good Wi-Fi"]);
  });

  it("a value counts without a quote, as in the search", () => {
    const mention = searchMention(1);
    mention.attributes = {
      wifi: { value: "good", evidence: null, locator: null },
    };
    expect(labels(pageOf(dataset([searchCafe()], [mention]), 1))).toEqual([
      "Good Wi-Fi",
    ]);
  });
});

describe("criterion 2: unknown is listed, never worded as no", () => {
  it.each([1172, 2210])("fixture cafe %i has no facts", (id) => {
    const page = pageOf(fixture(), id);
    expect(page.facts).toEqual([]);
    expect(page.noInfoOn).toHaveLength(5);
    expect(page.noInfoOn).toEqual(allSubjects());
  });

  it("the five subjects are working here, Wi-Fi, outlets, noise, seating", () => {
    const subjects = allSubjects();
    expect(subjects).toHaveLength(5);
    const topics = [/work|laptop/i, /wi-?fi/i, /outlet/i, /noise|quiet/i];
    [...topics, /seat/i].forEach((topic, i) =>
      expect(subjects[i]).toMatch(topic),
    );
    for (const name of subjects) expect(name).not.toMatch(/^no\b/i);
  });

  it("611 has no info on Wi-Fi, noise and seating", () => {
    const [, wifi, , noise, seating] = allSubjects();
    expect(pageOf(fixture(), 611).noInfoOn).toEqual([wifi, noise, seating]);
  });

  it("values the search does not list say nothing", () => {
    const odd: Values[] = [
      { wifi: "", outlets: "   ", noise: "QUIET", seating: "Ample" },
      { wifi: true, outlets: 4, noise: ["quiet"], laptop_friendly: "maybe" },
      { wifi: "constructor", outlets: "toString", seating: "__proto__" },
      { wifi: "góod", noise: "quiet\u200b", laptop_policy: "ask ☕" },
    ];
    const page = pageWith({}, ...odd);
    expect(page.facts).toEqual([]);
    expect(page.noInfoOn).toEqual(allSubjects());
    expect(labels(pageWith({}, ...odd, { wifi: "good" }))).toEqual([
      "Good Wi-Fi",
    ]);
  });
});

describe("criterion 3: working here", () => {
  it("work friendly and laptops limited are both said, on one subject", () => {
    const page = pageWith(
      { work_friendly: true },
      { laptop_friendly: "limited" },
    );
    const [subject] = allSubjects();
    expect(page.facts).toEqual([
      { subject, label: "Work friendly", tone: "yes" },
      { subject, label: "Laptops limited", tone: "partly" },
    ]);
    expect(page.noInfoOn).toEqual(allSubjects().slice(1));
  });

  it.each<[string, Values, string, Tone]>([
    ["no", { laptop_friendly: "no" }, "No laptops", "no"],
    [
      "a weekend rule",
      { laptop_policy: "weekends_no_laptops" },
      "No laptops on weekends",
      "partly",
    ],
    [
      "a time limit",
      { laptop_policy: "time_limit" },
      "Laptop time limit",
      "partly",
    ],
    [
      "a conflict",
      { laptop_friendly: "yes", laptop_policy: "time_limit" },
      "Reports vary on laptops",
      "varies",
    ],
  ])("work friendly with %s says both", (_name, values, label, tone) => {
    const { facts } = pageWith({ work_friendly: true }, values);
    expect(facts.map((fact) => [fact.label, fact.tone])).toEqual([
      ["Work friendly", "yes"],
      [label, tone],
    ]);
  });

  it.each<[string, Values]>([
    ["no laptop mention", {}],
    ["laptop_friendly yes", { laptop_friendly: "yes" }],
    ["laptop_policy allowed", { laptop_policy: "allowed" }],
    ["both", { laptop_friendly: "yes", laptop_policy: "allowed" }],
  ])("work friendly with %s is one fact, said once", (_name, values) => {
    expect(labels(pageWith({ work_friendly: true }, values))).toEqual([
      "Work friendly",
    ]);
  });

  it.each([null, false])(
    "work_friendly %s alone gives no fact, and working here is unknown",
    (work_friendly) => {
      for (const page of [
        pageWith({ work_friendly }),
        pageWith({ work_friendly }, {}),
      ]) {
        expect(page.facts).toEqual([]);
        expect(page.noInfoOn).toEqual(allSubjects());
      }
      const page = pageWith({ work_friendly }, { wifi: "good" });
      expect(labels(page)).toEqual(["Good Wi-Fi"]);
      expect(page.noInfoOn[0]).toBe(allSubjects()[0]);
    },
  );

  it("work_friendly false does not hide or change a confirmed laptop verdict", () => {
    const say = (value: string) =>
      labels(pageWith({ work_friendly: false }, { laptop_friendly: value }));
    expect(say("yes")).toEqual(["Laptop friendly"]);
    expect(say("limited")).toEqual(["Laptops limited"]);
    expect(say("no")).toEqual(["No laptops"]);
  });
});

/** True of any website the page gives, whatever was stored. */
function expectSafe(website: Page["website"], raw: string): void {
  if (website === null) return;
  const { href, label } = website;
  expect(href, raw).toMatch(/^https?:\/\//i);
  expect(href, raw).not.toMatch(/\s/);
  const url = new URL(href);
  expect(["http:", "https:"], raw).toContain(url.protocol);
  expect([url.username, url.password, url.port], raw).toEqual(["", "", ""]);
  expect(url.hostname, raw).toMatch(/\.[a-z][^.]*$/);
  // The label names the host the link really opens.
  expect(label, raw).toBe(url.hostname.replace(/^www\./, ""));
}

describe("criterion 4: the website link", () => {
  it("sey.coffee", () => {
    expect(websiteOf("sey.coffee")).toEqual({
      href: "https://sey.coffee",
      label: "sey.coffee",
    });
  });

  it("www.Example.com/a?b=1 keeps path and query, label example.com", () => {
    const website = websiteOf("www.Example.com/a?b=1");
    expect(website?.label).toBe("example.com");
    expect(new URL(website!.href).href).toBe("https://www.example.com/a?b=1");
  });

  it("http://x.org/ is kept as http", () => {
    expect(websiteOf("http://x.org/")).toEqual({
      href: "http://x.org/",
      label: "x.org",
    });
  });

  it.each([
    ["an upper-case scheme", "HTTPS://Sey.Coffee/Menu", "sey.coffee"],
    ["an upper-case www", "WWW.EXAMPLE.COM", "example.com"],
    ["www without a dot after it", "wwwcoffee.com", "wwwcoffee.com"],
    ["www inside the host", "shop.www.example.com", "shop.www.example.com"],
    ["a host that looks like a scheme", "javascript.com", "javascript.com"],
    ["a scheme inside the query", "x.com/go?u=http://y.com/z", "x.com"],
    ["an @ and a : inside the path", "x.com/@user:1", "x.com"],
    ["a last label with digits after a letter", "x.c0m", "x.c0m"],
    ["a punycode last label", "x.xn--p1ai", "x.xn--p1ai"],
  ])("accepts %s", (_name, raw, label) => {
    const website = websiteOf(raw);
    expect(website?.label).toBe(label);
    expectSafe(website, raw);
    const typed = /^https?:/i.test(raw) ? raw : `https://${raw}`;
    expect(new URL(website!.href).href).toBe(new URL(typed).href);
  });

  it.each([
    // The criterion's own list.
    "javascript:alert(1)",
    "mailto:a@b.com",
    "user@host.com",
    "//evil.com",
    "ftp://x.com",
    "localhost",
    "10.0.0.1",
    "a b.com",
    "x.com:8080",
    "",
    // Other schemes, any case, and with a host.
    "JaVaScRiPt:alert(1)",
    "javascript://x.com/%0aalert(1)",
    "javascript:alert('x.com')",
    "data:text/html,<script>alert(1)</script>",
    "data:text/html;base64,PHNjcmlwdD4=",
    "vbscript:msgbox(1)",
    "file:///etc/passwd",
    "file://x.com/a",
    "blob:https://x.com/1",
    "view-source:https://x.com",
    "ws://x.com",
    "tel:+12125550100",
    "://x.com",
    // A user name or password, also ones that hide the real host.
    "https://user@host.com",
    "https://name:word@host.com/a",
    "https://sey.coffee@evil.com",
    // The same or a port, behind extra slashes (task 313).
    "https:///user:pw@evil.com/",
    "https:///google.com@evil.com",
    "https:///x.com:8080/",
    "sey.coffee:x@evil.com",
    "sey.coffee%2F@evil.com",
    // A port.
    "https://x.com:8443/a",
    "http://x.com:1",
    "x.com:99999",
    // Starting with a slash.
    "/",
    "/menu",
    "/x.com",
    "///x.com",
    // Whitespace anywhere.
    " ",
    "\t\n",
    " sey.coffee",
    "sey.coffee ",
    "sey.coffee\n",
    "java\nscript:alert(1)",
    "\tjavascript:alert(1)",
    "sey.coffee/a b",
    "sey\u00a0.coffee",
    "sey.coffee\u2003",
    "https://\nx.com",
    // Hosts without a dot, or whose last label does not start with a letter.
    "https://localhost/a",
    "https://",
    "http://10.0.0.1/a",
    "10.0.0.1/a",
    "127.1",
    "0x7f.0.0.1",
    "2130706433",
    "[::1]",
    "https://[::1]/",
    "x.1com",
    "sey.coffee.",
    ".",
    "...",
    "https://https://x.com",
    "?x.com",
    "#x.com",
    "☕",
    "null",
  ])("rejects %j", (raw) => {
    expect(websiteOf(raw)).toBeNull();
  });

  it("rejects null, and the one stored value that is not an address", () => {
    expect(websiteOf(null)).toBeNull();
    expect(websiteOf(REAL_BAD_WEBSITE)).toBeNull();
  });

  it.each([
    // Unicode hosts: accents, combining marks, look-alikes, full width, emoji,
    // zero-width and right-to-left characters.
    "café.com",
    "cafe\u0301.com",
    "\u0430pple.com",
    "ｅｖｉｌ.com",
    "sey。coffee",
    "☕.com",
    "sey\u200b.coffee",
    "\u202emoc.live",
    "x.рф",
    "ß.com",
    // Text the URL parser reads differently from a person.
    "\\\\evil.com",
    "https:evil.com",
    "https:/evil.com",
    "https:\\\\evil.com",
    "sey.coffee\\@evil.com",
    "sey.coffee/@evil.com",
    "@evil.com",
    ":@evil.com",
    "x.com:",
    "x.com:443",
    "http://x.com:80",
    "a..com",
    ".com",
    "-.com",
    "%65vil.com",
    "x.com/<script>",
    'x.com/"onclick="alert(1)',
    `${"a".repeat(64)}.com`,
    `x.com/${"a".repeat(5000)}`,
  ])("gives null or a safe link whose label is its real host: %j", (raw) => {
    expectSafe(websiteOf(raw), raw);
  });

  it("a Unicode look-alike never gets the label of the host it copies", () => {
    expect(websiteOf("\u0430pple.com")?.label).not.toBe("apple.com");
    expect(websiteOf("\u0430pple.com")?.label).not.toBe("\u0430pple.com");
  });

  it("sweep: every real website sampled gives a link to that same address", () => {
    for (const raw of REAL_WEBSITES) {
      const website = websiteOf(raw);
      expect(website, raw).not.toBeNull();
      expectSafe(website, raw);
      expect(new URL(website!.href).href).toBe(new URL(`https://${raw}`).href);
      expect(website!.label).toBe(raw.split(/[/?#]/)[0]);
    }
  });

  it("sweep: a fixture cafe has a link exactly when it has a website", () => {
    const data = fixture();
    for (const cafe of data.cafes.filter((c) => c.match_exclude === null)) {
      const { website } = pageOf(data, cafe.id);
      expect(website !== null, String(cafe.id)).toBe(cafe.website !== null);
      if (website) expectSafe(website, cafe.website!);
    }
  });
});

// Task 313. URL parsers skip extra slashes after the scheme, so the host they
// open is not the (empty) one in the text. No stored website has this shape
// (all 2,921 checked), so the sweeps put real websites behind extra slashes.
describe("task 313: a host behind extra slashes", () => {
  const SLASHES = ["///", "////", "/////", "/".repeat(50)];
  const SCHEMES = ["https:", "http:", "HTTPS:", "hTTp:"];
  const HIDDEN = [
    "user:pw@evil.com/",
    "google.com@evil.com",
    "x.com:8080/",
    "user@evil.com",
    ":pw@evil.com",
    "@evil.com",
    ":@evil.com",
    "a@b@evil.com",
    "google.com%2F@evil.com",
    "us\u00e9r\u200b:\u2615@evil.com",
    "user:pw@evil.com:8080/a?b=1#c",
    "x.com:1",
    "x.com:65535",
    "x.com:443",
    "x.com:80",
    "x.com:",
  ];

  describe.each(SCHEMES)("criteria 1 and 2: %s", (scheme) => {
    it.each(HIDDEN)("three or more slashes, then %j, give null", (rest) => {
      for (const slashes of SLASHES) {
        const raw = scheme + slashes + rest;
        expect(websiteOf(raw), raw).toBeNull();
      }
    });
  });

  it.each(["https:///x.com", "http:////x.com/a", "https:///", "http:////"])(
    "an empty host part gives null, with nothing hidden too: %j",
    (raw) => {
      expect(websiteOf(raw)).toBeNull();
    },
  );

  it.each(HIDDEN)(
    "criterion 2: no scheme, slashes, then %j, give null",
    (rest) => {
      for (const slashes of ["/", "//", ...SLASHES]) {
        expect(websiteOf(slashes + rest), slashes + rest).toBeNull();
      }
    },
  );

  it.each([
    ["https://x.com///user:pw@evil.com:8080/", "x.com"],
    ["https://x.com//a", "x.com"],
    ["http://www.x.com/https:///user@evil.com", "x.com"],
    ["https://x.com?u=///user:pw@evil.com", "x.com"],
    ["https://x.com#///evil.com:8080", "x.com"],
  ])(
    "criterion 3: extra slashes after the host still link: %j",
    (raw, label) => {
      expect(websiteOf(raw)).toEqual({ href: raw, label });
    },
  );

  it("criterion 3, sweep: real websites keep their exact href and label", () => {
    for (const raw of REAL_WEBSITES) {
      const label = raw.split(/[/?#]/)[0];
      expect(websiteOf(raw), raw).toEqual({ href: `https://${raw}`, label });
      for (const href of [`https://${raw}`, `http://${raw}`]) {
        expect(websiteOf(href), href).toEqual({ href, label });
      }
    }
  });

  it("sweep: no real website links from behind extra slashes", () => {
    for (const site of REAL_WEBSITES) {
      for (const start of ["https:///", "http:////", "///"]) {
        for (const hidden of ["", "user:pw@", "google.com@"]) {
          const raw = start + hidden + site;
          expect(websiteOf(raw), raw).toBeNull();
        }
      }
    }
  });
});

describe("criterion 5: location and place", () => {
  it("gives both coordinates, unrounded", () => {
    const cafe = fixture().cafes.find(({ id }) => id === 611)!;
    expect(pageOf(fixture(), 611).location).toEqual({
      latitude: cafe.latitude,
      longitude: cafe.longitude,
    });
  });

  it("0 is a coordinate, not a missing one", () => {
    expect(pageWith({ latitude: 0, longitude: 0 }).location).toEqual({
      latitude: 0,
      longitude: 0,
    });
  });

  it.each([null, NaN, Infinity, -Infinity])(
    "a coordinate that is %s gives null, on either side",
    (bad) => {
      expect(pageWith({ latitude: bad }).location).toBeNull();
      expect(pageWith({ longitude: bad }).location).toBeNull();
      expect(pageWith({ latitude: bad, longitude: bad }).location).toBeNull();
    },
  );

  it("cafe 163 has no borough and no location", () => {
    const page = pageOf(fixture(), 163);
    expect(page.place).toEqual({ address: "8 SPRUCE ST", zipcode: "07074" });
    expect(page.place).not.toHaveProperty("borough");
    expect(page.location).toBeNull();
  });

  it("a full place has address, borough and zipcode", () => {
    expect(pageOf(fixture(), 611).place).toEqual({
      address: "148 GRAND STREET",
      borough: "Brooklyn",
      zipcode: "11249",
    });
  });

  it.each([null, "", "   ", "\t\n", "\u00a0"])(
    "a part that is %j is left out",
    (blank) => {
      const full = { address: "1 A ST", borough: "Queens", zipcode: "11101" };
      for (const key of ["address", "borough", "zipcode"] as const) {
        const { place } = pageWith({ ...full, [key]: blank });
        expect(place).not.toHaveProperty(key);
        expect(Object.keys(place)).toHaveLength(2);
      }
      const none = pageWith({ address: blank, borough: blank, zipcode: blank });
      expect(Object.values(none.place)).toEqual([]);
    },
  );
});

describe("criterion 6: ids that give null", () => {
  it.each([999999, 0, -1, -611, 611.5, 0.5, NaN, Infinity, -Infinity])(
    "id %s",
    (id) => {
      expect(publicCafePage(fixture(), id)).toBeNull();
    },
  );

  it("every match-excluded fixture cafe, 37 among them", () => {
    const data = fixture();
    const excluded = data.cafes.filter((cafe) => cafe.match_exclude !== null);
    expect(excluded.map(({ id }) => id)).toContain(37);
    for (const { id } of excluded) expect(publicCafePage(data, id)).toBeNull();
  });

  it("an excluded cafe with confirmed mentions, and one with a blank reason", () => {
    for (const match_exclude of ["generic_name", ""]) {
      const data = dataset(
        [searchCafe({ match_exclude, work_friendly: true })],
        [searchMention(1, { wifi: "good" })],
      );
      expect(publicCafePage(data, 1)).toBeNull();
    }
  });

  it("no cafes at all, and a mention of a cafe that is not there", () => {
    expect(publicCafePage(dataset([]), 1)).toBeNull();
    expect(
      publicCafePage(dataset([], [searchMention(1, { wifi: "good" })]), 1),
    ).toBeNull();
  });
});

describe("criterion 7: the page agrees with the search, and tells no source", () => {
  it.each([
    ["the fixture", fixture],
    ["the live sample", liveSample],
  ])("sweep over %s: each known verdict has a fact of its class", (_n, get) => {
    const data = get();
    const results = searchVerdicts(data);
    expect(results.length).toBe(
      data.cafes.filter((cafe) => cafe.match_exclude === null).length,
    );
    const subjects = allSubjects();
    let known = 0;
    for (const { cafe, verdicts } of results) {
      const page = pageOf(data, cafe.id);
      expectConsistent(page);
      WISHES.forEach((wish, i) => {
        const where = `${cafe.id} ${wish}`;
        const tones = page.facts
          .filter((fact) => fact.subject === subjects[i])
          .map((fact) => fact.tone);
        const verdict = verdicts[wish];
        // The search's "no" that comes from work_friendly false alone (it has
        // no value) is not said on the page: criterion 3.
        const fallback =
          wish === "laptop" &&
          cafe.work_friendly === false &&
          verdict.verdict === "no" &&
          !data.mentions.some(
            ({ cafe_id, needs_review, attributes }) =>
              cafe_id === cafe.id &&
              !needs_review &&
              (attributes.laptop_friendly ?? attributes.laptop_policy),
          );
        if (verdict.verdict === "unknown" || fallback) {
          expect(tones, where).toEqual([]);
        } else {
          known += 1;
          expect(tones, where).toContain(toneOf(verdict));
          const extra = tones.filter((tone) => tone !== toneOf(verdict));
          expect(extra, where).toEqual(
            wish === "laptop" && cafe.work_friendly && extra.length > 0
              ? ["yes"]
              : [],
          );
        }
      });
    }
    expect(known).toBeGreaterThan(10);
  });

  it("sweep: no quote, document url or title, or creator name of the fixture", () => {
    const data = fixture();
    const secrets = [
      ...data.mentions.flatMap((mention) => [
        mention.evidence,
        ...Object.values(mention.attributes).map((entry) => entry.evidence),
      ]),
      ...data.documents.flatMap((doc) => [doc.url, doc.title]),
      ...data.creators.map((creator) => creator.name),
    ].filter((text): text is string => !!text?.trim());
    expect(secrets.length).toBeGreaterThan(50);
    for (const cafe of data.cafes.filter((c) => c.match_exclude === null)) {
      const json = JSON.stringify(pageOf(data, cafe.id));
      for (const secret of secrets) {
        // As it would appear inside JSON, without the outer quotes.
        const text = JSON.stringify(secret).slice(1, -1);
        expect(json.includes(text), `${cafe.id}: ${secret}`).toBe(false);
      }
    }
  });

  it("category, sentiment and mention ids are left out", () => {
    const mention = {
      ...searchMention(1, { wifi: "good" }),
      document_id: 7777,
    };
    mention.sentiment = "SENTIMENT-MARK";
    const data = dataset(
      [searchCafe({ category: "CATEGORY-MARK" })],
      [mention],
    );
    const json = JSON.stringify(pageOf(data, 1));
    for (const mark of ["SENTIMENT-MARK", "CATEGORY-MARK", "7777", "made-up"])
      expect(json).not.toContain(mark);
  });
});

describe("criterion 8: pure and client safe", () => {
  it("a deep-frozen input works, twice, with equal plain results", () => {
    for (const get of [fixture, liveSample]) {
      const data = deepFreeze(get());
      const before = JSON.stringify(data);
      for (const cafe of data.cafes) {
        const first = publicCafePage(data, cafe.id);
        expect(publicCafePage(data, cafe.id)).toEqual(first);
        expect(JSON.parse(JSON.stringify(first))).toEqual(first);
      }
      expect(JSON.stringify(data)).toBe(before);
    }
  });

  it("changing one result does not change the next", () => {
    const data = fixture();
    const first = pageOf(data, 611);
    const copy = structuredClone(first);
    first.facts.forEach((fact) => (fact.label = "CHANGED"));
    first.facts.length = 0;
    first.noInfoOn.length = 0;
    expect(pageOf(data, 611)).toEqual(copy);
  });

  it("the module takes only types from the data file, and no component", () => {
    const code = readWeb(PAGE_MODULE);
    const imports = code.match(/^import[\s\S]*?from\s+["'][^"']+["']/gm) ?? [];
    for (const line of imports) {
      expect(line).not.toMatch(/components\/|["']react["']|server-only/);
      if (/["'](\.\/data|@\/lib\/public\/data|.*public\/data)["']/.test(line))
        expect(line).toMatch(/^import type\b/);
    }
  });
});
