// Task 281: rows for the search result tests (src/lib/search/search.test.ts).
// Test-only.
//
// LIVE_ROWS was read from `cafes` and `cafe_mentions` with read-only selects
// on 2026-12-28: excluded cafes that have mentions, cafes with several (also
// contradicting) readings, cafes without coordinates or borough, every kind of
// `work_friendly`, Williamsburg and its edge, same-name branches, and names
// with accents, curly quotes or no Latin letter at all. Business names and
// addresses only: quotes, sources and people are left out.
import type { PublicDataset } from "../../src/lib/public/data";

export type SearchCafe = PublicDataset["cafes"][number];
export type SearchMention = PublicDataset["mentions"][number];
type Value = SearchMention["attributes"][string]["value"];

export function searchCafe(overrides: Partial<SearchCafe> = {}): SearchCafe {
  return {
    id: 1,
    name: "TEST CAFE",
    category: "coffee",
    work_friendly: null,
    match_exclude: null,
    address: "1 TEST STREET",
    borough: "Brooklyn",
    zipcode: null,
    website: null,
    // The middle of Williamsburg.
    latitude: 40.7081,
    longitude: -73.9571,
    ...overrides,
  };
}

/** Mention ids are only unique within `dataset`, which numbers them. */
export function searchMention(
  cafeId: number,
  values: Readonly<Record<string, Value>> = {},
  needsReview = false,
): SearchMention {
  return {
    id: 0,
    document_id: 10,
    cafe_id: cafeId,
    attributes: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [
        key,
        { value, evidence: "a made-up quote", locator: { found: true } },
      ]),
    ),
    sentiment: null,
    evidence: null,
    needs_review: needsReview,
  };
}

export function dataset(
  cafes: SearchCafe[],
  mentions: SearchMention[] = [],
): PublicDataset {
  return {
    cafes,
    mentions: mentions.map((mention, i) => ({ ...mention, id: i + 1 })),
    documents: [],
    creators: [],
  };
}

// id|name|address|borough|latitude|longitude|work_friendly|match_exclude|
// mentions, split by ";": "c" confirmed or "r" needs review, then the values.
const LIVE_ROWS = `
285|BREW BAR|11 GIFFORDS LANE|Staten Island|40.55105|-74.15026|-|generic_name|r:;r:laptop_friendly=yes,wifi=available
2732|Sips Cafe|5 Central Ave|Brooklyn|40.70259|-73.93285|-|generic_name|r:
4488|Coffee Ave|34-56 33rd St|Queens|40.75757|-73.92687|-|generic_name|r:seating=limited;r:
2175|WORK CAFE|85 NORTH 6 STREET|Brooklyn|40.71874|-73.96066|-|generic_name|
4500|Café|200 Eastern Pkwy|Brooklyn|40.67118|-73.96362|-|generic_name|
279|BOOK CLUB BAR|197 EAST 3 STREET|Manhattan|40.72292|-73.98355|-|-|r:seating=limited;r:;r:;r:;r:laptop_friendly=limited,outlets=some,wifi=available;c:;r:;r:laptop_friendly=yes
356|CAFE GRUMPY|193 MESEROLE AVENUE|Brooklyn|40.72844|-73.94862|true|-|r:noise=quiet,seating=ample,wifi=good;r:laptop_friendly=yes,seating=ample;r:;c:laptop_friendly=yes,wifi=good;c:laptop_friendly=yes,outlets=many,wifi=good
417|CAPITAL ONE CAFE|1843 BROADWAY|Manhattan|40.76921|-73.98211|true|-|c:laptop_friendly=yes,outlets=many,wifi=available;c:laptop_friendly=yes,outlets=many;c:laptop_friendly=yes,outlets=many,seating=ample,wifi=good
608|DEVOCION|25 EAST 20 STREET|Manhattan|40.73898|-73.98931|true|-|c:laptop_friendly=yes,wifi=available;c:laptop_friendly=yes;c:laptop_friendly=yes,seating=limited,wifi=available
980|JAVA GIRL|348 EAST 66 STREET|Manhattan|40.76448|-73.95999|-|-|c:;c:;c:seating=very_limited;c:;c:seating=limited;c:seating=limited
1049|KONA COFFEE ROASTERS|57 2 AVENUE|Manhattan|40.72579|-73.98972|true|-|r:outlets=many,seating=ample,wifi=available;c:laptop_friendly=yes,outlets=many,seating=ample,wifi=weekdays_only;r:laptop_friendly=yes,noise=quiet,seating=ample,wifi=weekdays_only;r:seating=ample;c:laptop_friendly=yes,outlets=some,seating=ample,wifi=available
1092|LA CABRA|1329 WILLOUGHBY AVENUE|Brooklyn|40.70602|-73.92106|-|-|r:laptop_friendly=limited;r:laptop_friendly=limited,outlets=few,wifi=available;r:seating=limited;r:
1201|MADAME BONTE|1834 2 AVENUE|Manhattan|40.78337|-73.94771|false|-|c:laptop_friendly=limited;c:laptop_friendly=yes;c:;c:noise=quiet;c:;c:;r:
1444|PARTNERS COFFEE|125 NORTH 6 STREET|Brooklyn|40.71783|-73.95920|-|-|r:laptop_friendly=yes;r:laptop_friendly=yes,seating=ample,wifi=available;r:noise=loud;r:wifi=good
1517|QAHWAH HOUSE|162 BEDFORD AVENUE|Brooklyn|40.71847|-73.95705|-|-|r:outlets=few;r:laptop_friendly=yes,seating=ample;r:noise=loud,wifi=good;r:;c:
1599|SEY COFFEE|18 GRATTAN STREET|Brooklyn|40.70550|-73.93255|true|-|r:laptop_policy=no_laptops;r:laptop_friendly=limited,seating=limited;c:laptop_friendly=limited,laptop_policy=time_limit;c:;c:;c:laptop_friendly=yes,outlets=some,wifi=available;c:laptop_friendly=yes,outlets=some,wifi=available;c:outlets=some,wifi=good;c:outlets=some,wifi=available
2003|THE CHIPPED CUP|3610 BROADWAY|Manhattan|40.82867|-73.94879|true|-|c:laptop_friendly=yes,outlets=some,wifi=good;r:;c:laptop_friendly=yes,seating=ample,wifi=unreliable;c:laptop_friendly=yes,noise=quiet,outlets=some,wifi=unreliable
2064|THE WEST|379 UNION AVENUE|Brooklyn|40.71190|-73.95128|-|-|r:laptop_friendly=yes,outlets=some;r:;r:;r:laptop_friendly=yes;r:;r:laptop_friendly=yes;r:laptop_friendly=yes;r:
2652|Devoción|69 Grand St|Brooklyn|40.71606|-73.96472|true|-|c:;c:laptop_friendly=yes,wifi=weekdays_only;c:outlets=many,wifi=good;c:laptop_friendly=yes,outlets=many,wifi=good
3016|Cafe-Flor|218 8th Ave|Manhattan|40.74406|-73.99913|true|-|c:wifi=available;r:;c:outlets=many,wifi=available;r:outlets=few,wifi=available;c:laptop_friendly=yes,noise=moderate,outlets=many,wifi=available
3304|Caffe Reggio|119 MacDougal St|Manhattan|40.73029|-74.00035|-|-|r:;r:;r:;r:seating=limited,wifi=available;c:seating=limited;r:outlets=none
3726|Vineapple|71 Pineapple St|Brooklyn|40.69838|-73.99285|true|-|c:laptop_friendly=yes,noise=quiet;c:noise=quiet;r:;r:;c:laptop_friendly=yes;r:
4007|Pause Cafe|3 Clinton St|Manhattan|40.72118|-73.98407|true|-|r:;c:laptop_friendly=yes,outlets=many,wifi=good;c:outlets=few,seating=ample,wifi=available;c:laptop_friendly=yes,outlets=few,seating=ample,wifi=available
4611|Paper Coffee|44 W 29th St|Manhattan|40.74617|-73.98954|true|-|c:;c:laptop_friendly=yes,noise=quiet;c:outlets=some,wifi=available;c:laptop_friendly=yes;c:outlets=some,wifi=available
850|GREGORY'S COFFEE|12 EAST 46 STREET|Manhattan|-|-|true|-|c:laptop_friendly=yes,seating=ample,wifi=available
1340|NBHD BRULEE|2620 FREDERICK DOUGLASS BOULEVARD|Manhattan|-|-|true|-|c:laptop_friendly=yes,outlets=some;r:;r:laptop_friendly=yes
1767|STARBUCKS|49 1/2 1 AVENUE|Manhattan|-|-|true|-|
1770|STARBUCKS|0 GRAND CENTRAL STATION TERMINAL|Manhattan|-|-|true|-|
569|CUP OF BROOKLYN|1071B GATES AVE|Brooklyn|-|-|-|-|
163|BIRCH COFFEE|8 SPRUCE ST|-|-|-|-|-|
407|CAFFEINE UNDERGROUND|447 CENTRAL AVE|-|-|-|-|-|
41|ABRACO|81 EAST 7 STREET|Manhattan|40.72726|-73.98641|false|-|c:laptop_friendly=no,laptop_policy=no_laptops;c:
184|BLACK BRICK|300 BEDFORD AVENUE|Brooklyn|40.71414|-73.96153|false|-|c:wifi=unreliable;c:;c:laptop_friendly=limited
599|DEAR HAN CAFE|59-02 WOODSIDE AVENUE|Queens|40.74533|-73.90540|false|-|c:laptop_policy=no_laptops
1918|STELLA & FLY|1705 1 AVENUE|Manhattan|40.77837|-73.94829|false|-|c:laptop_friendly=limited;c:;c:;r:;c:
3082|Santa Chiara Caffé|52-41 Center Blvd|Queens|40.74117|-73.96028|false|-|c:laptop_friendly=no;r:
287|BRIGHT SIDE|184 KENT AVENUE|Brooklyn|40.71848|-73.96370|-|-|c:outlets=none,wifi=none
311|BUTLER|101 NORTH 8 STREET|Brooklyn|40.71968|-73.95920|-|-|r:;c:seating=ample
789|GLORY DAYS|544 UNION AVENUE|Brooklyn|40.71732|-73.95167|-|-|c:
1109|LAND TO SEA|402 GRAHAM AVENUE|Brooklyn|40.71681|-73.94475|-|-|r:;r:
1172|LOAF ON PAPER|64 GRAND ST|Brooklyn|40.71585|-73.96494|-|-|r:laptop_friendly=yes,noise=quiet;c:
1231|MARU COFFEE|320 WYTHE AVENUE|Brooklyn|40.71531|-73.96468|-|-|r:;c:;c:
2921|Littleneck Outpost|855 Grand St|Brooklyn|40.71238|-73.93961|-|-|r:
29|787 COFFEE|595 METROPOLITAN AVENUE|Brooklyn|40.71410|-73.94898|true|-|c:;r:laptop_friendly=yes,wifi=good
153|BEFORE COFFEE|9 MESEROLE STREET|Brooklyn|40.70745|-73.94993|-|-|c:
341|CAFE BUREAU|251 GRAND STREET|Brooklyn|40.71346|-73.95872|-|-|c:;c:
541|COPPER MUG COFFEE|131 NORTH 4 STREET|Brooklyn|40.71641|-73.95988|-|-|r:outlets=few,wifi=unreliable;r:wifi=good;r:;r:;c:
611|DEVOCION|148 GRAND STREET|Brooklyn|40.71480|-73.96206|true|-|c:;c:laptop_friendly=yes,outlets=many
936|HUNGRY GHOST|231 BEDFORD AVENUE|Brooklyn|40.71607|-73.95960|-|-|r:laptop_friendly=yes,wifi=available
1863|STARBUCKS|405 UNION AVENUE|Brooklyn|40.71253|-73.95139|true|-|r:seating=ample
2016|THE FICTION|308 HOOPER STREET|Brooklyn|40.70727|-73.95388|-|-|r:;r:;c:
2803|Lion's Milk|104 Roebling St|Brooklyn|40.71589|-73.95577|-|-|r:;c:seating=ample,wifi=good
4396|Think Coffee|10 Devoe St|Brooklyn|40.71292|-73.95098|-|-|r:laptop_friendly=yes,seating=ample;r:;r:;r:
2562|Café Miguel|636 Grand St|Brooklyn|40.71120|-73.94672|true|-|
384|CAFE SUSANNE|8 RIVER STREET|Brooklyn|40.71314|-73.96832|-|-|
2210|Puerh Brooklyn teashop|174 Grand St|Brooklyn|40.71438|-73.96116|-|-|
2293|Devocion Coffee|69 Borinquen Pl|Brooklyn|40.71007|-73.95732|-|-|
2639|Starbucks Reserve|154 N 7th St|Brooklyn|40.71800|-73.95822|-|-|
4030|Weekends|155 S 4th St|Brooklyn|40.71161|-73.96197|-|-|
4627|Two Hands|262 Kent Ave|Brooklyn|40.71607|-73.96636|-|-|
609|DEVOCION|300 LIVINGSTON STREET|Brooklyn|40.68835|-73.98247|-|-|
612|DEVOCION|105 YORK STREET|Brooklyn|40.70151|-73.98645|-|-|
193|BLACK STAR BAKERY & CAFE|1597 YORK AVENUE|Manhattan|40.77491|-73.94787|-|-|c:outlets=none,wifi=none;r:
313|BUTLER|177 LAFAYETTE STREET|Manhattan|40.72049|-73.99866|-|-|r:laptop_policy=weekends_no_laptops,wifi=available
768|FRAME|1413 2 AVENUE|Manhattan|40.76987|-73.95759|-|-|c:laptop_policy=weekends_no_laptops,seating=ample,wifi=good;r:;r:;r:;r:
971|IRVING FARM|224 WEST 79 STREET|Manhattan|40.78352|-73.97925|true|-|c:laptop_friendly=yes,seating=ample;c:outlets=many,seating=ample,wifi=none
1219|MAMAN|154 COURT STREET|Brooklyn|40.68869|-73.99285|-|-|r:laptop_friendly=no,laptop_policy=no_laptops
1443|PARTNERS COFFEE|44 CHARLES STREET|Manhattan|40.73501|-74.00229|-|-|r:;r:outlets=none
1635|SOLID STATE COFFEE|104 WEST 71 STREET|Manhattan|40.77683|-73.97957|-|-|r:;r:;c:wifi=none;c:;c:wifi=none;c:;c:;c:;c:;r:;c:
2096|TOPOS TOO|59-22 MYRTLE AVENUE|Queens|40.70050|-73.89886|true|-|c:laptop_friendly=yes,seating=limited,wifi=none
3112|Dear Mama|611 W 129th St|Manhattan|40.81665|-73.95837|-|-|c:noise=loud;c:;r:laptop_friendly=yes,wifi=available
282|BREAD & JOE|618 4 AVENUE|Brooklyn|40.66471|-73.99361|-|-|
986|JOE & THE JUICE|161 PRINCE STREET|Manhattan|40.72599|-74.00132|-|-|
988|JOE & THE JUICE|993 LEXINGTON AVENUE|Manhattan|40.77011|-73.96242|true|-|
1004|JOE COFFEE|GRAND CENTRAL TERMINAL|Manhattan|-|-|-|-|
3382|Joe Coffee|-|Queens|40.64595|-73.77789|-|-|
3812|Joe's cafe|801 Bergen St|Brooklyn|40.67815|-73.96133|-|-|
2358|Joey Bats Cafe|50 Avenue B|Manhattan|40.72322|-73.98286|-|-|
3626|Café Angelique|68 Bleecker St|Manhattan|40.72638|-73.99549|-|-|
3386|Café Angelique|49 Grove St|Manhattan|40.73293|-74.00398|-|-|
2275|Bartleby’s Cafe|630 Flushing Ave Unit 5|Brooklyn|40.69989|-73.94820|-|-|
2631|Càphê Đen|134-16 36th Rd|Queens|40.76126|-73.83321|-|-|
4458|El Rincón  Naranjaleño|103-18 Roosevelt Ave|Queens|40.74951|-73.86216|-|-|
3006|灵魂密室|32-17 College Point Blvd|Queens|40.76578|-73.83697|-|-|
2615|茶水站|47-16 Bell Blvd|Queens|40.75653|-73.76754|-|-|
2459|秦記桂林米粉 & In Cha印茶|6003 7th Ave|Brooklyn|40.63657|-74.01178|-|-|
3118|101 Cafe|-|Staten Island|40.61160|-74.15567|-|-|
`;

function readLive(): PublicDataset {
  const orNull = (text: string) => (text === "-" ? null : text);
  const number = (text: string) => (text === "-" ? null : Number(text));
  const cafes: SearchCafe[] = [];
  const mentions: SearchMention[] = [];
  for (const line of LIVE_ROWS.trim().split("\n")) {
    const cells = line.split("|");
    if (cells.length !== 9) throw new Error(`Bad row: ${line}`);
    const [id, name, address, borough, lat, lon, work, exclude, notes] = cells;
    cafes.push(
      searchCafe({
        id: Number(id),
        name: name!,
        address: orNull(address!),
        borough: orNull(borough!),
        latitude: number(lat!),
        longitude: number(lon!),
        work_friendly: work === "-" ? null : work === "true",
        match_exclude: orNull(exclude!),
      }),
    );
    for (const note of notes!.split(";").filter(Boolean)) {
      const values = note
        .slice(2)
        .split(",")
        .filter(Boolean)
        .map((pair) => pair.split("=") as [string, string]);
      mentions.push(
        searchMention(
          Number(id),
          Object.fromEntries(values),
          note.startsWith("r"),
        ),
      );
    }
  }
  return dataset(cafes, mentions);
}

/** A new copy on each call. */
export const liveSample = (): PublicDataset => readLive();
