#!/usr/bin/env python3
"""
Sincronización continua fail-safe — Dashboard de Movilidad Sostenible de Gijón / Xixón (OXM)
===========================================================================================

Descarga de forma segura (fail-safe) las fuentes vivas declaradas en `data/sources.json`:
  1. Google Sheets de siniestros viales OXM (todas las pestañas anuales configuradas)
  2. Open User Map `oxm.es/abandonados/` (HTML con `var oum_all_locations` + WP REST API)
  3. Mapa KML de campañas de velocidad con radar Bushnell (`velocidad_map.kml`)
  4. Calidad del aire oficial del Ayuntamiento de Gijón / AsturAire (6 estaciones fijas)

Reglas fail-safe:
  - Nunca sobrescribe un fichero en `data/raw/` si no recibe HTTP 200 y supera la
    validación mínima de tamaño y estructura (CSV/JSON/HTML/KML).
  - Guarda un resumen estructurado en `web/data/sync_status.json`.
  - Ejecuta `pipeline/build_data.py` y verifica integridad JSON + contrato `vision_cero`
    + cumplimiento RGPD (0 matrículas en claro y 0 fotos HTTP).
  - Si falla la fase de compilación o verificación, restaura automáticamente la última
    copia válida conocida (last-known-good).

Uso:
  python3 pipeline/sync_live.py              # Sincronización completa + ETL + verificación
  python3 pipeline/sync_live.py --dry-run    # Comprueba descargas sin sobrescribir data/raw/
  python3 pipeline/sync_live.py --offline    # Sin red: valida raw locales + ETL + verificación
"""

import argparse
import csv
from datetime import datetime, timezone
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET


ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT_DIR / "data"
RAW_DIR = DATA_DIR / "raw"
OUT_DIR = ROOT_DIR / "web" / "data"
SOURCES_PATH = DATA_DIR / "sources.json"
BUILD_SCRIPT = ROOT_DIR / "pipeline" / "build_data.py"
SYNC_STATUS_PATH = OUT_DIR / "sync_status.json"

USER_AGENT = "OXM-Dashboard-Sync/1.0 (+https://oxm.es/)"

# Regex RGPD equivalentes a pipeline/build_data.py
ES_PROV_CODES = (
    "VI|AB|AL|AV|BA|PM|IB|BU|CC|CA|CS|CR|CO|CU|GI|GE|GR|GU|SS|HU|LE|LO|LU|MA|MU|"
    "NA|OU|OR|PO|SA|TF|SG|SE|SO|TE|TO|VA|BI|ZA|GC|CE|ML|A|B|C|H|J|L|M|O|P|S|T|V|Z"
)
RE_PLATE_MODERN = re.compile(r"\b\d{4}[-\s]?[BCDFGHJKLMNPRSTVWXYZ]{3}\b", re.IGNORECASE)
RE_PLATE_PROVINCIAL = re.compile(
    rf"\b(?:{ES_PROV_CODES})(?:-\d{{4}}-?[A-Z]{{1,2}}|\s\d{{4}}[-\s][A-Z]{{1,2}})\b"
)


def utc_now_iso():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_sources_registry():
    if SOURCES_PATH.exists():
        return json.loads(SOURCES_PATH.read_text(encoding="utf-8"))
    alt = OUT_DIR / "sources.json"
    if alt.exists():
        return json.loads(alt.read_text(encoding="utf-8"))
    raise FileNotFoundError("No se encontró data/sources.json ni web/data/sources.json")


def fetch_url(url, timeout=25):
    """Descarga una URL devolviendo (http_status, bytes_payload, error_msg)."""
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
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


def atomic_write_bytes(dest: Path, data: bytes):
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, dest)


def validate_csv_crashes(payload: bytes, min_bytes: int):
    if len(payload) < min_bytes:
        return False, f"Tamaño insuficiente ({len(payload)} < {min_bytes} bytes)", 0
    try:
        text = payload.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        return False, f"UTF-8 inválido: {exc}", 0
    rows = [r for r in csv.reader(io.StringIO(text)) if any(c.strip() for c in r)]
    if len(rows) < 20:
        return False, f"Muy pocas filas CSV ({len(rows)} < 20)", len(rows)
    header = " ".join(rows[0]).lower()
    if not any(k in header for k in ("fecha", "titular", "coord")):
        return False, f"Cabecera CSV inesperada: {rows[0][:4]}", len(rows)
    return True, f"CSV válido ({len(rows) - 1} filas)", len(rows) - 1


def validate_abandonados_html(payload: bytes, min_bytes: int = 50000):
    if len(payload) < min_bytes:
        return False, f"HTML demasiado pequeño ({len(payload)} < {min_bytes} bytes)", 0
    text = payload.decode("utf-8", errors="replace")
    m = re.search(r"var\s+oum_all_locations\s*=\s*(\[.*?\]);", text, re.S)
    if not m:
        return False, "No se encontró `var oum_all_locations` en el HTML", 0
    try:
        items = json.loads(m.group(1))
    except json.JSONDecodeError as exc:
        return False, f"JSON inválido en oum_all_locations: {exc}", 0
    if not isinstance(items, list) or len(items) < 100:
        return False, f"Muy pocos marcadores OUM ({len(items) if isinstance(items, list) else 0} < 100)", 0
    return True, f"HTML OUM válido ({len(items)} ubicaciones)", len(items)


def validate_speed_kml(payload: bytes, min_bytes: int = 10000):
    if len(payload) < min_bytes:
        return False, f"KML demasiado pequeño ({len(payload)} < {min_bytes} bytes)", 0
    try:
        root = ET.fromstring(payload)
    except ET.ParseError as exc:
        return False, f"XML/KML inválido: {exc}", 0
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    pms = root.findall(".//k:Placemark", ns)
    if len(pms) < 5:
        return False, f"Muy pocos Placemarks en KML ({len(pms)} < 5)", len(pms)
    return True, f"KML válido ({len(pms)} puntos)", len(pms)


def parse_gijon_air_quality(payload: bytes):
    """
    Normaliza el JSON abierto de calidad del aire del Ayuntamiento de Gijón / AsturAire
    en un resumen compacto por estación (`stations: [{station_key, name, pm10, no2, date}]`).
    """
    try:
        data = json.loads(payload.decode("utf-8", errors="replace"))
    except json.JSONDecodeError as exc:
        return None, f"JSON de calidad del aire inválido: {exc}"

    records = []
    if isinstance(data, list):
        records = data
    elif isinstance(data, dict):
        # Formato habitual opendata.gijon.es: {"calidadairemediaciones": {"calidadairemediacion": [...]}}
        for v in data.values():
            if isinstance(v, list):
                records = v
                break
            if isinstance(v, dict):
                for inner in v.values():
                    if isinstance(inner, list):
                        records = inner
                        break
            if records:
                break

    if not records:
        return None, "Sin registros de estaciones en el JSON recibido"

    latest_by_station = {}
    for rec in records:
        if not isinstance(rec, dict):
            continue
        name = str(
            rec.get("titulo")
            or rec.get("estacion")
            or rec.get("station")
            or rec.get("nombre")
            or ""
        ).strip()
        if not name:
            continue
        key = name.lower()
        pm10 = rec.get("pm10")
        no2 = rec.get("no2")
        try:
            pm10_val = float(pm10) if pm10 not in (None, "", "null") else None
        except (TypeError, ValueError):
            pm10_val = None
        try:
            no2_val = float(no2) if no2 not in (None, "", "null") else None
        except (TypeError, ValueError):
            no2_val = None

        if pm10_val is None and no2_val is None:
            continue
        # Conserva la entrada más reciente por estación
        latest_by_station[key] = {
            "station_key": key,
            "name": name,
            "pm10": round(pm10_val, 1) if pm10_val is not None else None,
            "no2": round(no2_val, 1) if no2_val is not None else None,
            "fecha": rec.get("fecha") or rec.get("fecha_solar") or "",
        }

    if not latest_by_station:
        return None, "No se encontraron lecturas numéricas válidas de PM10/NO2"

    normalized = {
        "fetched_at": utc_now_iso(),
        "source": "Ayuntamiento de Gijón / AsturAire",
        "stations": list(latest_by_station.values()),
    }
    return normalized, f"{len(normalized['stations'])} estaciones con lecturas válidas"


def sync_single_file(source_id, label, url, dest: Path, validator, *, offline=False, dry_run=False, timeout=25):
    exists_lkg = dest.exists() and dest.stat().st_size > 0
    lkg_bytes = dest.stat().st_size if exists_lkg else 0

    if offline:
        if not exists_lkg:
            return {
                "id": source_id,
                "label": label,
                "target": str(dest.relative_to(ROOT_DIR)),
                "status": "missing_offline",
                "http_status": None,
                "bytes": 0,
                "records": 0,
                "message": "Modo offline: fichero local ausente (opcional si no es obligatorio).",
            }
        ok, msg, count = validator(dest.read_bytes())
        return {
            "id": source_id,
            "label": label,
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "offline_lkg_ok" if ok else "offline_lkg_warn",
            "http_status": None,
            "bytes": lkg_bytes,
            "records": count,
            "message": f"Modo offline (last-known-good): {msg}",
        }

    http_status, payload, err = fetch_url(url, timeout=timeout)
    if err or payload is None:
        return {
            "id": source_id,
            "label": label,
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "kept_lkg" if exists_lkg else "unavailable",
            "http_status": http_status,
            "bytes": lkg_bytes,
            "records": 0,
            "message": f"Fallo descarga ({err}); se mantiene last-known-good." if exists_lkg else f"Fallo descarga ({err}); sin copia previa.",
        }

    ok, msg, count = validator(payload)
    if not ok:
        return {
            "id": source_id,
            "label": label,
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "kept_lkg_validation_failed" if exists_lkg else "validation_failed",
            "http_status": http_status,
            "bytes": lkg_bytes,
            "records": count,
            "message": f"Validación fallida ({msg}); no se sobrescribe last-known-good.",
        }

    if dry_run:
        return {
            "id": source_id,
            "label": label,
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "dry_run_valid",
            "http_status": http_status,
            "bytes": len(payload),
            "records": count,
            "message": f"[dry-run] Validado correctamente ({msg}); no se escribe en disco.",
        }

    atomic_write_bytes(dest, payload)
    return {
        "id": source_id,
        "label": label,
        "target": str(dest.relative_to(ROOT_DIR)),
        "status": "updated",
        "http_status": http_status,
        "bytes": len(payload),
        "records": count,
        "message": f"Actualizado correctamente: {msg}",
    }


def sync_oum_wp_api(api_base_url, dest: Path, *, offline=False, dry_run=False, timeout=25):
    exists_lkg = dest.exists() and dest.stat().st_size > 0
    lkg_bytes = dest.stat().st_size if exists_lkg else 0

    if offline:
        if not exists_lkg:
            return {
                "id": "oxm-oum-wp-api",
                "label": "WP REST API oum-location (oxm.es)",
                "target": str(dest.relative_to(ROOT_DIR)),
                "status": "missing_offline",
                "http_status": None,
                "bytes": 0,
                "records": 0,
                "message": "Modo offline: falta data/raw/oum_locations.json.",
            }
        try:
            items = json.loads(dest.read_text(encoding="utf-8"))
            ok = isinstance(items, list) and len(items) >= 200
            return {
                "id": "oxm-oum-wp-api",
                "label": "WP REST API oum-location (oxm.es)",
                "target": str(dest.relative_to(ROOT_DIR)),
                "status": "offline_lkg_ok" if ok else "offline_lkg_warn",
                "http_status": None,
                "bytes": lkg_bytes,
                "records": len(items) if isinstance(items, list) else 0,
                "message": f"Modo offline (last-known-good): {len(items)} registros OUM",
            }
        except Exception as exc:
            return {
                "id": "oxm-oum-wp-api",
                "label": "WP REST API oum-location (oxm.es)",
                "target": str(dest.relative_to(ROOT_DIR)),
                "status": "offline_lkg_warn",
                "http_status": None,
                "bytes": lkg_bytes,
                "records": 0,
                "message": f"JSON local inválido: {exc}",
            }

    out = []
    page = 1
    last_status = 200
    while page <= 25:
        sep = "&" if "?" in api_base_url else "?"
        url = f"{api_base_url}{sep}page={page}"
        status, payload, err = fetch_url(url, timeout=timeout)
        last_status = status
        if err or payload is None:
            if page > 1 and status == 400:
                break
            return {
                "id": "oxm-oum-wp-api",
                "label": "WP REST API oum-location (oxm.es)",
                "target": str(dest.relative_to(ROOT_DIR)),
                "status": "kept_lkg" if exists_lkg else "unavailable",
                "http_status": status,
                "bytes": lkg_bytes,
                "records": 0,
                "message": f"Error en página {page} ({err}); se mantiene last-known-good.",
            }
        try:
            batch = json.loads(payload.decode("utf-8"))
        except json.JSONDecodeError as exc:
            return {
                "id": "oxm-oum-wp-api",
                "label": "WP REST API oum-location (oxm.es)",
                "target": str(dest.relative_to(ROOT_DIR)),
                "status": "kept_lkg_validation_failed" if exists_lkg else "validation_failed",
                "http_status": status,
                "bytes": lkg_bytes,
                "records": 0,
                "message": f"JSON inválido en página {page} ({exc}); se mantiene last-known-good.",
            }
        if not isinstance(batch, list) or not batch:
            break
        out.extend(batch)
        if len(batch) < 100:
            break
        page += 1

    if len(out) < 200:
        return {
            "id": "oxm-oum-wp-api",
            "label": "WP REST API oum-location (oxm.es)",
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "kept_lkg_validation_failed" if exists_lkg else "validation_failed",
            "http_status": last_status,
            "bytes": lkg_bytes,
            "records": len(out),
            "message": f"Solo {len(out)} registros (<200 mínimo); no se sobrescribe last-known-good.",
        }

    encoded = json.dumps(out, ensure_ascii=False).encode("utf-8")
    if dry_run:
        return {
            "id": "oxm-oum-wp-api",
            "label": "WP REST API oum-location (oxm.es)",
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "dry_run_valid",
            "http_status": last_status,
            "bytes": len(encoded),
            "records": len(out),
            "message": f"[dry-run] {len(out)} registros OUM validados; no se escribe en disco.",
        }

    atomic_write_bytes(dest, encoded)
    return {
        "id": "oxm-oum-wp-api",
        "label": "WP REST API oum-location (oxm.es)",
        "target": str(dest.relative_to(ROOT_DIR)),
        "status": "updated",
        "http_status": last_status,
        "bytes": len(encoded),
        "records": len(out),
        "message": f"Actualizado correctamente ({len(out)} registros OUM en {page} páginas).",
    }


def sync_air_quality(endpoint, dest: Path, *, offline=False, dry_run=False, timeout=25):
    exists_lkg = dest.exists() and dest.stat().st_size > 0
    lkg_bytes = dest.stat().st_size if exists_lkg else 0

    if offline:
        if exists_lkg:
            try:
                doc = json.loads(dest.read_text(encoding="utf-8"))
                n_st = len(doc.get("stations", [])) if isinstance(doc, dict) else 0
                return {
                    "id": "gijon-air-asturaire",
                    "label": "Calidad del aire Ayto. Gijón / AsturAire",
                    "target": str(dest.relative_to(ROOT_DIR)),
                    "status": "offline_lkg_ok",
                    "http_status": None,
                    "bytes": lkg_bytes,
                    "records": n_st,
                    "message": f"Modo offline (last-known-good): {n_st} estaciones guardadas.",
                }
            except Exception:
                pass
        return {
            "id": "gijon-air-asturaire",
            "label": "Calidad del aire Ayto. Gijón / AsturAire",
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "offline_reference_fallback",
            "http_status": None,
            "bytes": 0,
            "records": 6,
            "message": "Modo offline: se mantienen las 6 estaciones con medias de referencia en osm_layers.geojson.",
        }

    status, payload, err = fetch_url(endpoint, timeout=timeout)
    if err or payload is None:
        return {
            "id": "gijon-air-asturaire",
            "label": "Calidad del aire Ayto. Gijón / AsturAire",
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "kept_lkg" if exists_lkg else "reference_fallback",
            "http_status": status,
            "bytes": lkg_bytes,
            "records": 0,
            "message": f"Portal municipal no disponible ({err}); se conservan valores previos/referencia.",
        }

    normalized, msg = parse_gijon_air_quality(payload)
    if not normalized:
        return {
            "id": "gijon-air-asturaire",
            "label": "Calidad del aire Ayto. Gijón / AsturAire",
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "kept_lkg_validation_failed" if exists_lkg else "reference_fallback",
            "http_status": status,
            "bytes": lkg_bytes,
            "records": 0,
            "message": f"Respuesta no normalizable ({msg}); se conservan valores previos/referencia.",
        }

    encoded = (json.dumps(normalized, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if dry_run:
        return {
            "id": "gijon-air-asturaire",
            "label": "Calidad del aire Ayto. Gijón / AsturAire",
            "target": str(dest.relative_to(ROOT_DIR)),
            "status": "dry_run_valid",
            "http_status": status,
            "bytes": len(encoded),
            "records": len(normalized["stations"]),
            "message": f"[dry-run] {msg}; no se escribe en disco.",
        }

    atomic_write_bytes(dest, encoded)
    return {
        "id": "gijon-air-asturaire",
        "label": "Calidad del aire Ayto. Gijón / AsturAire",
        "target": str(dest.relative_to(ROOT_DIR)),
        "status": "updated",
        "http_status": status,
        "bytes": len(encoded),
        "records": len(normalized["stations"]),
        "message": f"Actualizado correctamente: {msg}",
    }


def verify_generated_outputs():
    """Valida todos los JSON/GeoJSON de web/data/, el bloque vision_cero y RGPD."""
    required_files = [
        "crashes.geojson",
        "abandoned.geojson",
        "speed.geojson",
        "osm_layers.geojson",
        "aparcabicis.geojson",
        "bus_stops.geojson",
        "guppy_points.geojson",
        "parkings_gijon.geojson",
        "barrios_summary.json",
        "dashboard_metrics.json",
        "qa_report.json",
        "sources.json",
    ]
    checked = {}
    for name in required_files:
        p = OUT_DIR / name
        if not p.exists() or p.stat().st_size < 100:
            raise AssertionError(f"Fichero ausente o vacío: {name}")
        checked[name] = json.loads(p.read_text(encoding="utf-8"))

    # Umbrales mínimos de sanidad (P0-2) para impedir salidas vacías o truncadas
    crashes_n = len(checked["crashes.geojson"].get("features", []))
    abandoned_n = len(checked["abandoned.geojson"].get("features", []))
    osm_total_n = len(checked["osm_layers.geojson"].get("features", []))
    guppy_n = len(checked["guppy_points.geojson"].get("features", []))
    parkings_n = len(checked["parkings_gijon.geojson"].get("features", []))
    if crashes_n < 300:
        raise AssertionError(f"Umbral mínimo de sanidad fallido: crashes.geojson tiene {crashes_n} (< 300)")
    if abandoned_n < 150:
        raise AssertionError(f"Umbral mínimo de sanidad fallido: abandoned.geojson tiene {abandoned_n} (< 150)")
    if osm_total_n < 250:
        raise AssertionError(f"Umbral mínimo de sanidad fallido: osm_layers.geojson tiene {osm_total_n} (< 250)")
    if guppy_n < 25:
        raise AssertionError(f"Umbral mínimo de sanidad fallido: guppy_points.geojson tiene {guppy_n} (< 25)")
    if parkings_n < 50:
        raise AssertionError(f"Umbral mínimo de sanidad fallido: parkings_gijon.geojson tiene {parkings_n} (< 50)")

    press_news_n = None
    press_path = OUT_DIR / "press_news.json"
    if press_path.exists():
        press_doc = json.loads(press_path.read_text(encoding="utf-8"))
        press_news_n = len(press_doc.get("items", []))
        if press_news_n < 10:
            raise AssertionError(f"Umbral mínimo de sanidad fallido: press_news.json tiene {press_news_n} noticias (< 10)")

    # Validar bloque vision_cero en dashboard_metrics.json
    metrics = checked["dashboard_metrics.json"]
    if "vision_cero" not in metrics:
        raise AssertionError("dashboard_metrics.json no contiene el bloque `vision_cero`")
    vc = metrics["vision_cero"]
    required_vc_keys = [
        "concept",
        "scorecard",
        "dgt_series",
        "dgt_2025_context",
        "fatalities_by_year",
        "fatalities_by_profile",
        "fatal_events",
        "speed_survival_curve",
        "speed_campaigns",
        "press_vs_reality",
        "headline_clinic",
    ]
    missing_vc = [k for k in required_vc_keys if k not in vc]
    if missing_vc:
        raise AssertionError(f"Faltan claves en vision_cero: {missing_vc}")

    # Validar serie consolidada DGT 2023–2025 y contexto DGT 2025
    dgt_cs = metrics.get("dgt_consolidated_series") or {}
    if not isinstance(dgt_cs.get("series"), list) or len(dgt_cs["series"]) != 4:
        raise AssertionError("dashboard_metrics.json no contiene `dgt_consolidated_series.series` (4 años 2023–2026)")
    if dgt_cs.get("summary", {}).get("latest_dgt_crashes") != 676:
        raise AssertionError("`dgt_consolidated_series.summary.latest_dgt_crashes` debe ser 676")
    dgt_ctx = metrics.get("dgt_2025_context") or {}
    if dgt_ctx.get("spain_urban", {}).get("victims_crashes") != 67616 or dgt_ctx.get("asturias", {}).get("urban_pedestrian_fatalities") != 9:
        raise AssertionError("Faltan cifras verificadas en `dgt_2025_context`")

    # Validar bloques caminar_2026 y noise_map_2022 + short_note en pulse_kpis
    if "caminar_2026" not in metrics:
        raise AssertionError("dashboard_metrics.json no contiene el bloque `caminar_2026`")
    c26 = metrics["caminar_2026"]
    for k in ("meta", "five_axes", "ratings", "questions", "instagram_inventory", "sample_profile"):
        if k not in c26:
            raise AssertionError(f"Falta clave `{k}` en caminar_2026")
    if "noise_map_2022" not in metrics:
        raise AssertionError("dashboard_metrics.json no contiene el bloque `noise_map_2022`")
    nm22 = metrics["noise_map_2022"]
    for k in ("meta", "summary", "lden_bands", "lnight_bands", "critical_corridors", "sources_evaluated"):
        if k not in nm22:
            raise AssertionError(f"Falta clave `{k}` en noise_map_2022")
    # Validar bloque public_transport (incl. shared_mobility v7)
    if "public_transport" not in metrics:
        raise AssertionError("dashboard_metrics.json no contiene el bloque `public_transport`")
    pt = metrics["public_transport"]
    for k in ("meta", "emtusa", "gijonbici_2025", "aparcabicis", "rail", "shared_mobility"):
        if k not in pt:
            raise AssertionError(f"Falta clave `{k}` en public_transport")
    if pt["emtusa"]["summary"].get("viajeros_2025") != 23526491:
        raise AssertionError("`public_transport.emtusa.summary.viajeros_2025` debe ser 23526491")
    if pt["gijonbici_2025"]["summary"].get("trips_2025") != 456325:
        raise AssertionError("`public_transport.gijonbici_2025.summary.trips_2025` debe ser 456325")
    if len(pt["rail"].get("stations", [])) != 11:
        raise AssertionError("`public_transport.rail.stations` debe contener las 11 estaciones/apeaderos de Gijón")
    sm = pt["shared_mobility"]
    if "guppy" not in sm or "vmp_movivia_hoppy" not in sm:
        raise AssertionError("`public_transport.shared_mobility` debe contener `guppy` y `vmp_movivia_hoppy`")

    # Validar bloques v7: private_vehicle y fixed_radars_summary
    if "private_vehicle" not in metrics:
        raise AssertionError("dashboard_metrics.json no contiene el bloque `private_vehicle`")
    pv = metrics["private_vehicle"]
    for k in ("meta", "fleet_padron", "parking_supply", "ora_regulated_parking", "special_parking_and_ev", "oxm_externalities_crossref", "transparency_gaps"):
        if k not in pv:
            raise AssertionError(f"Falta clave `{k}` en private_vehicle")
    if pv["fleet_padron"]["breakdown_2025"].get("turismos") != 122971:
        raise AssertionError("`private_vehicle.fleet_padron.breakdown_2025.turismos` debe ser 122971")

    if "fixed_radars_summary" not in metrics:
        raise AssertionError("dashboard_metrics.json no contiene el bloque `fixed_radars_summary`")
    fr = metrics["fixed_radars_summary"]
    if fr.get("total_systems") != 26:
        raise AssertionError(f"`fixed_radars_summary.total_systems` debe ser 26, encontrado {fr.get('total_systems')}")

    for kpi in metrics.get("pulse_kpis", []):
        if not kpi.get("short_note"):
            raise AssertionError(f"KPI `{kpi.get('id')}` sin `short_note`")

    osm_feats = checked["osm_layers.geojson"]["features"]
    layer_counts = {}
    for f in osm_feats:
        lname = f.get("properties", {}).get("layer")
        layer_counts[lname] = layer_counts.get(lname, 0) + 1
    expected_layers = {
        "noise_corridor": 18,
        "bike_gap": 4,
        "zbe": 1,
        "metrotren": 7,
        "metrotren_tunnel": 2,
        "rail_line": 2,
        "rail_station": 11,
        "bus_lane": 5,
        "gijonbici": 47,
        "fixed_radar": 25,
        "fixed_radar_section": 1,
        "barrio_zone": 46,
        "greenway": 6,
        "place_marker": 1,
    }
    for lname, exp_n in expected_layers.items():
        if layer_counts.get(lname, 0) != exp_n:
            raise AssertionError(f"Esperados {exp_n} `{lname}` en osm_layers.geojson, encontrados {layer_counts.get(lname, 0)}")

    # Validar 46 zonas reales (24 urbanas + Somió + 21 parroquias), población y asignación espacial periurbana
    bs = checked["barrios_summary.json"]
    zones = {z["id"]: z for z in bs.get("barrios", [])}
    sc = bs.get("summary_counts") or {}
    if len(zones) != 46 or sc.get("total_zones") != 46 or sc.get("urban_count") != 24 or sc.get("periurban_rural_count") != 22:
        raise AssertionError(f"barrios_summary.json debe tener 46 zonas (24 urbanas + 22 periurbanas/rurales): {len(zones)}")
    if sum(1 for z in zones.values() if z["zone_type"] == "urbano") != 24:
        raise AssertionError("Deben existir 24 zonas `urbano`")
    for z in zones.values():
        if z["zone_type"] == "urbano" and not isinstance(z["atlas_score"], int):
            raise AssertionError(f"Zona urbana {z['id']} sin atlas_score entero")
        if z["zone_type"] != "urbano" and z["atlas_score"] is not None:
            raise AssertionError(f"Zona {z['id']} no urbana con atlas_score inventado")
    vega = zones.get("vega-la-camocha")
    if not vega or vega["population"] != 3466 or vega["atlas_score"] is not None:
        raise AssertionError("vega-la-camocha debe tener population=3466 y atlas_score=null")
    if zones["somio"]["population"] != 6216:
        raise AssertionError("somio debe tener population=6216 (Padrón municipal id=153)")
    if not {"L16", "B4"} <= {l["code"] for l in vega["emtusa_lines"]}:
        raise AssertionError("vega-la-camocha debe tener las líneas EMTUSA L16 y B4")
    if vega["aparcabicis_count"] < 4:
        raise AssertionError("vega-la-camocha debe tener >=4 aparcabicis")
    gw_total = sum(f["properties"]["length_km"] for f in osm_feats if f.get("properties", {}).get("layer") == "greenway")
    if abs(gw_total - sc.get("greenways_total_km", -1)) > 0.01:
        raise AssertionError("greenways_total_km no coincide con la suma de length_km de las sendas")
    gijonbici_cab = [
        f["properties"]["name"] for f in osm_feats
        if f.get("properties", {}).get("layer") == "gijonbici" and f["properties"].get("barrio_id") == "cabuenes"
    ]
    if "Hospital de Cabueñes" not in gijonbici_cab:
        raise AssertionError("La estación GijónBici «Hospital de Cabueñes» debe asignarse a `cabuenes`")

    aparcabicis_n = len(checked["aparcabicis.geojson"]["features"])
    bus_stops_n = len(checked["bus_stops.geojson"]["features"])
    if aparcabicis_n < 200:
        raise AssertionError(f"Pocos aparcabicis en aparcabicis.geojson ({aparcabicis_n})")
    if bus_stops_n != 537:
        raise AssertionError(f"Esperadas 537 paradas en bus_stops.geojson, encontradas {bus_stops_n}")

    # Validar RGPD + HTTPS en abandoned.geojson
    ab_txt = (OUT_DIR / "abandoned.geojson").read_text(encoding="utf-8")
    leaked_modern = RE_PLATE_MODERN.findall(ab_txt)
    leaked_prov = RE_PLATE_PROVINCIAL.findall(ab_txt)
    if leaked_modern or leaked_prov:
        raise AssertionError(f"Fuga RGPD detectada: modern={leaked_modern}, prov={leaked_prov}")
    if '"http://oxm.es' in ab_txt:
        raise AssertionError("Se encontró URL de fotografía http://oxm.es sin actualizar a https://")

    return {
        "ok": True,
        "files_verified": len(required_files),
        "crashes_features": crashes_n,
        "abandoned_features": abandoned_n,
        "speed_features": len(checked["speed.geojson"]["features"]),
        "osm_layers_features": osm_total_n,
        "vision_cero_fatal_events": len(vc["fatal_events"]),
        "vision_cero_fatalities": sum(x["count"] for x in vc["fatalities_by_year"]),
        "caminar_2026_survey": c26["meta"]["n_survey"],
        "caminar_2026_inventory": c26["meta"]["n_inventory"],
        "noise_corridors_features": layer_counts["noise_corridor"],
        "gijonbici_official_stations": layer_counts["gijonbici"],
        "rail_stations_features": layer_counts["rail_station"],
        "fixed_radar_points": layer_counts["fixed_radar"],
        "fixed_radar_sections": layer_counts["fixed_radar_section"],
        "aparcabicis_features": aparcabicis_n,
        "bus_stops_features": bus_stops_n,
        "guppy_points_features": guppy_n,
        "parkings_gijon_features": parkings_n,
        "press_news_items": press_news_n,
        "zones_real_polygons": len(zones),
        "greenways_km": round(gw_total, 2),
        "rgpd_plates_in_clear": 0,
        "http_photos_remaining": 0,
    }


def main():
    parser = argparse.ArgumentParser(
        description="Sincronización fail-safe de fuentes vivas OXM + compilación ETL."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Valida las descargas sin sobrescribir data/raw/ ni modificar web/data/.",
    )
    parser.add_argument(
        "--offline",
        action="store_true",
        help="No realiza peticiones de red; valida los ficheros locales en data/raw/ y ejecuta build_data.py.",
    )
    parser.add_argument(
        "--skip-build",
        action="store_true",
        help="Omite la ejecución final de pipeline/build_data.py.",
    )
    parser.add_argument(
        "--timeout",
        type=int,
        default=25,
        help="Timeout HTTP en segundos por petición (por defecto: 25).",
    )
    args = parser.parse_args()

    registry = load_sources_registry()
    freq_by_id = {s["id"]: s for s in registry.get("frequent_auto", [])}
    curated_by_id = {s["id"]: s for s in registry.get("curated_periodic", [])}

    mode = "offline" if args.offline else ("dry-run" if args.dry_run else "live")
    print(f"=== OXM SYNC LIVE ({mode.upper()}) · {utc_now_iso()} ===")

    # Snapshot last-known-good para rollback automático si falla build_data.py
    lkg_tmp = Path(tempfile.mkdtemp(prefix="oxm_lkg_"))
    lkg_raw = lkg_tmp / "raw"
    lkg_out = lkg_tmp / "out"
    if RAW_DIR.exists():
        shutil.copytree(RAW_DIR, lkg_raw)
    if OUT_DIR.exists():
        shutil.copytree(OUT_DIR, lkg_out)

    results = []

    try:
        # 1. Google Sheets Siniestros OXM (todas las pestañas configuradas en sources.json)
        sheets_src = freq_by_id["oxm-siniestros-sheets"]
        sheet_id = sheets_src["sheet_id"]
        for tab in sheets_src.get("tabs", []):
            yr = tab["year"]
            gid = tab["gid"]
            min_bytes = int(tab.get("min_bytes", 10000))
            dest = ROOT_DIR / tab["raw_file"]
            url = f"https://docs.google.com/spreadsheets/d/{sheet_id}/export?format=csv&gid={gid}"
            res = sync_single_file(
                source_id=f"siniestros-{yr}",
                label=f"Google Sheets Siniestros OXM ({yr})",
                url=url,
                dest=dest,
                validator=lambda data, mb=min_bytes: validate_csv_crashes(data, mb),
                offline=args.offline,
                dry_run=args.dry_run,
                timeout=args.timeout,
            )
            results.append(res)

        # 2. Open User Map — Vehículos abandonados (HTML + WP REST API)
        oum_src = freq_by_id["oxm-abandonados-oum"]
        results.append(
            sync_single_file(
                source_id="oxm-abandonados-html",
                label="Open User Map HTML (oxm.es/abandonados/)",
                url=oum_src["endpoint"],
                dest=RAW_DIR / "abandonados.html",
                validator=validate_abandonados_html,
                offline=args.offline,
                dry_run=args.dry_run,
                timeout=args.timeout,
            )
        )
        results.append(
            sync_oum_wp_api(
                api_base_url=oum_src["api_endpoint"],
                dest=RAW_DIR / "oum_locations.json",
                offline=args.offline,
                dry_run=args.dry_run,
                timeout=args.timeout,
            )
        )

        # 3. Mapa KML de velocidad Bushnell (rescate fail-safe)
        speed_src = curated_by_id.get("oxm-speed-bushnell")
        if speed_src and speed_src.get("endpoint"):
            results.append(
                sync_single_file(
                    source_id="oxm-speed-kml",
                    label="Mapa KML Velocidad Bushnell (OXM)",
                    url=speed_src["endpoint"],
                    dest=RAW_DIR / "velocidad_map.kml",
                    validator=validate_speed_kml,
                    offline=args.offline,
                    dry_run=args.dry_run,
                    timeout=args.timeout,
                )
            )

        # 4. Calidad del aire Ayuntamiento Gijón / AsturAire
        air_src = freq_by_id.get("gijon-air-asturaire")
        if air_src and air_src.get("endpoint"):
            results.append(
                sync_air_quality(
                    endpoint=air_src["endpoint"],
                    dest=RAW_DIR / "air_quality_gijon.json",
                    offline=args.offline,
                    dry_run=args.dry_run,
                    timeout=args.timeout,
                )
            )

        for r in results:
            print(f"  [{r['status']:26s}] {r['id']:22s} → {r['message']}")

        # 5. Ejecutar pipeline/build_data.py (salvo --skip-build o --dry-run sin --offline)
        build_verification = None
        run_build = (not args.skip_build) and (not args.dry_run)
        if run_build:
            print("\nEjecutando pipeline/build_data.py ...")
            subprocess.run([sys.executable, str(BUILD_SCRIPT)], check=True, cwd=str(ROOT_DIR))
            build_verification = verify_generated_outputs()
            print(
                f"VERIFICACIÓN OK: {build_verification['files_verified']} ficheros JSON/GeoJSON válidos, "
                f"vision_cero ({build_verification['vision_cero_fatalities']} fallecidos / "
                f"{build_verification['vision_cero_fatal_events']} siniestros), "
                f"{build_verification['rgpd_plates_in_clear']} matrículas en claro."
            )

        # 6. Escribir registro de estado en web/data/sync_status.json (excepto dry-run puro)
        updated_cnt = sum(1 for r in results if r["status"] == "updated")
        ok_statuses = {"updated", "offline_lkg_ok", "offline_reference_fallback", "dry_run_valid"}
        fallback_cnt = sum(1 for r in results if r["status"] not in ok_statuses)
        status_doc = {
            "synced_at": utc_now_iso(),
            "mode": mode,
            "dry_run": args.dry_run,
            "offline": args.offline,
            "overall_status": "ok" if (build_verification is None or build_verification["ok"]) else "error",
            "summary": {
                "sources_checked": len(results),
                "sources_updated": updated_cnt,
                "sources_fallback_lkg": fallback_cnt,
            },
            "sources": results,
            "build_verification": build_verification,
        }

        if not args.dry_run:
            OUT_DIR.mkdir(parents=True, exist_ok=True)
            SYNC_STATUS_PATH.write_text(
                json.dumps(status_doc, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            print(f"Estado registrado en {SYNC_STATUS_PATH.relative_to(ROOT_DIR)}")
        else:
            print("[dry-run] No se modificó data/raw/ ni web/data/.")

    except Exception as exc:
        print(f"ERROR en sync_live.py: {exc}", file=sys.stderr)
        print("Restaurando copia last-known-good...", file=sys.stderr)
        if lkg_raw.exists():
            shutil.rmtree(RAW_DIR, ignore_errors=True)
            shutil.copytree(lkg_raw, RAW_DIR)
        if lkg_out.exists():
            shutil.rmtree(OUT_DIR, ignore_errors=True)
            shutil.copytree(lkg_out, OUT_DIR)
        raise
    finally:
        shutil.rmtree(lkg_tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
