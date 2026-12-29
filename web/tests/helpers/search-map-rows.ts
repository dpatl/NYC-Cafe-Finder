// Task 335: real rows for the pins of the home search. Test-only.
//
// Read from live `cafes` with read-only selects on 2026-12-29 (about 240 rows
// that are not excluded: without coordinates, address or borough, the longest
// and the non-ASCII addresses, and a random part). In that sample a cafe has
// both coordinates or neither. Business names and addresses only.
import type { PublicDataset } from "@/lib/public/data";
import { dataset, searchCafe } from "./search-cafes";

// id|name|address|borough|latitude|longitude|work_friendly
const ROWS = `
161|BIRCH COFFEE|134 1/2 EAST 62 STREET|Manhattan|-|-|-
163|BIRCH COFFEE|8 SPRUCE ST|-|-|-|-
176|BISOUX MARKET, WORLD BEAN|LAGUARDIA AIRPORT|Queens|-|-|-
421|CARDINAL CAFE|9420 GUY R BREWER BLVD|-|-|-|-
701|EATALY WINE BAR T8 (Gate 45)|SPACE C4 JFK INT'L AIRPORT TERMINAL 8|Queens|-|-|-
2243|Sorrento Espresso Bar|-|Brooklyn|40.6119480133057|-73.9976501464844|-
2386|Blank Street Coffee|-|Brooklyn|40.6880722045898|-73.9893646240234|-
2887|Poetica Coffee Truck|-|Brooklyn|40.6636142730713|-73.9630241394043|-
3118|101 Cafe|-|Staten Island|40.6116027832031|-74.1556701660156|-
3150|Blank Street Coffee|-|Brooklyn|40.7186756134033|-73.9521141052246|-
3382|Joe Coffee|-|Queens|40.6459465026855|-73.7778930664062|-
4143|Starbucks|HMS Host - Terminal one JFK Airport Buil, Central Terminal Area|Queens|40.642936706543|-73.7907600402832|-
4321|Starbucks|378 Avenue Of The Americas (6th & Wave, Rly (Waverly Place))|Manhattan|40.7330932617188|-73.9999351501465|-
3833|Starbucks|1728 Eastchester Rd (Morris Park, East, Chester Rd - Bronx)|Bronx|40.8471508026123|-73.8447074890137|-
4158|World Bean|John F Kennedy International Airport Queens, Terminal 2|Queens|40.6586780548096|-73.7953224182129|-
3878|Daisy coffee & tea|509, khóm 1, phường 1, thị xã Giá Rai, tỉnh Bạc liêu|Queens|40.7629566192627|-73.7784996032715|-
1707|STARBUCKS (Fordham University)|441 EAST FORDHAM ROAD|Bronx|40.860726736162|-73.889533661913|true
762|FORDHAM POD EXPRESS AT KEATING HALL|441 EAST FORDHAM ROAD|Bronx|40.860726736162|-73.889533661913|-
27|787 COFFEE|60 WEST 129 STREET|Manhattan|40.809812096937|-73.942461175909|true
168|BIRCH COFFEE|750 COLUMBUS AVENUE|Manhattan|40.793271006537|-73.967232576915|true
1863|STARBUCKS|405 UNION AVENUE|Brooklyn|40.712531008349|-73.951386577078|true
4503|Tacoffee|572 Grand St|Brooklyn|40.7110385894775|-73.9490013122559|-
3445|Lattente|219 Bedford Ave|Brooklyn|40.7164688110352|-73.9590187072754|-
384|CAFE SUSANNE|8 RIVER STREET|Brooklyn|40.713143530991|-73.968321807098|-
2273|Café Brume|80 Montague St|Brooklyn|40.6951732635498|-73.9962463378906|-
4393|Effy's Café|1395 Lexington Ave|Manhattan|40.783031463623|-73.9524955749512|-
2400|Isadora’s Cafe|16 E 52nd St|Manhattan|40.7591896057129|-73.9753608703613|-
433|CHA &|355 GRAND STREET|Manhattan|40.716732072667|-73.989275295386|-
2021|THE HIDEOUT|42 RIVINGTON STREET|Manhattan|40.720887802221|-73.991035129781|-
2766|Kung Fu Tea|251-73 Jericho Turnpike|Queens|40.7274227142334|-73.7109184265137|-
2371|Dunkin'|6000 Shore Pkwy Gulf Gas Station|Brooklyn|40.5925045013428|-73.9082527160645|-
`;

const orNull = (text: string) => (text === "-" ? null : text);
const number = (text: string) => (text === "-" ? null : Number(text));

/** A new copy on each call. */
export function mapRows(): PublicDataset {
  return dataset(
    ROWS.trim()
      .split("\n")
      .map((line) => {
        const cells = line.split("|");
        if (cells.length !== 7) throw new Error(`Bad row: ${line}`);
        const [id, name, address, borough, lat, lon, work] = cells;
        return searchCafe({
          id: Number(id),
          name: name!,
          address: orNull(address!),
          borough: orNull(borough!),
          latitude: number(lat!),
          longitude: number(lon!),
          work_friendly: work === "-" ? null : work === "true",
        });
      }),
  );
}
