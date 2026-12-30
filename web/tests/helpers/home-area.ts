// Task 452: cafes in and around the opening area of the home map. Test-only.
//
// AREA: 24 of the 353 live cafes a 1440 x 900 map shows at the opening (read
// from `cafes`, read-only, 2026-12-30, in the order of md5(id::text)). FAR: live
// cafes in other boroughs, ids made up where the sample had none. UNMAPPED:
// three of the 42 live cafes with no coordinates. Business data only.
import { searchCafe, type SearchCafe } from "./search-cafes";

const AREA_ROWS = `
2213|Angry Amah Bubble Tea|109 Wooster|Manhattan|40.7247657775879|-74.0006103515625|-
2113|URBAN BACKYARD|161 6 AVENUE|Manhattan|40.725669467566|-74.00397585455|-
1467|PHYSICAL GRAFFITEA|96 ST MARKS PLACE|Manhattan|40.727405977264|-73.984882698356|-
4082|Vivi Bubble Tea|18 W 14th St|Manhattan|40.7360801696777|-73.9950523376465|-
2215|The Fourth|132 Park Ave S|Manhattan|40.7334117889404|-73.9899559020996|-
1089|LA BURDICK CHOCOLATE|156 PRINCE STREET|Manhattan|40.72591930365|-74.001226674804|-
744|FIFTH SQUARE|304 EAST 5 STREET|Manhattan|40.72658571856|-73.988566554447|-
4630|Wai Cafe|583 Avenue of the Americas|Manhattan|40.7291164398193|-73.9810676574707|-
521|COFFEE RX ROASTERS|33 EAST 8 STREET|Manhattan|40.731463603918|-73.994475894157|-
4142|Dunkin'|234 Thompson St|Manhattan|40.729528427124|-73.9983749389648|-
889|HEKATE'S CAFE & ELIXIR LOUNGE|167 AVENUE B|Manhattan|40.727185588474|-73.979658457266|-
196|BLANK STREET COFFEE|688 BROADWAY|Manhattan|40.728065586693|-73.994526688696|-
208|BLANK STREET|300 BLEECKER STREET|Manhattan|40.732553346657|-74.003770597893|-
1811|STARBUCKS|78 SPRING STREET|Manhattan|40.722595377766|-73.997857034258|true
4614|Vivi Bubble Tea|226 E 14th St|Manhattan|40.7325801849365|-73.9862289428711|-
3351|Breakfast by Salt's Cure|27 1/2 Morton St|Manhattan|40.7311401367188|-74.0044403076172|-
369|CAFE LA FE|70 EAST 1 STREET|Manhattan|40.723407299294|-73.988772742482|true
1505|PRINCE TEA HOUSE|204 EAST 10 STREET|Manhattan|40.729448233704|-73.986072892712|-
408|CAFFETTO|211 EAST 14 STREET|Manhattan|40.733085119469|-73.986678316752|-
4474|Tartinery Cafe Bar|233 Thompson St|Manhattan|40.7297458648682|-73.9991683959961|-
3304|Caffe Reggio|119 MacDougal St|Manhattan|40.7302894592285|-74.0003471374512|-
3626|Café Angelique|68 Bleecker St|Manhattan|40.7263774871826|-73.9954872131348|-
1117|LAZY BULLDOG|206 EAST 6 STREET|Manhattan|40.728128438115|-73.990316162512|-
885|HE HE CHA|42 UNIVERSITY PLACE|Manhattan|40.73233642364|-73.994161906741|-
`;

const FAR_ROWS = `
2615|茶水站|47-16 Bell Blvd|Queens|40.75653|-73.76754|-
9001|THE GRIND COFFEE BAR|1 MADE-UP STREET|Staten Island|40.509896890658|-74.244064845648|true
9002|YAAAS TEA|2 MADE-UP STREET|Queens|40.751867722884|-73.702815096973|-
1201|MADAME BONTE|1834 2 AVENUE|Manhattan|40.78337|-73.94771|true
`;

const UNMAPPED_ROWS = `
161|BIRCH COFFEE|-|Manhattan|-|-|-
407|CAFFEINE UNDERGROUND|447 CENTRAL AVE|-|-|-|-
431|CENTRAL PARK TENNIS SNACK BAR|-|Manhattan|-|-|true
`;

function read(rows: string): SearchCafe[] {
  const number = (text: string) => (text === "-" ? null : Number(text));
  return rows
    .trim()
    .split("\n")
    .map((row) => {
      const [id, name, address, borough, lat, lng, work] = row.split("|");
      return searchCafe({
        id: Number(id),
        name: name!,
        address: address === "-" ? null : address!,
        borough: borough === "-" ? null : borough!,
        latitude: number(lat!),
        longitude: number(lng!),
        work_friendly: work === "true" ? true : null,
      });
    });
}

export const AREA: readonly SearchCafe[] = read(AREA_ROWS);
export const FAR: readonly SearchCafe[] = read(FAR_ROWS);
export const UNMAPPED: readonly SearchCafe[] = read(UNMAPPED_ROWS);
