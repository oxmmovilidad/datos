#!/usr/bin/env python3
"""
Agregador diario fail-safe de noticias en prensa sobre movilidad en Gijón / Xixón (OXM)
======================================================================================

Descarga feeds RSS abiertos (OXM, prensa local de Gijón y consultas enfocadas de
Google News ES), filtra estrictamente relevancia geográfica (Gijón/Xixón) y temática
(movilidad, seguridad vial, transporte público, bici/peatones, coche/ZBE), deduplica
priorizando enlaces directos con resumen limpio y añade la hemeroteca OXM de siniestros
extraída de `web/data/crashes.geojson`.

Solo usa biblioteca estándar de Python 3.9+.
Diseñado para ejecutarse 1 vez al día desde `.github/workflows/update-data.yml`
(06:15 UTC), sin llamadas RSS desde el navegador de los visitantes.

Uso:
  python3 pipeline/fetch_press.py                # Descarga RSS + genera web/data/press_news.json
  python3 pipeline/fetch_press.py --dry-run      # Valida sin sobrescribir web/data/press_news.json
  python3 pipeline/fetch_press.py --offline      # Reconstruye solo hemeroteca + conserva LKG RSS
  python3 pipeline/fetch_press.py --from-dir DIR # Prueba offline con XMLs descargados en DIR
"""

import argparse
from collections import Counter
from datetime import datetime, timezone
import email.utils
import hashlib
import html
import json
import os
from pathlib import Path
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET


ROOT_DIR = Path(__file__).resolve().parent.parent
WEB_DATA_DIR = ROOT_DIR / "web" / "data"
CRASHES_GEOJSON_PATH = WEB_DATA_DIR / "crashes.geojson"
OUTPUT_PATH = WEB_DATA_DIR / "press_news.json"

USER_AGENT = "Mozilla/5.0 (compatible; OXM-PressAggregator/1.0; +https://oxm.es/)"
MAX_RSS_ITEMS = 90
MAX_HEMEROTECA_RECENT = 40
MAX_SUMMARY_CHARS = 240
SCHEDULE_LABEL = "Diario 06:15 UTC"


def _gnews_url(query: str) -> str:
    q = urllib.parse.quote(query)
    return f"https://news.google.com/rss/search?q={q}&hl=es&gl=ES&ceid=ES:es"


# Orden importante: las fuentes directas van primero para que, ante duplicados con
# Google News, se conserve siempre el enlace canónico del medio y su resumen real.
RSS_SOURCES = [
    {
        "id": "oxm_feed",
        "name": "OXM (oxm.es)",
        "type": "rss_direct",
        "outlet_default": "OXM",
        "is_oxm": True,
        "city_scoped": True,
        "mobility_scoped": True,
        "url": "https://oxm.es/feed/",
    },
    {
        "id": "elcomercio_gijon",
        "name": "El Comercio · Gijón",
        "type": "rss_direct",
        "outlet_default": "El Comercio",
        "is_oxm": False,
        "city_scoped": True,
        "mobility_scoped": False,
        "url": "https://www.elcomercio.es/rss/2.0/?section=gijon",
    },
    {
        "id": "lavoz_gijon",
        "name": "La Voz de Asturias · Gijón",
        "type": "rss_direct",
        "outlet_default": "La Voz de Asturias",
        "is_oxm": False,
        "city_scoped": True,
        "mobility_scoped": False,
        "url": "https://www.lavozdeasturias.es/gijon/index.xml",
    },
    {
        "id": "migijon",
        "name": "miGijón",
        "type": "rss_direct",
        "outlet_default": "miGijón",
        "is_oxm": False,
        "city_scoped": False,
        "mobility_scoped": False,
        "url": "https://migijon.com/feed/",
    },
    {
        "id": "gnews_seguridad",
        "name": "Google News · Seguridad vial Gijón",
        "type": "google_news",
        "outlet_default": "Prensa",
        "is_oxm": False,
        "city_scoped": False,
        "mobility_scoped": False,
        "hint_category": "seguridad",
        "url": _gnews_url('"Gijón" (tráfico OR siniestro OR atropello OR radar OR accidente)'),
    },
    {
        "id": "gnews_transporte",
        "name": "Google News · Transporte público Gijón",
        "type": "google_news",
        "outlet_default": "Prensa",
        "is_oxm": False,
        "city_scoped": False,
        "mobility_scoped": False,
        "hint_category": "transporte",
        "url": _gnews_url('"Gijón" (EMTUSA OR autobús OR tren OR cercanías OR metrotrén OR ConeCTA)'),
    },
    {
        "id": "gnews_bici_zbe",
        "name": "Google News · Bici, ZBE y movilidad Gijón",
        "type": "google_news",
        "outlet_default": "Prensa",
        "is_oxm": False,
        "city_scoped": False,
        "mobility_scoped": False,
        "hint_category": "bici_peaton",
        "url": _gnews_url('"Gijón" ("carril bici" OR GijónBici OR ZBE OR aparcamiento OR ORA OR movilidad)'),
    },
    {
        "id": "gnews_peaton_ruido",
        "name": "Google News · Peatones, ruido y coche Gijón",
        "type": "google_news",
        "outlet_default": "Prensa",
        "is_oxm": False,
        "city_scoped": False,
        "mobility_scoped": False,
        "hint_category": "coche_zbe",
        "url": _gnews_url('"Gijón" (peatonalización OR aceras OR ruido OR patinetes OR Guppy OR aparcamientos)'),
    },
]

CATEGORY_LABELS = {
    "seguridad": "Seguridad vial y siniestros",
    "transporte": "Transporte público y tren",
    "bici_peaton": "Bici, peatones y espacio público",
    "coche_zbe": "Coche, aparcamiento y ZBE",
    "oxm": "Análisis OXM",
}

# --- Patrones de relevancia geográfica (Gijón / Xixón) ---
RE_GIJON = re.compile(
    r"\b("
    r"gijon\w*|xixon\w*|emtusa|gijonbici|gijon\s*bici|metrotren|la\s+calzada|el\s+llano|"
    r"cimadevilla|el\s+coto|el\s+bibio|pumarin|natahoyo|moreda|viesques|montevil|roces|"
    r"nuevo\s+gijon|ceares|la\s+arena|somio|tremañes|tremanes|jove|el\s+musel|el\s+humedal|"
    r"sanz\s+crespo|poniente|san\s+lorenzo|el\s+muro|paseo\s+del\s+muro|finca\s+de\s+flex|"
    r"el\s+solar\s*on|solar[oó]n|plan\s+de\s+vias|ronda\s+sur|autopista\s+y|serin|porceyo|"
    r"avenida\s+de\s+la\s+costa|avenida\s+de\s+la\s+constitucion|principe\s+de\s+asturias|"
    r"manuel\s+llaneza|pablo\s+iglesias|jovellanos|forgas|formento|fomento"
    r")\b",
    re.IGNORECASE,
)

# --- Exclusiones fuertes (falsos positivos habituales) ---
RE_EXCLUDE = re.compile(
    r"\b("
    r"trafico\s+de\s+drogas|trafico\s+de\s+influencias|trafico\s+de\s+armas|trafico\s+sexual|"
    r"accidente\s+laboral|accidente\s+domestico|accidente\s+de\s+montana|accidente\s+en\s+el\s+mar|"
    r"tren\s+de\s+borrascas|tren\s+de\s+vida|subirse\s+al\s+tren|perder\s+el\s+tren|"
    r"burgos\s+cf|real\s+sporting|sporting\s+de\s+gijon|sporting\s+atletico|real\s+oviedo|"
    r"liga\s+hypermotion|segunda\s+division|primera\s+division|copa\s+del\s+rey|champions|"
    r"entradas\s+para\s+la\s+aficion|aficion\s+del\s+\w+\s+cf|viajara\s+a\s+gijon|fichaje|"
    r"goleada|delantero|portero|entrenador|baloncesto|balonmano|tenis|ciberataque|vivaticket|"
    r"latas\s+de\s+anchoas|bebe\s+del\s+ano|primer\s+bebe|loteria|el\s+gordo|cabalgata\s+de\s+reyes|"
    r"horoscopo|receta|restaurante|sidreria|conciertos?\s+en|teatro\s+jovellanos|festival\s+de\s+cine|"
    r"maleta\s+(?:olvidada|abandonada)|jabalies?\s+se\s+pasea|carritos?\s+de\s+golf|"
    r"accidente\s+(?:de\s+trafico\s+)?(?:de|en)\s+leon|toral\s+de\s+los\s+guzmanes"
    r")\b",
    re.IGNORECASE,
)

# Exclusión condicional: carreras populares (San Silvestre, media maratón) solo pasan si hablan de cortes/tráfico/aparcamiento
RE_RACE_SPORT = re.compile(r"\b(san\s+silvestre|maraton|carrera\s+popular|dorsales|vencen\s+en)\b", re.IGNORECASE)
RE_TRAFFIC_CUT = re.compile(r"\b(cortes?\s+de\s+trafico|restricciones?\s+de\s+aparcamiento|desvios?|corte\s+de\s+calles?)\b", re.IGNORECASE)

# Exclusión para noticias claramente de otros municipios cuando no citan Gijón en el título
RE_OTHER_CITY_ONLY = re.compile(
    r"\b(oviedo|aviles|mieres|langreo|siero|llanera|castrillon|villaviciosa|llanes|ribadesella|madrid|barcelona|canarias|valencia|sevilla|bilbao)\b",
    re.IGNORECASE,
)

# --- Vocabulario de movilidad por categoría ---
CATEGORY_PATTERNS = {
    "seguridad": re.compile(
        r"\b("
        r"siniestr\w*|atropell\w*|arroll\w*|colision\w*|choque|chocar|vuelco|volcar|"
        r"accidente\s+(?:de\s+trafico|vial|multiple|en\s+la|en\s+el|con\s+\w+\s+vehicul)|"
        r"heridos?\s+(?:graves?|leves?)\s+.*(?:coche|vehiculo|moto|autopista|carretera|calle|autobus|accidente)|"
        r"fallecid\w*.*(?:atropell|accidente|trafico|carretera|coche|moto)|"
        r"radar(?:es)?|exceso\s+de\s+velocidad|velocidad\s+maxima|zona\s+30|vision\s+cero|"
        r"alcoholemia|drogotest|control\s+policial|darse\s+a\s+la\s+fuga|fuga\s+tras|"
        r"seguridad\s+vial|paso\s+de\s+peatones|paso\s+de\s+cebra|semafor\w*|foto-?rojo|"
        r"motorista|coche\s+contra|vehiculos?\s+implicados?|a-?66|a-?8|gj-?81|gj-?10|autopista\s+y|"
        r"personas?\s+atrapadas?.*(?:a-?66|a-?8|accidente|coche|vehiculo)"
        r")\b",
        re.IGNORECASE,
    ),
    "transporte": re.compile(
        r"\b("
        r"emtusa|autobus(?:es)?\s+(?:urban\w*|municipal\w*|en\s+gijon|de\s+gijon|electric\w*|buho|nocturn\w*)|"
        r"transporte\s+publico|tarjeta\s+conecta|conecta\b|billete\s+(?:de\s+autobus|unico|sencillo)|"
        r"abono\s+transporte|tarifas?\s+(?:de\s+emtusa|del?\s+autobus|del?\s+transporte)|"
        r"cercanias|feve|renfe|adif|metrotren|metro-?tren|estacion\s+intermodal|plan\s+de\s+vias|"
        r"vias\s+del\s+tren|tunel\s+del\s+metrotren|paradas?\s+de\s+autobus|carril\s+bus|"
        r"lineas?\s+de\s+emtusa|flota\s+de\s+emtusa|consocio\s+de\s+transportes|cta\b|alsa\b|"
        r"taxi(?:s|stas?)?\b|vtc\b|viajeros?\s+(?:en\s+autobus|de\s+emtusa|en\s+tren|en\s+cercanias)"
        r")\b",
        re.IGNORECASE,
    ),
    "bici_peaton": re.compile(
        r"\b("
        r"carril(?:es)?\s+bici|ciclista\w*|bicicleta\w*|gijonbici|gijon\s+bici|aparcabicis?|"
        r"bici\s+publica|red\s+ciclista|senda\s+ciclista|"
        r"peaton\w*|aceras?|caminar|caminabilidad|ciudad\s+de\s+15\s+minutos|entornos?\s+escolares?|"
        r"camino\s+escolar|accesibilidad\s+peatonal|espacio\s+publico|plaza\s+peatonal|"
        r"patinete\w*|vmp\b|movivia|movilidad\s+activa|movilidad\s+sostenible|"
        r"mapa\s+del?\s+ruido|contaminacion\s+acustica|ruido\s+del?\s+trafico|calidad\s+del\s+aire"
        r")\b",
        re.IGNORECASE,
    ),
    "coche_zbe": re.compile(
        r"\b("
        r"zbe\b|zona\s+de\s+bajas\s+emisiones|etiqueta\s+ambiental|distintivo\s+ambiental|"
        r"aparcamiento\w*|aparcamientos?\s+disuasorios?|parking\w*|plazas?\s+de\s+aparcamiento|"
        r"ora\b|zona\s+azul|zona\s+naranja|parquimetro\w*|estacionamiento\s+regulado|"
        r"vehiculo(?:s)?\s+(?:privado|electrico|abandonado)s?|coches?\s+abandonados?|"
        r"guppy\b|carsharing|coche\s+compartido|recarga\s+electrica|electrolinera\w*|"
        r"cortes?\s+de\s+trafico|restricciones?\s+de\s+(?:trafico|aparcamiento)|"
        r"congestion|atasco\w*|glorieta|rotonda|circulacion|pmus\b|ordenanza\s+de\s+movilidad|"
        r"tunel\s+de\s+trafico|desvios?\s+de\s+trafico|obras?\s+(?:de\s+asfaltado|en\s+la\s+calzada|viales?)"
        r")\b",
        re.IGNORECASE,
    ),
}

# Términos generales de movilidad que exigen refuerzo si solo aparece "accidente" o "ruido"
RE_MOBILITY_ANY = re.compile(
    "|".join(p.pattern for p in CATEGORY_PATTERNS.values()),
    re.IGNORECASE,
)

# Normalización de nombres de medios conocidos
OUTLET_NORMALIZATION = {
    "el comercio": "El Comercio",
    "elcomercio.es": "El Comercio",
    "el comercio: diario de asturias": "El Comercio",
    "la nueva españa": "La Nueva España",
    "la nueva espana": "La Nueva España",
    "lne": "La Nueva España",
    "lne.es": "La Nueva España",
    "la voz de asturias": "La Voz de Asturias",
    "migijon": "miGijón",
    "migijón": "miGijón",
    "rtpa": "RTPA",
    "radiotelevision del principado de asturias": "RTPA",
    "nortes": "Nortes",
    "nortes.me": "Nortes",
    "europa press": "Europa Press",
    "cope": "COPE",
    "cadena ser": "Cadena SER",
    "onda cero": "Onda Cero",
    "asturias24": "Asturias24",
    "asturias mundial": "Asturias Mundial",
    "ayuntamiento de gijón": "Ayuntamiento de Gijón",
    "gijon.es": "Ayuntamiento de Gijón",
    "oxm": "OXM",
    "oxm.es": "OXM",
    "observatorio xixón por la movilidad": "OXM",
}


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def fold_text(text: str) -> str:
    if not text:
        return ""
    nfd = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn").lower()


def strip_html(raw: str) -> str:
    if not raw:
        return ""
    text = html.unescape(raw)
    text = re.sub(r"<script[^>]*>.*?</script>", " ", text, flags=re.I | re.S)
    text = re.sub(r"<style[^>]*>.*?</style>", " ", text, flags=re.I | re.S)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = text.replace("\xa0", " ")
    text = re.sub(r"\s+", " ", text).strip()
    return text


def clean_summary(raw_desc: str, title: str, outlet: str, is_gnews: bool) -> str:
    cleaned = strip_html(raw_desc)
    if not cleaned:
        return ""
    if is_gnews:
        # Google News suele repetir "Titular Medio" en description
        folded_c = fold_text(cleaned)
        folded_t = fold_text(title)
        if folded_t and (folded_c.startswith(folded_t[:45]) or folded_t in folded_c):
            return ""
    # Quitar sufijos típicos WordPress ("La entrada ... se publicó primero en ...")
    cleaned = re.sub(r"\s*La entrada .*? se publicó primero en .*$", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s*\[\s*…\s*\]\s*$", "…", cleaned)
    cleaned = re.sub(r"\s*\[\s*\.\.\.\s*\]\s*$", "…", cleaned)
    if outlet and fold_text(cleaned) == fold_text(f"{title} {outlet}"):
        return ""
    if len(cleaned) > MAX_SUMMARY_CHARS:
        cut = cleaned[:MAX_SUMMARY_CHARS].rsplit(" ", 1)[0].rstrip(" ,;:-")
        cleaned = cut + "…"
    return cleaned


def normalize_outlet(raw: str, default: str = "Prensa") -> str:
    name = strip_html(raw or "").strip()
    if not name:
        return default
    key = fold_text(name)
    if key in OUTLET_NORMALIZATION:
        return OUTLET_NORMALIZATION[key]
    for k, v in OUTLET_NORMALIZATION.items():
        if k in key and len(k) >= 4:
            return v
    return name


def parse_pubdate(raw_date: str):
    if not raw_date:
        return None
    raw_date = raw_date.strip()
    try:
        dt = email.utils.parsedate_to_datetime(raw_date)
        if dt is not None:
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
    except Exception:
        pass
    # ISO 8601 fallback
    m = re.match(r"(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}:\d{2}))?", raw_date)
    if m:
        ds = m.group(1)
        ts = m.group(2) or "00:00:00"
        try:
            return datetime.fromisoformat(f"{ds}T{ts}+00:00")
        except Exception:
            pass
    return None


def normalize_title_key(title: str) -> str:
    folded = fold_text(title)
    folded = re.sub(r"[^a-z0-9\s]", " ", folded)
    tokens = [t for t in folded.split() if len(t) > 2 and t not in {
        "las", "los", "una", "uno", "del", "por", "para", "con", "sin", "que", "tras", "sobre", "entre", "gijon"
    }]
    return " ".join(tokens[:14])


def title_token_set(title: str) -> set:
    return set(normalize_title_key(title).split())


def titles_near_duplicate(t1_tokens: set, t2_tokens: set) -> bool:
    if not t1_tokens or not t2_tokens:
        return False
    inter = len(t1_tokens & t2_tokens)
    min_len = min(len(t1_tokens), len(t2_tokens))
    union = len(t1_tokens | t2_tokens)
    if min_len >= 4 and inter / min_len >= 0.78:
        return True
    if union >= 5 and inter / union >= 0.65:
        return True
    return False


def normalize_url_key(url: str) -> str:
    try:
        parsed = urllib.parse.urlsplit(url.strip())
        host = parsed.netloc.lower().removeprefix("www.")
        path = parsed.path.rstrip("/")
        return f"{host}{path}"
    except Exception:
        return url.strip().lower()


RE_CRASH_SIGNAL = re.compile(
    r"\b(accidente|siniestr\w*|atropell\w*|arroll\w*|colision\w*|choc\w*|choque|vuelc\w*|herid\w*|fallecid\w*|fuga|frenazo|alcoholemia|radar(?:es)?)\b",
    re.IGNORECASE,
)


def classify_item(title: str, summary: str, is_oxm: bool, hint_category: str = None):
    text = fold_text(f"{title} {summary}")
    title_f = fold_text(title)
    scores = {}
    for cat, pat in CATEGORY_PATTERNS.items():
        title_hits = len(pat.findall(title_f))
        body_hits = len(pat.findall(text))
        score = title_hits * 3 + body_hits
        if score > 0:
            scores[cat] = score

    if is_oxm:
        secondary = [k for k, _ in sorted(scores.items(), key=lambda kv: -kv[1])[:2]]
        return "oxm", secondary

    # Priorizar seguridad vial cuando el titular describe claramente un siniestro, choque, herido o radar
    if RE_CRASH_SIGNAL.search(title_f):
        scores["seguridad"] = scores.get("seguridad", 0) + 5

    if scores:
        ordered = [k for k, _ in sorted(scores.items(), key=lambda kv: (-kv[1], kv[0]))]
        return ordered[0], ordered[1:3]

    if hint_category and hint_category in CATEGORY_LABELS:
        return hint_category, []
    return "coche_zbe", []


def is_relevant_item(title: str, summary: str, source_cfg: dict) -> bool:
    if source_cfg.get("is_oxm"):
        return True

    title_f = fold_text(title)
    combined_f = fold_text(f"{title} {summary}")

    # 1. Exclusiones duras
    if RE_EXCLUDE.search(title_f):
        return False

    # Carreras populares: solo si tratan de cortes de tráfico/aparcamiento
    if RE_RACE_SPORT.search(title_f) and not RE_TRAFFIC_CUT.search(combined_f):
        return False

    # 2. Relevancia temática de movilidad en el TITULAR (evita falsos positivos de resúmenes multi-tema)
    if not RE_MOBILITY_ANY.search(title_f):
        return False

    # 3. Relevancia geográfica Gijón / Xixón
    has_gijon_title = bool(RE_GIJON.search(title_f))
    has_gijon_body = bool(RE_GIJON.search(combined_f))

    if source_cfg.get("city_scoped"):
        if not has_gijon_title and RE_OTHER_CITY_ONLY.search(title_f) and not has_gijon_body:
            return False
        return True

    if has_gijon_title:
        return True
    if has_gijon_body and not RE_OTHER_CITY_ONLY.search(title_f):
        return True
    return False


def fetch_bytes(url: str, timeout: int = 15):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
            "Accept-Language": "es-ES,es;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            payload = resp.read()
            if status != 200:
                return status, None, f"HTTP {status}"
            return status, payload, None
    except urllib.error.HTTPError as exc:
        return exc.code, None, f"HTTPError {exc.code}: {exc.reason}"
    except Exception as exc:
        return None, None, f"{type(exc).__name__}: {exc}"


def parse_rss_items(payload: bytes, source_cfg: dict):
    root = ET.fromstring(payload)
    raw_entries = root.findall(".//item")
    is_atom = False
    if not raw_entries:
        raw_entries = root.findall(".//{http://www.w3.org/2005/Atom}entry")
        is_atom = True

    is_gnews = source_cfg["type"] == "google_news"
    parsed = []

    for el in raw_entries:
        if is_atom:
            t_el = el.find("{http://www.w3.org/2005/Atom}title")
            l_el = el.find("{http://www.w3.org/2005/Atom}link")
            d_el = el.find("{http://www.w3.org/2005/Atom}updated") or el.find("{http://www.w3.org/2005/Atom}published")
            s_el = el.find("{http://www.w3.org/2005/Atom}summary")
            title_raw = (t_el.text or "").strip() if t_el is not None else ""
            link = (l_el.attrib.get("href", "") if l_el is not None else "").strip()
            pub_raw = (d_el.text or "").strip() if d_el is not None else ""
            desc_raw = (s_el.text or "").strip() if s_el is not None else ""
            outlet_raw = source_cfg["outlet_default"]
        else:
            t_el = el.find("title")
            l_el = el.find("link")
            d_el = el.find("pubDate")
            s_el = el.find("description")
            src_el = el.find("source")
            title_raw = (t_el.text or "").strip() if t_el is not None else ""
            link = (l_el.text or "").strip() if l_el is not None else ""
            pub_raw = (d_el.text or "").strip() if d_el is not None else ""
            desc_raw = (s_el.text or "").strip() if s_el is not None else ""
            outlet_raw = (src_el.text or "").strip() if (src_el is not None and src_el.text) else source_cfg["outlet_default"]

        title = strip_html(title_raw)
        if not title or not link or not re.match(r"^https?://", link, re.I):
            continue

        # En Google News, eliminar sufijo " - Nombre del medio" del titular
        if is_gnews:
            if outlet_raw and title.endswith(f" - {outlet_raw}"):
                title = title[: -(len(outlet_raw) + 3)].strip()
            elif " - " in title:
                parts = title.rsplit(" - ", 1)
                if len(parts[1]) <= 45:
                    if not outlet_raw or outlet_raw == source_cfg["outlet_default"]:
                        outlet_raw = parts[1].strip()
                    title = parts[0].strip()

        outlet = normalize_outlet(outlet_raw, source_cfg["outlet_default"])
        summary = clean_summary(desc_raw, title, outlet, is_gnews=is_gnews)
        dt = parse_pubdate(pub_raw)
        published_at = dt.strftime("%Y-%m-%dT%H:%M:%SZ") if dt else ""
        date_str = dt.strftime("%Y-%m-%d") if dt else ""

        if not is_relevant_item(title, summary, source_cfg):
            continue

        primary_cat, secondary_cats = classify_item(
            title,
            summary,
            is_oxm=source_cfg.get("is_oxm", False),
            hint_category=source_cfg.get("hint_category"),
        )

        # Prioridad de deduplicación: OXM > RSS directo > Google News
        priority = 3 if source_cfg.get("is_oxm") else (2 if not is_gnews else 1)

        parsed.append({
            "title": title,
            "summary": summary,
            "url": link,
            "outlet": outlet,
            "category": primary_cat,
            "secondary_categories": secondary_cats,
            "published_at": published_at,
            "date": date_str,
            "source_feed": source_cfg["id"],
            "is_direct_link": not is_gnews,
            "is_oxm": bool(source_cfg.get("is_oxm")),
            "_priority": priority,
        })

    return len(raw_entries), parsed


def deduplicate_items(candidates: list) -> list:
    """Deduplica por URL normalizada y similitud de titular, conservando la fuente de mayor prioridad."""
    # Ordenar primero por prioridad descendente (directos antes que Google News) y luego por fecha descendente
    ordered = sorted(
        candidates,
        key=lambda x: (-x["_priority"], x["published_at"] or "", x["title"]),
    )
    # Reordenar dentro de cada prioridad por fecha descendente
    ordered.sort(key=lambda x: (-x["_priority"], -(int(x["date"].replace("-", "")) if x["date"] else 0)))

    kept = []
    seen_urls = set()
    seen_exact_titles = set()
    kept_token_sets = []

    for item in ordered:
        url_key = normalize_url_key(item["url"])
        title_key = normalize_title_key(item["title"])
        tokens = title_token_set(item["title"])

        if url_key in seen_urls:
            continue
        if title_key and title_key in seen_exact_titles:
            continue
        # Evitar duplicados entre prensa directa y Google News o reescrituras casi idénticas
        if any(titles_near_duplicate(tokens, prev_tokens) for prev_tokens in kept_token_sets):
            continue

        seen_urls.add(url_key)
        if title_key:
            seen_exact_titles.add(title_key)
        kept_token_sets.append(tokens)

        item_hash = hashlib.sha1(f"{url_key}|{title_key}".encode("utf-8")).hexdigest()[:12]
        clean_item = {k: v for k, v in item.items() if not k.startswith("_")}
        clean_item["id"] = f"press-{item_hash}"
        kept.append(clean_item)

    # Conservar siempre todas las publicaciones propias de OXM + hasta (MAX_RSS_ITEMS - len(oxm)) de prensa externa
    oxm_items = [x for x in kept if x["is_oxm"]]
    press_items = [x for x in kept if not x["is_oxm"]]
    press_items.sort(key=lambda x: x["published_at"] or x["date"] or "", reverse=True)
    oxm_items.sort(key=lambda x: x["published_at"] or x["date"] or "", reverse=True)

    max_press = max(0, MAX_RSS_ITEMS - len(oxm_items))
    combined = oxm_items + press_items[:max_press]
    combined.sort(key=lambda x: (x["published_at"] or x["date"] or "", x["is_oxm"]), reverse=True)
    return combined


def build_hemeroteca_siniestros(crashes_path: Path) -> dict:
    """Extrae resumen editorial y noticias recientes desde la hemeroteca ciudadana OXM (`crashes.geojson`)."""
    if not crashes_path.exists():
        return {
            "source": "Hemeroteca ciudadana de siniestros OXM (web/data/crashes.geojson)",
            "available": False,
            "total_crashes": 0,
            "total_with_url": 0,
            "fatal_crashes": 0,
            "vru_crashes": 0,
            "atropellos": 0,
            "date_range": {"oldest": None, "newest": None},
            "by_year": [],
            "by_outlet": [],
            "recent_items": [],
        }

    doc = json.loads(crashes_path.read_text(encoding="utf-8"))
    feats = doc.get("features", [])
    props_list = [f.get("properties", {}) for f in feats if isinstance(f, dict)]

    total = len(props_list)
    with_url = sum(1 for p in props_list if p.get("url"))
    fatal = sum(1 for p in props_list if p.get("fatal"))
    vru = sum(1 for p in props_list if p.get("has_vru"))
    atropellos = sum(1 for p in props_list if p.get("is_atropello"))

    dates = sorted(p["date"] for p in props_list if p.get("date"))
    outlet_counts = Counter(normalize_outlet(p.get("outlet") or "Archivo prensa") for p in props_list)
    year_counts = Counter(p.get("year") for p in props_list if p.get("year"))
    year_fatal = Counter(p.get("year") for p in props_list if p.get("year") and p.get("fatal"))

    by_year = [
        {
            "year": yr,
            "count": year_counts[yr],
            "fatal": year_fatal.get(yr, 0),
        }
        for yr in sorted(year_counts.keys())
    ]

    by_outlet = [
        {
            "outlet": outlet,
            "count": cnt,
            "share_pct": round(cnt * 100.0 / total, 1) if total else 0.0,
        }
        for outlet, cnt in outlet_counts.most_common()
    ]

    sorted_props = sorted(props_list, key=lambda p: (p.get("date") or "", p.get("id") or ""), reverse=True)
    recent_items = []
    for p in sorted_props[:MAX_HEMEROTECA_RECENT]:
        recent_items.append({
            "id": p.get("id", ""),
            "date": p.get("date", ""),
            "title": (p.get("headline") or "").strip(),
            "outlet": normalize_outlet(p.get("outlet") or "Archivo prensa"),
            "url": (p.get("url") or "").strip(),
            "barrio_id": p.get("barrio_id", ""),
            "barrio_name": p.get("barrio_name", ""),
            "corridor": p.get("corridor", ""),
            "victims": p.get("victims", 0),
            "fatal": bool(p.get("fatal")),
            "severity": p.get("severity", "minor"),
            "actors": p.get("actors", []),
            "is_atropello": bool(p.get("is_atropello")),
        })

    return {
        "source": "Hemeroteca ciudadana de siniestros OXM (web/data/crashes.geojson)",
        "available": True,
        "total_crashes": total,
        "total_with_url": with_url,
        "fatal_crashes": fatal,
        "vru_crashes": vru,
        "atropellos": atropellos,
        "date_range": {
            "oldest": dates[0] if dates else None,
            "newest": dates[-1] if dates else None,
        },
        "by_year": by_year,
        "by_outlet": by_outlet,
        "recent_items": recent_items,
    }


def atomic_write_json(dest: Path, data: dict) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, dest)


def load_existing_lkg(path: Path):
    if not path.exists():
        return None
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(doc, dict) and isinstance(doc.get("items"), list):
            return doc
    except Exception:
        return None
    return None


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Agregador diario fail-safe de noticias en prensa sobre movilidad en Gijón (OXM)."
    )
    parser.add_argument("--dry-run", action="store_true", help="Ejecuta sin sobrescribir web/data/press_news.json.")
    parser.add_argument("--offline", action="store_true", help="No descarga RSS; actualiza hemeroteca y mantiene LKG.")
    parser.add_argument("--from-dir", type=str, default=None, help="Lee XMLs locales `feed_<id>.xml` desde un directorio.")
    parser.add_argument("--timeout", type=int, default=15, help="Timeout HTTP por fuente en segundos (defecto: 15).")
    parser.add_argument("--output", type=str, default=str(OUTPUT_PATH), help="Ruta JSON de salida.")
    args = parser.parse_args()

    out_path = Path(args.output)
    lkg_doc = load_existing_lkg(out_path)
    now_iso = utc_now_iso()
    hemeroteca = build_hemeroteca_siniestros(CRASHES_GEOJSON_PATH)

    sources_status = []
    candidates = []
    sources_ok = 0

    if args.offline and not args.from_dir:
        for src in RSS_SOURCES:
            sources_status.append({
                "id": src["id"],
                "name": src["name"],
                "type": src["type"],
                "url": src["url"],
                "status": "offline_skipped",
                "http_status": None,
                "raw_items": 0,
                "kept_items": 0,
                "error": None,
            })
        items = list(lkg_doc.get("items", [])) if lkg_doc else []
    else:
        for src in RSS_SOURCES:
            if args.from_dir:
                xml_path = Path(args.from_dir) / f"feed_{src['id']}.xml"
                if xml_path.exists():
                    status, payload, err = 200, xml_path.read_bytes(), None
                else:
                    status, payload, err = None, None, f"Fichero local ausente: {xml_path.name}"
            else:
                status, payload, err = fetch_bytes(src["url"], timeout=args.timeout)

            if err or payload is None:
                sources_status.append({
                    "id": src["id"],
                    "name": src["name"],
                    "type": src["type"],
                    "url": src["url"],
                    "status": "error",
                    "http_status": status,
                    "raw_items": 0,
                    "kept_items": 0,
                    "error": err,
                })
                continue

            try:
                raw_cnt, parsed = parse_rss_items(payload, src)
                sources_ok += 1
                candidates.extend(parsed)
                sources_status.append({
                    "id": src["id"],
                    "name": src["name"],
                    "type": src["type"],
                    "url": src["url"],
                    "status": "ok",
                    "http_status": status,
                    "raw_items": raw_cnt,
                    "kept_items": len(parsed),
                    "error": None,
                })
            except Exception as exc:
                sources_status.append({
                    "id": src["id"],
                    "name": src["name"],
                    "type": src["type"],
                    "url": src["url"],
                    "status": "parse_error",
                    "http_status": status,
                    "raw_items": 0,
                    "kept_items": 0,
                    "error": f"{type(exc).__name__}: {exc}",
                })

        items = deduplicate_items(candidates)

        # Fail-safe LKG: si todas las fuentes RSS fallaron hoy, conservar los ítems previos válidos
        if not items and lkg_doc and lkg_doc.get("items"):
            items = list(lkg_doc["items"])

    cat_counts = Counter(it["category"] for it in items)
    outlet_counts = Counter(it["outlet"] for it in items)
    dates = sorted(it["date"] for it in items if it.get("date"))
    direct_cnt = sum(1 for it in items if it.get("is_direct_link"))

    categories_meta = [
        {
            "id": cid,
            "label": label,
            "count": cat_counts.get(cid, 0),
        }
        for cid, label in CATEGORY_LABELS.items()
    ]

    output_doc = {
        "schema_version": "1.0",
        "generated_at": now_iso,
        "generated_date": now_iso[:10],
        "schedule": SCHEDULE_LABEL,
        "schedule_detail": "Actualización automática 1 vez al día vía GitHub Actions (sin consultas RSS desde el navegador).",
        "sources_status": sources_status,
        "categories": categories_meta,
        "stats": {
            "total_items": len(items),
            "rss_sources_ok": sources_ok,
            "rss_sources_total": len(RSS_SOURCES),
            "by_category": {cid: cat_counts.get(cid, 0) for cid in CATEGORY_LABELS},
            "top_outlets": [
                {"outlet": outlet, "count": cnt}
                for outlet, cnt in outlet_counts.most_common(12)
            ],
            "date_range": {
                "oldest": dates[0] if dates else None,
                "newest": dates[-1] if dates else None,
            },
            "direct_links_count": direct_cnt,
            "direct_links_pct": round(direct_cnt * 100.0 / len(items), 1) if items else 0.0,
        },
        "items": items,
        "hemeroteca_siniestros": hemeroteca,
    }

    print(f"=== OXM PRESS AGGREGATOR · {now_iso} ===")
    for st in sources_status:
        print(
            f"  [{st['status']:15s}] {st['id']:20s} raw={st['raw_items']:3d} kept={st['kept_items']:3d}"
            + (f" err={st['error']}" if st["error"] else "")
        )
    print(
        f"TOTAL DEDUP: {len(items)} noticias ({direct_cnt} enlaces directos, "
        f"{output_doc['stats']['direct_links_pct']}%) | categorías={output_doc['stats']['by_category']}"
    )
    print(
        f"HEMEROTECA OXM: {hemeroteca['total_crashes']} siniestros "
        f"({len(hemeroteca['recent_items'])} recientes exportados, {len(hemeroteca['by_outlet'])} medios)"
    )

    if args.dry_run:
        print("[dry-run] No se escribe en disco.")
        return 0

    atomic_write_json(out_path, output_doc)
    print(f"Escrito correctamente: {out_path} ({out_path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
