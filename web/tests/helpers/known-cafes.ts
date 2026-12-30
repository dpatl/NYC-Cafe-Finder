// Task 457: every eligible live cafe with a confirmed word on Wi-Fi, outlets or
// noise, so that "few or no cafes in view" is tested on how thin the data is.
// Test-only.
//
// Read from `cafes` and `cafe_mentions` (confirmed, not superseded) with one
// read-only select on 2026-12-30: 121 cafes. Each row is
// id|name|borough|latitude|longitude|work_friendly|mentions, split by ";", with
// w = wifi, o = outlets, n = noise. Business data only: no quote, source or
// person, and no address.
import {
  dataset,
  searchCafe,
  searchMention,
  type SearchCafe,
} from "./search-cafes";
import type { PublicDataset } from "../../src/lib/public/data";

const ROWS = `
18|7 GRAMS CAFFE|Manhattan|40.74574|-73.99444|-|w=available;w=available,o=few
28|787 COFFEE|Manhattan|40.71640|-74.00478|true|o=some
30|787 COFFEE|Manhattan|40.72959|-73.98695|true|w=good
34|787 COFFEE|Manhattan|40.77462|-73.95602|true|w=available
61|AMANO CAFE|Manhattan|40.73214|-74.00152|true|w=available,o=some,n=quiet;w=available,o=some
136|BARNES & NOBLE CAFE|Manhattan|40.73702|-73.99006|true|w=available,o=some
138|BARNES & NOBLE CAFE|Manhattan|40.75579|-73.97874|-|w=available,o=few
142|B-CUP CAFE|Manhattan|40.72840|-73.97880|-|w=available
168|BIRCH COFFEE|Manhattan|40.79327|-73.96723|true|w=available,o=few
184|BLACK BRICK|Brooklyn|40.71414|-73.96153|false|w=unreliable
193|BLACK STAR BAKERY & CAFE|Manhattan|40.77491|-73.94787|-|w=none,o=none
237|BLU CAFE|Manhattan|40.77667|-73.98923|-|w=good,o=few
241|BLUE BOTTLE COFFEE|Manhattan|40.80617|-73.96525|true|w=available
248|BLUE BOTTLE COFFEE|Manhattan|40.73857|-73.98754|-|w=good
261|BLUESTOCKINGS|Manhattan|40.71899|-73.98607|true|w=available
275|BOND ST COFFEE & GOODS|Brooklyn|40.67789|-73.99074|-|w=good
287|BRIGHT SIDE|Brooklyn|40.71848|-73.96370|-|w=none,o=none
328|CAFE AMBROSIA|Manhattan|40.74722|-74.00305|true|w=available,o=some;w=good
345|CAFE CALACA|Brooklyn|40.68141|-73.95571|true|w=available
356|CAFE GRUMPY|Brooklyn|40.72844|-73.94862|true|w=good;w=good,o=many
369|CAFE LA FE|Manhattan|40.72341|-73.98877|true|w=available,o=some
374|CAFE LYRIA|Manhattan|40.72585|-73.99531|true|w=available
402|CAFFE TORINO|Queens|40.75586|-73.91915|-|n=quiet
417|CAPITAL ONE CAFE|Manhattan|40.76921|-73.98211|true|w=available,o=many;o=many;w=good,o=many
445|CHAOTIC GOOD CAFE|Manhattan|40.78645|-73.97621|-|w=available,o=some;o=few
477|CITIZENS OF CHELSEA|Manhattan|40.74780|-74.00047|true|w=available,o=some
478|CITY LEAGUE COFFEE|Brooklyn|40.63517|-74.02330|-|o=many
497|COFFEE & CHISME|Brooklyn|40.66369|-73.99100|true|o=some
505|COFFEE CHECK|Brooklyn|40.73332|-73.95937|-|n=loud
568|CULTURE ESPRESSO|Manhattan|40.75184|-73.98486|-|n=quiet
608|DEVOCION|Manhattan|40.73898|-73.98931|true|w=available;w=available
611|DEVOCION|Brooklyn|40.71480|-73.96206|true|o=many
712|ELSEWHERE ESPRESSO|Manhattan|40.72701|-73.98760|true|w=available
716|ENOCH'S|Manhattan|40.75633|-73.99786|-|w=available
730|EVERYMAN ESPRESSO|Manhattan|40.73314|-73.98898|-|w=available
739|FELIX ROASTING CO.|Manhattan|40.74484|-73.98298|-|w=available,o=none;w=available,o=few
768|FRAME|Manhattan|40.76987|-73.95759|-|w=good
842|GREGORYS COFFEE|Manhattan|40.76561|-73.95761|-|w=available,o=few
850|GREGORY'S COFFEE|Manhattan|-|-|true|w=available
855|GREY CAFE|Queens|40.75795|-73.78641|true|n=quiet
919|HOMECOMING|Brooklyn|40.72870|-73.95739|true|w=available
932|HUNGRY GHOST|Brooklyn|40.71447|-73.94505|true|w=available
944|IC BROOKLYN CAFE|Brooklyn|40.70114|-73.92648|true|w=available
957|INES CAFE|Manhattan|40.76885|-73.95441|true|w=available
971|IRVING FARM|Manhattan|40.78352|-73.97925|true|w=none,o=many
998|JOE COFFEE|Manhattan|40.73506|-73.99351|-|w=available,o=few
1034|KING'S STREET COFFEE|Manhattan|40.74763|-73.99044|-|w=good
1039|KINSHIP COFFEE ROASTERS|Queens|40.77680|-73.92131|true|w=good
1049|KONA COFFEE ROASTERS|Manhattan|40.72579|-73.98972|true|w=weekdays_only,o=many;w=available,o=some
1055|KOS KAFFE|Brooklyn|40.67482|-73.98158|false|w=available
1201|MADAME BONTE|Manhattan|40.78337|-73.94771|false|n=quiet
1273|MILK & PULL|Queens|40.70183|-73.90606|true|w=available,o=few
1305|MOLASSES BOOKS|Brooklyn|40.70074|-73.92389|-|n=quiet
1332|MUSE CAFE|Brooklyn|40.66636|-73.98532|-|o=many
1340|NBHD BRULEE|Manhattan|-|-|true|o=some
1351|NGATSO CAFE|Queens|40.74641|-73.90084|true|w=good,o=few
1354|NINTH STREET ESPRESSO|Manhattan|40.72522|-73.97785|false|w=available
1374|NOW OR NEVER COFFEE|Manhattan|40.72281|-74.00466|true|w=available,o=many
1389|ODD FOX COFFEE|Brooklyn|40.73270|-73.95466|true|w=available;w=good
1420|OVERFLOW COFFEE|Queens|40.74599|-73.95302|-|w=good,o=some
1424|PADMORE'S|Brooklyn|40.68149|-73.95353|-|o=many
1434|PANORAMA OF MY SILENCE-HEART|Queens|40.71237|-73.80652|-|w=good
1468|PICKY BARISTA|Manhattan|40.80984|-73.95831|true|o=few,n=moderate
1492|POLLY'S CAFE|Brooklyn|40.66808|-73.95344|true|n=moderate
1538|RED PIPES CAFE|Queens|40.71956|-73.84321|-|w=available
1539|RED ROVER|Brooklyn|40.73110|-73.95440|true|o=many
1562|ROOM 205|Brooklyn|40.67120|-73.98872|true|w=good,o=few
1581|SAMMY L COFFEE|Manhattan|40.73181|-73.98825|true|w=available
1588|Sebastian's Cafe & Creamery|Manhattan|40.77785|-73.94867|-|w=available
1599|SEY COFFEE|Brooklyn|40.70550|-73.93255|true|w=available,o=some;w=good,o=some
1635|SOLID STATE COFFEE|Manhattan|40.77683|-73.97957|-|w=none;w=none
1924|STUMPTOWN COFFEE ROASTERS|Manhattan|40.73274|-73.99755|-|o=many
1934|SUNRISE SUNSET|Brooklyn|40.69364|-73.92285|true|o=many;n=quiet
1943|SWEET SUNDAYS CAFE|Brooklyn|40.64509|-73.94940|-|w=available
1949|SWEETLEAF COFFEE ROASTERS|Queens|40.74313|-73.95154|true|o=some
1978|TELEGRAPHE CAFE|Manhattan|40.74009|-73.99556|true|w=available
1987|THAYER|Manhattan|40.72472|-73.98145|-|w=available
1992|THE BEAN|Manhattan|40.72566|-73.98979|true|w=available,o=some
2001|THE CENTER FOR FICTION|Brooklyn|40.68679|-73.97851|-|n=quiet
2003|THE CHIPPED CUP|Manhattan|40.82867|-73.94879|true|w=good,o=some;w=unreliable;w=unreliable,o=some,n=quiet
2013|THE DUO|Queens|40.76244|-73.83167|true|w=available,o=few
2034|THE LOST DRAFT|Manhattan|40.72068|-73.99727|true|w=available,o=some
2057|THE TOWNHOUSE CAFE|Manhattan|40.79138|-73.94689|-|w=available,o=some
2066|THINK COFFEE|Manhattan|40.72827|-73.99550|true|w=available,o=some
2068|THINK COFFEE|Manhattan|40.73807|-73.98371|true|w=good
2088|TIKAL CAFE|Brooklyn|40.69103|-73.90530|-|w=available
2096|TOPOS TOO|Queens|40.70050|-73.89886|true|w=none
2124|VARIETY COFFEE ROASTERS|Manhattan|40.74529|-73.99476|-|w=good;w=available,o=some
2125|VARIETY COFFEE ROASTERS|Brooklyn|40.66759|-73.98101|true|w=available
2135|VELVETTE BREW|Brooklyn|40.67390|-73.98234|-|o=many;w=good
2366|Charlotte Cafe|Manhattan|40.79417|-73.97251|-|w=available,o=some
2472|Still Life|Brooklyn|40.67937|-73.98538|-|n=quiet
2512|Long Shadow Coffee|Brooklyn|40.66858|-73.99319|-|o=many
2525|Altitude Coffee|Brooklyn|40.70059|-73.91298|-|n=quiet
2562|Café Miguel|Brooklyn|40.71120|-73.94672|true|w=good
2577|Madame Sousou Cafe|Queens|40.76335|-73.92199|true|o=some;w=available,o=some
2652|Devoción|Brooklyn|40.71606|-73.96472|true|w=weekdays_only;w=good,o=many;w=good,o=many
2802|Froth New York|Manhattan|40.72031|-73.98878|true|w=good
2803|Lion's Milk|Brooklyn|40.71589|-73.95577|-|w=good
2875|Espresso 77|Queens|40.74963|-73.88890|true|w=available
3016|Cafe-Flor|Manhattan|40.74406|-73.99913|true|w=available;w=available,o=many;w=available,o=many,n=moderate
3112|Dear Mama|Manhattan|40.81665|-73.95837|-|n=loud
3194|Black Cat LES|Manhattan|40.71899|-73.98461|true|w=available;w=available,o=some
3311|Gregorys Coffee|Manhattan|40.74840|-73.99281|true|w=available,o=few
3472|House Party Cafe|Brooklyn|40.68859|-73.91684|-|w=available,o=some
3560|Mottley Kitchen|Bronx|40.81020|-73.92165|true|w=available
3585|The Granddaddy|Manhattan|40.71781|-73.99199|true|w=good;w=good,o=few
3649|The Bean|Manhattan|40.72972|-73.98946|true|w=available
3672|Charlotte Cafe|Manhattan|40.74432|-73.97641|true|w=available,o=some
3695|Café Maud|Manhattan|40.72868|-73.98738|true|w=available
3726|Vineapple|Brooklyn|40.69838|-73.99285|true|n=quiet;n=quiet
3769|MOKAFÉ|Manhattan|40.75813|-73.98930|-|w=good,o=many;w=unreliable,o=none
3823|Nook|Brooklyn|40.70517|-73.92460|-|n=quiet
3840|Gossip Coffee|Queens|40.76445|-73.91653|true|w=available,o=few
4007|Pause Cafe|Manhattan|40.72118|-73.98407|true|w=good,o=many;w=available,o=few;w=available,o=few
4153|Verse|Queens|40.77081|-73.92013|-|w=available
4191|Tin Cup Cafe|Brooklyn|40.66133|-73.99688|-|o=many
4215|Ringolevio|Brooklyn|40.71906|-73.94344|true|w=available
4276|Spring Cafe Aspen|Manhattan|40.72868|-73.99501|-|w=available,o=few
4523|Artpresso Cafe|Queens|40.75343|-73.93407|true|o=many
4611|Paper Coffee|Manhattan|40.74617|-73.98954|true|n=quiet;w=available,o=some;w=available,o=some
`;

const SUBJECTS: Readonly<Record<string, string>> = {
  w: "wifi",
  o: "outlets",
  n: "noise",
};

/** They, and `others` (cafes nothing is known of) that are not among them. */
export function knownCafes(others: readonly SearchCafe[] = []): PublicDataset {
  const number = (text: string) => (text === "-" ? null : Number(text));
  const rows = ROWS.trim()
    .split("\n")
    .map((row) => row.split("|"));
  const cafes = rows.map(([id, name, borough, lat, lng, work]) =>
    searchCafe({
      id: Number(id),
      name: name!,
      address: null,
      borough: borough!,
      latitude: number(lat!),
      longitude: number(lng!),
      work_friendly: work === "-" ? null : work === "true",
    }),
  );
  const mentions = rows.flatMap((row) =>
    row[6]!.split(";").map((note) =>
      searchMention(
        Number(row[0]),
        Object.fromEntries(
          note.split(",").map((pair) => {
            const [subject, value] = pair.split("=");
            return [SUBJECTS[subject!]!, value!];
          }),
        ),
      ),
    ),
  );
  const used = new Set(cafes.map(({ id }) => id));
  return dataset(
    [...cafes, ...others.filter(({ id }) => !used.has(id))],
    mentions,
  );
}
