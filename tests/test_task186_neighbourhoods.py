"""Task 186, criterion 1: ``pipeline.matching.neighborhoods`` knows 13 more areas.

Criterion 1: the module knows Yorkville, Lincoln Square, Lenox Hill, Sutton Place,
Bath Beach, Eltingville, Great Kills, Hunts Point, Throggs Neck, Navy Yard, Brooklyn
Bridge Park, South Slope and Montrose, each with a centroid, radius and borough
consistent with existing entries (no circle centred outside its borough; overlaps with
neighbours documented), and common spellings resolve (Throgs Neck, Lenox Hill /
Lennox Hill, BK Navy Yard).

Where the reference points come from (``REFERENCE``): for each area, the mean
latitude / longitude of the live ``cafes`` rows (read-only select, 2026-12-28) whose
``zipcode`` falls in the area, narrowed by a box where one ZIP spans several areas:

=====================  =========================================  ======  =================
area                   live cafes used                            cafes   mean (lat, lon)
=====================  =========================================  ======  =================
Yorkville              10028, 10128 east of -73.9555 (3rd Ave)    43      40.7785, -73.9513
Lenox Hill             10065, 10075, 10021                        81      40.7680, -73.9602
Lincoln Square         10023 south of 40.7795 (W 72nd St)         33      40.7755, -73.9819
Sutton Place           10022 east of -73.9650 (1st Ave)           9       40.7582, -73.9633
Bath Beach             11214                                      31      40.6023, -73.9974
Eltingville            10312                                      3       40.5459, -74.1715
Great Kills            10308                                      4       40.5537, -74.1519
Hunts Point            10474                                      8       40.8131, -73.8863
Throggs Neck           10465                                      9       40.8278, -73.8238
Navy Yard              11205/11201 north of 40.6975               3       40.7010, -73.9788
Brooklyn Bridge Park   11201 west of -73.995, 40.690-40.706       10      40.6934, -73.9977
South Slope            11215 south of 40.665                      20      40.6626, -73.9844
Montrose               11206/11211 around Montrose Ave L station  22      40.7070, -73.9385
=====================  =========================================  ======  =================

A ZIP is wider than the neighbourhood people name, so each reference blends that mean
with the area's usual map centre (NYC Planning neighbourhood maps): Yorkville and
Lenox Hill east of Lexington, Lincoln Square around Lincoln Center, Bath Beach west of
Bay Pkwy (11214 runs into Bensonhurst), Navy Yard at the yard itself (its three cafes
sit at the Flushing Ave edge), Brooklyn Bridge Park on the piers but on the Brooklyn
side of the committed borough polygon (40.699, -73.998 already reads as Manhattan
there), Montrose at the Montrose Av L station. The tolerance (metres) is how far the
implementer's centroid may sit from the reference. The radius ranges follow existing
entries of the same kind: small Manhattan areas 300-900 m (NoMad 400, Kips Bay 500,
Gramercy 500, Murray Hill 600), one-station Brooklyn areas 300-700 m, outer-borough
neighbourhoods 500-1500 m (New Dorp 1000, Morris Park 900, Bensonhurst 1300).

Interfaces: ``NEIGHBORHOODS``, ``Neighborhood``, ``Borough``, ``resolve_hint``,
``resolve_all``, ``area_borough`` (all exist on main) and
``pipeline.places.boroughs.borough_at``. Nothing here names how the implementer
stores the entries.
"""

from __future__ import annotations

import inspect
import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.matching import neighborhoods as nb
from pipeline.matching.geo import haversine_m
from pipeline.places.boroughs import borough_at

FIXTURES = Path(__file__).resolve().parent / "fixtures"
BASELINE = FIXTURES / "task186_hint_baseline.json"
AREA_MENTIONS = FIXTURES / "task186_area_mentions.json"

MANHATTAN = "Manhattan"
BROOKLYN = "Brooklyn"
BRONX = "Bronx"
STATEN_ISLAND = "Staten Island"
QUEENS = "Queens"

# name -> (borough, reference lat, reference lon, tolerance m, min radius, max radius)
REFERENCE: dict[str, tuple[str, float, float, float, float, float]] = {
    "Yorkville": (MANHATTAN, 40.7765, -73.9490, 700, 400, 1000),
    "Lenox Hill": (MANHATTAN, 40.7665, -73.9600, 600, 300, 900),
    "Lincoln Square": (MANHATTAN, 40.7740, -73.9845, 600, 300, 900),
    "Sutton Place": (MANHATTAN, 40.7580, -73.9620, 500, 250, 600),
    "Bath Beach": (BROOKLYN, 40.6020, -74.0040, 800, 500, 1300),
    "Eltingville": (STATEN_ISLAND, 40.5445, -74.1650, 1000, 500, 1500),
    "Great Kills": (STATEN_ISLAND, 40.5530, -74.1520, 1000, 500, 1500),
    "Hunts Point": (BRONX, 40.8120, -73.8830, 1000, 500, 1500),
    "Throggs Neck": (BRONX, 40.8210, -73.8210, 1500, 600, 1800),
    "Navy Yard": (BROOKLYN, 40.7010, -73.9720, 600, 300, 900),
    "Brooklyn Bridge Park": (BROOKLYN, 40.6965, -73.9965, 700, 300, 900),
    "South Slope": (BROOKLYN, 40.6615, -73.9860, 600, 300, 900),
    "Montrose": (BROOKLYN, 40.7072, -73.9395, 500, 250, 700),
}
NEW_AREAS = tuple(REFERENCE)

# Points named in the adversarial cases.
LINCOLN_CENTER = (40.7725, -73.9835)  # Josie Robertson Plaza
GREENWOOD_HEIGHTS = (40.6580, -73.9930)
MONTROSE_AV_STATION = (40.7074, -73.9399)


# --- helpers --------------------------------------------------------------------


def _hoods() -> list[nb.Neighborhood]:
    table: Any = nb.NEIGHBORHOODS
    return list(table.values() if isinstance(table, dict) else table)


def _by_name(name: str) -> nb.Neighborhood:
    found = [n for n in _hoods() if n.name == name]
    assert len(found) == 1, f"{name!r} is not exactly one entry of NEIGHBORHOODS: {found}"
    return found[0]


def _primary(text: str | None) -> str | None:
    """``resolve_hint`` as ``'neighborhood:<name>'`` / ``'borough:<name>'`` / None."""
    area = nb.resolve_hint(text)
    if area is None:
        return None
    kind = "neighborhood" if isinstance(area, nb.Neighborhood) else "borough"
    return f"{kind}:{area.name}"


def _all(text: str | None) -> list[str]:
    out = []
    for area in nb.resolve_all(text):
        kind = "neighborhood" if isinstance(area, nb.Neighborhood) else "borough"
        out.append(f"{kind}:{area.name}")
    return out


def _resolves_to(text: str, name: str) -> None:
    area = nb.resolve_hint(text)
    assert isinstance(area, nb.Neighborhood), (text, area)
    assert area.name == name, (text, area.name)


def _borough_or_none(text: str) -> str | None:
    area = nb.resolve_hint(text)
    return None if area is None else nb.area_borough(area)


def _inside(hood: nb.Neighborhood, point: tuple[float, float]) -> bool:
    return haversine_m(hood.lat, hood.lon, point[0], point[1]) <= hood.radius_m


def _baseline() -> dict[str, dict[str, dict[str, Any]]]:
    data: dict[str, dict[str, dict[str, Any]]] = json.loads(BASELINE.read_text(encoding="utf-8"))[
        "hints"
    ]
    return data


# --- Criterion 1: each area exists, in its borough, about where it should be -----


@pytest.mark.parametrize("name", NEW_AREAS)
def test_criterion_1_new_area_is_one_neighbourhood_entry(name: str) -> None:
    hood = _by_name(name)
    assert hood.borough == REFERENCE[name][0]


@pytest.mark.parametrize("name", NEW_AREAS)
def test_criterion_1_new_area_name_resolves_to_itself(name: str) -> None:
    _resolves_to(name, name)


@pytest.mark.parametrize("name", NEW_AREAS)
def test_criterion_1_new_area_centroid_is_inside_its_borough(name: str) -> None:
    hood = _by_name(name)
    assert borough_at(hood.lat, hood.lon) == hood.borough, (name, hood.lat, hood.lon)


@pytest.mark.parametrize("name", NEW_AREAS)
def test_criterion_1_new_area_centroid_is_near_the_live_cafe_reference(name: str) -> None:
    _borough, lat, lon, tolerance, _lo, _hi = REFERENCE[name]
    hood = _by_name(name)
    d = haversine_m(hood.lat, hood.lon, lat, lon)
    assert d <= tolerance, f"{name}: centroid {d:.0f} m from the reference, max {tolerance}"


@pytest.mark.parametrize("name", NEW_AREAS)
def test_criterion_1_new_area_radius_is_in_line_with_similar_areas(name: str) -> None:
    *_rest, lo, hi = REFERENCE[name]
    radius = float(_by_name(name).radius_m)
    assert lo <= radius <= hi, f"{name}: radius {radius} outside {lo}-{hi}"


def test_criterion_1_no_neighbourhood_circle_is_centred_outside_its_borough() -> None:
    """Sweep over the whole table, old entries included."""
    outside = [
        (n.name, n.borough, borough_at(n.lat, n.lon))
        for n in _hoods()
        if borough_at(n.lat, n.lon) != n.borough
    ]
    assert not outside


def test_criterion_1_overlaps_with_neighbours_are_documented() -> None:
    """A new area whose centroid lies inside an existing neighbour's circle (Yorkville in
    the Upper East Side, Montrose in East Williamsburg, ...) says so in the module: one
    source line names both areas together with 'overlap', 'inside' or 'within'."""
    source = inspect.getsource(nb).casefold()
    lines = source.splitlines()
    missing = []
    for name in NEW_AREAS:
        hood = _by_name(name)
        for other in _hoods():
            if other.name in NEW_AREAS or other.borough != hood.borough:
                continue
            if not _inside(other, (hood.lat, hood.lon)):
                continue
            documented = any(
                name.casefold() in line
                and other.name.casefold() in line
                and any(word in line for word in ("overlap", "inside", "within"))
                for line in lines
            )
            if not documented:
                missing.append((name, other.name))
    assert not missing, f"undocumented overlaps: {missing}"


# --- Criterion 1: spellings ------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("Throggs Neck", "Throggs Neck"),
        ("Throgs Neck", "Throggs Neck"),
        ("throgs neck", "Throggs Neck"),
        ("THROGGS NECK", "Throggs Neck"),
        ("Throggs Neck, Bronx", "Throggs Neck"),
        ("Lenox Hill", "Lenox Hill"),
        ("Lennox Hill", "Lenox Hill"),
        ("lenox-hill", "Lenox Hill"),
        ("Lénox Hill", "Lenox Hill"),
        ("  Lenox   Hill  ", "Lenox Hill"),
        ("Navy Yard", "Navy Yard"),
        ("BK Navy Yard", "Navy Yard"),
        ("Brooklyn Navy Yard", "Navy Yard"),
        ("the Brooklyn Navy Yard", "Navy Yard"),
        ("navy yard, brooklyn", "Navy Yard"),
        ("Lincoln Square", "Lincoln Square"),
        ("Lincoln Sq", "Lincoln Square"),
        ("Lincoln Sq.", "Lincoln Square"),
        ("Sutton Place", "Sutton Place"),
        ("Sutton Pl", "Sutton Place"),
        ("Sutton Pl.", "Sutton Place"),
        ("Yorkville", "Yorkville"),
        ("yorkville!", "Yorkville"),
        ("Yorkville ☕", "Yorkville"),
        ("Yorkville\u200b", "Yorkville"),
        ("UES Yorkville", "Yorkville"),
        ("Yorkville, UES", "Yorkville"),
        ("Yorkville (UES)", "Yorkville"),
        ("Bath Beach", "Bath Beach"),
        ("Bath Beach, Brooklyn", "Bath Beach"),
        ("Eltingville", "Eltingville"),
        ("Great Kills", "Great Kills"),
        ("Great Kills, Staten Island", "Great Kills"),
        ("Hunts Point", "Hunts Point"),
        ("Hunt's Point", "Hunts Point"),
        ("Brooklyn Bridge Park", "Brooklyn Bridge Park"),
        ("brooklyn bridge park pier 6", "Brooklyn Bridge Park"),
        ("South Slope", "South Slope"),
        ("south-slope", "South Slope"),
        ("Montrose", "Montrose"),
    ],
)
def test_criterion_1_common_spellings_resolve(text: str, name: str) -> None:
    _resolves_to(text, name)


def test_criterion_1_compound_ues_yorkville_names_two_manhattan_areas() -> None:
    """The parser supports compound forms through ``resolve_all``: both areas are named,
    in one borough, so the matcher sees no hint conflict."""
    for text in ("UES Yorkville", "Yorkville, UES", "Upper East Side / Yorkville"):
        areas = nb.resolve_all(text)
        names = {a.name for a in areas}
        assert {"Upper East Side", "Yorkville"} <= names, (text, names)
        assert {nb.area_borough(a) for a in areas} == {MANHATTAN}, text


@pytest.mark.parametrize(
    "text",
    ["Lincoln Square", "Yorkville", "Lenox Hill", "Sutton Place", "Navy Yard", "Montrose"],
)
def test_criterion_1_new_areas_name_no_borough_conflict_on_their_own(text: str) -> None:
    assert len({nb.area_borough(a) for a in nb.resolve_all(text)}) == 1


# --- Adversarial: Lincoln Square / Lincoln Center ---------------------------------


@pytest.mark.parametrize(
    "text", ["Lincoln Center", "across from Lincoln Center", "near Lincoln Center plaza"]
)
def test_adversarial_lincoln_center_is_nothing_or_lincoln_square(text: str) -> None:
    """Lincoln Center is the venue inside Lincoln Square: a hint naming it resolves to
    nothing (as on main) or to Lincoln Square itself, never to another area."""
    assert _primary(text) in (None, "neighborhood:Lincoln Square"), text


def test_adversarial_lincoln_center_lies_inside_the_lincoln_square_circle() -> None:
    assert _inside(_by_name("Lincoln Square"), LINCOLN_CENTER)


def test_adversarial_fordham_lincoln_center_is_still_not_the_bronx() -> None:
    assert _borough_or_none("Fordham Lincoln Center") in (None, MANHATTAN)


@pytest.mark.parametrize("text", ["Lincoln Terrace Park", "Lincoln Pl", "Lincoln Rd", "Lincoln"])
def test_adversarial_other_lincolns_are_not_lincoln_square(text: str) -> None:
    """Lincoln Terrace Park, Lincoln Place and Lincoln Road are in Brooklyn."""
    assert _primary(text) != "neighborhood:Lincoln Square", text
    assert _borough_or_none(text) in (None, BROOKLYN), text


# --- Adversarial: South Slope / Park Slope / Greenwood Heights --------------------


def test_adversarial_park_slope_still_resolves_to_park_slope() -> None:
    for text in ("Park Slope", "park slope", "Park Slope, Brooklyn"):
        _resolves_to(text, "Park Slope")


def test_adversarial_south_slope_circle_does_not_swallow_park_slope_or_greenwood() -> None:
    south = _by_name("South Slope")
    park = _by_name("Park Slope")
    assert not _inside(south, (park.lat, park.lon)), "South Slope holds Park Slope's centre"
    assert not _inside(south, GREENWOOD_HEIGHTS), "South Slope holds Greenwood Heights"


def test_adversarial_south_slope_centroid_is_south_of_park_slope() -> None:
    assert _by_name("South Slope").lat < _by_name("Park Slope").lat


@pytest.mark.parametrize("text", ["the Slope", "Slope", "Greenwood Heights", "Greenwood"])
def test_adversarial_partial_slope_names_are_not_south_slope(text: str) -> None:
    assert _primary(text) != "neighborhood:South Slope", text


def test_adversarial_park_slope_and_south_slope_together_name_both() -> None:
    names = [a.name for a in nb.resolve_all("Park Slope / South Slope")]
    assert names[:2] == ["Park Slope", "South Slope"]


# --- Adversarial: Montrose, a street and an L stop --------------------------------


def test_adversarial_montrose_is_the_brooklyn_area_at_the_l_stop() -> None:
    hood = _by_name("Montrose")
    assert hood.borough == BROOKLYN
    assert _inside(hood, MONTROSE_AV_STATION)


@pytest.mark.parametrize(
    "text", ["Montrose Ave", "Montrose Avenue", "Montrose Av", "123 Montrose Ave"]
)
def test_adversarial_montrose_ave_is_a_street_not_the_area(text: str) -> None:
    """Decision for task 186: "Montrose Ave" follows the street rule of "Flatbush Ave" and
    "Bedford Ave" (an alias followed by a street type names the street), so it is not
    the Montrose neighbourhood. The street is all in Brooklyn, so the hint may resolve to
    nothing or to Brooklyn, never to another borough."""
    assert _primary(text) != "neighborhood:Montrose", text
    assert _borough_or_none(text) in (None, BROOKLYN), text


def test_adversarial_montrose_ave_with_an_area_resolves_to_that_area() -> None:
    _resolves_to("Montrose Ave, Bushwick", "Bushwick")
    _resolves_to("Montrose Ave, East Williamsburg", "East Williamsburg")


def test_adversarial_montrose_stays_in_east_williamsburgs_borough() -> None:
    areas = nb.resolve_all("Montrose, East Williamsburg")
    assert {a.name for a in areas} >= {"Montrose", "East Williamsburg"}
    assert {nb.area_borough(a) for a in areas} == {BROOKLYN}


# --- Adversarial: Staten Island and the Bronx -------------------------------------


@pytest.mark.parametrize(
    "text", ["Great Kills", "Great Kills Park", "Eltingville", "Eltingville, SI"]
)
def test_adversarial_great_kills_and_eltingville_are_staten_island(text: str) -> None:
    assert _borough_or_none(text) == STATEN_ISLAND, text


@pytest.mark.parametrize("text", ["Hunters Point", "Hunters Point South", "hunters pt"])
def test_adversarial_hunters_point_in_queens_is_not_hunts_point_in_the_bronx(text: str) -> None:
    assert _primary(text) != "neighborhood:Hunts Point", text
    assert _borough_or_none(text) in (None, QUEENS), text


def test_adversarial_throgs_neck_bridge_is_not_a_queens_area() -> None:
    assert _borough_or_none("Throgs Neck Bridge") in (None, BRONX)


# --- Adversarial: substrings of other places --------------------------------------


@pytest.mark.parametrize(
    ("text", "never"),
    [
        ("Sutton St", "Sutton Place"),
        ("Nassau Ave & Sutton St", "Sutton Place"),
        ("Sutton", "Sutton Place"),
        ("Lenox Ave", "Lenox Hill"),
        ("171 Lenox Ave", "Lenox Hill"),
        ("Lenox", "Lenox Hill"),
        ("Lenox Ave, Harlem", "Lenox Hill"),
        ("York Ave", "Yorkville"),
        ("105 York St", "Yorkville"),
        ("York", "Yorkville"),
        ("New York", "Yorkville"),
        ("Navy St", "Navy Yard"),
        ("Yard", "Navy Yard"),
        ("Brooklyn Bridge", "Brooklyn Bridge Park"),
        ("Bridge Park Dr", "Brooklyn Bridge Park"),
        ("Bath Ave", "Bath Beach"),
        ("Point", "Hunts Point"),
        ("Neck", "Throggs Neck"),
        ("Kills", "Great Kills"),
        ("Square", "Lincoln Square"),
        ("Hill", "Lenox Hill"),
        ("Beach", "Bath Beach"),
    ],
)
def test_adversarial_substrings_do_not_name_the_new_area(text: str, never: str) -> None:
    assert _primary(text) != f"neighborhood:{never}", text


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("Lenox Ave, Harlem", "Harlem"),
        ("Nassau Ave & Sutton St, Greenpoint", "Greenpoint"),
        ("York St, DUMBO", "DUMBO"),
        ("Brighton Beach", "Brighton Beach"),
        ("Manhattan Beach", "Manhattan Beach"),
        ("Bay Ridge", "Bay Ridge"),
        ("Brooklyn Heights", "Brooklyn Heights"),
        ("Downtown Brooklyn", "Downtown Brooklyn"),
        ("DUMBO", "DUMBO"),
        ("Upper East Side", "Upper East Side"),
        ("Upper West Side", "Upper West Side"),
        ("Bensonhurst", "Bensonhurst"),
        ("East Williamsburg", "East Williamsburg"),
    ],
)
def test_adversarial_existing_neighbours_keep_their_names(text: str, name: str) -> None:
    _resolves_to(text, name)


def test_adversarial_dumbo_beside_brooklyn_bridge_park_names_both_areas() -> None:
    names = {a.name for a in nb.resolve_all("DUMBO, Brooklyn Bridge Park")}
    assert names == {"DUMBO", "Brooklyn Bridge Park"}


@pytest.mark.parametrize("text", ["", "   ", "\u200b", "!!!", "☕"])
def test_adversarial_empty_and_symbol_hints_resolve_to_nothing(text: str) -> None:
    assert nb.resolve_hint(text) is None
    assert nb.resolve_all(text) == []


def test_adversarial_no_alias_names_two_neighbourhoods_after_the_additions() -> None:
    seen: dict[str, str] = {}
    for hood in _hoods():
        for alias in (hood.name, *hood.aliases):
            key = nb.normalize_hint(alias)
            assert seen.setdefault(key, hood.name) == hood.name, (alias, seen[key], hood.name)


# --- Sweeps ----------------------------------------------------------------------


def test_sweep_every_alias_of_every_neighbourhood_resolves_to_its_own_entry() -> None:
    """No new alias shadows an old one (and no old one shadows a new one)."""
    wrong = []
    for hood in _hoods():
        for alias in (hood.name, *hood.aliases):
            got = nb.resolve_hint(alias)
            if got != hood:
                wrong.append((alias, hood.name, getattr(got, "name", got)))
    assert not wrong


# Live hints whose resolution must change: the hint text -> resolve_hint after task 186.
EXPECTED_CHANGES: dict[str, str] = {
    "Bath Beach": "neighborhood:Bath Beach",
    "Brooklyn Bridge Park": "neighborhood:Brooklyn Bridge Park",
    "Brooklyn Navy Yard": "neighborhood:Navy Yard",
    "Eltingville": "neighborhood:Eltingville",
    "Great Kills": "neighborhood:Great Kills",
    "Hunts Point": "neighborhood:Hunts Point",
    "Lenox Hill": "neighborhood:Lenox Hill",
    "Lincoln Square": "neighborhood:Lincoln Square",
    "Montrose": "neighborhood:Montrose",
    "Navy Yard": "neighborhood:Navy Yard",
    "South Slope": "neighborhood:South Slope",
    "Sutton Place": "neighborhood:Sutton Place",
    "Throggs Neck": "neighborhood:Throggs Neck",
    "Yorkville": "neighborhood:Yorkville",
}
# Live hints that may stay as on main or become the named area.
MAY_CHANGE: dict[str, str] = {
    "across from Lincoln Center": "neighborhood:Lincoln Square",
}


def test_sweep_live_location_hints_change_only_where_they_name_a_new_area() -> None:
    """Every distinct live ``location_hint`` (129) resolves as on main, except the 14
    that name a new area, which resolve to it."""
    changed = []
    for text, base in _baseline()["location_hints"].items():
        want = EXPECTED_CHANGES.get(text, base["primary"])
        got = _primary(text)
        if got != want and not (text in MAY_CHANGE and got == MAY_CHANGE[text]):
            changed.append((text, base["primary"], want, got))
    assert not changed


def test_sweep_live_address_hints_change_only_where_they_name_a_new_area() -> None:
    """Every distinct live ``address_hint`` (697): street hints such as "York Ave",
    "171 Lenox Ave", "Nassau Ave & Sutton St", "139 Bridge Park Dr" keep their result."""
    changed = []
    for text, base in _baseline()["address_hints"].items():
        got = _primary(text)
        if got != base["primary"] and not (text in MAY_CHANGE and got == MAY_CHANGE[text]):
            changed.append((text, base["primary"], got))
    assert not changed


def test_sweep_live_hints_keep_every_area_they_named_before() -> None:
    """``resolve_all`` only gains new-area entries: no existing area is lost or added."""
    new = {f"neighborhood:{name}" for name in NEW_AREAS}
    changed = []
    for kind in ("location_hints", "address_hints"):
        for text, base in _baseline()[kind].items():
            now = _all(text)
            # A new area's alias may claim its borough's name ("Brooklyn Navy Yard"
            # names Navy Yard, as "Downtown Brooklyn" names one area, not the borough).
            claimed = {f"borough:{_by_name(a.split(':', 1)[1]).borough}" for a in now if a in new}
            got = [a for a in now if a not in new]
            want = [a for a in base["all"] if a not in new and a not in claimed]
            if [a for a in got if a not in claimed] != want:
                changed.append((text, base["all"], now))
    assert not changed


def test_sweep_every_stored_mention_hint_naming_a_new_area_resolves_to_it() -> None:
    """The 36 live mentions of ``task186_area_mentions.json`` (23 from task 132): the
    stored ``location_hint`` resolves to its area, in the borough the extractor gave."""
    data = json.loads(AREA_MENTIONS.read_text(encoding="utf-8"))
    wrong = []
    for row in data["mentions"]:
        hint = row["location_hint"]
        want = EXPECTED_CHANGES[hint].split(":", 1)[1]
        area = nb.resolve_hint(hint)
        borough = row["match_reasons"]["hint"]["borough"]
        if not isinstance(area, nb.Neighborhood) or area.name != want or area.borough != borough:
            wrong.append((row["id"], hint, getattr(area, "name", area)))
    assert not wrong
