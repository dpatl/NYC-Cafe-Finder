// Task 279: real data for the place tests (src/lib/search/places.test.ts).
// Test-only: `src/lib/search/places.ts` must hold its own copy of the list.

export interface PlaceRow {
  name: string;
  borough: string;
  latitude: number;
  longitude: number;
  radius: number;
  aliases: string[];
}

export interface SampleCafe {
  id: number;
  borough: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Names of the neighborhoods the cafe is in, worked out by the pipeline. */
  inside: string[];
}

const parts = (row: string): string[] => row.split("|");
const list = (text: string | undefined): string[] =>
  text ? text.split(",") : [];
const orNull = (text: string | undefined): string | null =>
  text === undefined || text === "-" ? null : text;
const numberOrNull = (text: string | undefined): number | null =>
  orNull(text) === null ? null : Number(text);

// Every entry of NEIGHBORHOODS in pipeline/matching/neighborhoods.py, written
// out by a script on 2026-12-28 (main 209868e), so that a slip in the copy
// under src/ is caught. It is a snapshot: a later change to the pipeline's
// file, which another project owns, does not fail the tests here.
// name|borough|latitude|longitude|radius in metres|aliases
const PIPELINE_ROWS = `
Financial District|Manhattan|40.7075|-74.009|800|FiDi,Wall Street,Wall St
Battery Park City|Manhattan|40.7115|-74.016|600|
Tribeca|Manhattan|40.7163|-74.0086|600|
Chinatown|Manhattan|40.7158|-73.997|500|
Little Italy|Manhattan|40.7191|-73.9973|300|
Nolita|Manhattan|40.723|-73.9955|400|
SoHo|Manhattan|40.7233|-74.003|600|
Hudson Square|Manhattan|40.7265|-74.0075|400|
Lower East Side|Manhattan|40.715|-73.9843|700|LES
East Village|Manhattan|40.7265|-73.9815|800|St Marks Place,St Marks Pl,Saint Marks Place,Saint Marks Pl
Alphabet City|Manhattan|40.725|-73.979|500|
NoHo|Manhattan|40.726|-73.993|350|
Greenwich Village|Manhattan|40.7336|-73.999|600|the Village
West Village|Manhattan|40.7358|-74.0036|600|
Meatpacking District|Manhattan|40.741|-74.007|400|Meatpacking
Chelsea|Manhattan|40.7465|-74.0014|900|
Flatiron|Manhattan|40.741|-73.9897|500|Flatiron District
NoMad|Manhattan|40.745|-73.988|400|
Union Square|Manhattan|40.7359|-73.9911|350|Union Sq
Gramercy|Manhattan|40.7368|-73.9845|500|Gramercy Park
Kips Bay|Manhattan|40.742|-73.978|500|
Murray Hill|Manhattan|40.7479|-73.9757|600|
Stuyvesant Town|Manhattan|40.7316|-73.9778|500|Stuy Town,StuyTown
Koreatown|Manhattan|40.7477|-73.9869|250|K-Town
Midtown|Manhattan|40.7549|-73.984|1200|Midtown Manhattan,Times Square,Bryant Park,Herald Square,Garment District
Midtown East|Manhattan|40.754|-73.97|900|Turtle Bay
Hell's Kitchen|Manhattan|40.7638|-73.9918|800|Midtown West
Hudson Yards|Manhattan|40.754|-74.001|500|
Upper West Side|Manhattan|40.787|-73.9754|1500|UWS
Upper East Side|Manhattan|40.7736|-73.9566|1500|UES
Yorkville|Manhattan|40.7765|-73.949|800|
Lenox Hill|Manhattan|40.7665|-73.96|600|Lennox Hill
Lincoln Square|Manhattan|40.774|-73.9843|600|Lincoln Sq
Sutton Place|Manhattan|40.7582|-73.9622|400|Sutton Pl
Morningside Heights|Manhattan|40.809|-73.962|700|Morningside
Harlem|Manhattan|40.8116|-73.9465|1300|Central Harlem
East Harlem|Manhattan|40.7957|-73.9389|1000|El Barrio,Spanish Harlem
Hamilton Heights|Manhattan|40.825|-73.949|800|
Washington Heights|Manhattan|40.8417|-73.9394|1300|
Inwood|Manhattan|40.8677|-73.9212|900|
Roosevelt Island|Manhattan|40.7616|-73.9505|800|
Williamsburg|Brooklyn|40.7081|-73.9571|1300|Billyburg,Billburg,Willyburg,Wburg,Bedford stop,Bedford L stop,Bedford Ave stop,Bedford Av stop
East Williamsburg|Brooklyn|40.714|-73.937|800|
Greenpoint|Brooklyn|40.7304|-73.9515|1000|
Bushwick|Brooklyn|40.6944|-73.9213|1300|
Bedford-Stuyvesant|Brooklyn|40.6872|-73.9418|1500|Bed-Stuy,BedStuy,Bed Stuy,Bedford Stuyvesant
Clinton Hill|Brooklyn|40.6897|-73.9661|600|
Fort Greene|Brooklyn|40.6906|-73.9744|600|
DUMBO|Brooklyn|40.7033|-73.9881|400|
Brooklyn Heights|Brooklyn|40.696|-73.9933|600|
Downtown Brooklyn|Brooklyn|40.6928|-73.9857|600|
Boerum Hill|Brooklyn|40.6857|-73.9845|500|
Cobble Hill|Brooklyn|40.686|-73.9962|400|
Carroll Gardens|Brooklyn|40.6795|-73.9991|600|
Red Hook|Brooklyn|40.6734|-74.0083|900|
Gowanus|Brooklyn|40.6733|-73.99|600|
Park Slope|Brooklyn|40.672|-73.977|1200|
Prospect Heights|Brooklyn|40.6775|-73.9692|600|
Crown Heights|Brooklyn|40.6694|-73.9422|1500|
Prospect Lefferts Gardens|Brooklyn|40.659|-73.953|800|PLG,Lefferts,Parkside
Flatbush|Brooklyn|40.6415|-73.9594|1500|
East Flatbush|Brooklyn|40.648|-73.93|1300|
Ditmas Park|Brooklyn|40.6362|-73.9622|700|
Windsor Terrace|Brooklyn|40.6539|-73.9754|700|
Sunset Park|Brooklyn|40.6455|-74.0124|1300|
Bay Ridge|Brooklyn|40.6264|-74.0299|1400|
Coney Island|Brooklyn|40.5755|-73.9707|1200|
Brighton Beach|Brooklyn|40.5776|-73.9614|800|
Manhattan Beach|Brooklyn|40.578|-73.942|700|
Midwood|Brooklyn|40.6204|-73.96|1200|
Sheepshead Bay|Brooklyn|40.5865|-73.944|1200|
Bensonhurst|Brooklyn|40.6045|-73.9965|1300|
Bath Beach|Brooklyn|40.602|-74.0035|900|
Cypress Hills|Brooklyn|40.683|-73.877|1000|
Navy Yard|Brooklyn|40.7008|-73.9722|600|Brooklyn Navy Yard,BK Navy Yard
Brooklyn Bridge Park|Brooklyn|40.6965|-73.9965|700|
South Slope|Brooklyn|40.662|-73.9852|650|
Montrose|Brooklyn|40.7072|-73.9395|500|
Astoria|Queens|40.7644|-73.9235|1500|
Long Island City|Queens|40.7447|-73.9485|1200|LIC
Sunnyside|Queens|40.7433|-73.9196|900|
Woodside|Queens|40.7454|-73.903|1000|
Jackson Heights|Queens|40.7557|-73.8831|1100|
Elmhurst|Queens|40.7365|-73.878|1100|
Corona|Queens|40.745|-73.8642|1100|
Flushing|Queens|40.758|-73.8303|1500|
Forest Hills|Queens|40.7196|-73.8448|1300|
Rego Park|Queens|40.7263|-73.8616|900|
Ridgewood|Queens|40.7043|-73.9018|1100|
Jamaica|Queens|40.7027|-73.789|1500|
Bayside|Queens|40.7686|-73.7771|1500|
Fresh Meadows|Queens|40.7335|-73.79|1200|
Rockaway|Queens|40.586|-73.815|3000|Rockaway Beach,The Rockaways
Mott Haven|Bronx|40.8091|-73.9229|1000|South Bronx
Port Morris|Bronx|40.801|-73.91|600|
Grand Concourse|Bronx|40.83|-73.922|1000|
Fordham|Bronx|40.8615|-73.8904|1000|
Belmont|Bronx|40.855|-73.888|600|Arthur Avenue,Arthur Ave
Kingsbridge|Bronx|40.878|-73.905|900|
Riverdale|Bronx|40.89|-73.912|1500|
City Island|Bronx|40.8468|-73.7867|900|
Morris Park|Bronx|40.8525|-73.85|900|
Hunts Point|Bronx|40.812|-73.8835|1000|
Throggs Neck|Bronx|40.8218|-73.8205|1500|Throgs Neck
St. George|Staten Island|40.6437|-74.0773|700|Saint George
Stapleton|Staten Island|40.627|-74.077|700|
West Brighton|Staten Island|40.631|-74.11|900|
New Dorp|Staten Island|40.573|-74.117|1000|
Eltingville|Staten Island|40.5448|-74.1645|1000|
Great Kills|Staten Island|40.5535|-74.1515|1000|
Tottenville|Staten Island|40.5083|-74.2357|1500|
`;

export const PIPELINE_NEIGHBORHOODS: readonly PlaceRow[] = PIPELINE_ROWS.trim()
  .split("\n")
  .map((row) => {
    const [name = "", borough = "", lat, lng, radius, aliases] = parts(row);
    return {
      name,
      borough,
      latitude: Number(lat),
      longitude: Number(lng),
      radius: Number(radius),
      aliases: list(aliases),
    };
  });

/** BOROUGH_ALIASES in the same file, on the same date. */
export const PIPELINE_BOROUGH_ALIASES: Readonly<
  Record<string, readonly string[]>
> = {
  Manhattan: ["Manhattan"],
  Brooklyn: ["Brooklyn", "Bklyn", "BK"],
  Queens: ["Queens"],
  Bronx: ["Bronx", "The Bronx"],
  "Staten Island": ["Staten Island"],
};

// Rows of the live `cafes` table (read-only select, 2026-12-28; 4,648 rows,
// 4,606 with coordinates). Only id, borough and coordinates: no name, address
// or personal data. Picked for being awkward: for every neighborhood the cafe
// of its borough closest to the circle's edge on each side, cafes inside a
// circle of another borough, the northern, southern, eastern and western
// extremes, and rows without coordinates or borough. The last column was
// worked out with the pipeline's own `haversine_m`, not with code under src/.
// id|borough|latitude|longitude|neighborhoods it is in
const CAFE_ROWS = `
5|Brooklyn|40.705232327599|-73.944593208116|Williamsburg,Montrose
13|Manhattan|40.713838756323|-74.013812009623|Battery Park City,Tribeca
33|Manhattan|40.766709579792|-73.957502074498|Upper East Side,Lenox Hill
83|Manhattan|40.758747437799|-73.978692223615|Midtown
117|Manhattan|40.749731978372|-73.985617490614|Midtown
143|Staten Island|40.639543904372|-74.117712288067|
161|Manhattan|-|-|
163|-|-|-|
176|Queens|-|-|
185|Manhattan|40.753251646774|-73.998083433494|Chelsea,Hudson Yards
263|Manhattan|40.761948488597|-73.982622296463|Midtown,Hell's Kitchen
267|Manhattan|40.725419758379|-73.999000628342|Nolita,SoHo
288|Brooklyn|40.697308657548|-73.907141033301|Bushwick
298|Brooklyn|40.691742695715|-73.981544437474|Downtown Brooklyn
302|Brooklyn|40.681451910706|-73.93473410153|Bedford-Stuyvesant,Crown Heights
303|Queens|-|-|
311|Brooklyn|40.7196814329|-73.959202463328|Williamsburg
344|Brooklyn|40.638372265701|-74.034521449727|Bay Ridge
355|Brooklyn|40.702798572399|-73.981141031129|
360|Manhattan|-|-|
370|Queens|40.765253619005|-73.815008711467|
407|-|-|-|
421|-|-|-|
427|Brooklyn|40.668229048347|-73.987859254172|Gowanus,Park Slope
431|Manhattan|-|-|
440|Manhattan|40.716425142794|-73.998008742158|Chinatown
449|Brooklyn|40.631395338379|-73.966523364349|Flatbush,Ditmas Park
499|Staten Island|40.522020482316|-74.2349913085|
514|Brooklyn|40.687685521858|-73.9792162241|Fort Greene,Boerum Hill
515|Manhattan|40.723887673|-74.010816054494|
550|Manhattan|40.744867195302|-73.978754422393|Kips Bay,Murray Hill,Midtown
557|Brooklyn|40.682068638648|-73.992994541689|Carroll Gardens
565|Queens|40.696915560084|-73.906409505328|Ridgewood
569|Brooklyn|-|-|
578|Brooklyn|40.667113798834|-73.981378254008|Park Slope
580|Queens|40.705801821813|-73.915312931443|
595|Brooklyn|40.703588974701|-73.930842404432|
614|Manhattan|40.722120020064|-73.988942520227|East Village
628|Bronx|-|-|
651|Brooklyn|40.610330465182|-73.954511839337|
659|Manhattan|40.73564214433|-73.979291417708|Gramercy,Stuyvesant Town
666|Queens|-|-|
678|Queens|40.711157335816|-73.855381877638|Forest Hills
682|Bronx|40.859449210824|-73.891126454332|Fordham,Belmont
686|Manhattan|40.764459896648|-73.982325621709|Midtown
704|Brooklyn|40.736714911783|-73.957712527369|Greenpoint
719|Manhattan|40.752876341375|-73.978394534207|Murray Hill,Midtown,Midtown East
761|Brooklyn|40.73632697641|-73.955277082089|Greenpoint
762|Bronx|40.860726736162|-73.889533661913|Fordham
774|Bronx|40.805247646794|-73.876412711996|Hunts Point
780|Staten Island|40.628919757188|-74.116818043983|West Brighton
800|Brooklyn|40.666064509148|-73.950869066744|Crown Heights
836|Manhattan|40.728340069398|-74.005343445984|SoHo,Hudson Square
855|Queens|40.757952289569|-73.786412013969|Bayside
908|Brooklyn|40.708421154413|-73.943371409383|Williamsburg,Montrose
939|Brooklyn|40.68985672822|-73.979720371884|Fort Greene
983|Manhattan|40.745612325102|-73.987621343826|NoMad,Koreatown,Midtown
1024|Brooklyn|40.693391043919|-73.999487933783|Brooklyn Heights,Brooklyn Bridge Park
1030|Queens|40.701987042863|-73.91226663906|Ridgewood
1035|Brooklyn|40.578489686498|-73.934899899994|Manhattan Beach,Sheepshead Bay
1065|Queens|40.708065544567|-73.802998330635|Jamaica
1092|Brooklyn|40.706017271043|-73.921061875736|Bushwick
1103|Manhattan|40.739843476005|-74.002439429803|West Village,Chelsea
1104|Manhattan|40.860564861478|-73.927558622296|
1106|Manhattan|40.745302260438|-73.988520022944|Flatiron,NoMad,Midtown
1121|Manhattan|40.743317213144|-73.98369538347|
1143|Manhattan|40.779182706128|-73.981942568532|Upper West Side
1153|Brooklyn|40.678844983037|-73.865976133588|
1204|Manhattan|40.721692312327|-73.996381539727|Little Italy,Nolita,SoHo
1212|Staten Island|40.510757434807|-74.248502145593|Tottenville
1291|Brooklyn|40.686746707156|-73.978661233962|Fort Greene
1312|Bronx|40.884936713064|-73.900151200638|Kingsbridge,Riverdale
1336|Manhattan|40.740772794946|-73.983533618177|Gramercy,Kips Bay
1352|Bronx|40.867598643918|-73.883075611584|Fordham
1360|Manhattan|40.72819347578|-73.98309656361|East Village,Alphabet City
1372|Manhattan|40.807226024381|-73.960766902947|Morningside Heights,Harlem
1394|Brooklyn|-|-|
1456|Brooklyn|40.575861394652|-73.971392942944|Coney Island
1471|Manhattan|40.779265235818|-73.983173818185|Upper West Side,Lincoln Square
1478|Manhattan|40.726619146857|-73.995749887785|NoHo
1491|Brooklyn|40.683259858852|-73.992799716356|
1586|Manhattan|40.759909876897|-73.962700810569|Midtown East,Sutton Place
1600|Staten Island|40.581500348076|-74.111763129075|
1644|Queens|40.722181430104|-73.790333193132|
1681|Bronx|40.877396309248|-73.905894119128|Kingsbridge,Riverdale
1693|Manhattan|40.769845691663|-73.95451438349|Upper East Side,Lenox Hill
1702|Manhattan|40.741857751859|-73.9903466379|Flatiron
1722|Staten Island|40.521723942267|-74.23504061747|Tottenville
1747|Queens|40.753021161553|-73.909582392902|
1753|Manhattan|40.822901579482|-73.942059594277|Hamilton Heights
1754|Manhattan|40.787121068134|-73.954246140917|
1765|Manhattan|40.814677403427|-73.959035623849|Morningside Heights,Harlem
1792|Queens|40.733428169799|-73.864170033452|Rego Park
1810|Brooklyn|40.667050759517|-73.981944204968|Park Slope,South Slope
1831|Queens|40.699754901555|-73.911432892008|Ridgewood
1832|Queens|40.731924409478|-73.866828744085|Elmhurst,Rego Park
1837|Brooklyn|40.639997926605|-73.918272125407|
1869|Manhattan|40.749603569964|-73.991619542767|Chelsea,Midtown
1871|Manhattan|40.73315844109|-73.981078281583|East Village,Gramercy,Stuyvesant Town
1889|Manhattan|40.737968201829|-73.988008881315|Flatiron,Union Square,Gramercy
1917|Brooklyn|40.648388426965|-73.978579854169|Windsor Terrace
1924|Manhattan|40.732742771161|-73.997546398198|Greenwich Village
1935|Bronx|40.809102838289|-73.801249547633|
1978|Manhattan|40.740093189528|-73.995561375817|Chelsea
2018|Staten Island|40.509896890658|-74.244064845648|Tottenville
2040|Brooklyn|40.67338662038|-73.962926031502|Park Slope
2050|Manhattan|40.728292102291|-73.981884251806|East Village,Alphabet City
2069|Manhattan|40.739453712514|-74.002753363919|West Village,Meatpacking District,Chelsea
2080|Manhattan|40.753240559689|-73.974341112598|Midtown,Midtown East
2111|Bronx|40.847158255475|-73.858359774279|
2112|Manhattan|40.720690483279|-73.996749567787|Little Italy,Nolita
2130|Brooklyn|40.72307866892|-73.944286089047|
2134|Brooklyn|40.674287442766|-73.975049357174|Park Slope
2139|Bronx|40.806154969275|-73.918016749094|Mott Haven
2144|Brooklyn|40.690585602378|-73.991922676898|Downtown Brooklyn
2188|Queens|40.751867722884|-73.702815096973|
2191|Brooklyn|40.601822250792|-73.99360078246|Bensonhurst,Bath Beach
2211|Bronx|40.8332748413086|-73.8274078369141|Throggs Neck
2275|Brooklyn|40.6998882293701|-73.9481964111328|Williamsburg
2279|Manhattan|40.7188339233398|-74.0023651123047|Tribeca,SoHo
2286|Manhattan|40.8510398864746|-73.9307899475098|Washington Heights
2290|Queens|40.7509346008301|-73.8720016479492|Jackson Heights,Corona
2339|Brooklyn|40.7035026550293|-73.9428901672363|
2346|Brooklyn|40.734827041626|-73.9522590637207|Greenpoint
2351|Brooklyn|40.6656455993652|-73.956615447998|Crown Heights,Prospect Lefferts Gardens
2363|Queens|40.748779296875|-73.9130439758301|Sunnyside,Woodside
2427|Queens|40.7712593078613|-73.9082145690918|Astoria
2449|Manhattan|40.8194122314453|-73.9433441162109|Harlem,Hamilton Heights
2509|Bronx|40.913745880127|-73.9089241027832|
2516|Bronx|40.8389625549316|-73.9183921813965|
2525|Brooklyn|40.7005882263184|-73.9129829406738|Bushwick
2546|Manhattan|40.8193531036377|-73.9429130554199|Harlem
2575|Brooklyn|40.6901969909668|-73.9963035583496|
2591|Manhattan|40.7616214752197|-73.9606132507324|Upper East Side,Lenox Hill
2638|Staten Island|40.6311378479004|-74.0767822265625|Stapleton
2659|Manhattan|40.7202911376953|-73.996826171875|Chinatown,Little Italy,Nolita
2662|Brooklyn|40.6297302246094|-74.0100021362305|
2664|Staten Island|40.5601634979248|-74.163646697998|
2670|Queens|40.69753074646|-73.8055992126465|
2684|Manhattan|40.7146282196045|-74.0101280212402|Financial District,Tribeca
2693|Bronx|40.831148147583|-73.9104881286621|Grand Concourse
2696|Queens|40.5786876678467|-73.8495674133301|
2705|Brooklyn|40.5942497253418|-73.9334182739258|
2720|Manhattan|40.7743816375732|-73.9807243347168|Upper West Side,Lincoln Square
2778|Brooklyn|40.7352714538574|-73.9522247314453|Greenpoint
2781|Brooklyn|40.6746864318848|-73.9979553222656|Carroll Gardens,Red Hook
2802|Manhattan|40.7203140258789|-73.9887771606445|
2812|Brooklyn|40.6905288696289|-73.9944038391113|Brooklyn Bridge Park
2817|Queens|40.7372531890869|-73.778148651123|Fresh Meadows
2850|Brooklyn|40.6338043212891|-74.0109481811523|
2886|Manhattan|40.7535705566406|-73.9946975708008|Midtown
2895|Manhattan|40.7641506195068|-73.9664459228516|Upper East Side
2925|Brooklyn|40.5937976837158|-74.0013008117676|Bensonhurst
2956|Brooklyn|40.6681480407715|-73.9875946044922|Park Slope
2974|Brooklyn|40.6941394805908|-73.9619636535645|
2984|Queens|40.7523021697998|-73.921329498291|Astoria
2987|Manhattan|40.7501201629639|-74.003978729248|Chelsea,Hudson Yards
2988|Manhattan|40.706672668457|-74.0128440856934|Financial District,Battery Park City
2999|Manhattan|40.71164894104|-73.9945793151855|
3001|Queens|40.7593383789062|-73.9987602233887|
3007|Manhattan|40.7003536224365|-73.9293746948242|
3010|Brooklyn|40.649471282959|-73.9159812927246|East Flatbush
3017|Brooklyn|40.6969814300537|-73.9068565368652|Bushwick
3043|Queens|40.721248626709|-73.8518905639648|Forest Hills
3072|Brooklyn|40.6566619873047|-74.0086936950684|Sunset Park
3142|Manhattan|40.8535499572754|-73.9344444274902|
3148|Queens|40.7533493041992|-73.9401512145996|Long Island City
3149|Manhattan|40.7389335632324|-73.9898452758789|Flatiron
3158|Brooklyn|40.6659488677979|-73.9888114929199|South Slope
3175|Manhattan|40.7278690338135|-73.9908981323242|NoHo
3195|Brooklyn|40.7028560638428|-73.9938774108887|
3205|Manhattan|40.7352333068848|-73.9921836853027|Union Square
3210|Manhattan|40.7736034393311|-73.9580192565918|Upper East Side
3213|Manhattan|40.7158145904541|-73.9626693725586|
3214|Manhattan|40.7300548553467|-74.0068702697754|Hudson Square
3220|Queens|40.7509918212891|-73.9368553161621|
3239|Manhattan|40.6658115386963|-73.9786033630371|
3240|Queens|40.6999855041504|-73.9113349914551|Ridgewood
3276|Bronx|40.8856430053711|-73.9103736877441|Riverdale
3298|Brooklyn|40.6297760009766|-73.9638748168945|Flatbush,Midwood
3318|Manhattan|40.7229309082031|-73.9941253662109|Nolita
3342|Manhattan|40.7270221710205|-73.984317779541|East Village
3355|Manhattan|40.8046684265137|-73.9370422363281|Harlem
3365|Staten Island|40.5541973114014|-74.1432304382324|Great Kills
3375|Queens|40.7364063262939|-73.857593536377|
3393|Brooklyn|40.6885890960693|-73.9928894042969|
3415|Brooklyn|40.6959991455078|-73.9054412841797|
3443|Brooklyn|40.7229557037354|-73.9452247619629|Greenpoint
3448|Bronx|40.8158874511719|-73.9165916442871|Mott Haven
3484|Queens|40.7570896148682|-73.8698844909668|
3491|Staten Island|40.5791893005371|-74.1084594726562|New Dorp
3495|Queens|40.7427082061768|-73.867733001709|Corona
3518|Queens|40.7630844116211|-73.8143653869629|Flushing
3526|Manhattan|40.7593612670898|-73.9663581848145|Midtown East,Sutton Place
3557|Brooklyn|40.7175273895264|-73.945125579834|East Williamsburg
3568|Brooklyn|40.6844730377197|-73.9922103881836|Cobble Hill
3580|Staten Island|40.6372756958008|-74.075626373291|
3636|Brooklyn|40.6880664825439|-73.9803199768066|Fort Greene,Boerum Hill
3642|Manhattan|40.7384204864502|-74.0020561218262|Greenwich Village,West Village
3655|Manhattan|40.7181529998779|-74.0018692016602|Chinatown,SoHo
3660|Manhattan|40.7436027526855|-73.9923439025879|Chelsea,Flatiron,NoMad
3678|Staten Island|40.5494022369385|-74.1505928039551|Great Kills
3683|Manhattan|40.7394924163818|-74.0087356567383|West Village,Meatpacking District
3684|Bronx|40.8453140258789|-73.7859268188477|City Island
3709|Manhattan|40.8621959686279|-73.9250221252441|Inwood
3729|Brooklyn|40.6111469268799|-74.0093193054199|
3744|Manhattan|40.7762870788574|-73.9584846496582|Upper East Side,Yorkville
3757|Brooklyn|40.7005176544189|-73.9132652282715|Bushwick
3771|Bronx|40.8770713806152|-73.9065895080566|Kingsbridge
3774|Brooklyn|40.6549739837646|-73.9611930847168|
3833|Bronx|40.8471508026123|-73.8447074890137|Morris Park
3849|Manhattan|40.7188911437988|-73.9908027648926|Lower East Side
3860|Brooklyn|40.6933822631836|-73.9995651245117|Brooklyn Bridge Park
3868|Queens|40.7472763061523|-73.8917770385742|Woodside
3873|Manhattan|40.7620506286621|-73.9657096862793|Upper East Side
3881|Bronx|40.8554954528809|-73.7912979125977|
3898|Queens|40.7524242401123|-73.9152526855469|
3901|Queens|40.7472591400146|-73.8521385192871|Corona
3986|Brooklyn|40.6973342895508|-73.9673309326172|Navy Yard
3993|Bronx|40.805606842041|-73.9112663269043|Port Morris
4011|Queens|40.6078453063965|-73.8160667419434|Rockaway
4040|Bronx|40.8705615997314|-73.8879280090332|
4066|Brooklyn|40.6770820617676|-74.0181312561035|
4069|Manhattan|40.811803817749|-73.954402923584|Harlem
4088|Brooklyn|40.6098308563232|-73.9624900817871|Midwood
4133|Staten Island|40.632417678833|-74.0869560241699|
4140|Queens|40.7612266540527|-73.7621574401855|
4146|Brooklyn|40.6722450256348|-73.9706993103027|Park Slope,Prospect Heights
4186|Manhattan|40.7640171051025|-73.9592590332031|Upper East Side,Lenox Hill,Roosevelt Island
4188|Brooklyn|40.6895923614502|-73.9730339050293|Clinton Hill,Fort Greene
4200|Brooklyn|40.5765132904053|-73.9326515197754|
4214|Brooklyn|40.5825653076172|-73.9597702026367|Brighton Beach
4216|Manhattan|40.8027229309082|-73.9318656921387|East Harlem
4226|Brooklyn|40.6477165222168|-73.9714546203613|Flatbush
4238|Bronx|40.8205394744873|-73.891429901123|
4319|Brooklyn|40.7362308502197|-73.955150604248|Greenpoint
4340|Queens|40.7135314941406|-73.8299179077148|
4345|Brooklyn|40.6868305206299|-73.9593086242676|Bedford-Stuyvesant
4355|Staten Island|40.542537689209|-74.1654396057129|Eltingville
4390|Queens|40.6969356536865|-73.9063301086426|Ridgewood
4412|Manhattan|40.6881465911865|-73.9468574523926|
4415|Queens|40.7138118743896|-73.9013328552246|Ridgewood
4453|Brooklyn|40.5839977264404|-73.9626121520996|Coney Island,Brighton Beach
4466|Manhattan|40.7989139556885|-73.9669914245605|
4481|Staten Island|40.6391448974609|-74.0775032043457|St. George
4522|Brooklyn|40.7005825042725|-73.9127235412598|Bushwick
4524|Brooklyn|40.6527881622314|-73.9499855041504|Prospect Lefferts Gardens,Flatbush
4527|Brooklyn|40.6803169250488|-73.9526634216309|Bedford-Stuyvesant
4532|Brooklyn|40.7034549713135|-73.9925918579102|DUMBO
4565|Brooklyn|40.6781044006348|-73.8704299926758|Cypress Hills
4641|Manhattan|40.7250576019287|-73.9969139099121|Nolita,SoHo,NoHo
`;

export const SAMPLE_CAFES: readonly SampleCafe[] = CAFE_ROWS.trim()
  .split("\n")
  .map((row) => {
    const [id, borough, lat, lng, inside] = parts(row);
    return {
      id: Number(id),
      borough: orNull(borough),
      latitude: numberOrNull(lat),
      longitude: numberOrNull(lng),
      inside: list(inside),
    };
  });
