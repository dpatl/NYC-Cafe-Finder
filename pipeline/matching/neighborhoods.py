"""NYC neighbourhoods and boroughs, and ``resolve_hint`` for free-text location hints.

``NEIGHBORHOODS`` is hand-entered from public knowledge (maps, NYC Planning
neighbourhood names). Centroids and radii are approximate: each neighbourhood is a
rough circle meant only to narrow cafe matching, not a boundary. Manhattan, north
and west Brooklyn and western Queens, where most cafes are, are listed in more
detail than the rest.

``resolve_hint(text)`` normalises the text (case, accents, punctuation, spacing) and
tries, in order: an exact neighbourhood alias, an exact borough alias, the longest
neighbourhood alias contained in the text on word boundaries ("les" never matches
inside "tables"), the longest contained borough alias, then a five-digit NYC ZIP
code, which resolves to its borough via ``pipeline.places.nyc``.

``resolve_all(text)`` returns every area the hint names, so a caller can spot a
hint that points at two boroughs ("Williamsburg Bridge, NoHo", "Chinatown,
Flushing", "Brooklyn Chinatown"). Matches may not overlap: the longest alias claims
its words first, so "Downtown Brooklyn" is one neighbourhood, not also the borough.
An alias followed by a street type or a landmark word such as "bridge", "river",
"bay" or "terminal" (``STREET_TYPES``) names a street or landmark, not an area:
"Flatbush Ave", "Williamsburg Bridge" and "Jamaica Bay" resolve to nothing,
"Bedford Ave, Bed-Stuy" to Bedford-Stuyvesant. There is no bare "Concourse" alias.
A few streets (``STREET_BOROUGHS``) resolve to their borough when nothing else does:
"Coney Island Ave" is Brooklyn, not the Coney Island neighbourhood. Abbreviations
("Union Sq", "Wall St", "St Marks Pl", "Arthur Ave", "Bedford L stop", "Parkside",
"Morningside") are plain aliases.
There is deliberately no bare "Clinton" alias (Clinton St is on the Lower East Side).
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

from pipeline.matching.geo import haversine_m
from pipeline.places.nyc import borough_for_zip

MANHATTAN = "Manhattan"
BROOKLYN = "Brooklyn"
QUEENS = "Queens"
BRONX = "Bronx"
STATEN_ISLAND = "Staten Island"


@dataclass(frozen=True)
class Borough:
    """One of the five boroughs; ``name`` is spelled as in ``cafes.borough``."""

    name: str


@dataclass(frozen=True)
class Neighborhood:
    """A neighbourhood as an approximate circle: centroid plus radius in metres."""

    name: str
    borough: str
    lat: float
    lon: float
    radius_m: float
    aliases: tuple[str, ...] = ()


def _n(
    name: str, borough: str, lat: float, lon: float, radius_m: float, *aliases: str
) -> Neighborhood:
    return Neighborhood(name, borough, lat, lon, radius_m, aliases)


# fmt: off
NEIGHBORHOODS: tuple[Neighborhood, ...] = (
    # Manhattan
    _n("Financial District", MANHATTAN, 40.7075, -74.0090, 800, "FiDi", "Wall Street", "Wall St"),
    _n("Battery Park City", MANHATTAN, 40.7115, -74.0160, 600),
    _n("Tribeca", MANHATTAN, 40.7163, -74.0086, 600),
    _n("Chinatown", MANHATTAN, 40.7158, -73.9970, 500),
    _n("Little Italy", MANHATTAN, 40.7191, -73.9973, 300),
    _n("Nolita", MANHATTAN, 40.7230, -73.9955, 400),
    _n("SoHo", MANHATTAN, 40.7233, -74.0030, 600),
    _n("Hudson Square", MANHATTAN, 40.7265, -74.0075, 400),
    _n("Lower East Side", MANHATTAN, 40.7150, -73.9843, 700, "LES"),
    _n("East Village", MANHATTAN, 40.7265, -73.9815, 800,
       "St Marks Place", "St Marks Pl", "Saint Marks Place", "Saint Marks Pl"),
    _n("Alphabet City", MANHATTAN, 40.7250, -73.9790, 500),
    _n("NoHo", MANHATTAN, 40.7260, -73.9930, 350),
    _n("Greenwich Village", MANHATTAN, 40.7336, -73.9990, 600, "the Village"),
    _n("West Village", MANHATTAN, 40.7358, -74.0036, 600),
    _n("Meatpacking District", MANHATTAN, 40.7410, -74.0070, 400, "Meatpacking"),
    _n("Chelsea", MANHATTAN, 40.7465, -74.0014, 900),
    _n("Flatiron", MANHATTAN, 40.7410, -73.9897, 500, "Flatiron District"),
    _n("NoMad", MANHATTAN, 40.7450, -73.9880, 400),
    _n("Union Square", MANHATTAN, 40.7359, -73.9911, 350, "Union Sq"),
    _n("Gramercy", MANHATTAN, 40.7368, -73.9845, 500, "Gramercy Park"),
    _n("Kips Bay", MANHATTAN, 40.7420, -73.9780, 500),
    _n("Murray Hill", MANHATTAN, 40.7479, -73.9757, 600),
    _n("Stuyvesant Town", MANHATTAN, 40.7316, -73.9778, 500, "Stuy Town", "StuyTown"),
    _n("Koreatown", MANHATTAN, 40.7477, -73.9869, 250, "K-Town"),
    _n("Midtown", MANHATTAN, 40.7549, -73.9840, 1200,
       "Midtown Manhattan", "Times Square", "Bryant Park", "Herald Square", "Garment District"),
    _n("Midtown East", MANHATTAN, 40.7540, -73.9700, 900, "Turtle Bay"),
    _n("Hell's Kitchen", MANHATTAN, 40.7638, -73.9918, 800, "Midtown West"),
    _n("Hudson Yards", MANHATTAN, 40.7540, -74.0010, 500),
    _n("Upper West Side", MANHATTAN, 40.7870, -73.9754, 1500, "UWS"),
    _n("Upper East Side", MANHATTAN, 40.7736, -73.9566, 1500, "UES"),
    _n("Yorkville", MANHATTAN, 40.7765, -73.9490, 800),  # inside Upper East Side
    # Lenox Hill and Sutton Place circles overlap each other and Roosevelt Island.
    # Lincoln Square overlaps Hell's Kitchen.
    _n("Lenox Hill", MANHATTAN, 40.7665, -73.9600, 600, "Lennox Hill"),  # inside Upper East Side
    _n("Lincoln Square", MANHATTAN, 40.7740, -73.9843, 600, "Lincoln Sq"),  # overlaps UWS
    _n("Sutton Place", MANHATTAN, 40.7582, -73.9622, 400, "Sutton Pl"),  # inside Midtown East
    _n("Morningside Heights", MANHATTAN, 40.8090, -73.9620, 700, "Morningside"),
    _n("Harlem", MANHATTAN, 40.8116, -73.9465, 1300, "Central Harlem"),
    _n("East Harlem", MANHATTAN, 40.7957, -73.9389, 1000, "El Barrio", "Spanish Harlem"),
    _n("Hamilton Heights", MANHATTAN, 40.8250, -73.9490, 800),
    _n("Washington Heights", MANHATTAN, 40.8417, -73.9394, 1300),
    _n("Inwood", MANHATTAN, 40.8677, -73.9212, 900),
    _n("Roosevelt Island", MANHATTAN, 40.7616, -73.9505, 800),
    # Brooklyn
    _n("Williamsburg", BROOKLYN, 40.7081, -73.9571, 1300,
       "Billyburg", "Billburg", "Willyburg", "Wburg",
       "Bedford stop", "Bedford L stop", "Bedford Ave stop", "Bedford Av stop"),
    _n("East Williamsburg", BROOKLYN, 40.7140, -73.9370, 800),
    _n("Greenpoint", BROOKLYN, 40.7304, -73.9515, 1000),
    _n("Bushwick", BROOKLYN, 40.6944, -73.9213, 1300),
    _n("Bedford-Stuyvesant", BROOKLYN, 40.6872, -73.9418, 1500,
       "Bed-Stuy", "BedStuy", "Bed Stuy", "Bedford Stuyvesant"),
    _n("Clinton Hill", BROOKLYN, 40.6897, -73.9661, 600),
    _n("Fort Greene", BROOKLYN, 40.6906, -73.9744, 600),
    _n("DUMBO", BROOKLYN, 40.7033, -73.9881, 400),
    _n("Brooklyn Heights", BROOKLYN, 40.6960, -73.9933, 600),
    _n("Downtown Brooklyn", BROOKLYN, 40.6928, -73.9857, 600),
    _n("Boerum Hill", BROOKLYN, 40.6857, -73.9845, 500),
    _n("Cobble Hill", BROOKLYN, 40.6860, -73.9962, 400),
    _n("Carroll Gardens", BROOKLYN, 40.6795, -73.9991, 600),
    _n("Red Hook", BROOKLYN, 40.6734, -74.0083, 900),
    _n("Gowanus", BROOKLYN, 40.6733, -73.9900, 600),
    _n("Park Slope", BROOKLYN, 40.6720, -73.9770, 1200),
    _n("Prospect Heights", BROOKLYN, 40.6775, -73.9692, 600),
    _n("Crown Heights", BROOKLYN, 40.6694, -73.9422, 1500),
    _n("Prospect Lefferts Gardens", BROOKLYN, 40.6590, -73.9530, 800,
       "PLG", "Lefferts", "Parkside"),
    _n("Flatbush", BROOKLYN, 40.6415, -73.9594, 1500),
    _n("East Flatbush", BROOKLYN, 40.6480, -73.9300, 1300),
    _n("Ditmas Park", BROOKLYN, 40.6362, -73.9622, 700),
    _n("Windsor Terrace", BROOKLYN, 40.6539, -73.9754, 700),
    _n("Sunset Park", BROOKLYN, 40.6455, -74.0124, 1300),
    _n("Bay Ridge", BROOKLYN, 40.6264, -74.0299, 1400),
    _n("Coney Island", BROOKLYN, 40.5755, -73.9707, 1200),
    _n("Brighton Beach", BROOKLYN, 40.5776, -73.9614, 800),
    _n("Manhattan Beach", BROOKLYN, 40.5780, -73.9420, 700),
    _n("Midwood", BROOKLYN, 40.6204, -73.9600, 1200),
    _n("Sheepshead Bay", BROOKLYN, 40.5865, -73.9440, 1200),
    _n("Bensonhurst", BROOKLYN, 40.6045, -73.9965, 1300),
    _n("Bath Beach", BROOKLYN, 40.6020, -74.0035, 900),  # inside Bensonhurst
    _n("Cypress Hills", BROOKLYN, 40.6830, -73.8770, 1000),
    # Navy Yard overlap: Fort Greene, Williamsburg
    _n("Navy Yard", BROOKLYN, 40.7008, -73.9722, 600, "Brooklyn Navy Yard", "BK Navy Yard"),
    # Brooklyn Bridge Park overlaps DUMBO and Downtown Brooklyn.
    _n("Brooklyn Bridge Park", BROOKLYN, 40.6965, -73.9965, 700),  # inside Brooklyn Heights
    _n("South Slope", BROOKLYN, 40.6620, -73.9852, 650),  # overlaps Park Slope, Windsor Terrace
    _n("Montrose", BROOKLYN, 40.7072, -73.9395, 500),  # inside East Williamsburg
    # Queens
    _n("Astoria", QUEENS, 40.7644, -73.9235, 1500),
    _n("Long Island City", QUEENS, 40.7447, -73.9485, 1200, "LIC"),
    _n("Sunnyside", QUEENS, 40.7433, -73.9196, 900),
    _n("Woodside", QUEENS, 40.7454, -73.9030, 1000),
    _n("Jackson Heights", QUEENS, 40.7557, -73.8831, 1100),
    _n("Elmhurst", QUEENS, 40.7365, -73.8780, 1100),
    _n("Corona", QUEENS, 40.7450, -73.8642, 1100),
    _n("Flushing", QUEENS, 40.7580, -73.8303, 1500),
    _n("Forest Hills", QUEENS, 40.7196, -73.8448, 1300),
    _n("Rego Park", QUEENS, 40.7263, -73.8616, 900),
    _n("Ridgewood", QUEENS, 40.7043, -73.9018, 1100),
    _n("Jamaica", QUEENS, 40.7027, -73.7890, 1500),
    _n("Bayside", QUEENS, 40.7686, -73.7771, 1500),
    _n("Fresh Meadows", QUEENS, 40.7335, -73.7900, 1200),
    _n("Rockaway", QUEENS, 40.5860, -73.8150, 3000, "Rockaway Beach", "The Rockaways"),
    # Bronx
    _n("Mott Haven", BRONX, 40.8091, -73.9229, 1000, "South Bronx"),
    _n("Port Morris", BRONX, 40.8010, -73.9100, 600),
    _n("Grand Concourse", BRONX, 40.8300, -73.9220, 1000),
    _n("Fordham", BRONX, 40.8615, -73.8904, 1000),
    _n("Belmont", BRONX, 40.8550, -73.8880, 600, "Arthur Avenue", "Arthur Ave"),
    _n("Kingsbridge", BRONX, 40.8780, -73.9050, 900),
    _n("Riverdale", BRONX, 40.8900, -73.9120, 1500),
    _n("City Island", BRONX, 40.8468, -73.7867, 900),
    _n("Morris Park", BRONX, 40.8525, -73.8500, 900),
    _n("Hunts Point", BRONX, 40.8120, -73.8835, 1000),
    _n("Throggs Neck", BRONX, 40.8218, -73.8205, 1500, "Throgs Neck"),
    # Staten Island
    _n("St. George", STATEN_ISLAND, 40.6437, -74.0773, 700, "Saint George"),
    _n("Stapleton", STATEN_ISLAND, 40.6270, -74.0770, 700),
    _n("West Brighton", STATEN_ISLAND, 40.6310, -74.1100, 900),
    _n("New Dorp", STATEN_ISLAND, 40.5730, -74.1170, 1000),
    _n("Eltingville", STATEN_ISLAND, 40.5448, -74.1645, 1000),  # overlaps Great Kills
    _n("Great Kills", STATEN_ISLAND, 40.5535, -74.1515, 1000),  # overlaps Eltingville
    _n("Tottenville", STATEN_ISLAND, 40.5083, -74.2357, 1500),
)
# fmt: on

# Neighbourhood names that also exist in other boroughs (Flushing and Sunset Park have
# a Chinatown, Arthur Avenue is the Bronx Little Italy, Flushing has a Koreatown).
MULTI_BOROUGH_NAMES: frozenset[str] = frozenset({"Chinatown", "Little Italy", "Koreatown"})

BOROUGHS: tuple[Borough, ...] = tuple(
    Borough(name) for name in (MANHATTAN, BROOKLYN, QUEENS, BRONX, STATEN_ISLAND)
)
BOROUGH_ALIASES: dict[str, tuple[str, ...]] = {
    MANHATTAN: ("Manhattan",),
    BROOKLYN: ("Brooklyn", "Bklyn", "BK"),
    QUEENS: ("Queens",),
    BRONX: ("Bronx", "The Bronx"),
    STATEN_ISLAND: ("Staten Island",),
}

# Streets that place a hint in one borough although an alias inside them names a
# neighbourhood far away: Coney Island Avenue runs through Flatbush, Midwood and
# Kensington, not Coney Island.
STREET_BOROUGHS: dict[str, str] = {
    "Coney Island Ave": BROOKLYN,
    "Coney Island Avenue": BROOKLYN,
}

_APOSTROPHES = re.compile(r"['’`]")
_NON_ALNUM = re.compile(r"[^0-9a-z]+")
_ZIP = re.compile(r"(?<!\d)(\d{5})(?!\d)")
# A neighbourhood or borough name followed by one of these is a street: Flatbush Ave,
# Bedford Ave, Queens Blvd, Rockaway Beach Blvd.
STREET_TYPES: frozenset[str] = frozenset(
    {
        "ave",
        "avenue",
        "av",
        "st",
        "street",
        "blvd",
        "boulevard",
        "rd",
        "road",
        "pkwy",
        "parkway",
        "pl",
        "place",
        "ext",
        "extension",
        "ter",
        "terrace",
        "dr",
        "drive",
        "tpke",
        "turnpike",
        "ln",
        "lane",
        # Landmarks named after an area: Williamsburg Bridge, Harlem River, Jamaica Bay,
        # Fordham Lincoln Center (a Manhattan campus), St. George Ferry Terminal.
        "bridge",
        "river",
        "bay",
        "terminal",
        "ferry",
        "lincoln",
        "university",
    }
)


def normalize_hint(text: str) -> str:
    """Casefold, fold accents, drop apostrophes, turn other punctuation into spaces."""
    decomposed = unicodedata.normalize("NFKD", text.casefold())
    folded = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return " ".join(_NON_ALNUM.sub(" ", _APOSTROPHES.sub("", folded)).split())


def _alias_table[T](entries: list[tuple[str, T]]) -> list[tuple[str, T]]:
    """``(normalised alias, area)`` pairs, longest alias first (ties keep table order)."""
    seen: set[str] = set()
    out: list[tuple[str, T]] = []
    for alias, area in entries:
        key = normalize_hint(alias)
        if key and key not in seen:
            seen.add(key)
            out.append((key, area))
    return sorted(out, key=lambda pair: -len(pair[0]))


_HOOD_ALIASES = _alias_table([(alias, n) for n in NEIGHBORHOODS for alias in (n.name, *n.aliases)])
_BOROUGH_ALIASES = _alias_table(
    [(alias, Borough(b)) for b, aliases in BOROUGH_ALIASES.items() for alias in aliases]
)


def _exact[T](text: str, table: list[tuple[str, T]]) -> T | None:
    compact = text.replace(" ", "")
    for alias, area in table:
        if alias == text or alias.replace(" ", "") == compact:
            return area
    return None


def _scan[T](tokens: list[str], table: list[tuple[tuple[str, ...], T]]) -> list[tuple[int, T]]:
    """``(position, area)`` for every alias in ``tokens``, in table (priority) order.

    Matches never overlap: an earlier (longer) alias claims its words first. An alias
    followed by a street type is a street name ("Flatbush Ave"), not an area: it
    claims its words but yields nothing, so a shorter alias inside it cannot match.
    """
    used = [False] * len(tokens)
    found: list[tuple[int, T]] = []
    for alias, area in table:
        k = len(alias)
        for i in range(len(tokens) - k + 1):
            if tuple(tokens[i : i + k]) == alias and not any(used[i : i + k]):
                used[i : i + k] = [True] * k
                if i + k < len(tokens) and tokens[i + k] in STREET_TYPES:
                    continue
                found.append((i, area))
    return found


def _by_tokens[T](table: list[tuple[str, T]]) -> list[tuple[tuple[str, ...], T]]:
    pairs = [(tuple(alias.split()), area) for alias, area in table]
    return sorted(pairs, key=lambda pair: (-len(pair[0]), -len(" ".join(pair[0]))))


def _contained[T](text: str, table: list[tuple[tuple[str, ...], T]]) -> T | None:
    found = _scan(text.split(), table)
    return found[0][1] if found else None


_HOOD_TOKENS = _by_tokens(_HOOD_ALIASES)
_STREET_TOKENS = _by_tokens(
    _alias_table([(street, Borough(b)) for street, b in STREET_BOROUGHS.items()])
)
_BOROUGH_TOKENS = _by_tokens(_BOROUGH_ALIASES)


def _street_borough(norm: str) -> Borough | None:
    """The borough of a ``STREET_BOROUGHS`` street named in the normalised hint."""
    tokens = norm.split()
    for alias, area in _STREET_TOKENS:
        k = len(alias)
        if any(tuple(tokens[i : i + k]) == alias for i in range(len(tokens) - k + 1)):
            return area
    return None


def resolve_hint(text: str | None) -> Neighborhood | Borough | None:
    """The neighbourhood or borough a free-text hint names, or None."""
    if text is None:
        return None
    norm = normalize_hint(text)
    if not norm:
        return None
    found = (
        _exact(norm, _HOOD_ALIASES)
        or _exact(norm, _BOROUGH_ALIASES)
        or _contained(norm, _HOOD_TOKENS)
        or _contained(norm, _BOROUGH_TOKENS)
        or _street_borough(norm)
    )
    if found is not None:
        return found
    for zipcode in _ZIP.findall(text):
        name = borough_for_zip(zipcode)
        if name is not None:
            return Borough(name)
    return None


def _token_aliases() -> list[tuple[tuple[str, ...], Neighborhood | Borough]]:
    """Every alias as tokens, most tokens first, neighbourhoods before boroughs on ties."""
    table: list[tuple[str, Neighborhood | Borough]] = [*_HOOD_ALIASES, *_BOROUGH_ALIASES]
    return _by_tokens(table)


_TOKEN_ALIASES = _token_aliases()


def without_area_names(text: str) -> list[str]:
    """The tokens of ``text`` that are not part of a neighbourhood or borough alias."""
    tokens = normalize_hint(text).split()
    for alias, _area in _TOKEN_ALIASES:
        k = len(alias)
        i = 0
        while i + k <= len(tokens):
            if tuple(tokens[i : i + k]) == alias:
                del tokens[i : i + k]
            else:
                i += 1
    return tokens


def area_borough(area: Neighborhood | Borough) -> str:
    """The borough name of a neighbourhood or borough."""
    return area.borough if isinstance(area, Neighborhood) else area.name


def resolve_all(text: str | None) -> list[Neighborhood | Borough]:
    """Every distinct area the hint names, in text order, then NYC ZIP boroughs.

    The area ``resolve_hint`` returns is always included (first when the text has no
    other order to give it).
    """
    if text is None:
        return []
    found = _scan(normalize_hint(text).split(), _TOKEN_ALIASES)
    areas: list[Neighborhood | Borough] = []
    for _pos, area in sorted(found, key=lambda pair: pair[0]):
        if area not in areas:
            areas.append(area)
    for zipcode in _ZIP.findall(text):
        name = borough_for_zip(zipcode)
        if name is not None and Borough(name) not in areas:
            areas.append(Borough(name))
    primary = resolve_hint(text)
    if primary is not None and primary not in areas:
        areas.insert(0, primary)
    return areas


def nearest_borough(lat: float, lon: float) -> str:
    """Borough of the neighbourhood whose centroid is nearest (approximate)."""
    best = min(NEIGHBORHOODS, key=lambda n: haversine_m(lat, lon, n.lat, n.lon))
    return best.borough
