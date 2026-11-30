"""Refresh the static data for the daily geography challenge."""

import json
import random
from pathlib import Path
from urllib.request import Request, urlopen


YEAR = 2025
NATURAL_EARTH = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson"
WORLD_BANK = "https://api.worldbank.org/v2"
# UN members, the two observer states, Kosovo, Taiwan, and the Gaza Strip.
COUNTRIES = """
AFG ALB DZA AND AGO ATG ARG ARM AUS AUT AZE BHS BHR BGD BRB BLR BEL BLZ BEN BTN
BOL BIH BWA BRA BRN BGR BFA BDI CPV KHM CMR CAN CAF TCD CHL CHN COL COM COG CRI
CIV HRV CUB CYP CZE PRK COD DNK DJI DMA DOM ECU EGY SLV GNQ ERI EST SWZ ETH FJI
FIN FRA GAB GMB GEO DEU GHA GRC GRD GTM GIN GNB GUY HTI HND HUN ISL IND IDN IRN
IRQ IRL ISR ITA JAM JPN JOR KAZ KEN KIR KWT KGZ LAO LVA LBN LSO LBR LBY LIE LTU
LUX MDG MWI MYS MDV MLI MLT MHL MRT MUS MEX FSM MCO MNG MNE MAR MOZ MMR NAM NRU
NPL NLD NZL NIC NER NGA MKD NOR OMN PAK PLW PAN PNG PRY PER PHL POL PRT QAT KOR
MDA ROU RUS RWA KNA LCA VCT WSM SMR STP SAU SEN SRB SYC SLE SGP SVK SVN SLB SOM
ZAF SSD ESP LKA SDN SUR SWE CHE SYR TJK THA TLS TGO TON TTO TUN TUR TKM TUV UGA
UKR ARE GBR TZA USA URY UZB VUT VEN VNM YEM ZMB ZWE
VAT PSE XKX TWN GAZ
""".split()
MAP_CODES = {"KOS": "XKX", "PSX": "PSE", "SAH": "ESH", "SDS": "SSD"}
NAMES = {
    "BHS": "The Bahamas", "BRN": "Brunei", "CIV": "Côte d’Ivoire", "COD": "Democratic Republic of the Congo",
    "COG": "Republic of the Congo", "CZE": "Czechia", "EGY": "Egypt", "FSM": "Micronesia", "GAZ": "Gaza Strip",
    "GMB": "The Gambia", "IRN": "Iran", "KGZ": "Kyrgyzstan", "KOR": "South Korea", "LAO": "Laos",
    "NRU": "Nauru", "PRK": "North Korea", "PSE": "State of Palestine", "RUS": "Russia", "SOM": "Somalia", "SVK": "Slovakia",
    "SYR": "Syria", "TUR": "Türkiye", "TWN": "Taiwan", "VAT": "Vatican City",
    "VEN": "Venezuela", "VNM": "Vietnam", "XKX": "Kosovo", "YEM": "Yemen",
}
CAPITALS = {
    "BDI": "Gitega", "BEN": "Porto-Novo", "BOL": "Sucre", "CHE": "Bern", "CIV": "Yamoussoukro",
    "GAZ": "Gaza City", "GNQ": "Ciudad de la Paz", "IDN": "Jakarta", "ISR": "Jerusalem",
    "LKA": "Sri Jayawardenepura Kotte", "MYS": "Kuala Lumpur", "NLD": "Amsterdam", "NRU": "Yaren",
    "PLW": "Ngerulmud", "PRK": "Pyongyang", "PSE": "East Jerusalem", "SDN": "Khartoum",
    "TWN": "Taipei", "TZA": "Dodoma", "UKR": "Kyiv", "VAT": "Vatican City",
    "XKX": "Pristina", "YEM": "Sana’a", "ZAF": "Pretoria",
}
ALIASES = {
    "CHE": ["Berne"], "UKR": ["Kiev"], "MNG": ["Ulan Bator"],
    "USA": ["Washington", "Washington DC"], "KOR": ["Seoul Special City"],
    "VAT": ["Vatican"], "XKX": ["Prishtina", "Prishtinë"], "LKA": ["Kotte", "Sri Jayewardenepura Kotte"],
    "GAZ": ["Gaza"], "NRU": ["Yaren District"], "PSE": ["Al-Quds", "Al-Quds al-Sharqiya", "Jerusalem"],
    "SWZ": ["Lobamba"], "ZAF": ["Cape Town", "Bloemfontein"],
}
CITY_LABELS = {
    "CHE": "Federal city", "GAZ": "City the Gaza Strip is named after",
    "NRU": "Seat of government", "PSE": "Claimed capital",
    "SWZ": "Name one of its capitals", "ZAF": "Name one of its capitals",
}
CITY_NOTES = {
    "BOL": "Sucre is the constitutional capital. La Paz is the seat of government.",
    "CHE": "Bern is Switzerland’s federal city.",
    "GAZ": "The Gaza Strip is part of the State of Palestine. Gaza City is its namesake.",
    "ISR": "Israel designates Jerusalem as its capital. The city's status is disputed.",
    "NRU": "Nauru has no official capital. Its government offices are in Yaren District.",
    "PSE": "Palestine claims East Jerusalem as its capital. Ramallah is the Palestinian Authority’s administrative seat.",
    "SWZ": "Mbabane is the administrative capital. Lobamba is the royal and legislative capital.",
    "ZAF": "Pretoria is the administrative capital, Cape Town the legislative capital, and Bloemfontein the judicial capital.",
}
POPULATION = {
    "GAZ": (2_127_034, 2025, "Palestinian Central Bureau of Statistics", "https://www.pcbs.gov.ps/Downloads/book2736.pdf"),
    "PSE": (5_557_096, 2025, "Palestinian Central Bureau of Statistics", "https://www.pcbs.gov.ps/Downloads/book2736.pdf"),
    "TWN": (23_299_132, 2025, "Taiwan Department of Household Registration", "https://www.ris.gov.tw/info-liferay/app/channel/newsEnglishDetail/26245250"),
    "VAT": (882, 2024, "Vatican City State", "https://www.vaticanstate.va/en/state-and-government/general-informations/population.html"),
    "XKX": (1_582_322, 2025, "Kosovo Agency of Statistics", "https://ask.rks-gov.net/?lang=en"),
}


def fetch(url):
    request = Request(url, headers={"User-Agent": "SevenNews (https://github.com/Svenson-Maximus/SevenNews)"})
    with urlopen(request, timeout=30) as response:
        return json.load(response)


def map_features():
    result = []
    regions = {}
    countries = fetch(f"{NATURAL_EARTH}/ne_50m_admin_0_countries.geojson")["features"]
    units = fetch(f"{NATURAL_EARTH}/ne_50m_admin_0_map_units.geojson")["features"]
    gaza = next(feature for feature in units if feature["properties"]["GU_A3"] == "GAZ")
    for feature in [*countries, gaza]:
        properties = feature["properties"]
        adm_code = properties["ADM0_A3"]
        code = "GAZ" if feature is gaza else MAP_CODES.get(adm_code, adm_code)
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
    if len(COUNTRIES) != 198 or len(set(COUNTRIES)) != len(COUNTRIES):
        raise ValueError("Expected 198 distinct geography entries")
    order = sorted(COUNTRIES)
    random.Random(195).shuffle(order)
    challenges = []
    for code in order:
        country = metadata.get(code, {})
        capital = CAPITALS.get(code, country.get("capitalCity"))
        estimate, year, source, source_url = POPULATION.get(
            code, (population.get(code), YEAR, "World Bank", "https://data.worldbank.org/indicator/SP.POP.TOTL")
        )
        if code not in regions or not capital or not estimate:
            raise ValueError(f"Missing geography data for {code}")
        challenges.append({
            "code": code,
            "name": NAMES.get(code, country.get("name")),
            "capital": capital,
            "aliases": ALIASES.get(code, []),
            "cityLabel": CITY_LABELS.get(code, "Capital"),
            "cityNote": CITY_NOTES.get(code, ""),
            "population": estimate,
            "year": year,
            "source": source,
            "sourceUrl": source_url,
            "region": regions[code],
        })
    output = Path(__file__).resolve().parent / "web" / "geography-data.json"
    output.write_text(
        json.dumps({"countries": challenges, "map": features}, ensure_ascii=False, separators=(",", ":"))
        + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(challenges)} countries and {len(features)} map shapes.")


if __name__ == "__main__":
    main()
