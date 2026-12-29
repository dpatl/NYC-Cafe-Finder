// Task 308: real values for the public cafe page tests
// (src/lib/public/cafe-page.test.ts). Test-only.
//
// Read from `cafes` and `cafe_mentions` with read-only selects on 2026-12-28.
// No quotes, sources, creators or people are copied, and links that carry a
// click id or a person's name were left out.

/**
 * Stored websites: the shortest, the longest, and every odd kind (path, query,
 * fragment, upper case, "@", ":" and "&" after the host, percent escapes,
 * digits first, many labels). All 2,921 are bare, without a scheme.
 */
export const REAL_WEBSITES = [
  "bn.com",
  "hss.edu",
  "kettl.co",
  "thec.nyc",
  "cafe27.in",
  "sey.coffee",
  "787coffee.com",
  "pachas.co.za",
  "javagirlinc.com/store.php",
  "cafenube.dine.online",
  "victor-coffee-shop-restaurant.hub.biz",
  "lazy-bulldog-coffee-demo.pages.dev",
  "coffeeshops.787coffee.com",
  "blankstreet.com/locations/-/44",
  "groupon.com/biz/new-york-city/captains...",
  "youtube.com/DunkinDonuts",
  "happycoffeeshopny.com/Contactus.html",
  "trumpsohohotel.com/Food-And-Wine/The-Cafe",
  "barneys.com/store/genes-caf%C3%A9/R-store-901",
  "grubhub.com/restaurant/Wafels-&-Dinges-41-W-40th-St-New-York/321316",
  "nbc.com/Law_&_Order:_Special_Victims_Unit",
  "mcdonalds.com/us/en-us/location/ny/jamaica/jfk-airport-terminal-8/32551.html?cid=RF:YXT:RoN::Clicks",
  "tiktok.com/@montiellecafenyc?is_from_webapp=1&sender_device=pc",
  "maps.app.goo.gl/7bQji8e4TqF8rW1W6?g_st=ic",
  "cafelark.com/#!",
  "qmenu.us/#/le-moment-maspeth",
  "facebook.com/zinniescafe/#",
  "momacafes.com/#terrace",
  "f1rstnyc.com/?utm_source=bing&utm_medium=websiteurl&utm_campaign=search",
  "locations.dunkindonuts.com/en/ny/bronx/3421-e.-tremont-ave/345867?utm_source=facebook&utm_medium=local&utm_campaign=localmaps&utm_content=345867&y_source=1_MTIxMTQ1NTUtNTU5LWxvY2F0aW9uLndlYnNpdGU%3D",
  "locations.dunkindonuts.com/en/ny/queens/210-21-northern-blvd-(dd/jj/364389?utm_source=facebook&utm_medium=local&utm_campaign=localmaps&utm_content=364389&y_source=1_MTAxNTI0OTE3Ni01NTktbG9jYXRpb24ud2Vic2l0ZQ%3D%3D",
  "google.com/maps/place/KEEMOFF+Coffee/@40.780307,-73.9491533,17z/data=!4m15!1m8!3m7!1s0x89c258afe8dbd49d:0xe19f6889de7ff4d3!2zMTc2NCAxc3QgQXZlLCBOZXcgWW9yaywgTlkgMTAxMjgg66-46rWt!3b1!8m2!3d40.780303!4d-73.9465784!16s%2Fg%2F11q2vsp6lf?entry=ttu",
] as const;

/** The one stored website that is not an address (cafe 4317). */
export const REAL_BAD_WEBSITE = "claudioscafe@facebook";

export type Reading = Readonly<Record<string, string>>;

export interface RealReadings {
  id: number;
  work_friendly: boolean | null;
  /** The confirmed mentions, with the attributes the page reads. */
  readings: readonly Reading[];
  /** The labels the spec gives for them, in order. */
  labels: readonly string[];
}

/** Live cafes whose confirmed mentions disagree, or combine in an odd way. */
export const REAL_READINGS: readonly RealReadings[] = [
  {
    id: 41,
    work_friendly: false,
    readings: [{ laptop_policy: "no_laptops", laptop_friendly: "no" }],
    labels: ["No laptops"],
  },
  {
    id: 184,
    work_friendly: false,
    readings: [{ wifi: "unreliable" }, { laptop_friendly: "limited" }],
    labels: ["Laptops limited", "Unreliable Wi-Fi"],
  },
  {
    id: 328,
    work_friendly: true,
    readings: [
      {
        wifi: "available",
        outlets: "some",
        seating: "ample",
        laptop_friendly: "yes",
      },
      { wifi: "good", seating: "ample" },
    ],
    labels: ["Work friendly", "Wi-Fi", "Some outlets", "Plenty of seats"],
  },
  {
    id: 445,
    work_friendly: null,
    readings: [{ wifi: "available", outlets: "some" }, { outlets: "few" }],
    labels: ["Wi-Fi", "Reports vary on outlets"],
  },
  {
    id: 505,
    work_friendly: null,
    readings: [{ noise: "loud" }],
    labels: ["Loud"],
  },
  {
    id: 768,
    work_friendly: null,
    readings: [
      { wifi: "good", seating: "ample", laptop_policy: "weekends_no_laptops" },
    ],
    labels: ["No laptops on weekends", "Good Wi-Fi", "Plenty of seats"],
  },
  {
    id: 971,
    work_friendly: true,
    readings: [
      { seating: "ample", laptop_friendly: "yes" },
      { wifi: "none", outlets: "many", seating: "ample" },
    ],
    labels: [
      "Work friendly",
      "No Wi-Fi",
      "Plenty of outlets",
      "Plenty of seats",
    ],
  },
  {
    id: 980,
    work_friendly: null,
    readings: [
      { seating: "very_limited" },
      { seating: "limited" },
      { seating: "limited" },
    ],
    labels: ["Reports vary on seating"],
  },
  {
    id: 1049,
    work_friendly: true,
    readings: [
      {
        wifi: "weekdays_only",
        outlets: "many",
        seating: "ample",
        laptop_friendly: "yes",
      },
      {
        wifi: "available",
        outlets: "some",
        seating: "ample",
        laptop_friendly: "yes",
      },
    ],
    labels: [
      "Work friendly",
      "Reports vary on Wi-Fi",
      "Outlets",
      "Plenty of seats",
    ],
  },
  {
    id: 1201,
    work_friendly: false,
    readings: [
      { laptop_friendly: "limited" },
      { laptop_friendly: "yes" },
      { noise: "quiet" },
    ],
    labels: ["Reports vary on laptops", "Quiet"],
  },
  {
    id: 1253,
    work_friendly: null,
    readings: [{ seating: "very_limited" }],
    labels: ["Very few seats"],
  },
  {
    id: 1492,
    work_friendly: true,
    readings: [
      { noise: "moderate", seating: "limited", laptop_friendly: "yes" },
    ],
    labels: ["Work friendly", "Moderate noise", "Limited seating"],
  },
  {
    id: 1599,
    work_friendly: true,
    readings: [
      { laptop_policy: "time_limit", laptop_friendly: "limited" },
      { wifi: "available", outlets: "some", laptop_friendly: "yes" },
      { wifi: "available", outlets: "some", laptop_friendly: "yes" },
      { wifi: "good", outlets: "some" },
      { wifi: "available", outlets: "some" },
    ],
    labels: [
      "Work friendly",
      "Reports vary on laptops",
      "Wi-Fi",
      "Some outlets",
    ],
  },
  {
    id: 2003,
    work_friendly: true,
    readings: [
      { wifi: "good", outlets: "some", laptop_friendly: "yes" },
      { wifi: "unreliable", seating: "ample", laptop_friendly: "yes" },
      {
        wifi: "unreliable",
        noise: "quiet",
        outlets: "some",
        laptop_friendly: "yes",
      },
    ],
    labels: [
      "Work friendly",
      "Reports vary on Wi-Fi",
      "Some outlets",
      "Quiet",
      "Plenty of seats",
    ],
  },
  {
    id: 2631,
    work_friendly: null,
    readings: [{ laptop_friendly: "yes" }],
    labels: ["Laptop friendly"],
  },
  {
    id: 3672,
    work_friendly: true,
    readings: [
      { wifi: "available", outlets: "some", laptop_friendly: "yes" },
      {
        seating: "ample",
        laptop_policy: "time_limit",
        laptop_friendly: "yes",
      },
    ],
    labels: [
      "Work friendly",
      "Reports vary on laptops",
      "Wi-Fi",
      "Some outlets",
      "Plenty of seats",
    ],
  },
  {
    id: 4007,
    work_friendly: true,
    readings: [
      { wifi: "good", outlets: "many", laptop_friendly: "yes" },
      { wifi: "available", outlets: "few", seating: "ample" },
      {
        wifi: "available",
        outlets: "few",
        seating: "ample",
        laptop_friendly: "yes",
      },
    ],
    labels: [
      "Work friendly",
      "Wi-Fi",
      "Reports vary on outlets",
      "Plenty of seats",
    ],
  },
];
