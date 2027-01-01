#!/usr/bin/env python3
"""
fetch_periurban.py — Geometrías reales del concejo completo de Gijón/Xixón (Python 3.9 stdlib).

Etapas (reproducibles):
  python3 pipeline/fetch_periurban.py --fetch   # RED: Overpass + opendata.gijon.es -> data/raw/periurban/*_raw.json, padron_*.csv
  python3 pipeline/fetch_periurban.py --build   # OFFLINE: ensambla/simplifica -> zones.geojson, greenways_osm.geojson, centros
  python3 pipeline/fetch_periurban.py           # ambas

Salidas en data/raw/periurban/:
  admin_raw.json         relaciones OSM admin_level 9/10 (out geom) — snapshot Overpass
  greenways_raw.json     6 relaciones route=bicycle (out geom)
  padron_urbano.csv      opendata.gijon.es id=153
  padron_rural.csv       opendata.gijon.es id=154
  zones.geojson          46 polígonos (24 urbanos + Somió + 21 parroquias rurales), simplificados
  greenways_osm.geojson  6 sendas verdes con length_km real
  places.json            marcador La Camocha + centros de zona
"""
import argparse
import json
import math
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "data" / "raw" / "periurban"

UA = "OXM-Dashboard-Periurban/1.0 (+https://oxm.es/)"
OVERPASS_ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
PADRON_URLS = {
    "padron_urbano.csv": "https://opendata.gijon.es/descargar.php?id=153&tipo=CSV",
    "padron_rural.csv": "https://opendata.gijon.es/descargar.php?id=154&tipo=CSV",
}

SIMPLIFY_TOL_DEG = 0.00018  # ~20 m en latitud de Gijón

# rel OSM -> (id, nombre visible, zone_type, ine_parroquia)
# Barrios admin_level=10 dentro de la parroquia urbana Gijón/Xixón (rel/19651516)
URBAN_REL_IDS = list(range(19660238, 19660265))  # 27 relaciones L10
PARISH_REL_IDS = list(range(19651517, 19651538))  # 21 parroquias rurales L9 (+ Vega 19651525)

# Nombre OSM (normalizado) -> id de zona. Varios OSM -> mismo id = se fusionan.
OSM_NAME_TO_ZONE = {
    # urbanos OXM (24)
    "el natahoyo": "el-natahoyo", "la calzada": "la-calzada", "el poligono": "el-poligono",
    "pumarin": "pumarin", "montevil": "montevil", "contrueces": "contrueces",
    "santa barbara": "santa-barbara", "moreda": "moreda", "jove": "jove", "tremanes": "tremanes",
    "el llano": "el-llano", "laviada": "laviada", "centro": "centro", "cimavilla": "cimavilla",
    "l'arena": "la-arena", "la arena": "la-arena", "el coto": "el-coto", "el bibio": "el-bibio",
    "ceares": "ceares", "les mestes": "las-mestas", "viesques": "viesques",
    "perchera-la braña": "perchera-la-brana", "perchera - la braña": "perchera-la-brana",
    "nuevo gijon-la peral": "nuevo-gijon", "nuevo gijon - la peral": "nuevo-gijon",
    "roces urbano": "roces", "roces periurbano": "roces", "roces": "roces",
    "nuevo roces": "nuevo-roces",
    "somio": "somio",
    "ceares / ciares": "ceares", "el bibio-parque": "el-bibio", "el centro": "centro",
    "perchera-la brana": "perchera-la-brana", "perchera - la brana": "perchera-la-brana",
    "jove / xove": "jove", "nuevo gijon-la peral": "nuevo-gijon",
    # El Musel se absorbe en Jove (sin ficha propia)
    "el musel": "jove",
}
PARISH_NAME_TO_ZONE = {
    "vega": "vega-la-camocha", "cabuenes": "cabuenes", "l'abadia cenero": "cenero",
    "castiello bernueces": "castiello-bernueces", "la pedrera": "la-pedrera", "granda": "granda",
    "porceyo": "porceyo", "deva": "deva", "verina": "verina", "serin": "serin",
    "santurio": "santurio", "leorio / llorio": "leorio", "leorio": "leorio", "llorio": "leorio",
    "samartin de guerces": "samartin-guerces", "caldones": "caldones", "llavandera": "llavandera",
    "valdornon": "valdornon", "fano": "fano", "fresno": "fresno", "ruedes": "ruedes",
    "san andres de los tacones": "san-andres-tacones", "puao": "puao",
}

ZONE_DISPLAY = {
    "vega-la-camocha": "Vega – La Camocha", "cenero": "L'Abadía Cenero",
    "castiello-bernueces": "Castiello de Bernueces", "la-pedrera": "La Pedrera",
    "leorio": "Leorio", "samartin-guerces": "Samartín de Güerces",
    "san-andres-tacones": "San Andrés de los Tacones", "somio": "Somió",
    "cabuenes": "Cabueñes", "granda": "Granda", "porceyo": "Porceyo", "deva": "Deva",
    "verina": "Veriña", "serin": "Serín", "santurio": "Santurio", "caldones": "Caldones",
    "llavandera": "Llavandera", "valdornon": "Valdornón", "fano": "Fano", "fresno": "Fresno",
    "ruedes": "Ruedes", "puao": "Puao",
}

GREENWAYS = [
    (1269095, "via-verde-la-camocha", "Vía Verde de La Camocha"),
    (1266724, "paseo-fluvial-piles", "Paseo Fluvial del Río Piles"),
    (1272217, "sendero-litoral-costa-este", "Sendero Litoral Costa Este (Cervigón–La Ñora)"),
    (1266682, "senda-penafrancia", "Senda de Peñafrancia"),
    (2182407, "senda-rio-llantones", "Senda Fluvial del Río Llantones"),
    (2304399, "senda-canal-del-molin", "Senda de la Canal del Molín"),
]

LA_CAMOCHA_POINT = {"id": "la-camocha", "name": "La Camocha", "lat": 43.4868, "lng": -5.6636,
                    "osm": "node/2996014538", "population_ine_sadei": 1233}


# ------------------------------------------------------------------ red
def _overpass(query):
    data = urllib.parse.urlencode({"data": query}).encode("utf-8")
    last = None
    for ep in OVERPASS_ENDPOINTS:
        for attempt in range(2):
            try:
                req = urllib.request.Request(ep, data=data, headers={
                    "User-Agent": UA, "Accept": "application/json",
                    "Content-Type": "application/x-www-form-urlencoded"})
                with urllib.request.urlopen(req, timeout=120) as resp:
                    raw = resp.read()
                json.loads(raw.decode("utf-8"))
                return raw
            except Exception as exc:  # noqa: BLE001
                last = exc
                print(f"[WARN] {ep}: {exc}", file=sys.stderr)
                time.sleep(4)
    raise RuntimeError(f"Overpass falló: {last}")


def fetch():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    ids = ",".join(str(i) for i in URBAN_REL_IDS + [19651516] + PARISH_REL_IDS)
    raw = _overpass(f"[out:json][timeout:100];rel(id:{ids});out geom;")
    (OUT_DIR / "admin_raw.json").write_bytes(raw)
    print(f"[FETCH OK] admin_raw.json {len(raw)//1024} KB")
    time.sleep(3)
    gids = ",".join(str(g[0]) for g in GREENWAYS)
    raw = _overpass(f"[out:json][timeout:100];rel(id:{gids});out geom;")
    (OUT_DIR / "greenways_raw.json").write_bytes(raw)
    print(f"[FETCH OK] greenways_raw.json {len(raw)//1024} KB")
    time.sleep(3)
    raw = _overpass('[out:json][timeout:120];rel(345576);map_to_area->.g;'
                    'rel(area.g)[route=bus][ref~"^[LBE]-?[0-9]+$"];out geom;')
    (OUT_DIR / "bus_routes_raw.json").write_bytes(raw)
    print(f"[FETCH OK] bus_routes_raw.json {len(raw)//1024} KB")
    for fname, url in PADRON_URLS.items():
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as resp:
            body = resp.read()
        (OUT_DIR / fname).write_bytes(body)
        print(f"[FETCH OK] {fname} {len(body)} bytes")


# ------------------------------------------------------------------ geometría
def _norm(name):
    import unicodedata
    s = unicodedata.normalize("NFKD", name or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return s.lower().replace("–", "-").strip()


def haversine_km(a, b):
    r = 6371.0088
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dp, dl = p2 - p1, math.radians(b[0] - a[0])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def _way_pts(member):
    return [(round(g["lon"], 6), round(g["lat"], 6)) for g in member.get("geometry", [])]


def stitch_rings(ways):
    """Une vías abiertas/cerradas en anillos cerrados."""
    rings, open_ways = [], []
    for w in ways:
        if len(w) >= 4 and w[0] == w[-1]:
            rings.append(list(w))
        elif len(w) >= 2:
            open_ways.append(list(w))
    while open_ways:
        cur = open_ways.pop(0)
        progress = True
        while progress and cur[0] != cur[-1]:
            progress = False
            for i, w in enumerate(open_ways):
                if w[0] == cur[-1]:
                    cur += w[1:]
                elif w[-1] == cur[-1]:
                    cur += w[::-1][1:]
                elif w[-1] == cur[0]:
                    cur = w[:-1] + cur
                elif w[0] == cur[0]:
                    cur = w[::-1][:-1] + cur
                else:
                    continue
                open_ways.pop(i)
                progress = True
                break
        if cur[0] == cur[-1] and len(cur) >= 4:
            rings.append(cur)
        else:
            print(f"[WARN] anillo no cerrado ({len(cur)} pts) descartado", file=sys.stderr)
    return rings


def ring_area(r):
    s = 0.0
    for (x1, y1), (x2, y2) in zip(r, r[1:]):
        s += x1 * y2 - x2 * y1
    return s / 2.0


def dp_simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        ax, ay = pts[a]
        bx, by = pts[b]
        dx, dy = bx - ax, by - ay
        dd = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if dd == 0:
                d = math.hypot(px - ax, py - ay)
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / dd))
                d = math.hypot(px - (ax + t * dx), py - (ay + t * dy))
            if d > best:
                best, idx = d, i
        if best > tol:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(pts, keep) if k]


def _seg_intersect(p1, p2, p3, p4):
    def orient(a, b, c):
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    d1, d2 = orient(p3, p4, p1), orient(p3, p4, p2)
    d3, d4 = orient(p1, p2, p3), orient(p1, p2, p4)
    return (d1 * d2 < 0) and (d3 * d4 < 0)


def ring_self_intersections(r):
    n = len(r) - 1
    cnt = 0
    for i in range(n):
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            if _seg_intersect(r[i], r[i + 1], r[j], r[j + 1]):
                cnt += 1
    return cnt


def simplify_ring(ring, tol):
    """DP sobre anillo cerrado; reduce tolerancia si aparecen auto-intersecciones."""
    t = tol
    for _ in range(6):
        half = len(ring) // 2
        a = dp_simplify(ring[: half + 1], t)
        b = dp_simplify(ring[half:], t)
        out = a[:-1] + b
        if out[0] != out[-1]:
            out.append(out[0])
        if len(out) >= 4 and ring_self_intersections(out) == 0:
            return out
        t *= 0.6
    return ring


def ring_centroid(r):
    a = ring_area(r)
    if abs(a) < 1e-14:
        return r[0]
    cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(r, r[1:]):
        f = x1 * y2 - x2 * y1
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
    return (cx / (6 * a), cy / (6 * a))


def point_in_ring(lng, lat, ring):
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > lat) != (yj > lat) and lng < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def polylabel_simple(rings):
    """Punto interior: centroide del anillo mayor si cae dentro; si no, barrido horizontal."""
    big = max(rings, key=lambda r: abs(ring_area(r)))
    c = ring_centroid(big)
    if point_in_ring(c[0], c[1], big):
        return c
    ys = [p[1] for p in big]
    y = (min(ys) + max(ys)) / 2
    xs = []
    for (x1, y1), (x2, y2) in zip(big, big[1:]):
        if (y1 > y) != (y2 > y):
            xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    xs.sort()
    return ((xs[0] + xs[1]) / 2, y) if len(xs) >= 2 else c


def _merge_adjacent(ring_lists):
    """Fusiona polígonos que comparten borde (Roces Urbano+Periurbano) sin boolean ops:
    se mantiene MultiPolygon (varios anillos exteriores)."""
    return [r for rings in ring_lists for r in rings]


def build():
    raw = json.loads((OUT_DIR / "admin_raw.json").read_text(encoding="utf-8"))
    zones = {}  # zone_id -> dict(rings=[], osm=[], level)
    for el in raw["elements"]:
        tags = el.get("tags", {})
        lvl = tags.get("admin_level")
        name = tags.get("name", "")
        nn = _norm(name)
        if el["id"] == 19651516:
            continue  # parroquia urbana Gijón/Xixón: solo contenedor
        if lvl == "10":
            zid = OSM_NAME_TO_ZONE.get(nn)
        elif lvl == "9":
            zid = PARISH_NAME_TO_ZONE.get(nn)
        else:
            continue
        if not zid:
            print(f"[WARN] relación sin mapeo: rel/{el['id']} {name} L{lvl}", file=sys.stderr)
            continue
        outers = [_way_pts(m) for m in el["members"] if m["type"] == "way" and m.get("role") == "outer"]
        rings = stitch_rings(outers)
        z = zones.setdefault(zid, {"rings": [], "osm": [], "level": lvl, "ine": tags.get("ref:ine"),
                                   "osm_names": []})
        z["rings"] += rings
        z["osm"].append(f"rel/{el['id']}")
        z["osm_names"].append(name)

    features, centers = [], {}
    for zid, z in sorted(zones.items()):
        simp = []
        for r in z["rings"]:
            if ring_area(r) < 0:  # RFC 7946: exterior CCW
                r = r[::-1]
            simp.append(simplify_ring(r, SIMPLIFY_TOL_DEG))
        simp = [r for r in simp if len(r) >= 4]
        assert simp, zid
        geom = ({"type": "Polygon", "coordinates": [simp[0]]} if len(simp) == 1
                else {"type": "MultiPolygon", "coordinates": [[r] for r in simp]})
        c = polylabel_simple(simp)
        centers[zid] = [round(c[1], 5), round(c[0], 5)]
        features.append({
            "type": "Feature", "geometry": geom,
            "properties": {"zone_id": zid, "osm": z["osm"], "osm_names": z["osm_names"],
                           "admin_level": int(z["level"]), "ref_ine": z["ine"],
                           "center_lat": centers[zid][0], "center_lng": centers[zid][1],
                           "vertices": sum(len(r) for r in simp)},
        })
    fc = {"type": "FeatureCollection", "features": features}
    (OUT_DIR / "zones.geojson").write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    sizes = [len(json.dumps(f, separators=(",", ":"))) for f in features]
    print(f"[BUILD] zones.geojson: {len(features)} zonas, máx feature {max(sizes)/1024:.1f} KB, total {sum(sizes)/1024:.1f} KB")

    # --- sendas verdes
    graw = json.loads((OUT_DIR / "greenways_raw.json").read_text(encoding="utf-8"))
    by_id = {e["id"]: e for e in graw["elements"]}
    gfeats = []
    for relid, gid, name in GREENWAYS:
        el = by_id[relid]
        lines, km = [], 0.0
        for m in el["members"]:
            if m["type"] != "way":
                continue
            pts = _way_pts(m)
            if len(pts) < 2:
                continue
            lines.append([list(p) for p in pts])
            km += sum(haversine_km(a, b) for a, b in zip(pts, pts[1:]))
        lines = _order_lines(lines)
        geom = ({"type": "LineString", "coordinates": lines[0]} if len(lines) == 1
                else {"type": "MultiLineString", "coordinates": lines})
        gfeats.append({"type": "Feature", "geometry": geom, "properties": {
            "layer": "greenway", "id": gid, "name": name, "osm": f"rel/{relid}",
            "osm_name": el.get("tags", {}).get("name"),
            "length_km": round(km, 2), "ways": len(lines),
            "source": "OpenStreetMap"}})
        print(f"[BUILD] greenway {gid}: {km:.2f} km, {len(lines)} tramos")
    (OUT_DIR / "greenways_osm.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": gfeats}, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8")

    # --- paradas por línea EMTUSA (relaciones route=bus de OSM): nodos stop/platform
    bus_path = OUT_DIR / "bus_routes_raw.json"
    if bus_path.exists():
        import re
        braw = json.loads(bus_path.read_text(encoding="utf-8"))
        lines = {}
        for el in braw["elements"]:
            ref = re.sub(r"^([LBE])-?(\d+)$", r"\1\2", el.get("tags", {}).get("ref", ""))
            if not ref:
                continue
            ent = lines.setdefault(ref, {"ref": ref, "rels": [], "stops": {}})
            ent["rels"].append(el["id"])
            for m in el["members"]:
                if m["type"] == "node" and m.get("role", "").startswith(("stop", "platform")):
                    ent["stops"][m["ref"]] = [round(m["lon"], 6), round(m["lat"], 6)]
        out = [{"ref": k, "rels": v["rels"], "stops": list(v["stops"].values())} for k, v in sorted(lines.items())]
        (OUT_DIR / "bus_routes_stops.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        print(f"[BUILD] bus_routes_stops.json: {len(out)} líneas OSM, {sum(len(x['stops']) for x in out)} paradas")

    (OUT_DIR / "places.json").write_text(json.dumps({
        "la_camocha": LA_CAMOCHA_POINT, "zone_centers": centers,
        "zone_display": ZONE_DISPLAY}, ensure_ascii=False, indent=2), encoding="utf-8")


def _order_lines(lines):
    """Encadena tramos contiguos cuando comparten extremo (conserva vértices)."""
    lines = [l for l in lines]
    out = []
    while lines:
        cur = lines.pop(0)
        changed = True
        while changed:
            changed = False
            for i, w in enumerate(lines):
                if w[0] == cur[-1]:
                    cur = cur + w[1:]
                elif w[-1] == cur[-1]:
                    cur = cur + w[::-1][1:]
                elif w[-1] == cur[0]:
                    cur = w[:-1] + cur
                elif w[0] == cur[0]:
                    cur = w[::-1][:-1] + cur
                else:
                    continue
                lines.pop(i)
                changed = True
                break
        out.append(cur)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--build", action="store_true")
    a = ap.parse_args()
    do_fetch = a.fetch or not (a.fetch or a.build)
    do_build = a.build or not (a.fetch or a.build)
    if do_fetch:
        fetch()
    if do_build:
        build()


if __name__ == "__main__":
    main()
