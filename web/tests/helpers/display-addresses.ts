// Task 460: addresses for the display-address and cafe-sheet tests. Test-only.
//
// Read from `cafes` with read-only selects on 2026-12-30. Business addresses
// only.

/** One live address and the form a person would write. */
export interface AddressCase {
  id: number;
  stored: string;
  expected: string;
}

// The first 100 eligible all-capitals addresses in the order of md5(id::text),
// so the draw is random but repeatable (2,161 addresses are all in capitals):
//   select id, address from cafes where match_exclude is null
//     and address ~ '[A-Z]' and address !~ '[a-z]'
//   order by md5(id::text) limit 100
const SAMPLE_ROWS = `
1970|445 ALBEE SQUARE|445 Albee Square
363|499 VAN BRUNT STREET|499 Van Brunt Street
168|750 COLUMBUS AVENUE|750 Columbus Avenue
2081|1250 BROADWAY|1250 Broadway
1994|281 VAN BRUNT STREET|281 Van Brunt Street
2184|40-52 MAIN STREET|40-52 Main Street
610|600 LEXINGTON AVENUE|600 Lexington Avenue
1164|25-35 36 AVENUE|25-35 36 Avenue
381|940 4 AVENUE|940 4 Avenue
236|1203 BAY STREET|1203 Bay Street
348|286 BROOME STREET|286 Broome Street
833|421 2 AVENUE|421 2 Avenue
138|555 5 AVENUE|555 5 Avenue
899|4505 8 AVENUE|4505 8 Avenue
1195|4211 BROADWAY|4211 Broadway
2045|1707 AMSTERDAM AVENUE|1707 Amsterdam Avenue
1283|33 PELL STREET|33 Pell Street
2113|161 6 AVENUE|161 6 Avenue
433|355 GRAND STREET|355 Grand Street
1457|158 DYCKMAN STREET|158 Dyckman Street
1700|575 5 AVENUE|575 5 Avenue
1329|80-62 LEFFERTS BOULEVARD|80-62 Lefferts Boulevard
550|482 3 AVENUE|482 3 Avenue
1559|92-06 ROCKAWAY BEACH BOULEVARD|92-06 Rockaway Beach Boulevard
1024|360 FURMAN STREET|360 Furman Street
2176|LAGUARDIA AIRPORT|LaGuardia Airport
1467|96 ST MARKS PLACE|96 St Marks Place
890|570 HENRY STREET|570 Henry Street
134|3009 BROADWAY|3009 Broadway
245|10 EAST 53 STREET|10 East 53 Street
841|58 WEST 44 STREET|58 West 44 Street
2121|525 8 AVENUE|525 8 Avenue
27|60 WEST 129 STREET|60 West 129 Street
1707|441 EAST FORDHAM ROAD|441 East Fordham Road
195|480 MADISON STREET|480 Madison Street
461|1508 AVENUE J|1508 Avenue J
63|860 MANHATTAN AVENUE|860 Manhattan Avenue
252|441 8TH AVE|441 8th Ave
1019|192-02 NORTHERN BOULEVARD|192-02 Northern Boulevard
1950|159 FREEMAN STREET|159 Freeman Street
1089|156 PRINCE STREET|156 Prince Street
339|925 MARCY AVENUE|925 Marcy Avenue
933|183 STERLING PLACE|183 Sterling Place
180|2900 BEDFORD AVENUE|2900 Bedford Avenue
1911|110 PEARL STREET|110 Pearl Street
595|8 WILSON AVENUE|8 Wilson Avenue
367|599 LEXINGTON AVENUE|599 Lexington Avenue
2048|200 LEXINGTON AVENUE|200 Lexington Avenue
629|125 PARK AVENUE|125 Park Avenue
1792|61-35 JUNCTION BLVD|61-35 Junction Blvd
1338|39-07 PRINCE STREET|39-07 Prince Street
1799|55 BROAD STREET|55 Broad Street
744|304 EAST 5 STREET|304 East 5 Street
2109|14-31 150 STREET|14-31 150 Street
384|8 RIVER STREET|8 River Street
1895|511 LEXINGTON AVENUE|511 Lexington Avenue
2021|42 RIVINGTON STREET|42 Rivington Street
1909|155 WATER STREET|155 Water Street
221|135 WILLIAM STREET|135 William Street
269|1138 1 AVENUE|1138 1 Avenue
896|705 59 STREET|705 59 Street
1077|42-21 BELL BOULEVARD|42-21 Bell Boulevard
158|532B FOREST AVENUE|532B Forest Avenue
1428|349 UNION AVENUE|349 Union Avenue
126|647 2 AVENUE|647 2 Avenue
1997|1129 BEDFORD AVENUE|1129 Bedford Avenue
1830|50 COURT STREET|50 Court Street
762|441 EAST FORDHAM ROAD|441 East Fordham Road
580|1702 STANHOPE STREET|1702 Stanhope Street
1844|225 4 AVENUE|225 4 Avenue
1593|9 EDWARD M MORGAN PLACE|9 Edward M Morgan Place
2049|502 WEST 167 STREET|502 West 167 Street
2205|2661 BROADWAY|2661 Broadway
310|35-20 LEAVITT STREET|35-20 Leavitt Street
1460|505 MYRTLE AVENUE|505 Myrtle Avenue
60|535 CARLTON AVENUE|535 Carlton Avenue
1795|250 VESEY STREET|250 Vesey Street
521|33 EAST 8 STREET|33 East 8 Street
1583|81-17 37 AVENUE|81-17 37 Avenue
1021|275 GREENWICH STREET|275 Greenwich Street
594|425 WEST 15 STREET|425 West 15 Street
1632|137 WEST 116 STREET|137 West 116 Street
163|8 SPRUCE ST|8 Spruce St
249|279 AMSTERDAM AVENUE|279 Amsterdam Avenue
889|167 AVENUE B|167 Avenue B
1914|607 BRIGHTON BEACH AVENUE|607 Brighton Beach Avenue
689|56 COURT STREET|56 Court Street
713|5 RIVINGTON ST|5 Rivington St
2072|350 BROADWAY|350 Broadway
278|631 VANDERBILT AVENUE|631 Vanderbilt Avenue
119|172 AVENUE S|172 Avenue S
1532|21-23 21 AVENUE|21-23 21 Avenue
1289|61-08 WOODSIDE AVENUE|61-08 Woodside Avenue
723|88 ATLANTIC AVENUE|88 Atlantic Avenue
196|688 BROADWAY|688 Broadway
510|150-13 NORTHERN BOULEVARD|150-13 Northern Boulevard
590|1050 3 AVENUE|1050 3 Avenue
597|1246 LEXINGTON AVENUE|1246 Lexington Avenue
682|4722 3 AVENUE|4722 3 Avenue
1677|470 4 AVENUE|470 4 Avenue
`;

const cases = (rows: string): AddressCase[] =>
  rows
    .trim()
    .split("\n")
    .map((line) => {
      const [id, stored, expected] = line.split("|") as [
        string,
        string,
        string,
      ];
      return { id: Number(id), stored, expected };
    });

export const ADDRESS_SAMPLE: readonly AddressCase[] = cases(SAMPLE_ROWS);

/**
 * The addresses of the sample a simple rule may get wrong. Listed, not chased:
 * the airport writes a capital inside its name.
 */
export const KNOWN_ADDRESS_MISSES: readonly string[] = ["LAGUARDIA AIRPORT"];

/** Live all-capitals addresses picked for being odd, with their form. */
export const ODD_ADDRESSES: readonly AddressCase[] = cases(`
1767|49 1/2 1 AVENUE|49 1/2 1 Avenue
161|134 1/2 EAST 62 STREET|134 1/2 East 62 Street
1065|87-52A PARSONS BOULEVARD|87-52A Parsons Boulevard
1306|37-11C PRINCE STREET|37-11C Prince Street
619|1000S 8 AVENUE|1000S 8 Avenue
303|4A CENTRAL TERMINAL AREA|4A Central Terminal Area
1230|3411 AVENUE S|3411 Avenue S
450|5814 AVENUE N|5814 Avenue N
264|240 E GREENWICH ST|240 E Greenwich St
863|135 W 51ST ST|135 W 51st St
1267|11 E 32ND ST|11 E 32nd St
1433|4770 3RD AVE|4770 3rd Ave
694|3030 47TH AVE|3030 47th Ave
926|884B 5TH AVE|884B 5th Ave
2276|206 PROSPECT W PK, FLR GRD|206 Prospect W Pk, Flr Grd
3234|98-09 37 AV, FLR GRD|98-09 37 Av, Flr Grd
2650|25-73 STEINWAY, FLR GRD|25-73 Steinway, Flr Grd
4136|484 KINGS HWY, UNIT STORE|484 Kings Hwy, Unit Store
1802|TERMINAL C, LEVEL 3, CONCOURSE E|Terminal C, Level 3, Concourse E
421|9420 GUY R BREWER BLVD|9420 Guy R Brewer Blvd
779|2217 FREDERICK DOUGLASS BOULEVARD|2217 Frederick Douglass Boulevard
1770|0 GRAND CENTRAL STATION TERMINAL|0 Grand Central Station Terminal
`);

/**
 * Live all-capitals addresses whose best form the spec does not settle ("of
 * the", "JFK", "McGuinness", "Rt-25"): for the sweeps only.
 */
export const OPEN_ADDRESSES: readonly string[] = `
SPACE C4 JFK INT'L AIRPORT TERMINAL 8
11011109 AVENUE OF THE AMERICAS
0 JFK INTERNATIONAL AIRPORT
000 JFK INTL AIRPORT
211 MCGUINNESS BOULEVARD
1795 MCDONALD AVENUE
175-06 RT-25
`
  .trim()
  .split("\n");

/** Live addresses that must come back exactly as stored. */
export const ADDRESSES_AS_STORED: readonly string[] = `
174 Grand St
44 W 29th St
201 W 125th St (125th St Btwn Adam Cl, Ayton & Fdb)
41 Union Sq W (17th And Broadway (41 U, Nion Square)
378 Avenue Of The Americas (6th & Wave, Rly (Waverly Place))
HMS Host - Terminal one JFK Airport Buil, Central Terminal Area
1396 B Forest Avenue Right behind Cricket Wireless
509, khóm 1, phường 1, thị xã Giá Rai, tỉnh Bạc liêu
29th St
Eleven
`
  .trim()
  .split("\n");
