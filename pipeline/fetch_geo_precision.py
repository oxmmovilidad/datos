#!/usr/bin/env python3
"""
Pipeline GIS de Precisión Cartográfica — Dashboard OXM Gijón / Xixón
====================================================================

Reconstruye calle a calle TODAS las capas lineales, poligonales y puntuales
del dashboard usando geometrías reales de OpenStreetMap (Overpass API)
y referencias verificadas de OXM (`oxm.es`), Mapa del Ruido 2022 (`gijon.es`)
y Renfe Cercanías Asturias.

Cero líneas rectas sintéticas: cada corredor viario, petición ciclista,
carril bus, línea ferroviaria, túnel del Metrotrén y perímetro ZBE sigue
exactamente los vértices reales de OpenStreetMap.

Uso:
  python3 pipeline/fetch_geo_precision.py --fetch --build   # Descarga Overpass + genera GeoJSON + QA
  python3 pipeline/fetch_geo_precision.py --build           # Reconstruye desde snapshots en overpass_raw/
"""

import argparse
from collections import Counter, defaultdict
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import sys
import time
import urllib.parse
import urllib.request

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "data" / "raw" / "geo_precision"
RAW_DIR = OUT_DIR / "overpass_raw"
PT_DIR = ROOT_DIR / "data" / "raw" / "pt_research"
OLD_OSM_LAYERS = ROOT_DIR / "web" / "data" / "osm_layers.geojson"

UA = "OXM-Dashboard-GeoPrecision/1.0 (+https://oxm.es/)"
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]

# BBOX estricto Gijón urbano y concejo completo
BBOX_URBAN_QA = (43.47, -5.75, 43.57, -5.58)        # (min_lat, min_lng, max_lat, max_lng)
BBOX_CONCEJO_QA = (43.455, -5.795, 43.575, -5.565)  # incluye Serín, Aguda, Pinzales, Cabueñes

# ==============================================================================
# 1. CONSULTAS OVERPASS REPRODUCIBLES
# ==============================================================================

BBOX_URBAN_Q = "43.490,-5.735,43.565,-5.590"
BBOX_CONCEJO_Q = "43.450,-5.805,43.575,-5.555"

STREET_REGEX = (
    "Príncipe de Asturias|Principe de Asturias|"
    "Juan Alvargonzález|Juan Alvargonzalez|"
    "Constitución|Constitucion|"
    "Avenida del Llano|Av.*Llano|"
    "Avenida de la Costa|"
    "Manuel Llaneza|"
    "Severo Ochoa|"
    "Avenida de Argentina|Avenida Argentina|República Argentina|"
    "Pablo Iglesias|"
    "Avenida de Portugal|"
    "Avenida de Schulz|Schulz|"
    "Avenida de Galicia|"
    "Avenida de Castilla|"
    "Avenida de Oviedo|Carretera Carbonera|Carbonera|"
    "Juan Carlos I|Sanz Crespo|Marqués de San Esteban|Mariano Pola|"
    "Gaspar García Laviana|Gaspar Garcia Laviana|"
    "Albert Einstein|Poeta Ángel González|Poeta Angel Gonzalez|Pecuaria|"
    "Pintor Carreño Miranda|Carreño Miranda|Carretera de Villaviciosa|Avenida de Villaviciosa|"
    "José Manuel Palacio|Jose Manuel Palacio|Esclavistas|"
    "Agustín Argüelles|Agustin Arguelles|"
    "Orestes Menéndez|Orestes Menendez|"
    "Cerillero|Lauredal|Campón|Campon|Carretera de Avilés|Carretera de Aviles|Calle de Ruiz|Calle Ruiz|"
    "Torcuato Fernández|Molinón|Ezcurdia|Óscar Muñiz|Oscar Muniz|"
    "Calle de Munuza|Calle Munuza"
)

OVERPASS_QUERIES = {
    "streets_corridors": f"""
[out:json][timeout:60];
(
  way["highway"]["name"~"{STREET_REGEX}",i]({BBOX_URBAN_Q});
  way["highway"]["ref"~"^(GJ-81|AS-377|AS-II|AS-I|GJ-10)$",i]({BBOX_URBAN_Q});
  way["highway"="cycleway"](43.505,-5.715,43.550,-5.605);
);
out body geom;
""",
    "rail_and_metrotren": f"""
[out:json][timeout:60];
(
  way["railway"~"^(rail|narrow_gauge|light_rail|subway|construction|disused|abandoned|platform)$"]({BBOX_CONCEJO_Q});
  node["railway"~"^(station|halt|tram_stop|subway_entrance|level_crossing)$"]({BBOX_CONCEJO_Q});
  way["railway"~"^(station|halt)$"]({BBOX_CONCEJO_Q});
  node["public_transport"~"^(station|stop_position)$"]["train"="yes"]({BBOX_CONCEJO_Q});
  node["name"~"Metrotrén|Metrotren|Sanz Crespo|Calzada de Asturias|Veriña|Tremañes|Monteana|Pinzales|Sotiello|Aguda|Serín|Centro de Transportes",i]({BBOX_CONCEJO_Q});
  way["name"~"Metrotrén|Metrotren|Plaza de Europa|Plaza de Toros|Hospital.*Cabueñes|Universidad Laboral|Museo del Ferrocarril|Estación Intermodal",i]({BBOX_URBAN_Q});
  node["name"~"Plaza de Europa|Hospital.*Cabueñes|Universidad Laboral|Campus de Gijón|El Bibio|Viesques",i]({BBOX_URBAN_Q});
  relation["name"~"Metrotrén|Metrotren",i]({BBOX_CONCEJO_Q});
);
out body geom;
""",
    "bus_lanes_and_stops": f"""
[out:json][timeout:60];
(
  way["lanes:bus"]({BBOX_CONCEJO_Q});
  way["bus:lanes"]({BBOX_CONCEJO_Q});
  way["bus:lanes:forward"]({BBOX_CONCEJO_Q});
  way["bus:lanes:backward"]({BBOX_CONCEJO_Q});
  way["psv:lanes"]({BBOX_CONCEJO_Q});
  way["psv:lanes:forward"]({BBOX_CONCEJO_Q});
  way["psv:lanes:backward"]({BBOX_CONCEJO_Q});
  way["lanes:psv"]({BBOX_CONCEJO_Q});
  way["busway"]({BBOX_CONCEJO_Q});
  way["busway:left"]({BBOX_CONCEJO_Q});
  way["busway:right"]({BBOX_CONCEJO_Q});
  way["highway"="busway"]({BBOX_CONCEJO_Q});
  node["highway"="bus_stop"]({BBOX_CONCEJO_Q});
  node["public_transport"="platform"]["bus"="yes"]({BBOX_CONCEJO_Q});
);
out body geom;
""",
    "bicycle_parking_and_rental": f"""
[out:json][timeout:60];
(
  node["amenity"="bicycle_parking"]({BBOX_CONCEJO_Q});
  way["amenity"="bicycle_parking"]({BBOX_CONCEJO_Q});
  node["amenity"="bicycle_rental"]({BBOX_CONCEJO_Q});
  way["amenity"="bicycle_rental"]({BBOX_CONCEJO_Q});
);
out body center;
""",
    "supplement": """
[out:json][timeout:60];
(
  way["highway"]["name"~"Argentina|Cerillero|Calle.*Ruiz|Poeta.*Gonz|Justo del Castillo|Palacio Vald|Prendes Pando|Muro de San Lorenzo|Rufo|Carlos Marx",i](43.505,-5.725,43.558,-5.605);
  node["railway"~"^(stop|proposed|construction|station|halt)$"](43.505,-5.735,43.560,-5.590);
  way(1058836032);
  way(1058836035);
  >;
);
out body geom;
""",
    "zbe_calzada_streets": """
[out:json][timeout:60];
(
  way["highway"~"^(trunk|primary|secondary|tertiary|residential)$"]["name"~"Juan Carlos|Eduardo Castro|Cerillero|Campón|Campon|Lauredal|Ruiz|Ateneo|Arbeyal|Cuatro Caminos|Camilo|Simón Bolívar|Simon Bolivar|Gran Capitán|Gran Capitan|Brasil|Méjico|Mexico",i](43.533,-5.714,43.548,-5.670);
  way["highway"~"^(primary|secondary|tertiary|trunk)$"](43.534,-5.712,43.546,-5.688);
);
out body geom;
""",
}


def fetch_all_overpass():
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    for idx, (name, query) in enumerate(OVERPASS_QUERIES.items()):
        if idx > 0:
            time.sleep(3)
        data = urllib.parse.urlencode({"data": query}).encode("utf-8")
        ok = False
        for ep in OVERPASS_ENDPOINTS:
            try:
                req = urllib.request.Request(
                    ep,
                    data=data,
                    headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded"},
                )
                with urllib.request.urlopen(req, timeout=75) as resp:
                    raw = resp.read()
                    parsed = json.loads(raw.decode("utf-8"))
                    (RAW_DIR / f"{name}.json").write_bytes(raw)
                    print(f"[FETCH OK] {name}: {len(parsed.get('elements', []))} elements via {ep}")
                    ok = True
                    break
            except Exception as exc:
                print(f"[WARN] {name} on {ep}: {exc}", file=sys.stderr)
                time.sleep(2)
        if not ok:
            raise RuntimeError(f"Overpass fetch failed for {name}")


# ==============================================================================
# 2. UTILIDADES GEOMÉTRICAS
# ==============================================================================

ROAD_HIGHWAYS = {
    "motorway", "motorway_link", "trunk", "trunk_link",
    "primary", "primary_link", "secondary", "secondary_link",
    "tertiary", "tertiary_link", "residential", "unclassified", "living_street",
}


def haversine_m(lat1, lng1, lat2, lng2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def polyline_length_m(coords):
    """coords: list of [lng, lat]."""
    return sum(haversine_m(a[1], a[0], b[1], b[0]) for a, b in zip(coords, coords[1:]))


def point_to_seg_m(lat, lng, lat1, lng1, lat2, lng2):
    mlat = 111320.0
    mlng = 111320.0 * math.cos(math.radians(lat))
    px, py = (lng - lng1) * mlng, (lat - lat1) * mlat
    dx, dy = (lng2 - lng1) * mlng, (lat2 - lat1) * mlat
    l2 = dx * dx + dy * dy
    if l2 < 1e-9:
        return math.hypot(px, py)
    t = max(0.0, min(1.0, (px * dx + py * dy) / l2))
    return math.hypot(px - t * dx, py - t * dy)


def min_dist_point_to_lines_m(lat, lng, lines):
    best = 1e9
    for line in lines:
        for a, b in zip(line, line[1:]):
            d = point_to_seg_m(lat, lng, a[1], a[0], b[1], b[0])
            if d < best:
                best = d
    return best


def way_to_coords(way):
    return [[round(p["lon"], 6), round(p["lat"], 6)] for p in way.get("geometry", [])]


def stitch_ways_to_lines(ways):
    """
    Une ways OSM conectados extremo-a-extremo en cadenas LineString contiguas
    sin simplificar ni interpolar vértices reales de OpenStreetMap.
    """
    segments = []
    seen_ids = set()
    for w in ways:
        wid = w["id"]
        if wid in seen_ids:
            continue
        seen_ids.add(wid)
        pts = way_to_coords(w)
        if len(pts) >= 2:
            segments.append(pts)

    if not segments:
        return []

    def pt_key(p):
        return (round(p[0], 6), round(p[1], 6))

    # Construir adyacencia por nodos extremos; unir cadenas con grado 2 o greedy en extremos libres
    unused = list(range(len(segments)))
    chains = []

    while unused:
        # Elegir segmento inicial con grado 1 si existe para arrancar desde un extremo
        ep_counts = Counter()
        for idx in unused:
            ep_counts[pt_key(segments[idx][0])] += 1
            ep_counts[pt_key(segments[idx][-1])] += 1

        start_idx = unused[0]
        for idx in unused:
            if ep_counts[pt_key(segments[idx][0])] == 1 or ep_counts[pt_key(segments[idx][-1])] == 1:
                start_idx = idx
                break

        unused.remove(start_idx)
        chain = list(segments[start_idx])

        # Extender hacia adelante y hacia atrás
        changed = True
        while changed:
            changed = False
            tail_k = pt_key(chain[-1])
            head_k = pt_key(chain[0])
            for idx in list(unused):
                seg = segments[idx]
                s0, s1 = pt_key(seg[0]), pt_key(seg[-1])
                if s0 == tail_k:
                    chain.extend(seg[1:])
                    unused.remove(idx)
                    changed = True
                    break
                if s1 == tail_k:
                    chain.extend(list(reversed(seg))[1:])
                    unused.remove(idx)
                    changed = True
                    break
                if s1 == head_k:
                    chain = seg[:-1] + chain
                    unused.remove(idx)
                    changed = True
                    break
                if s0 == head_k:
                    chain = list(reversed(seg))[:-1] + chain
                    unused.remove(idx)
                    changed = True
                    break

        chains.append(chain)

    # Ordenar cadenas de mayor a menor longitud para estabilidad determinista
    chains.sort(key=lambda c: (-polyline_length_m(c), c[0][0], c[0][1]))
    return chains


def lines_to_geometry(lines):
    if len(lines) == 1:
        return {"type": "LineString", "coordinates": lines[0]}
    return {"type": "MultiLineString", "coordinates": lines}


def count_vertices(geom):
    gt = geom["type"]
    c = geom["coordinates"]
    if gt == "Point":
        return 1
    if gt == "LineString":
        return len(c)
    if gt == "MultiLineString":
        return sum(len(l) for l in c)
    if gt == "Polygon":
        return sum(len(r) for r in c)
    if gt == "MultiPolygon":
        return sum(len(r) for poly in c for r in poly)
    return 0


def iter_all_coords(geom):
    gt = geom["type"]
    c = geom["coordinates"]
    if gt == "Point":
        yield c
    elif gt == "LineString":
        yield from c
    elif gt == "MultiLineString":
        for l in c:
            yield from l
    elif gt == "Polygon":
        for r in c:
            yield from r
    elif gt == "MultiPolygon":
        for p in c:
            for r in p:
                yield from r


def polygon_area_m2(ring_lnglat):
    """Área aproximada en m² mediante proyección plana local (Shoelace)."""
    if len(ring_lnglat) < 4:
        return 0.0
    lat0 = sum(p[1] for p in ring_lnglat[:-1]) / (len(ring_lnglat) - 1)
    mlat = 111320.0
    mlng = 111320.0 * math.cos(math.radians(lat0))
    pts = [(p[0] * mlng, p[1] * mlat) for p in ring_lnglat]
    area = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def in_bbox(lat, lng, bbox):
    min_lat, min_lng, max_lat, max_lng = bbox
    return min_lat <= lat <= max_lat and min_lng <= lng <= max_lng


def way_in_bbox(way, bbox):
    return any(in_bbox(p["lat"], p["lon"], bbox) for p in way.get("geometry", []))


def clip_way_to_bbox(way, bbox):
    """Conserva sub-tramos de un way cuyos puntos caen dentro del bbox indicado."""
    pts = way_to_coords(way)
    subchains = []
    cur = []
    for p in pts:
        if in_bbox(p[1], p[0], bbox):
            cur.append(p)
        else:
            if len(cur) >= 2:
                subchains.append(cur)
            cur = []
    if len(cur) >= 2:
        subchains.append(cur)
    return subchains


def write_geojson(path: Path, features, meta=None):
    fc = {"type": "FeatureCollection", "features": features}
    if meta:
        fc["metadata"] = meta
    path.write_text(json.dumps(fc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


# ==============================================================================
# 3. CARGA DE SNAPSHOTS OVERPASS
# ==============================================================================

def load_raw_overpass():
    data = {}
    for key in OVERPASS_QUERIES:
        p = RAW_DIR / f"{key}.json"
        if not p.exists():
            raise FileNotFoundError(f"Falta snapshot Overpass {p}. Ejecuta con --fetch primero.")
        data[key] = json.loads(p.read_text(encoding="utf-8"))
    return data


def merge_ways(*datasets):
    ways = {}
    for ds in datasets:
        for el in ds.get("elements", []):
            if el.get("type") == "way" and el.get("geometry"):
                ways[el["id"]] = el
    return ways


# ==============================================================================
# 4. CAPA 1 — EJES CRÍTICOS DEL MAPA DEL RUIDO 2022 (`noise_corridors_osm.geojson`)
# ==============================================================================

def build_noise_corridors(street_ways):
    """
    Construye los 11 ejes oficiales del Mapa Estratégico del Ruido de Gijón 2022
    (orden oficial de emisión acústica en gijon.es/es/publicaciones/mapa-del-ruido-2022)
    + 7 ejes arteriales principales complementarios, 100 % sobre geometrías OSM reales.
    """
    def match_ways(pred, bbox=BBOX_URBAN_QA):
        out = []
        for w in street_ways.values():
            t = w.get("tags", {})
            hw = t.get("highway", "")
            if hw not in ROAD_HIGHWAYS:
                continue
            if not pred(t, w):
                continue
            # Verificar que TODOS los puntos del way caen en Gijón urbano
            pts = w.get("geometry", [])
            if all(in_bbox(p["lat"], p["lon"], bbox) for p in pts):
                out.append(w)
        return out

    specs = [
        # --- Los 9 originales de build_data.py + 2 restantes del Top-11 oficial Mapa del Ruido 2022 ---
        {
            "id": "noise-01",
            "name": "Av. Príncipe de Asturias",
            "official_noise_2022_rank": 1,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "La Calzada · El Natahoyo",
            "overlap_vision_cero": True,
            "notes": "1.er eje por emisión acústica (Mapa del Ruido 2022). Tráfico pesado portuario y punto negro en Cuatro Caminos.",
            "pred": lambda t, w: t.get("name") == "Avenida Príncipe de Asturias" and t.get("highway") in ("trunk", "primary", "secondary"),
        },
        {
            "id": "noise-02",
            "name": "Av. de la Constitución",
            "official_noise_2022_rank": 3,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "Centro · Laviada · El Polígono · Pumarín · Montevil",
            "overlap_vision_cero": True,
            "notes": "3.er eje acústico (2022) y principal acceso sur: pico de 110 km/h medido por OXM, 0/4 radares en verde y siniestro mortal con 2 peatones en feb 2026.",
            "pred": lambda t, w: t.get("name") == "Avenida de la Constitución" and t.get("highway") in ("primary", "primary_link", "secondary", "tertiary", "residential"),
        },
        {
            "id": "noise-03",
            "name": "C/ Juan Alvargonzález",
            "official_noise_2022_rank": 2,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "El Llano",
            "overlap_vision_cero": False,
            "notes": "2.º eje por potencia acústica emitida (2022). Vía interior densa de El Llano con tráfico continuo en fachada residencial.",
            "pred": lambda t, w: "alvargonz" in t.get("name", "").lower(),
        },
        {
            "id": "noise-04",
            "name": "Av. del Llano",
            "official_noise_2022_rank": 4,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "El Llano · Contrueces",
            "overlap_vision_cero": True,
            "notes": "4.º eje acústico (2022). Gran distribuidora sur con clúster recurrente de siniestralidad (atropello mortal ago 2024).",
            "pred": lambda t, w: t.get("name") == "Avenida de El Llano" and t.get("highway") in ("primary", "primary_link", "secondary", "motorway_link", "tertiary"),
        },
        {
            "id": "noise-05",
            "name": "Av. de la Costa",
            "official_noise_2022_rank": 5,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "Centro · L'Arena · El Bibio",
            "overlap_vision_cero": True,
            "notes": "5.º eje acústico (2022). Corredor central con mayor densidad de atropellos y colisiones en Begoña y Puerta de la Villa.",
            "pred": lambda t, w: t.get("name") == "Avenida de la Costa" and t.get("highway") in ("primary", "primary_link", "secondary"),
        },
        {
            "id": "noise-06",
            "name": "Av. de Manuel Llaneza",
            "official_noise_2022_rank": 6,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "Centro · El Llano",
            "overlap_vision_cero": False,
            "notes": "6.º eje acústico (2022). Eje transversal entre Puerta de la Villa y El Llano/El Coto con tráfico intenso de acceso al centro.",
            "pred": lambda t, w: t.get("name") == "Avenida de Manuel Llaneza" and t.get("highway") in ("primary", "secondary"),
        },
        {
            "id": "noise-07",
            "name": "Av. de la República Argentina",
            "official_noise_2022_rank": 10,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "La Calzada · Jove",
            "overlap_vision_cero": True,
            "notes": "10.º eje acústico (2022). Corredor viario e industrial junto a la ZBE inactiva de La Calzada y estación de aire con picos de PM10.",
            "pred": lambda t, w: t.get("name") == "Avenida de la República Argentina" and t.get("highway") in ("tertiary", "secondary", "primary"),
        },
        {
            "id": "noise-08",
            "name": "Av. de Pablo Iglesias",
            "official_noise_2022_rank": 11,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "El Coto · L'Arena · El Bibio",
            "overlap_vision_cero": True,
            "notes": "11.º eje acústico (2022). Avenida urbana de alto flujo en El Coto con siniestros frecuentes en cruces sin visibilidad despejada (daylighting).",
            "pred": lambda t, w: t.get("name") == "Avenida de Pablo Iglesias" and t.get("highway") in ("primary", "secondary"),
        },
        {
            "id": "noise-09",
            "name": "C/ Severo Ochoa",
            "official_noise_2022_rank": 9,
            "in_official_top11": True,
            "in_original_9": True,
            "barrios": "El Polígono · Pumarín",
            "overlap_vision_cero": False,
            "notes": "9.º eje acústico (2022). Vía residencial densa paralela a Av. Constitución con elevada exposición acústica en fachada.",
            "pred": lambda t, w: t.get("name") == "Calle Severo Ochoa" and t.get("highway") == "residential",
        },
        {
            "id": "noise-10",
            "name": "GJ-81 (Acceso Sur / Sanz Crespo)",
            "official_noise_2022_rank": 7,
            "in_official_top11": True,
            "in_original_9": False,
            "barrios": "Laviada · El Polígono · Tremañes · Moreda",
            "overlap_vision_cero": True,
            "notes": "7.º eje acústico (2022). Autovía urbana de penetración sur hasta Sanz Crespo con elevado tráfico de entrada/salida.",
            "pred": lambda t, w: t.get("ref") == "GJ-81" and t.get("highway") in ("motorway", "primary", "trunk"),
        },
        {
            "id": "noise-11",
            "name": "Ctra. AS-377 (Pola de Siero)",
            "official_noise_2022_rank": 8,
            "in_official_top11": True,
            "in_original_9": False,
            "barrios": "Contrueces · Granda · Ceares",
            "overlap_vision_cero": False,
            "notes": "8.º eje acústico (2022). Carretera autonómica de acceso sur-este desde Pola de Siero hacia el casco urbano.",
            "pred": lambda t, w: t.get("ref") == "AS-377",
        },
        # --- 7 ejes arteriales principales complementarios (Visión Cero / red arterial Gijón) ---
        {
            "id": "noise-12",
            "name": "Av. de Portugal",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "Laviada · El Polígono · Poniente",
            "overlap_vision_cero": True,
            "notes": "Eje arterial oeste-centro con siniestralidad VRU en cruces con Carlos Marx y desvío de la Línea 18 de EMTUSA.",
            "pred": lambda t, w: t.get("name") == "Avenida de Portugal" and t.get("highway") in ("primary", "secondary", "tertiary", "residential"),
        },
        {
            "id": "noise-13",
            "name": "Av. de Schulz",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "Centro · El Llano · Pumarín · Contrueces",
            "overlap_vision_cero": True,
            "notes": "Eje norte-sur estructurante de El Llano con carril bus-taxi en tramo central y alta intensidad de tráfico urbano.",
            "pred": lambda t, w: t.get("name") == "Avenida de Schulz" and t.get("highway") in ("tertiary", "tertiary_link", "secondary", "primary"),
        },
        {
            "id": "noise-14",
            "name": "Av. de Galicia",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "El Natahoyo · La Calzada",
            "overlap_vision_cero": False,
            "notes": "Arteria oeste que une Poniente/Natahoyo con Cuatro Caminos con tráfico pesado portuario y paso de EMTUSA.",
            "pred": lambda t, w: t.get("name") == "Avenida de Galicia",
        },
        {
            "id": "noise-15",
            "name": "Av. de Castilla",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "L'Arena · El Bibio · Les Mestes",
            "overlap_vision_cero": True,
            "notes": "Continuación este de Av. de la Costa hacia El Bibio, El Molinón y Somió; alta siniestralidad en cruces.",
            "pred": lambda t, w: t.get("name") == "Avenida de Castilla",
        },
        {
            "id": "noise-16",
            "name": "Av. de Oviedo y Ctra. Carbonera",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "Ceares · Contrueces · Montevil · Roces",
            "overlap_vision_cero": True,
            "notes": "Corredor de acceso sur-este y conexión AS-II/Roces con clúster recurrente de siniestralidad.",
            "pred": lambda t, w: t.get("name") in ("Avenida de Oviedo", "Carretera de la Carbonera", "Carretera Carbonera"),
        },
        {
            "id": "noise-17",
            "name": "Av. Gaspar García Laviana",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "El Llano · Pumarín · El Polígono · Ceares",
            "overlap_vision_cero": True,
            "notes": "Gran ronda interior este-oeste con múltiples carriles, velocidad elevada y siniestralidad recurrente.",
            "pred": lambda t, w: t.get("name") == "Avenida Gaspar García Laviana",
        },
        {
            "id": "noise-18",
            "name": "Av. José Manuel Palacio / C/ Sanz Crespo",
            "official_noise_2022_rank": None,
            "in_official_top11": False,
            "in_original_9": False,
            "barrios": "Laviada · Moreda · El Natahoyo · La Calzada",
            "overlap_vision_cero": True,
            "notes": "Eje de conexión oeste (antigua Av. Juan Carlos I / Esclavistas) y borde sur de la ZBE de La Calzada.",
            "pred": lambda t, w: t.get("name") in ("Avenida de José Manuel Palacio", "Avenida de Juan Carlos I", "Calle Sanz Crespo")
                                 and t.get("highway") in ("primary", "secondary", "tertiary"),
        },
    ]

    features = []
    for sp in specs:
        matched = match_ways(sp["pred"])
        assert matched, f"Sin ways OSM para corredor de ruido {sp['id']} ({sp['name']})"
        lines = stitch_ways_to_lines(matched)
        geom = lines_to_geometry(lines)
        total_vertices = count_vertices(geom)
        total_len_m = round(sum(polyline_length_m(l) for l in lines))
        # Detectar doble calzada comparando longitud total de calzadas frente a la envergadura real del eje
        all_pts = [p for l in lines for p in l]
        span_m = haversine_m(
            min(p[1] for p in all_pts), min(p[0] for p in all_pts),
            max(p[1] for p in all_pts), max(p[0] for p in all_pts),
        )
        oneway_cnt = sum(1 for w in matched if w.get("tags", {}).get("oneway") == "yes")
        is_dual = (oneway_cnt >= max(2, len(matched) // 2)) and (span_m > 50.0) and (total_len_m / span_m > 1.55)
        approx_axis_len_m = round(total_len_m / 2) if is_dual else total_len_m

        features.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "layer": "noise_corridor",
                "id": sp["id"],
                "name": sp["name"],
                "official_noise_2022_rank": sp["official_noise_2022_rank"],
                "in_official_top11": sp["in_official_top11"],
                "in_original_9": sp["in_original_9"],
                "barrios": sp["barrios"],
                "overlap_vision_cero": sp["overlap_vision_cero"],
                "notes": sp["notes"],
                "source": "Mapa Estratégico del Ruido de Gijón (2022) · Geometría OpenStreetMap",
                "who_day_db": 53,
                "who_night_db": 45,
                "url": "https://www.gijon.es/es/publicaciones/mapa-del-ruido-2022",
                "osm_ways_count": len(matched),
                "osm_way_ids": sorted(w["id"] for w in matched),
                "vertices": total_vertices,
                "carriageway_length_m": total_len_m,
                "axis_length_m": approx_axis_len_m,
                "dual_carriageway": is_dual,
            },
        })

    return features


# ==============================================================================
# 5. CAPA 2 — PETICIONES DE CARRILES BICI OXM (`bike_gaps_osm.geojson`)
# ==============================================================================

def build_bike_gaps(street_ways):
    """
    Construye estrictamente las conexiones ciclistas reclamadas por OXM en oxm.es,
    siguiendo los ejes reales de las calles en OpenStreetMap.
    """
    def filter_ways(pred):
        return [w for w in street_ways.values() if pred(w.get("tags", {}), w)]

    # 1) Av. de Albert Einstein (tramo urbano sin carril bici entre Rotonda del Rallador -5.635 y Poeta Ángel González -5.641)
    #    El tramo este (-5.635 a -5.628) ya tiene "Carril bici Avenida de Albert Einstein" (way 125111580).
    einstein_gap_ways = filter_ways(
        lambda t, w: t.get("name") == "Avenida de Albert Einstein"
        and t.get("highway") == "tertiary"
        and max(p["lon"] for p in w["geometry"]) <= -5.6340
    )
    # Incluir también el enlace corto a la rotonda del Rallador (way 4584570/4584572 que conectan con -5.63495)
    einstein_link = filter_ways(
        lambda t, w: w["id"] in (4584570, 4584572)
    )
    einstein_all = einstein_gap_ways + einstein_link

    # 2) Calle Pintor Carreño Miranda (exactamente los 3 ways que conectan Ctra. Villaviciosa con Av. Castilla, ~245 m)
    carreno_ways = filter_ways(
        lambda t, w: t.get("name") == "Calle Pintor Carreño Miranda"
    )

    # 3) Restitución del ciclocarril de la Av. de la Costa (petición OXM 2024-08-30 & 2023-12-10)
    #    Solo calzada principal (primary/secondary) entre Puerta de la Villa/Manuel Llaneza y Av. de Castilla
    costa_ways = filter_ways(
        lambda t, w: t.get("name") == "Avenida de la Costa"
        and t.get("highway") in ("primary", "secondary")
    )

    # 4) Conexión peatonal y ciclista Enlace de Roces (AS-II / A-8) — alegaciones OXM nov 2025
    #    Tramo de AS-II / Av. de Oviedo sobre el puente de la A-8 entre Nuevo Roces (43.508) y Roces (43.520)
    roces_ways = filter_ways(
        lambda t, w: t.get("ref") == "AS-II"
        and t.get("highway") in ("trunk", "primary")
        and min(p["lat"] for p in w["geometry"]) >= 43.5080
        and max(p["lat"] for p in w["geometry"]) <= 43.5200
    )

    gap_specs = [
        {
            "id": "bike-gap-01",
            "name": "Conexión Milla del Conocimiento (Av. de Albert Einstein)",
            "status": "comprometido",
            "firmas": 223,
            "barrios": "Viesques · Les Mestes · Cabueñes",
            "oxm_url": "https://oxm.es/2024/02/04/conexion-digna-a-la-milla-del-conocimiento-por-albert-einstein/",
            "summary": "Enlaza el carril bici existente de la Milla del Conocimiento (que acaba en la Rotonda del Rallador) con la Senda Este y C/ Poeta Ángel González suprimiendo una banda de aparcamiento en Av. Albert Einstein.",
            "ways": einstein_all,
            "dual_carriageway": False,
        },
        {
            "id": "bike-gap-02",
            "name": "Conexión Av. de Castilla – Ctra. de Villaviciosa (C/ Pintor Carreño Miranda)",
            "status": "comprometido",
            "firmas": 105,
            "barrios": "El Bibio · Les Mestes",
            "oxm_url": "https://oxm.es/2023/12/09/conexion-digna-entre-carriles-bici-de-av-castilla-y-av-villaviciosa/",
            "summary": "Cierra el corte abrupto de ~245 m en C/ Pintor Carreño Miranda entre el carril bici de Ctra. de Villaviciosa y el de Av. de Castilla (junto a colegios Las Mestas, Clarín y Plaza de Toros).",
            "ways": carreno_ways,
            "dual_carriageway": False,
        },
        {
            "id": "bike-gap-03",
            "name": "Restitución del ciclocarril de la Av. de la Costa",
            "status": "pendiente",
            "firmas": None,
            "barrios": "Centro · L'Arena · El Bibio",
            "oxm_url": "https://oxm.es/2024/08/30/un-nuevo-tramo-de-carril-bus-para-av-la-costa/",
            "summary": "OXM reclama restituir en el carril derecho el ciclocarril eliminado en la reforma de 2023, conectando con el carril bici de Av. Constitución, el carril bus-bici de Av. Schulz y Av. Manuel Llaneza.",
            "ways": costa_ways,
            "dual_carriageway": True,
        },
        {
            "id": "bike-gap-04",
            "name": "Conexión peatonal y ciclista Enlace de Roces (AS-II / A-8)",
            "status": "alegaciones",
            "firmas": None,
            "barrios": "Nuevo Roces · Roces · Polígono de Roces",
            "oxm_url": "https://oxm.es/2025/11/17/mejorar-el-trafico-o-empeorar-la-ciudad/",
            "summary": "Alegaciones formales de OXM al proyecto de reforma del Enlace de Roces exigiendo acera y carril bici continuo sobre la A-8 para conectar Nuevo Roces, el polígono y la Vía Verde de La Camocha.",
            "ways": roces_ways,
            "dual_carriageway": True,
        },
    ]

    features = []
    for gs in gap_specs:
        ways = gs["ways"]
        assert ways, f"Sin ways OSM para bike_gap {gs['id']}"
        lines = stitch_ways_to_lines(ways)
        geom = lines_to_geometry(lines)
        total_len = round(sum(polyline_length_m(l) for l in lines))
        axis_len = round(total_len / 2) if gs["dual_carriageway"] else total_len
        features.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "layer": "bike_gap",
                "id": gs["id"],
                "name": gs["name"],
                "status": gs["status"],
                "firmas": gs["firmas"],
                "barrios": gs["barrios"],
                "oxm_url": gs["oxm_url"],
                "summary": gs["summary"],
                "source": "OXM (oxm.es) · Trazado exacto OpenStreetMap",
                "osm_ways_count": len(ways),
                "osm_way_ids": sorted(w["id"] for w in ways),
                "vertices": count_vertices(geom),
                "length_m": axis_len,
                "carriageway_length_m": total_len,
            },
        })
    return features


# ==============================================================================
# 6. CAPA 3 — RED FERROVIARIA Y ESTACIONES REALES EN GIJÓN (`rail_osm.geojson`)
# ==============================================================================

def build_rail_network(rail_data):
    """
    Extrae las vías férreas reales (Ancho Ibérico C1/LD/AVE y Ancho Métrico FEVE C4/C5,
    más ramales industriales/portuarios claramente separados) y las 11 estaciones/apeaderos
    de viajeros reales en el concejo de Gijón.
    """
    # Cargar CSV oficial de Renfe si existe (descargado por @pt-data-scout) para enriquecer códigos
    renfe_codes = {}
    renfe_csv = PT_DIR / "renfe_estaciones_asturias.csv"
    if renfe_csv.exists():
        for line in renfe_csv.read_text(encoding="utf-8", errors="replace").splitlines()[1:]:
            parts = line.split(";")
            if len(parts) >= 7:
                code, name = parts[0].strip(), parts[1].strip()
                renfe_codes[name.upper()] = {
                    "renfe_code": code,
                    "renfe_lat": float(parts[2]) if parts[2] else None,
                    "renfe_lng": float(parts[3]) if parts[3] else None,
                    "address": parts[4].strip(),
                }

    iberian_ways = []
    metric_ways = []
    freight_ways = []

    for el in rail_data.get("elements", []):
        if el.get("type") != "way" or not el.get("geometry"):
            continue
        t = el.get("tags", {})
        rw = t.get("railway", "")
        if rw not in ("rail", "narrow_gauge"):
            continue
        gauge = t.get("gauge", "")
        usage = t.get("usage", "")
        service = t.get("service", "")
        name = t.get("name", "")
        name_l = name.lower()

        # Excluir vías de museo (600mm / 750mm)
        if "600" in gauge or "750" in gauge:
            continue

        # Solo ways que intersectan el concejo de Gijón
        if not way_in_bbox(el, BBOX_CONCEJO_QA):
            continue

        if (
            usage == "industrial"
            or service in ("spur", "yard", "siding", "crossover")
            or any(k in name_l for k in ("arcelor", "musel", "aboño", "aduanas", "olano", "desul", "hh.aa", "fondo de saco"))
        ):
            freight_ways.append(el)
        elif rw == "rail" and gauge in ("1668", ""):
            iberian_ways.append(el)
        elif rw == "narrow_gauge" and gauge == "1000":
            metric_ways.append(el)

    def clipped_lines(ways):
        clipped_pseudo_ways = []
        idx = 0
        for w in ways:
            for sub in clip_way_to_bbox(w, BBOX_CONCEJO_QA):
                idx += 1
                clipped_pseudo_ways.append({
                    "id": f"{w['id']}_{idx}",
                    "geometry": [{"lon": p[0], "lat": p[1]} for p in sub],
                })
        return stitch_ways_to_lines(clipped_pseudo_ways)

    features = []

    line_groups = [
        (
            "rail-iberian",
            "Red ferroviaria Ancho Ibérico (C1 Cercanías · Alvia · AVE)",
            "passenger_iberian",
            "1668 mm (Ancho Ibérico)",
            "C1 (Gijón–Oviedo–Pola de Lena–Fierros) · Larga Distancia AVE/Alvia",
            iberian_ways,
        ),
        (
            "rail-metric",
            "Red ferroviaria Ancho Métrico / FEVE (C4 · C5 · C5a)",
            "passenger_metric",
            "1000 mm (Ancho Métrico)",
            "C4 (Gijón–Avilés–Cudillero) · C5 (Gijón–El Berrón–Laviana) · C5a",
            metric_ways,
        ),
        (
            "rail-freight",
            "Ramales ferroviarios industriales y portuarios (El Musel / Veriña)",
            "freight_port",
            "1668 mm / 1000 mm (Mercancías)",
            "Tráfico portuario El Musel e industrial Zona Oeste",
            freight_ways,
        ),
    ]

    for lid, lname, rclass, gauge_lbl, lines_lbl, ws in line_groups:
        lines = clipped_lines(ws)
        geom = lines_to_geometry(lines)
        features.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "layer": "rail_line",
                "id": lid,
                "name": lname,
                "rail_class": rclass,
                "gauge": gauge_lbl,
                "services": lines_lbl,
                "operator": "Adif / Renfe",
                "source": "OpenStreetMap (Overpass API)",
                "osm_ways_count": len(ws),
                "vertices": count_vertices(geom),
                "track_length_m": round(sum(polyline_length_m(l) for l in lines)),
            },
        })

    # Las 11 estaciones/apeaderos reales de viajeros en el concejo de Gijón (extraídas de OSM)
    # Índices por osm_id desde rail_and_metrotren.json
    elems_by_id = {(el["type"], el["id"]): el for el in rail_data.get("elements", [])}

    def get_elem_coord(etype, eid):
        el = elems_by_id[(etype, eid)]
        if etype == "node":
            return round(el["lon"], 6), round(el["lat"], 6)
        g = el["geometry"]
        # Centroide del polígono de edificio de estación (sin repetir vértice de cierre)
        pts = g[:-1] if len(g) > 2 and g[0] == g[-1] else g
        lon = sum(p["lon"] for p in pts) / len(pts)
        lat = sum(p["lat"] for p in pts) / len(pts)
        return round(lon, 6), round(lat, 6)

    station_specs = [
        ("st-sanz-crespo", "Gijón / Xixón Sanz Crespo", "way", 84658593, "station", "Mixto (1668 + 1000 mm)", "C1 · C4 · C5 · C5a · AVE/Alvia", "Laviada / Moreda", "GIJON"),
        ("st-calzada", "Calzada de Asturias", "way", 272210254, "station", "1668 mm (Ancho Ibérico)", "C1", "La Calzada", "CALZADA DE ASTURIAS"),
        ("st-verina", "Veriña", "node", 13533523655, "station", "Mixto (1668 + 1000 mm)", "C1 · C4", "Veriña", "VERIÑA"),
        ("st-tremanes-carreno", "Tremañes - Carreño", "node", 28976223, "station", "1000 mm (Ancho Métrico)", "C4", "Tremañes", "TREMAÑES-CARREÑO"),
        ("st-tremanes-langreo", "Tremañes - Langreo", "node", 30548853, "station", "1000 mm (Ancho Métrico)", "C5 · C5a", "Tremañes", "TREMAÑES-LANGREO"),
        ("st-centro-transportes", "Centro de Transportes", "node", 14165013619, "halt", "1000 mm (Ancho Métrico)", "C4", "Tremañes / Veriña", "CENTRO DE TRANSPORTES"),
        ("st-monteana", "Monteana", "node", 14247759418, "station", "1668 mm (Ancho Ibérico)", "C1", "Fresno / Monteana", "MONTEANA"),
        ("st-serin", "Serín", "node", 8042352227, "station", "1668 mm (Ancho Ibérico)", "C1", "Serín", "SERIN"),
        ("st-sotiello", "Sotiello", "node", 14540054888, "station", "1000 mm (Ancho Métrico)", "C5", "Cenero / Sotiello", "SOTIELLO"),
        ("st-pinzales", "Pinzales", "node", 14540054894, "station", "1000 mm (Ancho Métrico)", "C5", "Cenero / Pinzales", "PINZALES"),
        ("st-aguda", "Aguda", "node", 14540054887, "station", "1000 mm (Ancho Métrico)", "C5", "Cenero / Aguda", "AGUDA"),
    ]

    for sid, sname, etype, eid, kind, gauge, lines_str, zone, renfe_key in station_specs:
        lon, lat = get_elem_coord(etype, eid)
        props = {
            "layer": "rail_station",
            "id": sid,
            "name": sname,
            "kind": kind,
            "gauge": gauge,
            "lines": lines_str,
            "zone": zone,
            "municipality": "Gijón / Xixón",
            "osm_ref": f"{etype}/{eid}",
            "source": "OpenStreetMap (Overpass API) + Renfe Cercanías Asturias",
        }
        if renfe_key in renfe_codes:
            rc = renfe_codes[renfe_key]
            props["renfe_code"] = rc["renfe_code"]
            if rc["renfe_lat"] and rc["renfe_lng"]:
                props["renfe_osm_diff_m"] = round(haversine_m(lat, lon, rc["renfe_lat"], rc["renfe_lng"]), 1)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
            "properties": props,
        })

    return features


# ==============================================================================
# 7. CAPA 4 — METROTRÉN VERIFICADO: TÚNEL REAL + 7 NODOS (`metrotren_verified.geojson`)
# ==============================================================================

def build_metrotren_verified(rail_data, supp_data):
    """
    Reconstruye el túnel real del Metrotrén de Gijón directamente desde OpenStreetMap
    (way 1058836032 ejecutado + ways 1058836035/34/33 ampliación proyectada a Cabueñes)
    y los 7 nodos exactamente anclados a sus ubicaciones reales en OSM.
    """
    elems = {}
    for src in (rail_data, supp_data):
        for el in src.get("elements", []):
            elems[(el["type"], el["id"])] = el

    w_exec = elems[("way", 1058836032)]
    exec_coords = way_to_coords(w_exec)
    exec_len = round(polyline_length_m(exec_coords))

    proj_ways = [elems[("way", wid)] for wid in (1058836035, 1058836034, 1058836033)]
    proj_lines = stitch_ways_to_lines(proj_ways)
    proj_geom = lines_to_geometry(proj_lines)
    proj_len = round(sum(polyline_length_m(l) for l in proj_lines))

    features = [
        {
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": exec_coords},
            "properties": {
                "layer": "metrotren_tunnel",
                "id": "metrotren-tunnel-executed",
                "name": "Túnel del Metrotrén (tramo excavado 2003–2006)",
                "segment_status": "tunnel_executed",
                "status": "Obra civil del túnel ejecutada (~3,5 km) desde Museo del Ferrocarril/Moreda hasta Viesques/Castiello; sin vías, electrificación ni servicio",
                "osm_way_ids": [1058836032],
                "vertices": len(exec_coords),
                "length_m": exec_len,
                "source": "OpenStreetMap (way/1058836032)",
            },
        },
        {
            "type": "Feature",
            "geometry": proj_geom,
            "properties": {
                "layer": "metrotren_tunnel",
                "id": "metrotren-tunnel-projected",
                "name": "Ampliación del Metrotrén (Viesques – Campus – Hospital de Cabueñes)",
                "segment_status": "projected_extension",
                "status": "Prolongación soterrada proyectada (~2,5 km) hacia Campus Universitario y Hospital de Cabueñes",
                "osm_way_ids": [1058836035, 1058836034, 1058836033],
                "vertices": count_vertices(proj_geom),
                "length_m": proj_len,
                "source": "OpenStreetMap (ways 1058836035/34/33)",
            },
        },
    ]

    # Coordenadas exactas desde OSM para los 7 nodos
    def centroid_way(wid):
        g = elems[("way", wid)]["geometry"]
        pts = g[:-1] if len(g) > 2 and g[0] == g[-1] else g
        return round(sum(p["lon"] for p in pts) / len(pts), 6), round(sum(p["lat"] for p in pts) / len(pts), 6)

    def node_coord(nid):
        n = elems[("node", nid)]
        return round(n["lon"], 6), round(n["lat"], 6)

    # Fin del túnel ejecutado (unión way 1058836032 con way 1058836035 en Viesques/Bernueces)
    viesques_end = exec_coords[-1]

    nodes_spec = [
        (
            "mt-01-calzada",
            "Metrotrén · La Calzada",
            centroid_way(272210254),
            "En servicio (C1 Calzada de Asturias · acceso Oeste)",
            "existing_station",
            "way/272210254",
            (43.5396, -5.6970),
        ),
        (
            "mt-02-intermodal",
            "Metrotrén · Estación Intermodal (Moreda / Sanz Crespo)",
            centroid_way(84658593),
            "Estación provisional Sanz Crespo / Proyecto Intermodal Moreda",
            "intermodal_planned",
            "way/84658593",
            (43.5374, -5.6763),
        ),
        (
            "mt-03-plaza-europa",
            "Metrotrén · Plaza de Europa / El Humedal",
            node_coord(9729331593),
            "Estación subterránea prevista; Intercambiador El Humedal descartado en 2024 (-2,5 M€ EU)",
            "tunnel_no_station",
            "node/9729331593",
            (43.5395, -5.6660),
        ),
        (
            "mt-04-el-bibio",
            "Metrotrén · El Bibio",
            node_coord(9729331592),
            "Obra civil estructural ejecutada frente a Plaza de Toros, estación sin abrir (~33.500 hab.)",
            "structure_built_closed",
            "node/9729331592",
            (43.5364, -5.6435),
        ),
        (
            "mt-05-viesques",
            "Metrotrén · Viesques / Bernueces",
            (viesques_end[0], viesques_end[1]),
            "Extremo este del túnel excavado (prevista con disuasorio 750 plazas)",
            "tunnel_terminus_planned",
            "way/1058836032:end",
            (43.5290, -5.6425),
        ),
        (
            "mt-06-campus",
            "Metrotrén · Universidad / Campus de Gijón",
            node_coord(9729331594),
            "Parada proyectada en la ampliación este hacia Campus Universitario / Laboral",
            "projected",
            "node/9729331594",
            (43.5239, -5.6228),
        ),
        (
            "mt-07-cabuenes",
            "Metrotrén · Hospital de Cabueñes",
            node_coord(9729331597),
            "Terminal oriental proyectada junto al Hospital Universitario de Cabueñes",
            "projected",
            "node/9729331597",
            (43.5228, -5.6085),
        ),
    ]

    for nid, name, (lon, lat), status, stage, osm_ref, (old_lat, old_lng) in nodes_spec:
        shift_m = round(haversine_m(lat, lon, old_lat, old_lng), 1)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lon, lat]},
            "properties": {
                "layer": "metrotren",
                "id": nid,
                "name": name,
                "status": status,
                "stage": stage,
                "osm_ref": osm_ref,
                "corrected_offset_from_old_m": shift_m,
                "source": "OpenStreetMap + Plan de Vías / OXM",
            },
        })

    return features


# ==============================================================================
# 8. CAPA 5 — CARRILES BUS Y PARADAS EMTUSA (`bus_lanes_osm.geojson` / `bus_stops_osm.geojson`)
# ==============================================================================

def build_bus_layers(bus_data):
    bus_ways_by_street = defaultdict(list)
    stop_features = []
    seen_stops = set()

    for el in bus_data.get("elements", []):
        et = el.get("type")
        t = el.get("tags", {})
        if et == "way" and el.get("geometry"):
            if not way_in_bbox(el, BBOX_URBAN_QA):
                continue
            street = t.get("name") or f"Vía sin nombre (way {el['id']})"
            bus_ways_by_street[street].append(el)
        elif et == "node" and "lat" in el and "lon" in el:
            if not in_bbox(el["lat"], el["lon"], BBOX_CONCEJO_QA):
                continue
            if el["id"] in seen_stops:
                continue
            seen_stops.add(el["id"])
            stop_features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(el["lon"], 6), round(el["lat"], 6)]},
                "properties": {
                    "layer": "bus_stop",
                    "osm_id": el["id"],
                    "name": t.get("name") or "Parada de autobús",
                    "ref": t.get("ref") or t.get("local_ref") or "",
                    "operator": t.get("operator") or t.get("network") or "EMTUSA / CTA",
                    "shelter": t.get("shelter", ""),
                    "bench": t.get("bench", ""),
                    "wheelchair": t.get("wheelchair", ""),
                    "source": "OpenStreetMap (Overpass API)",
                },
            })

    lane_features = []
    for idx, (street, ws) in enumerate(sorted(bus_ways_by_street.items()), start=1):
        lines = stitch_ways_to_lines(ws)
        geom = lines_to_geometry(lines)
        tags_summary = sorted(set(
            f"{k}={v}"
            for w in ws
            for k, v in w.get("tags", {}).items()
            if any(x in k for x in ("busway", "lanes:bus", "bus:lanes", "lanes:psv", "psv:lanes"))
        ))
        lane_features.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "layer": "bus_lane",
                "id": f"bus-lane-{idx:02d}",
                "name": f"Carril bus · {street}",
                "street": street,
                "osm_bus_tags": ", ".join(tags_summary),
                "osm_ways_count": len(ws),
                "osm_way_ids": sorted(w["id"] for w in ws),
                "vertices": count_vertices(geom),
                "length_m": round(sum(polyline_length_m(l) for l in lines)),
                "source": "OpenStreetMap (Overpass API)",
            },
        })

    return lane_features, stop_features


# ==============================================================================
# 9. CAPA 6 — APARCABICIS OSM Y ESTACIONES GIJÓNBICI VERIFICADAS
# ==============================================================================

def build_bicycle_layers(bike_data):
    parking_features = []
    rental_features = []

    for el in bike_data.get("elements", []):
        t = el.get("tags", {})
        amenity = t.get("amenity")
        if el["type"] == "node":
            lat, lon = el["lat"], el["lon"]
        elif "center" in el:
            lat, lon = el["center"]["lat"], el["center"]["lon"]
        else:
            continue
        if not in_bbox(lat, lon, BBOX_CONCEJO_QA):
            continue

        cap_raw = str(t.get("capacity", "")).strip()
        capacity = int(cap_raw) if cap_raw.isdigit() else None

        if amenity == "bicycle_parking":
            parking_features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                "properties": {
                    "layer": "bicycle_parking",
                    "osm_ref": f"{el['type']}/{el['id']}",
                    "name": t.get("name") or "Aparcabicis",
                    "capacity": capacity,
                    "rack_type": t.get("bicycle_parking", ""),
                    "covered": t.get("covered", ""),
                    "access": t.get("access", "yes"),
                    "source": "OpenStreetMap (Overpass API)",
                },
            })
        elif amenity == "bicycle_rental":
            rental_features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                "properties": {
                    "layer": "gijonbici",
                    "osm_ref": f"{el['type']}/{el['id']}",
                    "name": t.get("name") or "Estación GijónBici",
                    "capacity": capacity,
                    "network": t.get("network") or "GijónBici",
                    "source": "OpenStreetMap (Overpass API)",
                },
            })

    return parking_features, rental_features


# ==============================================================================
# 10. CAPA 7 — POLÍGONO ZBE LA CALZADA AJUSTADO A CALLES OSM (`zbe_la_calzada_osm.geojson`)
# ==============================================================================

def build_zbe_la_calzada(street_ways):
    """
    Construye el polígono de la ZBE de La Calzada siguiendo los vértices reales
    en OpenStreetMap de las calles perimetrales oficiales del proyecto técnico:
      - Este: Av. Príncipe de Asturias (desde Acceso El Musel hasta Av. José Manuel Palacio)
      - Sur: Av. de José Manuel Palacio -> C/ Agustín Argüelles -> Plaza Campomanes -> C/ Orestes Menéndez -> Ctra. de Avilés
      - Oeste: C/ del Campón -> borde El Cerillero / Av. del Lauredal
      - Norte: Av. del Lauredal -> Av. de Eduardo Castro -> Acceso El Musel
    Orientación CCW (RFC 7946).
    """
    def get_pts(way_id, reverse=False):
        pts = way_to_coords(street_ways[way_id])
        return list(reversed(pts)) if reverse else pts

    def collect_sorted_chain(pred, sort_key, reverse=False):
        ws = [w for w in street_ways.values() if pred(w.get("tags", {}), w)]
        lines = stitch_ways_to_lines(ws)
        # Quedarse con la cadena principal (la más larga)
        assert lines, "Cadena vacía en perímetro ZBE"
        chain = lines[0]
        if (sort_key(chain[0]) > sort_key(chain[-1])) != reverse:
            chain = list(reversed(chain))
        return chain

    # 1. Borde ESTE: Av. Príncipe de Asturias (de Norte a Sur: lat 43.5433 -> 43.5359)
    #    Tomar calzada oeste (sentido sur/norte más pegado a La Calzada)
    principe_ws = [
        w for w in street_ways.values()
        if w.get("tags", {}).get("name") == "Avenida Príncipe de Asturias"
        and w.get("tags", {}).get("highway") == "trunk"
        and all(43.5355 <= p["lat"] <= 43.5435 and -5.6965 <= p["lon"] <= -5.6895 for p in w["geometry"])
    ]
    # Extraer puntos de la calzada más occidental de Príncipe de Asturias ordenados de Sur a Norte (CCW!)
    # Primero construimos en orden CCW: Sur (Oeste->Este), Este (Sur->Norte), Norte (Este->Oeste), Oeste (Norte->Sur)

    # Tramo SUR-ESTE (Oeste -> Este): Av. de José Manuel Palacio (-5.70414,43.53526 -> -5.69001,43.53635)
    palacio_ws = [
        w for w in street_ways.values()
        if w.get("tags", {}).get("name") == "Avenida de José Manuel Palacio"
        and w.get("tags", {}).get("highway") in ("secondary", "tertiary")
        and all(-5.7043 <= p["lon"] <= -5.6898 and 43.5350 <= p["lat"] <= 43.5366 for p in w["geometry"])
    ]
    # Tomar la envolvente sur continua a lo largo de Av. de José Manuel Palacio (cubre todas las sub-cadenas)
    palacio_pts_all = [way_to_coords(w) for w in palacio_ws]
    palacio_flat = sorted(
        (p for seg in palacio_pts_all for p in seg),
        key=lambda p: (round(p[0], 5), p[1]),
    )
    south_palacio = []
    for p in palacio_flat:
        if not south_palacio or p[0] - south_palacio[-1][0] >= 0.00018:
            south_palacio.append(p)

    # Tramo ESTE (Sur -> Norte): Av. Príncipe de Asturias (-5.6898,43.5360 -> -5.69618,43.54327)
    principe_lines = stitch_ways_to_lines(principe_ws)
    east_principe = principe_lines[0]
    if east_principe[0][1] > east_principe[-1][1]:
        east_principe = list(reversed(east_principe))

    # Tramo NORTE (Este -> Oeste): Acceso El Musel / Eduardo Castro (-5.6962,43.5440) -> Av. del Lauredal (-5.7020 -> -5.70699)
    lauredal_ws = [
        w for w in street_ways.values()
        if w.get("tags", {}).get("name") == "Avenida del Lauredal"
    ]
    north_lauredal = stitch_ways_to_lines(lauredal_ws)[0]
    if north_lauredal[0][0] < north_lauredal[-1][0]:
        north_lauredal = list(reversed(north_lauredal))

    # Tramo OESTE (Norte -> Sur): C/ del Campón (-5.71067,43.54022 -> -5.70958,43.53772)
    campon_ws = [
        w for w in street_ways.values()
        if w.get("tags", {}).get("name") == "Calle del Campon"
    ]
    west_campon = stitch_ways_to_lines(campon_ws)[0]
    if west_campon[0][1] < west_campon[-1][1]:
        west_campon = list(reversed(west_campon))

    # Tramo SUR-OESTE (Oeste -> Este): Ctra. de Avilés (-5.7096 -> -5.70607) -> Orestes Menéndez -> Agustín Argüelles (-5.70414,43.53526)
    aviles_ws = [
        w for w in street_ways.values()
        if w.get("tags", {}).get("name") == "Carretera de Avilés"
        and all(-5.7098 <= p["lon"] <= -5.7060 for p in w["geometry"])
    ]
    sw_aviles = stitch_ways_to_lines(aviles_ws)[0]
    if sw_aviles[0][0] > sw_aviles[-1][0]:
        sw_aviles = list(reversed(sw_aviles))

    orestes_pts = get_pts(4558999, reverse=False)       # (-5.70607,43.53813) -> (-5.70554,43.53733)
    arguelles_pts = get_pts(4559002, reverse=False)     # (-5.70523,43.53686) -> (-5.70414,43.53526)

    # Ensamblar anillo CCW continuo sobre los nodos reales de estas calles
    ring_raw = (
        sw_aviles
        + orestes_pts
        + arguelles_pts
        + south_palacio
        + east_principe
        + north_lauredal
        + west_campon
    )

    # Limpiar puntos duplicados consecutivos (< 1 m)
    ring = []
    for p in ring_raw:
        if not ring or haversine_m(ring[-1][1], ring[-1][0], p[1], p[0]) > 1.0:
            ring.append(p)
    if ring[0] != ring[-1]:
        ring.append(list(ring[0]))

    # Garantizar orientación CCW (área firmada positiva)
    area_signed = polygon_area_m2(ring)
    if area_signed < 0:
        ring.reverse()
        area_signed = -area_signed

    area_ha = round(area_signed / 10000.0, 1)
    perim_km = round(polyline_length_m(ring) / 1000.0, 2)

    feature = {
        "type": "Feature",
        "geometry": {"type": "Polygon", "coordinates": [ring]},
        "properties": {
            "layer": "zbe",
            "id": "zbe-la-calzada",
            "name": "ZBE de La Calzada (PRTR)",
            "status": "Sin activar — cámaras instaladas, sin ordenanza ni régimen sancionador",
            "perimeter_streets": [
                "Av. Príncipe de Asturias",
                "Av. de José Manuel Palacio",
                "C/ de Agustín Argüelles",
                "Plaza de Campomanes",
                "C/ de Orestes Menéndez",
                "Carretera de Avilés",
                "C/ del Campón",
                "Av. del Lauredal",
            ],
            "area_ha": area_ha,
            "perimeter_km": perim_km,
            "vertices": len(ring),
            "notes": "Perímetro ajustado a ejes viarios reales de OpenStreetMap (proyecto técnico oficial ~134 ha / 4,66 km; financiada con fondos Next Generation Orden TMA/892/2021; denunciada por OXM y Ecoloxistes n'Aición en abril 2026).",
            "source": "Proyecto Técnico ZBE La Calzada · Vértices viarios OpenStreetMap",
        },
    }
    return [feature]


# ==============================================================================
# 11. QA PROGRAMÁTICO + AUDITORÍA COMPARATIVA CONTRA `web/data/osm_layers.geojson`
# ==============================================================================

def run_qa_and_audit(outputs):
    report = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "checks_passed": True,
        "bbox_urban_qa": BBOX_URBAN_QA,
        "bbox_concejo_qa": BBOX_CONCEJO_QA,
        "layer_summaries": {},
        "old_vs_new_audit": {},
        "errors": [],
    }

    urban_layers = {"noise_corridors_osm", "bike_gaps_osm", "metrotren_verified", "bus_lanes_osm", "zbe_la_calzada_osm"}

    for key, features in outputs.items():
        bbox = BBOX_URBAN_QA if key in urban_layers else BBOX_CONCEJO_QA
        total_v = 0
        min_v_linear = None
        max_v_linear = 0
        out_of_bbox = 0
        synthetic_lines = []

        for f in features:
            geom = f["geometry"]
            gt = geom["type"]
            v = count_vertices(geom)
            total_v += v
            if gt in ("LineString", "MultiLineString"):
                min_v_linear = v if min_v_linear is None else min(min_v_linear, v)
                max_v_linear = max(max_v_linear, v)
                # Comprobar que ningún corredor/gap/túnel es una recta sintética de 2 puntos
                if key in ("noise_corridors_osm", "bike_gaps_osm", "metrotren_verified") and v < 8:
                    synthetic_lines.append((f["properties"].get("name"), v))
            for lng, lat in iter_all_coords(geom):
                if not in_bbox(lat, lng, bbox):
                    out_of_bbox += 1

        if out_of_bbox > 0:
            report["checks_passed"] = False
            report["errors"].append(f"{key}: {out_of_bbox} coordenadas fuera de bbox {bbox}")
        if synthetic_lines:
            report["checks_passed"] = False
            report["errors"].append(f"{key}: geometrías con pocos vértices (<8): {synthetic_lines}")

        report["layer_summaries"][key] = {
            "features": len(features),
            "total_vertices": total_v,
            "min_linear_vertices": min_v_linear,
            "max_linear_vertices": max_v_linear,
            "out_of_bbox_coords": out_of_bbox,
        }

    # Auditoría de desajustes espaciales de las geometrías antiguas en web/data/osm_layers.geojson
    if OLD_OSM_LAYERS.exists():
        old_gj = json.loads(OLD_OSM_LAYERS.read_text(encoding="utf-8"))
        old_by_layer = defaultdict(list)
        for feat in old_gj["features"]:
            old_by_layer[feat["properties"].get("layer")].append(feat)

        # 1) Comparar noise_corridor (9 originales)
        new_noise_by_id = {f["properties"]["id"]: f for f in outputs["noise_corridors_osm"]}
        noise_audit = []
        for of in old_by_layer["noise_corridor"]:
            oid = of["properties"]["id"]
            nf = new_noise_by_id.get(oid)
            if not nf:
                continue
            ng = nf["geometry"]
            nlines = [ng["coordinates"]] if ng["type"] == "LineString" else ng["coordinates"]
            ocoords = of["geometry"]["coordinates"]
            errs = [round(min_dist_point_to_lines_m(lat, lng, nlines), 1) for lng, lat in ocoords]
            noise_audit.append({
                "id": oid,
                "name": of["properties"]["name"],
                "old_vertices": len(ocoords),
                "new_vertices": nf["properties"]["vertices"],
                "old_max_offset_m": max(errs),
                "old_mean_offset_m": round(sum(errs) / len(errs), 1),
            })
        report["old_vs_new_audit"]["noise_corridor"] = noise_audit

        # 2) Comparar bike_gap (2 originales)
        new_gaps = outputs["bike_gaps_osm"]
        gap_audit = []
        for of in old_by_layer["bike_gap"]:
            oname = of["properties"]["name"]
            nf = new_gaps[0] if "Einstein" in oname else new_gaps[1]
            ng = nf["geometry"]
            nlines = [ng["coordinates"]] if ng["type"] == "LineString" else ng["coordinates"]
            ocoords = of["geometry"]["coordinates"]
            errs = [round(min_dist_point_to_lines_m(lat, lng, nlines), 1) for lng, lat in ocoords]
            gap_audit.append({
                "name": oname,
                "old_vertices": len(ocoords),
                "new_vertices": nf["properties"]["vertices"],
                "old_max_offset_m": max(errs),
                "old_mean_offset_m": round(sum(errs) / len(errs), 1),
            })
        report["old_vs_new_audit"]["bike_gap"] = gap_audit

        # 3) Comparar metrotren (7 nodos)
        mt_audit = [
            {
                "id": f["properties"]["id"],
                "name": f["properties"]["name"],
                "offset_corrected_m": f["properties"]["corrected_offset_from_old_m"],
                "osm_ref": f["properties"]["osm_ref"],
            }
            for f in outputs["metrotren_verified"]
            if f["properties"]["layer"] == "metrotren"
        ]
        report["old_vs_new_audit"]["metrotren"] = mt_audit

        # 4) Comparar ZBE La Calzada
        old_zbe = old_by_layer["zbe"][0]
        new_zbe = outputs["zbe_la_calzada_osm"][0]
        report["old_vs_new_audit"]["zbe"] = {
            "old_vertices": len(old_zbe["geometry"]["coordinates"][0]),
            "old_area_ha": round(abs(polygon_area_m2(old_zbe["geometry"]["coordinates"][0])) / 10000.0, 1),
            "new_vertices": new_zbe["properties"]["vertices"],
            "new_area_ha": new_zbe["properties"]["area_ha"],
            "new_perimeter_km": new_zbe["properties"]["perimeter_km"],
        }

    # Comparar GijónBici OSM vs GBFS oficial si existe
    gbfs_path = PT_DIR / "gijonbici_gbfs_station_information.json"
    if gbfs_path.exists():
        gbfs = json.loads(gbfs_path.read_text(encoding="utf-8"))
        gbfs_stations = gbfs.get("data", {}).get("stations", [])
        report["gijonbici_cross_check"] = {
            "osm_stations": len(outputs["gijonbici_osm_verified"]),
            "official_gbfs_stations": len(gbfs_stations),
            "note": "El feed oficial GBFS de GijónBici (en data/raw/pt_research/) tiene más estaciones activas y disponibilidad en tiempo real; OSM contiene 46 nodos verificados.",
        }

    return report


# ==============================================================================
# 12. MAIN
# ==============================================================================

def build_all():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    raw = load_raw_overpass()
    street_ways = merge_ways(raw["streets_corridors"], raw["supplement"], raw["zbe_calzada_streets"])

    noise_feats = build_noise_corridors(street_ways)
    bike_gap_feats = build_bike_gaps(street_ways)
    rail_feats = build_rail_network(raw["rail_and_metrotren"])
    metrotren_feats = build_metrotren_verified(raw["rail_and_metrotren"], raw["supplement"])
    bus_lane_feats, bus_stop_feats = build_bus_layers(raw["bus_lanes_and_stops"])
    bike_park_feats, gijonbici_feats = build_bicycle_layers(raw["bicycle_parking_and_rental"])
    zbe_feats = build_zbe_la_calzada(street_ways)

    outputs = {
        "noise_corridors_osm": noise_feats,
        "bike_gaps_osm": bike_gap_feats,
        "rail_osm": rail_feats,
        "metrotren_verified": metrotren_feats,
        "bus_lanes_osm": bus_lane_feats,
        "bus_stops_osm": bus_stop_feats,
        "bicycle_parking_osm": bike_park_feats,
        "gijonbici_osm_verified": gijonbici_feats,
        "zbe_la_calzada_osm": zbe_feats,
    }

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for key, feats in outputs.items():
        write_geojson(
            OUT_DIR / f"{key}.geojson",
            feats,
            meta={
                "generated_at": now_iso,
                "layer_file": f"{key}.geojson",
                "feature_count": len(feats),
                "source": "OpenStreetMap (Overpass API) · ODbL 1.0",
            },
        )

    qa = run_qa_and_audit(outputs)
    (OUT_DIR / "qa_geo_precision.json").write_text(
        json.dumps(qa, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    print("=== RESUMEN GEO PRECISION BUILD ===")
    for k, s in qa["layer_summaries"].items():
        print(f"  {k}.geojson: {s['features']} features, {s['total_vertices']} vertices, min_linear={s['min_linear_vertices']}, out_of_bbox={s['out_of_bbox_coords']}")
    print("QA checks_passed:", qa["checks_passed"])
    if qa["errors"]:
        print("QA ERRORS:", qa["errors"])
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser(description="Fetch and build precision OSM geospatial layers for Gijón OXM Dashboard.")
    ap.add_argument("--fetch", action="store_true", help="Descargar snapshots frescos desde Overpass API")
    ap.add_argument("--build", action="store_true", help="Construir y validar todos los GeoJSON de precisión")
    args = ap.parse_args()

    if not args.fetch and not args.build:
        args.build = True

    if args.fetch:
        fetch_all_overpass()
    if args.build:
        build_all()


if __name__ == "__main__":
    main()
