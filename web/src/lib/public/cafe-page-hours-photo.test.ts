// @vitest-environment node
//
// Task 312: `hours` and `photo` of the public cafe page model, criteria 1 and
// 3. How the page shows them is in tests/cafe-page-hours-photo.test.tsx.
//
// `server-only` is deliberately NOT mocked, as in cafe-page.test.ts: the model
// must stay client safe. The result is read through a loose type so that the
// type-check passes before the fields exist.
//
// Left open, because the spec does not say: whether an address with a port or
// an IP host is accepted, whether spaces around a credit are kept, and a
// credit made of invisible characters only.
//
// Writes: none, the module is pure.
import { describe, expect, it } from "vitest";
import {
  BAD_ADDRESSES,
  GOOD_ADDRESSES,
  HOURS,
  NO_HOURS,
  photoRow,
  type PhotoRow,
} from "../../../tests/helpers/hours-photo";
import { deepFreeze, loadFixture } from "../../../tests/helpers/rows";
import {
  dataset,
  liveSample,
  searchCafe,
} from "../../../tests/helpers/search-cafes";
import { publicCafePage } from "./cafe-page";
import type { PublicDataset } from "./data";

interface Added {
  hours: string[] | null;
  photo: { imageUrl: string; sourceUrl: string; credit: string } | null;
}

function pageOf(data: PublicDataset, id = 1): Added {
  const page = publicCafePage(data, id);
  if (page === null) throw new Error(`cafe ${id} gave null`);
  return page as unknown as Added;
}

const hoursOf = (opening_hours: string | null | undefined) =>
  pageOf(dataset([{ ...searchCafe(), opening_hours }])).hours;

const withPhotos = (photos: PhotoRow[] | undefined): PublicDataset => ({
  ...dataset([searchCafe(), searchCafe({ id: 2 })]),
  photos,
});

const photoOf = (...photos: PhotoRow[]) => pageOf(withPhotos(photos)).photo;

const VALID = {
  imageUrl: "https://images.example.test/front.jpg",
  sourceUrl: "https://example.test/photos/front",
  credit: "A. Tester, CC BY 4.0",
};

describe("criterion 1: hours", () => {
  it.each(HOURS)("%j gives its lines, in order and unchanged", (text, want) => {
    expect(hoursOf(text)).toEqual(want);
  });

  it.each([...NO_HOURS, undefined])("%j gives null", (text) => {
    expect(hoursOf(text)).toBeNull();
  });

  it("a very long text keeps every line", () => {
    const text = Array.from({ length: 500 }, (_, i) => `week ${i} off`);
    expect(hoursOf(text.join("; "))).toEqual(text);
  });

  it("another cafe's hours are not used", () => {
    const data = dataset([
      searchCafe(),
      { ...searchCafe({ id: 2 }), opening_hours: "24/7" },
    ]);
    expect(pageOf(data, 1).hours).toBeNull();
    expect(pageOf(data, 2).hours).toEqual(["24/7"]);
  });
});

describe("criterion 3: photo", () => {
  it("a valid row gives its two addresses and credit, and nothing else", () => {
    const smuggled = { ...photoRow(), phone: "PRIVATE-MARKER" };
    expect(photoOf(smuggled)).toEqual(VALID);
  });

  it.each(GOOD_ADDRESSES)("%j is kept as it is, for both", (address) => {
    expect(
      photoOf(photoRow({ image_url: address, source_url: address })),
    ).toEqual({ ...VALID, imageUrl: address, sourceUrl: address });
  });

  it.each(BAD_ADDRESSES)("the address %j gives null, for either", (address) => {
    expect(photoOf(photoRow({ image_url: address })), "image").toBeNull();
    expect(photoOf(photoRow({ source_url: address })), "source").toBeNull();
  });

  it.each(["", "   ", "\n\t", "\u00a0"])(
    "the credit %j gives null",
    (credit) => {
      expect(photoOf(photoRow({ credit }))).toBeNull();
    },
  );

  it("credits with accents, emoji and markup are kept", () => {
    for (const credit of ["Zoe\u0308 紐約 ☕, CC0", "<b>A</b> & B", "0"]) {
      expect(photoOf(photoRow({ credit }))).toEqual({ ...VALID, credit });
    }
  });

  it("no photos section, an empty one, and other cafes' rows give null", () => {
    expect(pageOf(dataset([searchCafe()])).photo).toBeNull();
    expect(pageOf(withPhotos(undefined)).photo).toBeNull();
    expect(photoOf()).toBeNull();
    expect(
      photoOf(...[2, 0, -1, 11, 10].map((cafe_id) => photoRow({ cafe_id }))),
    ).toBeNull();
  });

  it("the first valid row of the cafe is used, whole", () => {
    const row = (name: string, overrides: Partial<PhotoRow> = {}) =>
      photoRow({
        image_url: `https://images.example.test/${name}.jpg`,
        source_url: `https://example.test/${name}`,
        credit: name,
        ...overrides,
      });
    expect(
      photoOf(
        row("other-cafe", { cafe_id: 2 }),
        row("bad-image", { image_url: "javascript:alert(312)" }),
        row("bad-source", { source_url: "/a" }),
        row("bad-credit", { credit: " " }),
        row("first"),
        row("second"),
      ),
    ).toEqual({
      imageUrl: "https://images.example.test/first.jpg",
      sourceUrl: "https://example.test/first",
      credit: "first",
    });
  });

  it("sweep: of all pairs of addresses, only two good ones give a photo", () => {
    const good = new Set(GOOD_ADDRESSES);
    const all = [...GOOD_ADDRESSES, ...BAD_ADDRESSES];
    const wrong: string[] = [];
    for (const image_url of all) {
      for (const source_url of all) {
        const shown = photoOf(photoRow({ image_url, source_url })) !== null;
        if (shown !== (good.has(image_url) && good.has(source_url))) {
          wrong.push(`${image_url} with ${source_url}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe("real cafes", () => {
  it.each([
    ["the fixture", loadFixture],
    ["the live sample", liveSample],
  ])("sweep over %s: no cafe has hours or a photo", (_name, load) => {
    const data: PublicDataset = load();
    const eligible = data.cafes.filter((cafe) => cafe.match_exclude === null);
    expect(eligible.length).toBeGreaterThan(30);
    for (const { id } of eligible) {
      expect(pageOf(data, id), `cafe ${id}`).toMatchObject({
        hours: null,
        photo: null,
      });
    }
  });

  it("sweep: with rows for all, each gets its own and the rest is unchanged", () => {
    const plain: PublicDataset = loadFixture();
    const data = deepFreeze<PublicDataset>({
      ...plain,
      cafes: plain.cafes.map((cafe) => ({
        ...cafe,
        opening_hours: `Mo ${cafe.id}; Tu off`,
      })),
      photos: plain.cafes
        .map(({ id }) => photoRow({ cafe_id: id, credit: `credit ${id}` }))
        .reverse(),
    });
    for (const { id, match_exclude } of plain.cafes) {
      const page = publicCafePage(data, id);
      if (match_exclude !== null) {
        expect(page, `cafe ${id}`).toBeNull();
        continue;
      }
      expect(page, `cafe ${id}`).toEqual({
        ...publicCafePage(plain, id),
        hours: [`Mo ${id}`, "Tu off"],
        photo: { ...VALID, credit: `credit ${id}` },
      });
      expect(publicCafePage(data, id)).toEqual(page);
    }
  });
});
