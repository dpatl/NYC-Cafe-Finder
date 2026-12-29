// Task 380: which stored values and sentiments real cafes hold together, for
// the sweeps of src/lib/public/cafe-overview.test.ts. Test-only.
//
// Read from `cafe_mentions` and `cafes` with a read-only select on 2026-12-29:
// all 75 cafes at or above the evidence floor, then 17 different patterns from
// cafes below it that have more than one mention. One line per cafe, mentions split by ";": the sentiment (p
// positive, n neutral, m mixed), then the values, lists joined by "+". Opening
// hours are left out. No cafe, quote, source, person or id is included, and
// free text is only its length: best_times and what_to_order are numbers.
// Every mention of these cafes is in a document of its own.
import type { Value, Values } from "./summary-sample";
import type { OverviewMention } from "./timeline-sample";

const ABOVE = `
m wifi=none;p;p wifi=none;p crowding=busy;p bathroom=yes;p;p;p what_to_order=11+14+12
p seating_types=couches;p;p;p;p;p outlets=many;p seating_types=couches+outdoor laptop_friendly=yes
m laptop_policy=time_limit laptop_friendly=limited time_limit_minutes=120;p vibe=bright what_to_order=9;p what_to_order=26+14;p wifi=available outlets=some laptop_friendly=yes;p vibe=bright wifi=available outlets=some laptop_friendly=yes;p wifi=good outlets=some;p wifi=available outlets=some open_late=false
p;p wifi=available outlets=some;p vibe=social;m vibe=cozy;p open_late=true;m outlets=few crowding=packed best_times=24
p;m what_to_order=15;p seating=very_limited;n;p seating=limited;p seating=limited
n laptop_friendly=limited;m laptop_friendly=yes;p;p noise=quiet what_to_order=15;p;p
p;p;p wifi=available seating=ample seating_types=outdoor laptop_friendly=yes;p;p seating=ample laptop_friendly=yes;p wifi=good seating_types=outdoor laptop_friendly=yes
p vibe=cozy;p noise=quiet laptop_friendly=yes;p wifi=available outlets=some open_late=false;p vibe=bright open_late=false laptop_friendly=yes;p wifi=available outlets=some open_late=false seating_types=communal_table
p what_to_order=21;p;p what_to_order=11;p noise=quiet what_to_order=27+29
p;p;p laptop_friendly=yes;p vibe=cozy what_to_order=8+6+12 laptop_friendly=yes
p wifi=available bathroom=yes open_late=false laptop_friendly=yes;p;p;p
p vibe=cozy+plants+bright;p;m laptop_friendly=limited;p wifi=available open_late=false best_times=37 laptop_friendly=limited
p;p wifi=weekdays_only laptop_friendly=yes;p wifi=good outlets=many seating_types=communal_table;p wifi=good outlets=many open_late=false seating_types=communal_table laptop_friendly=yes
p;p;p;m noise=quiet crowding=busy
m vibe=cozy wifi=unreliable;m seating_types=outdoor;p seating_types=outdoor laptop_friendly=limited
p wifi=available outlets=many laptop_friendly=yes;p outlets=many laptop_friendly=yes;m vibe=bright wifi=good outlets=many seating=ample bathroom=yes crowding=busy laptop_friendly=yes
p wifi=available crowding=packed best_times=16 laptop_friendly=yes;p open_late=false best_times=8 laptop_friendly=yes;p vibe=bright+plants wifi=available seating=limited bathroom=yes crowding=busy seating_types=couches what_to_order=15 laptop_friendly=yes wifi_password_required=true
p vibe=aesthetic wifi=available outlets=none open_late=false;p wifi=available outlets=few open_late=false;p vibe=aesthetic
p vibe=plants seating_types=communal_table laptop_friendly=yes;p;p wifi=available outlets=few seating=ample open_late=false
p outlets=many seating_types=outdoor;p;p
p wifi=available;p;p seating=limited
p wifi=good outlets=some open_late=false seating_types=outdoor laptop_friendly=yes;p wifi=unreliable seating=ample laptop_friendly=yes;p wifi=unreliable noise=quiet outlets=some bathroom=yes laptop_friendly=yes
p outlets=many;p seating_types=outdoor what_to_order=19+8+16;p wifi=good open_late=false seating_types=communal_table
p outlets=some seating=limited seating_types=outdoor;p vibe=cozy wifi=available outlets=some open_late=false laptop_friendly=yes;n
p wifi=available wifi_password_required=true;p vibe=cozy+bright wifi=available outlets=many open_late=true;p vibe=plants wifi=available noise=moderate outlets=many seating_types=couches+small_tables laptop_friendly=yes wifi_password_required=true
p noise=quiet seating_types=couches laptop_friendly=yes;p noise=quiet seating_types=outdoor;p seating_types=outdoor laptop_friendly=yes
p wifi=good outlets=many laptop_friendly=yes;p food=light_menu wifi=available outlets=few seating=ample open_late=false;p wifi=available outlets=few seating=ample open_late=false seating_types=small_tables+communal_table laptop_friendly=yes
m crowding=packed;p wifi=available what_to_order=22;p
p food=pastries vibe=minimal wifi=available open_late=false;p wifi=available outlets=few seating=limited open_late=false
p seating=limited open_late=false laptop_friendly=yes;p wifi=good open_late=false
p seating=ample what_to_order=6+24+5;p seating_types=small_tables+communal_table laptop_friendly=yes
p laptop_policy=no_laptops laptop_friendly=no;p
p food=light_menu vibe=cozy wifi=available noise=quiet outlets=some laptop_friendly=yes;p wifi=available outlets=some what_to_order=13 laptop_friendly=yes
p wifi=available;p vibe=cozy seating_types=couches
p;p seating_types=outdoor what_to_order=23
p seating_types=outdoor what_to_order=20;p seating=limited open_late=false
p vibe=cozy wifi=available outlets=some seating=ample bathroom=yes crowding=busy what_to_order=14 laptop_friendly=yes;p vibe=music wifi=good seating=ample bathroom=yes what_to_order=14
p wifi=good laptop_friendly=yes;p wifi=good outlets=many laptop_friendly=yes
p food=pastries wifi=available seating=ample crowding=busy what_to_order=10 laptop_friendly=yes;p what_to_order=17+6
p vibe=plants;p wifi=available outlets=some seating_types=outdoor laptop_friendly=yes
p;p outlets=many seating=ample
p outlets=some seating_types=couches;p laptop_friendly=yes
m noise=loud;p price=$$$
p seating_types=couches;p vibe=bright+plants outlets=many best_times=10 seating_types=communal_table laptop_friendly=yes
p seating_types=outdoor laptop_friendly=yes;p laptop_friendly=yes
p laptop_friendly=yes;p what_to_order=22+14+16
p seating=very_limited what_to_order=12;p what_to_order=6+13+14
p;p noise=quiet open_late=true laptop_friendly=yes
p wifi=available seating_types=outdoor;p seating_types=outdoor laptop_friendly=yes
p seating=ample laptop_friendly=yes;p vibe=music wifi=none outlets=many seating=ample open_late=false
p vibe=bright+minimal wifi=weekdays_only outlets=many seating=ample best_times=8 laptop_friendly=yes;p wifi=available outlets=some seating=ample open_late=false laptop_friendly=yes
p wifi=good outlets=few what_to_order=18 laptop_friendly=yes;n
p what_to_order=14+10+6;p vibe=music wifi=available outlets=many laptop_friendly=yes
p food=pastries wifi=good outlets=some;p
p crowding=busy;p seating_types=outdoor what_to_order=23
p wifi=available seating=ample;n
p wifi=good outlets=few laptop_friendly=yes;p vibe=cozy what_to_order=13+8+24
p outlets=many seating_types=bar laptop_friendly=yes;p noise=quiet
p;p outlets=some laptop_friendly=yes
p wifi=available seating=limited best_times=5 laptop_friendly=yes;p seating=limited seating_types=outdoor
p wifi=available outlets=some best_times=18 what_to_order=15 laptop_friendly=yes;p what_to_order=13
p crowding=busy laptop_friendly=yes;p vibe=dim wifi=available outlets=some seating=ample open_late=false
p what_to_order=11;p vibe=plants seating=limited what_to_order=12 laptop_friendly=yes
p vibe=bright wifi=good bathroom=yes open_late=true;p wifi=available outlets=some seating=ample open_late=true
p food=light_menu laptop_friendly=yes;p seating_types=outdoor laptop_friendly=yes
p;p outlets=many seating_types=outdoor
p vibe=cozy+aesthetic what_to_order=28 laptop_friendly=yes;p what_to_order=14
p wifi=available laptop_friendly=yes;n
p vibe=cozy wifi=available laptop_friendly=yes;p vibe=dim wifi=available outlets=some seating=ample open_late=true laptop_friendly=yes
p seating=ample seating_types=outdoor laptop_friendly=yes;p wifi=available seating_types=communal_table laptop_friendly=yes
p vibe=bright wifi=good seating=ample open_late=false seating_types=communal_table;p wifi=good outlets=few seating=ample open_late=false seating_types=communal_table laptop_friendly=yes
p food=pastries vibe=cozy wifi=available outlets=some laptop_friendly=yes;p seating=ample open_late=false laptop_policy=time_limit laptop_friendly=yes time_limit_minutes=90
p;p seating_types=outdoor what_to_order=14+17+6 laptop_friendly=yes
p food=light_menu seating_types=communal_table+small_tables laptop_friendly=yes;p
p;p wifi=available seating=ample seating_types=outdoor laptop_friendly=yes
`;

const BELOW = `
p laptop_friendly=limited;p;p open_late=true;p
p;p;p
p open_late=true;p open_late=true
p seating_types=outdoor;p
n;n
p what_to_order=16+22+19;p
p vibe=bright;p open_late=true
p;p
p what_to_order=6;p
p what_to_order=18+23;p what_to_order=10+25
p laptop_friendly=yes;p
p what_to_order=18;p
p;n
p;p what_to_order=26+9+16
p laptop_friendly=yes;p laptop_friendly=yes
p what_to_order=19+21+27;p what_to_order=20
m noise=loud;p
`;

const SENTIMENTS: Readonly<Record<string, string>> = {
  p: "positive",
  n: "neutral",
  m: "mixed",
};
const LISTS = new Set(["vibe", "seating_types"]);

/** A made-up menu item or tip of exactly `length` characters. */
const madeUp = (length: number, nth: number) =>
  "lumo tavira reko pinazu belto "
    .repeat(3)
    .slice(nth * 5, nth * 5 + length)
    .trim()
    .padEnd(length, "a");

function valueOf(key: string, text: string): Value {
  if (LISTS.has(key)) return text.split("+");
  if (key === "what_to_order") {
    return text.split("+").map((length, nth) => madeUp(Number(length), nth));
  }
  if (key === "best_times") return madeUp(Number(text), 0);
  if (key === "time_limit_minutes") return Number(text);
  if (text === "true" || text === "false") return text === "true";
  return text;
}

const parse = (block: string): OverviewMention[][] =>
  block
    .trim()
    .split("\n")
    .map((line) =>
      line.split(";").map((mention) => {
        const [sentiment, ...pairs] = mention.split(" ");
        const values: Values = Object.fromEntries(
          pairs.map((pair) => {
            const [key, text] = pair.split("=") as [string, string];
            return [key, valueOf(key, text)];
          }),
        );
        return { sentiment: SENTIMENTS[sentiment!]!, values };
      }),
    );

export const liveAbove = () => parse(ABOVE);
export const liveBelow = () => parse(BELOW);
