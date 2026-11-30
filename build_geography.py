"""Refresh the static data for the daily geography challenge."""

import json
from pathlib import Path
from urllib.request import Request, urlopen


YEAR = 2025
NATURAL_EARTH = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson"
WORLD_BANK = "https://api.worldbank.org/v2"
COUNTRIES = """
CHE GHA JPN CAN PER SWE MAR NZL KAZ DEU KEN MEX ESP VNM ARG EGY
NOR COL AUS PHL FRA UGA THA URY POL SEN KOR BRA FIN NAM NPL CUB
ITA MOZ MNG CHL PRT ETH IND ECU ISL BWA UZB GTM GRC ZMB BGD PAN
IRL MDG OMN CRI AUT TUN PNG PRY GBR TZA JOR USA UKR TUR
""".split()
CAPITALS = {"CHE": "Bern", "UKR": "Kyiv", "TZA": "Dodoma"}
ALIASES = {
    "CHE": ["Berne"], "UKR": ["Kiev"], "MNG": ["Ulan Bator"],
    "USA": ["Washington", "Washington DC"], "KOR": ["Seoul Special City"],
}
NAMES = {"KOR": "South Korea", "EGY": "Egypt", "TUR": "Türkiye", "VNM": "Vietnam"}


def fetch(url):
    request = Request(url, headers={"User-Agent": "SevenNews (https://github.com/Svenson-Maximus/SevenNews)"})
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def map_features():
    result = []
    regions = {}
    for feature in fetch(NATURAL_EARTH)["features"]:
        properties = feature["properties"]
        code = properties["ADM0_A3"]
        if code == "ATA":
            continue
        regions[code] = properties["CONTINENT"]
        geometry = feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        coordinates = [
            [[[round(lon, 3), round(lat, 3)] for lon, lat in ring] for ring in polygon]
            for polygon in polygons
        ]
        result.append([code, NAMES.get(code, properties["ADMIN"]), coordinates])
    return result, regions


def main():
    features, regions = map_features()
    _, countries = fetch(f"{WORLD_BANK}/country?format=json&per_page=400")
    _, populations = fetch(
        f"{WORLD_BANK}/country/all/indicator/SP.POP.TOTL?format=json&date={YEAR}&per_page=400"
    )
    metadata = {country["id"]: country for country in countries}
    population = {row["countryiso3code"]: row["value"] for row in populations}
    challenges = []
    for code in COUNTRIES:
        country = metadata[code]
        capital = CAPITALS.get(code, country["capitalCity"])
        if code not in regions or not capital or not population[code]:
            raise ValueError(f"Missing geography data for {code}")
        challenges.append({
            "code": code,
            "name": NAMES.get(code, country["name"]),
            "capital": capital,
            "aliases": ALIASES.get(code, []),
            "population": population[code],
            "region": regions[code],
        })
    output = Path(__file__).resolve().parent / "web" / "geography-data.json"
    output.write_text(
        json.dumps({"year": YEAR, "countries": challenges, "map": features}, ensure_ascii=False, separators=(",", ":"))
        + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(challenges)} countries and {len(features)} map shapes.")


if __name__ == "__main__":
    main()
