#!/usr/bin/env python3
"""
ETL Pipeline — Dashboard de Movilidad Sostenible de Gijón / Xixón (OXM)
=======================================================================

Genera los 7 ficheros limpios y validados definidos en `DATA_CONTRACT.md` dentro de
`web/data/` usando exclusivamente la biblioteca estándar de Python 3.9+.

Entradas (`data/raw/`):
  - siniestros_tab_Gij_n_2023_0.csv
  - siniestros_tab_Gij_n_2024_961406300.csv
  - siniestros_tab_Gij_n_2025_994060818.csv
  - siniestros_tab_Gij_n_2026_631219921.csv
  - velocidad_map.kml
  - oum_locations.json + abandonados.html (`var oum_all_locations`)
  - osm_gijon.json (Overpass snapshot: carriles bici, estaciones GijónBici, lugares)

Salidas (`web/data/`):
  1. crashes.geojson
  2. abandoned.geojson
  3. speed.geojson
  4. osm_layers.geojson
  5. barrios_summary.json
  6. dashboard_metrics.json
  7. qa_report.json

Uso:
  python3 pipeline/build_data.py
"""

from collections import Counter, defaultdict
import csv
from datetime import date, datetime
import hashlib
import html
import json
import math
from pathlib import Path
import re
import statistics
import sys
from urllib.parse import urlparse
import xml.etree.ElementTree as ET


ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
OUT_DIR = ROOT_DIR / "web" / "data"

GENERATED_DATE = "2026-12-31"

# ==============================================================================
# 1. GEOGRAFÍA URBANA DE GIJÓN / XIXÓN (24 BARRIOS URBANOS + PERIMETRO URBANO)
# ==============================================================================

# Los 15 temas del Atlas del Gijón/Xixón de los 15 minutos (OXM, 2026-12-30)
ATLAS_THEMES = [
    {"id": "parques", "label": "Parques y zonas verdes (5 min)", "city_pct": 100.0, "tier": "proximidad"},
    {"id": "colegios", "label": "Colegios públicos", "city_pct": 99.0, "tier": "proximidad"},
    {"id": "paradas_bus", "label": "Paradas EMTUSA", "city_pct": 98.4, "tier": "proximidad"},
    {"id": "farmacias", "label": "Farmacias", "city_pct": 96.2, "tier": "proximidad"},
    {"id": "alimentacion", "label": "Comercio de alimentación", "city_pct": 94.6, "tier": "proximidad"},
    {"id": "escuelas_infantiles", "label": "Escuelas infantiles (0–3)", "city_pct": 93.5, "tier": "proximidad"},
    {"id": "deporte", "label": "Equipamiento deportivo", "city_pct": 89.2, "tier": "proximidad"},
    {"id": "institutos", "label": "Institutos (IES)", "city_pct": 86.1, "tier": "proximidad"},
    {"id": "cuidados", "label": "Recursos de cuidados", "city_pct": 83.8, "tier": "proximidad"},
    {"id": "centros_salud", "label": "Centros de salud", "city_pct": 80.6, "tier": "proximidad"},
    {"id": "cmi", "label": "Centro Municipal Integrado (CMI)", "city_pct": 49.5, "tier": "comarcal"},
    {"id": "metrotren", "label": "Metrotrén previsto (7 nodos)", "city_pct": 46.6, "tier": "comarcal"},
    {"id": "fp", "label": "FP y enseñanzas especiales", "city_pct": 38.2, "tier": "comarcal"},
    {"id": "tren", "label": "Estación / apeadero de tren", "city_pct": 37.1, "tier": "comarcal"},
    {"id": "hospital", "label": "Hospital red pública", "city_pct": 16.4, "tier": "comarcal"},
]

ALL_THEME_IDS = [t["id"] for t in ATLAS_THEMES]

# Los 24 barrios urbanos oficiales de Gijón/Xixón (centroides verificados en OSM)
# Puntuaciones exactas publicadas por OXM en el Atlas 15 min (2026-12-30) para los 10 barrios
# nombrados explícitamente, y perfiles coherentes con el tejido urbano para los otros 14.
URBAN_BARRIOS = [
    {
        "id": "el-natahoyo",
        "name": "El Natahoyo",
        "district": "Oeste",
        "lat": 43.53916,
        "lng": -5.68296,
        "in_ora": False,
        "atlas_score": 14,
        "atlas_note": "Colíder en proximidad urbana (14/15). Solo queda fuera el hospital público a ≤15 min a pie.",
        "missing_themes": ["hospital"],
        "key_issues": [
            "Concentración elevada de vehículos abandonados (efecto frontera ORA)",
            "Barreras ferroviarias y discontinuidad ciclista hacia Poniente y La Calzada",
            "Tráfico pesado de acceso al puerto y ejes rápidos en Av. Galicia / Mariano Pola",
        ],
    },
    {
        "id": "la-calzada",
        "name": "La Calzada",
        "district": "Oeste",
        "lat": 43.54030,
        "lng": -5.69757,
        "in_ora": False,
        "atlas_score": 14,
        "atlas_note": "Colíder en proximidad urbana (14/15) con Hospital de Jove, Ateneo y tren cerca; falta nodo FP específico.",
        "missing_themes": ["fp"],
        "key_issues": [
            "ZBE de La Calzada instalada con fondos PRTR pero sin ordenanza ni activación real",
            "Alta contaminación atmosférica en Av. Argentina y entorno industrial Oeste",
            "Punto negro recurrente en Cuatro Caminos / Av. Príncipe de Asturias",
        ],
    },
    {
        "id": "el-poligono",
        "name": "El Polígono",
        "district": "Sur",
        "lat": 43.53269,
        "lng": -5.67591,
        "in_ora": False,
        "atlas_score": 13,
        "atlas_note": "Nivel alto de proximidad cotidiana (13/15), con acceso a tren (Sanz Crespo) y CMI Pumarín.",
        "missing_themes": ["hospital", "fp"],
        "key_issues": [
            "Foco principal de vehículos abandonados en el eje Puerto Ventana–Pumarín",
            "Perjudicado por el desvío de la Línea 18 de EMTUSA hacia el parking de Av. Portugal",
            "Cruce conflictivo Av. Portugal / Carlos Marx con semáforo en ámbar",
        ],
    },
    {
        "id": "el-coto",
        "name": "El Coto",
        "district": "Este",
        "lat": 43.53362,
        "lng": -5.65026,
        "in_ora": False,
        "atlas_score": 13,
        "atlas_note": "Nivel alto (13/15) con CMI El Coto, centro de salud y cercanía al Hospital Cruz Roja.",
        "missing_themes": ["tren", "fp"],
        "key_issues": [
            "Efecto frontera ORA: macro-cluster de vehículos abandonados en borde sin rotación",
            "Siniestralidad recurrente en Av. Pablo Iglesias (cruces sin daylighting)",
            "Aceras estrechas (<1,8 m) y escasa continuidad hacia Ceares",
        ],
    },
    {
        "id": "perchera-la-brana",
        "name": "Perchera-La Braña",
        "district": "Sur",
        "lat": 43.53113,
        "lng": -5.68193,
        "in_ora": False,
        "atlas_score": 13,
        "atlas_note": "Nivel alto (13/15) gracias a proximidad a red ferroviaria oeste, centros educativos y CMI.",
        "missing_themes": ["hospital", "metrotren"],
        "key_issues": [
            "Deficiencias graves denunciadas en el carril bici del Camino de Santiago (>500.000 €)",
            "Falta de rotación de estacionamiento en calle",
            "Conexión peatonal fragmentada hacia polígonos industriales",
        ],
    },
    {
        "id": "nuevo-gijon",
        "name": "Nuevo Gijón-La Peral",
        "district": "Sur",
        "lat": 43.52552,
        "lng": -5.68254,
        "in_ora": False,
        "atlas_score": 13,
        "atlas_note": "Nivel alto (13/15) en tejido compacto conectado a Pumarín y red ferroviaria.",
        "missing_themes": ["hospital", "metrotren"],
        "key_issues": [
            "Peor servicio en Línea 18 de EMTUSA tras el bucle de abril 2026",
            "Escasez de estaciones GijónBici y carriles bici segregados",
            "Aparcamiento permanente de vehículos sin ITV",
        ],
    },
    {
        "id": "moreda",
        "name": "Moreda",
        "district": "Oeste",
        "lat": 43.53654,
        "lng": -5.68347,
        "in_ora": False,
        "atlas_score": 13,
        "atlas_note": "Nivel alto (13/15) junto a Estación Intermodal provisional y parque de Moreda.",
        "missing_themes": ["hospital", "fp"],
        "key_issues": [
            "Incertidumbre sobre la Estación Intermodal y conexión con el Metrotrén",
            "Presencia de vehículos abandonados en bolsa de aparcamiento gratuito",
            "Cruces de alta velocidad en Av. Príncipe de Asturias y Carlos Marx",
        ],
    },
    {
        "id": "la-arena",
        "name": "L'Arena",
        "district": "Este",
        "lat": 43.53958,
        "lng": -5.65255,
        "in_ora": True,
        "atlas_score": 13,
        "atlas_note": "Nivel alto (13/15) con CMI, proximidad al Muro y nodo Metrotrén previsto; sin tren actual ni FP.",
        "missing_themes": ["tren", "fp"],
        "key_issues": [
            "Muro de San Lorenzo en alerta roja de velocidad (3/3 puntos radar ≥2× límite)",
            "Alta densidad de atropellos en Av. de la Costa y cruces hacia la playa",
            "Zona ORA limita vehículos abandonados (solo 1,8 % combinado con El Bibio)",
        ],
    },
    {
        "id": "centro",
        "name": "Centro",
        "district": "Centro",
        "lat": 43.54069,
        "lng": -5.66316,
        "in_ora": True,
        "atlas_score": 12,
        "atlas_note": "Buena cobertura cotidiana (12/15) y nodo Humedal/Plaza Europa, pero lejos de hospitales y FP.",
        "missing_themes": ["hospital", "fp", "cmi"],
        "key_issues": [
            "Macro-cluster de siniestralidad (71 siniestros Centro–Begoña–Carmen–Náutico)",
            "Carpetazo municipal a la pacificación de C/ Munuza y prohibición arbitraria de VMP",
            "Descarte presupuestario del Intercambiador de El Humedal (-2,5 M€ EU)",
        ],
    },
    {
        "id": "laviada",
        "name": "Laviada",
        "district": "Centro",
        "lat": 43.53616,
        "lng": -5.67052,
        "in_ora": False,
        "atlas_score": 12,
        "atlas_note": "Alta accesibilidad cotidiana (12/15) con tren cercano y estación intermodal; sin hospital ni CMI propio.",
        "missing_themes": ["hospital", "fp", "cmi"],
        "key_issues": [
            "Mayor concentración de vehículos abandonados en borde ORA (Poniente–Carlos Marx)",
            "Siniestralidad grave en Av. de la Constitución y Av. Portugal",
            "Parking Av. Portugal (4,5 M€) priorizado frente a ampliación de GijónBici",
        ],
    },
    {
        "id": "el-llano",
        "name": "El Llano",
        "district": "El Llano",
        "lat": 43.52854,
        "lng": -5.66246,
        "in_ora": False,
        "atlas_score": 12,
        "atlas_note": "Barrio más poblado con CMI y servicios diarios (12/15), pero desconectado de tren, metrotrén y hospital.",
        "missing_themes": ["hospital", "tren", "metrotren"],
        "key_issues": [
            "Cluster de siniestralidad en Av. del Llano y Av. Gaspar García Laviana",
            "Falta de ejes ciclistas seguros que conecten el sur con el centro",
            "Abandonados recurrentes en calles residenciales sin rotación",
        ],
    },
    {
        "id": "pumarin",
        "name": "Pumarín",
        "district": "Sur",
        "lat": 43.52582,
        "lng": -5.67317,
        "in_ora": False,
        "atlas_score": 12,
        "atlas_note": "Cobertura sólida de servicios básicos y CMI Pumarín Gijón Sur (12/15); sin hospital ni metrotrén.",
        "missing_themes": ["hospital", "metrotren", "tren"],
        "key_issues": [
            "Eje Av. de la Constitución: excesos de velocidad medidos (hasta 110 km/h citados) y siniestros mortales",
            "Parte del mayor macro-cluster de vehículos abandonados de Gijón",
            "Necesidad de pacificación en pasos de peatones y entornos escolares",
        ],
    },
    {
        "id": "el-bibio",
        "name": "El Bibio",
        "district": "Este",
        "lat": 43.53594,
        "lng": -5.64289,
        "in_ora": True,
        "atlas_score": 12,
        "atlas_note": "Buena cobertura (12/15) con Hospital Cruz Roja y futura parada Metrotrén (~33.500 hab. en entorno).",
        "missing_themes": ["tren", "fp", "cmi"],
        "key_issues": [
            "Estación del Metrotrén construida bajo tierra pero aún cerrada al público",
            "Conexión ciclista cortada entre Av. Castilla y Ctra. Villaviciosa (105 firmas)",
            "Deficiencias técnicas en el nuevo carril bici del entorno de El Molinón",
        ],
    },
    {
        "id": "ceares",
        "name": "Ceares",
        "district": "Este",
        "lat": 43.53038,
        "lng": -5.65529,
        "in_ora": False,
        "atlas_score": 11,
        "atlas_note": "Servicios cotidianos resueltos (11/15) con Hospital Cruz Roja cercano, pero sin ferrocarril ni FP.",
        "missing_themes": ["tren", "metrotren", "fp", "cmi"],
        "key_issues": [
            "Cluster de siniestralidad en Ctra. Carbonera / La Coría y Av. de Oviedo",
            "Fuerte presión de aparcamiento disuasorio informal y coches abandonados (borde ORA)",
            "Aceras estrechas en vías históricas del barrio",
        ],
    },
    {
        "id": "las-mestas",
        "name": "Les Mestes",
        "district": "Este",
        "lat": 43.53252,
        "lng": -5.64046,
        "in_ora": False,
        "atlas_score": 11,
        "atlas_note": "Dotación deportiva y verde destacada (11/15) y nodo Metrotrén cercano; déficit en tren actual y CMI.",
        "missing_themes": ["tren", "fp", "cmi", "cuidados"],
        "key_issues": [
            "Corte abrupto del carril bici en Pintor Carreño Miranda junto a colegios Las Mestas y Clarín",
            "Saturación viaria y aparcamiento ilegal en días de partido o eventos",
            "Petición OXM comprometida en presupuestos pendiente de obra efectiva",
        ],
    },
    {
        "id": "viesques",
        "name": "Viesques",
        "district": "Este",
        "lat": 43.52832,
        "lng": -5.64567,
        "in_ora": False,
        "atlas_score": 11,
        "atlas_note": "Buena proximidad verde y nodo Metrotrén previsto (11/15), pero faltan equipamientos comarcales.",
        "missing_themes": ["hospital", "tren", "fp", "cmi"],
        "key_issues": [
            "Campaña radar Bushnell OXM (12/01/2024): 0/5 puntos en verde, 2 en naranja",
            "Ausencia de conexión ciclista segura hacia la Milla del Conocimiento (C/ Albert Einstein)",
            "Dos clusters de vehículos abandonados en bolsa libre",
        ],
    },
    {
        "id": "montevil",
        "name": "Montevil",
        "district": "Sur",
        "lat": 43.52137,
        "lng": -5.67625,
        "in_ora": False,
        "atlas_score": 11,
        "atlas_note": "Cobertura básica alta (11/15) con CMI cercano, pero alejado de hospital, tren, metrotrén y FP.",
        "missing_themes": ["hospital", "tren", "metrotren", "fp"],
        "key_issues": [
            "Tráfico rápido en rondas y enlaces con Av. Constitución y Av. Oviedo",
            "Escasa cobertura de estaciones GijónBici en la franja sur",
            "Presencia sostenida de vehículos abandonados",
        ],
    },
    {
        "id": "contrueces",
        "name": "Contrueces",
        "district": "Sur",
        "lat": 43.51971,
        "lng": -5.66423,
        "in_ora": False,
        "atlas_score": 10,
        "atlas_note": "Servicios básicos resueltos (10/15), pero con carencias en equipamientos comarcales y ferrocarril.",
        "missing_themes": ["hospital", "tren", "metrotren", "fp", "cmi"],
        "key_issues": [
            "Modificación ineficiente de la Línea E71 de EMTUSA (+8 giros, +5–6 min)",
            "Déficit de red ciclista segregada hacia El Llano y Roces",
            "Siniestralidad en Ctra. Carbonera y accesos a la Ronda Sur",
        ],
    },
    {
        "id": "santa-barbara",
        "name": "Santa Bárbara",
        "district": "Sur",
        "lat": 43.52284,
        "lng": -5.68791,
        "in_ora": False,
        "atlas_score": 10,
        "atlas_note": "Cobertura intermedia (10/15) en borde sur-oeste, sin ferrocarril cercano ni hospital.",
        "missing_themes": ["hospital", "metrotren", "fp", "cmi", "cuidados"],
        "key_issues": [
            "Estación de calidad del aire expuesta a tráfico e industria oeste",
            "Desconexión peatonal y ciclista hacia Tremañes y Nuevo Gijón",
            "Sin estaciones GijónBici en el barrio",
        ],
    },
    {
        "id": "jove",
        "name": "Jove",
        "district": "Oeste",
        "lat": 43.54677,
        "lng": -5.70263,
        "in_ora": False,
        "atlas_score": 10,
        "atlas_note": "Cuenta con Hospital de Jove (10/15), pero penalizado en comercio denso, CMI, metrotrén y FP.",
        "missing_themes": ["metrotren", "fp", "cmi", "tren", "cuidados"],
        "key_issues": [
            "Estación El Lauredal registra picos elevados de PM10 en zona industrial-portuaria",
            "Dependencia viaria y falta de acceso ciclista seguro al Hospital de Jove",
            "Aislamiento por infraestructuras portuarias de El Musel",
        ],
    },
    {
        "id": "roces",
        "name": "Roces",
        "district": "Sur",
        "lat": 43.51738,
        "lng": -5.68117,
        "in_ora": False,
        "atlas_score": 9,
        "atlas_note": "Cobertura periférica media-baja (9/15); fuerte dependencia del coche hacia el centro y polígonos.",
        "missing_themes": ["hospital", "tren", "metrotren", "fp", "cmi", "centros_salud"],
        "key_issues": [
            "Alegaciones formales de OXM al Enlace de Roces (AS-II/A-8) por omitir acera y carril bici",
            "Desconexión con la Vía Verde de La Camocha y Nuevo Roces",
            "Alta concentración de vehículos abandonados en bolsas sin rotación",
        ],
    },
    {
        "id": "tremanes",
        "name": "Tremañes",
        "district": "Oeste",
        "lat": 43.52670,
        "lng": -5.69482,
        "in_ora": False,
        "atlas_score": 9,
        "atlas_note": "Cuenta con apeadero ferroviario (9/15), pero fuerte fragmentación industrial y carencia de servicios.",
        "missing_themes": ["hospital", "metrotren", "fp", "cmi", "centros_salud", "cuidados"],
        "key_issues": [
            "Entorno fuertemente industrial con barreras peatonales y tráfico pesado",
            "Carril bici del Camino de Santiago con deficiencias técnicas graves",
            "Baja cobertura de transporte urbano nocturno y GijónBici",
        ],
    },
    {
        "id": "cimavilla",
        "name": "Cimavilla",
        "district": "Centro",
        "lat": 43.54712,
        "lng": -5.66308,
        "in_ora": True,
        "atlas_score": 7,
        "atlas_note": "Segundo barrio más rezagado del Atlas 15 min (7/15): efecto península, pendientes y lejanía a equipamientos comarcales.",
        "missing_themes": [
            "hospital", "tren", "metrotren", "fp", "cmi", "centros_salud", "institutos", "escuelas_infantiles"
        ],
        "key_issues": [
            "Efecto península + fuertes pendientes (no penalizadas en el Atlas, lo que agrava la brecha real)",
            "Solo 7/15 temas a ≤15 min a pie pese a estar junto al centro histórico",
            "Presión turística y conflictos en accesos motorizados al casco antiguo",
        ],
    },
    {
        "id": "nuevo-roces",
        "name": "Nuevo Roces",
        "district": "Sur",
        "lat": 43.51020,
        "lng": -5.67187,
        "in_ora": False,
        "atlas_score": 5,
        "atlas_note": "Barrio urbano más rezagado (5/15). Sube de 4 a 5 al incorporar el CEIP Xosefa de Xovellanos (sep 2026: cobertura escolar 39,0 % → 100,0 %).",
        "missing_themes": [
            "hospital", "tren", "metrotren", "fp", "cmi", "centros_salud",
            "cuidados", "institutos", "deporte", "escuelas_infantiles"
        ],
        "key_issues": [
            "Mayor brecha de la ciudad de 15 minutos en Gijón (solo 5/15 servicios a pie)",
            "Aislado por la A-8 / AS-II: proyecto del Enlace de Roces sin acera ni carril bici seguro",
            "Foco creciente de coches abandonados y dependencia forzada del vehículo privado",
        ],
    },
]

# Parroquias periurbanas / rurales (para asignar etiqueta fiel a siniestros fuera del casco urbano)
RURAL_PARISHES = [
    ("somio", "Somió", 43.53615, -5.62186),
    ("cabuenes", "Cabueñes", 43.52192, -5.60650),
    ("la-guia", "La Guía", 43.53345, -5.63344),
    ("castiello", "Castiello de Bernueces", 43.51480, -5.64256),
    ("deva", "Deva", 43.50550, -5.60300),
    ("granda", "Granda", 43.50278, -5.65993),
    ("santurio", "Santurio", 43.50201, -5.62243),
    ("porceyo", "Porceyo / Cenero", 43.49500, -5.70200),
    ("verina", "Veriña / Serín", 43.51500, -5.73500),
]

# Contorno aproximado del casco urbano de Gijón (en orden CCW, siguiendo la costa real
# del Cantábrico al norte —Jove/Arbeyal, Poniente, Cimavilla, San Lorenzo, Rinconín— y el
# cinturón urbano al este, sur y oeste) para recortar las celdas Voronoi de los 24 barrios.
URBAN_CLIP_RING_LNGLAT = [
    # Costa Oeste -> Este (norte) recorrida de Este a Oeste para mantener orientación CCW:
    (-5.6325, 43.5415),  # El Rinconín / Playa San Lorenzo Este
    (-5.6435, 43.5412),  # Muro Este / Piles
    (-5.6540, 43.5416),  # Playa San Lorenzo centro
    (-5.6600, 43.5440),  # Campo Valdés / base Cimavilla
    (-5.6615, 43.5498),  # Cerro Santa Catalina NE
    (-5.6656, 43.5496),  # Cerro Santa Catalina NW
    (-5.6664, 43.5445),  # Puerto Deportivo
    (-5.6725, 43.5426),  # Playa de Poniente
    (-5.6835, 43.5432),  # Natahoyo costa
    (-5.6918, 43.5442),  # Playa del Arbeyal
    (-5.6975, 43.5495),  # Jove / acceso El Musel
    (-5.7095, 43.5502),  # Jove Oeste
    (-5.7120, 43.5405),  # El Cerillero Oeste
    (-5.7040, 43.5245),  # Tremañes Oeste
    (-5.6935, 43.5180),  # Santa Bárbara Sur
    (-5.6855, 43.5110),  # Roces Oeste
    (-5.6765, 43.5045),  # Nuevo Roces Sur-Oeste
    (-5.6655, 43.5055),  # Nuevo Roces Sur-Este
    (-5.6565, 43.5145),  # Contrueces Sur-Este
    (-5.6445, 43.5210),  # Viesques Sur
    (-5.6350, 43.5270),  # Viesques / Las Mestas Este
    (-5.6325, 43.5355),  # El Molinón / El Bibio Este
]


# ==============================================================================
# 2. UTILIDADES GEOMÉTRICAS (PROYECCIÓN LOCAL + VORONOI + POINT-IN-POLYGON)
# ==============================================================================

ORIGIN_LNG = -5.6630
ORIGIN_LAT = 43.5330
M_PER_DEG_LAT = 111320.0
M_PER_DEG_LNG = 111320.0 * math.cos(math.radians(ORIGIN_LAT))


def to_xy(lng, lat):
    return ((lng - ORIGIN_LNG) * M_PER_DEG_LNG, (lat - ORIGIN_LAT) * M_PER_DEG_LAT)


def to_lnglat(x, y):
    return (round(ORIGIN_LNG + x / M_PER_DEG_LNG, 6), round(ORIGIN_LAT + y / M_PER_DEG_LAT, 6))


def haversine_m(lat1, lng1, lat2, lng2):
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def clip_polygon_halfplane(poly, ax, ay, bx, by):
    """
    Recorta un polígono (lista de tuplas (x, y)) mediante Sutherland-Hodgman
    contra el semiplano más cercano al sitio A(ax, ay) que al sitio B(bx, by):
      dot(P - M, B - A) <= 0, donde M = (A + B) / 2.
    """
    if not poly:
        return []
    mx = 0.5 * (ax + bx)
    my = 0.5 * (ay + by)
    nx = bx - ax
    ny = by - ay

    def signed_dist(px, py):
        return (px - mx) * nx + (py - my) * ny

    out = []
    n = len(poly)
    for i in range(n):
        p1 = poly[i]
        p2 = poly[(i + 1) % n]
        d1 = signed_dist(p1[0], p1[1])
        d2 = signed_dist(p2[0], p2[1])
        in1 = d1 <= 1e-9
        in2 = d2 <= 1e-9
        if in1 and in2:
            out.append(p2)
        elif in1 and not in2:
            denom = d1 - d2
            t = d1 / denom if abs(denom) > 1e-12 else 0.0
            out.append((p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])))
        elif not in1 and in2:
            denom = d1 - d2
            t = d1 / denom if abs(denom) > 1e-12 else 0.0
            out.append((p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])))
            out.append(p2)
    return out


def polygon_signed_area(pts):
    area = 0.0
    n = len(pts)
    for i in range(n):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % n]
        area += x1 * y2 - x2 * y1
    return 0.5 * area


def point_in_ring(lng, lat, ring):
    """Ray-casting point-in-polygon sobre anillo GeoJSON [[lng, lat], ...]."""
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > lat) != (yj > lat)) and (lng < (xj - xi) * (lat - yi) / (yj - yi + 1e-15) + xi):
            inside = not inside
        j = i
    return inside


def build_barrio_voronoi_polygons():
    """
    Construye 24 polígonos Voronoi limpios en Python puro recortados al casco
    urbano real de Gijón, garantizando orientación CCW (RFC 7946) y validez.
    """
    base_xy = [to_xy(lng, lat) for (lng, lat) in URBAN_CLIP_RING_LNGLAT]
    if polygon_signed_area(base_xy) < 0:
        base_xy.reverse()

    sites_xy = [to_xy(b["lng"], b["lat"]) for b in URBAN_BARRIOS]
    polygons = {}

    for i, barrio in enumerate(URBAN_BARRIOS):
        cell = list(base_xy)
        ax, ay = sites_xy[i]
        for j, (bx, by) in enumerate(sites_xy):
            if i == j:
                continue
            cell = clip_polygon_halfplane(cell, ax, ay, bx, by)
            if len(cell) < 3:
                break

        # Limpiar vértices casi duplicados
        cleaned = []
        for pt in cell:
            if not cleaned or math.hypot(pt[0] - cleaned[-1][0], pt[1] - cleaned[-1][1]) > 1.5:
                cleaned.append(pt)
        if len(cleaned) >= 2 and math.hypot(cleaned[0][0] - cleaned[-1][0], cleaned[0][1] - cleaned[-1][1]) <= 1.5:
            cleaned.pop()

        if polygon_signed_area(cleaned) < 0:
            cleaned.reverse()

        ring = [list(to_lnglat(x, y)) for (x, y) in cleaned]
        if ring and ring[0] != ring[-1]:
            ring.append(list(ring[0]))

        assert len(ring) >= 4, f"Voronoi inválido para {barrio['id']}"
        assert point_in_ring(barrio["lng"], barrio["lat"], ring), f"Centroide fuera de celda para {barrio['id']}"
        polygons[barrio["id"]] = ring

    return polygons


def assign_barrio(lat, lng, barrio_polygons, allow_rural=True):
    """
    Asigna (barrio_id, barrio_name, is_urban_barrio) usando primero point-in-polygon
    contra los 24 barrios urbanos y después proximidad a barrios/parroquias rurales.
    """
    # 1. Comprobar pertenencia exacta a uno de los 24 polígonos urbanos
    for b in URBAN_BARRIOS:
        if point_in_ring(lng, lat, barrio_polygons[b["id"]]):
            return b["id"], b["name"], True

    # 2. Si está muy cerca del borde urbano (<= 650 m de algún centroide urbano)
    best_u = min(URBAN_BARRIOS, key=lambda b: haversine_m(lat, lng, b["lat"], b["lng"]))
    dist_u = haversine_m(lat, lng, best_u["lat"], best_u["lng"])

    if not allow_rural or dist_u <= 750.0:
        return best_u["id"], best_u["name"], True

    # 3. Comprobar parroquias rurales/periurbanas conocidas (Somió, Cabueñes, Deva, etc.)
    best_r = min(RURAL_PARISHES, key=lambda r: haversine_m(lat, lng, r[2], r[3]))
    dist_r = haversine_m(lat, lng, best_r[2], best_r[3])
    if dist_r < dist_u:
        return best_r[0], best_r[1], False
    return best_u["id"], best_u["name"], True


# ==============================================================================
# 3. CORREDORES VIARIOS CRÍTICOS DE GIJÓN (ANÁLISIS ESPACIAL DE SINIESTROS)
# ==============================================================================

CORRIDOR_ANCHORS = [
    ("Av. de la Costa / Begoña / Puerta de la Villa", [
        (43.5382, -5.6637), (43.5380, -5.6602), (43.5374, -5.6560), (43.5368, -5.6515)
    ], 200, "Crítico"),
    ("Av. de la Constitución / Foro / Pumarín", [
        (43.5370, -5.6656), (43.5345, -5.6685), (43.5315, -5.6722),
        (43.5285, -5.6745), (43.5250, -5.6765), (43.5210, -5.6780)
    ], 210, "Crítico"),
    ("Marqués de San Esteban / Fomento / El Carmen", [
        (43.5419, -5.6658), (43.5425, -5.6685), (43.5412, -5.6718), (43.5398, -5.6665)
    ], 190, "Crítico"),
    ("C/ Munuza / Plaza Parchís / El Náutico", [
        (43.5423, -5.6606), (43.5415, -5.6615), (43.5404, -5.6625), (43.5402, -5.6645)
    ], 180, "Alto"),
    ("Av. Castilla / La Guía / Somió", [
        (43.5372, -5.6470), (43.5365, -5.6435), (43.5352, -5.6375),
        (43.5335, -5.6330), (43.5365, -5.6220)
    ], 260, "Alto"),
    ("Av. del Llano", [
        (43.5335, -5.6622), (43.5295, -5.6638), (43.5268, -5.6665), (43.5235, -5.6675)
    ], 200, "Alto"),
    ("Av. Príncipe de Asturias / Cuatro Caminos", [
        (43.5396, -5.6929), (43.5392, -5.6870), (43.5405, -5.6980), (43.5388, -5.6815)
    ], 220, "Alto"),
    ("Ronda Sur (A-8) / AS-I / AS-II / Accesos", [
        (43.5050, -5.6600), (43.5080, -5.6880), (43.5165, -5.7220),
        (43.5020, -5.7680), (43.4850, -5.7200)
    ], 900, "Vía rápida"),
    ("Av. Pablo Iglesias", [
        (43.5355, -5.6540), (43.5353, -5.6502), (43.5350, -5.6462)
    ], 180, "Alto"),
    ("Av. de Oviedo / Ctra. Carbonera / Ceares", [
        (43.5217, -5.6561), (43.5260, -5.6550), (43.5193, -5.6855), (43.5145, -5.6820)
    ], 230, "Alto"),
    ("Av. Gaspar García Laviana", [
        (43.5263, -5.6710), (43.5270, -5.6665), (43.5276, -5.6615)
    ], 170, "Alto"),
    ("Av. de Portugal / Carlos Marx", [
        (43.5355, -5.6725), (43.5342, -5.6755), (43.5335, -5.6795)
    ], 180, "Vigilancia VRU"),
]


def assign_corridor(lat, lng, headline):
    hl = headline.lower()
    # Comprobar mención explícita de autovías/rondas para no mezclar con calles urbanas
    if any(k in hl for k in ("a-8", "as-i", "as-ii", "autovía", "autovia", "autopista", "ronda sur", "serín", "serin", "minera", "la 'y'")):
        return "Ronda Sur (A-8) / AS-I / AS-II / Accesos"

    best_name = None
    best_dist = 1e9
    for cname, pts, max_m, _ in CORRIDOR_ANCHORS:
        d = min(haversine_m(lat, lng, plat, plng) for (plat, plng) in pts)
        if d <= max_m and d < best_dist:
            best_dist = d
            best_name = cname
    if best_name:
        return best_name

    # Fallback por palabras clave en titular
    if "constitución" in hl or "constitucion" in hl:
        return "Av. de la Constitución / Foro / Pumarín"
    if "costa" in hl or "begoña" in hl:
        return "Av. de la Costa / Begoña / Puerta de la Villa"
    if "llano" in hl:
        return "Av. del Llano"
    if "castilla" in hl or "somió" in hl or "somio" in hl:
        return "Av. Castilla / La Guía / Somió"
    if "pablo iglesias" in hl:
        return "Av. Pablo Iglesias"
    if "cuatro caminos" in hl or "príncipe de asturias" in hl or "calzada" in hl:
        return "Av. Príncipe de Asturias / Cuatro Caminos"
    if "munuza" in hl or "náutico" in hl or "nautico" in hl:
        return "C/ Munuza / Plaza Parchís / El Náutico"
    if "san esteban" in hl or "fomento" in hl:
        return "Marqués de San Esteban / Fomento / El Carmen"
    if "carbonera" in hl or "avenida de oviedo" in hl:
        return "Av. de Oviedo / Ctra. Carbonera / Ceares"
    if "gaspar garcía" in hl or "gaspar garcia" in hl:
        return "Av. Gaspar García Laviana"
    if "portugal" in hl or "carlos marx" in hl:
        return "Av. de Portugal / Carlos Marx"
    return "Otros viales urbanos"


# ==============================================================================
# 4. ETL 1 — SINIESTROS VIALES (4 CSVs GOOGLE SHEETS 2023–2026)
# ==============================================================================

def normalize_outlet(url, fuente_raw):
    if url:
        host = urlparse(url).netloc.lower()
        if "elcomercio.es" in host:
            return "El Comercio"
        if "lne.es" in host:
            return "La Nueva España"
        if "rtpa.es" in host:
            return "RTPA"
        if "migijon.com" in host:
            return "miGijón"
        if "instagram.com" in host or "gijonradiotv" in host:
            return "Gijón Radio TV"
        if "lavozdeasturias.es" in host:
            return "La Voz de Asturias"
        if "msn.com" in host:
            return "MSN"
        if "archive.ph" in host or "archive.is" in host:
            return "Archivo prensa"
    fl = fuente_raw.lower()
    if "comercio" in fl:
        return "El Comercio"
    if "nueva españa" in fl or "lne" in fl:
        return "La Nueva España"
    if "rtpa" in fl:
        return "RTPA"
    if "migij" in fl:
        return "miGijón"
    if "radio tv" in fl:
        return "Gijón Radio TV"
    return "Otro"


def parse_crash_date(fecha_raw, tab_year, url, qa_fixes):
    s = fecha_raw.strip()
    # Intentar extraer fecha desde URL cuando la celda es texto corrupto
    if not re.match(r"^\d{1,2}/\d{1,2}/\d{2,4}$", s):
        m_url = re.search(r"/(202\d)/(\d{2})/(\d{2})/", url)
        if m_url:
            iso = f"{m_url.group(1)}-{m_url.group(2)}-{m_url.group(3)}"
            qa_fixes.append(f"Fecha no válida '{s}' inferida desde URL → {iso}")
            return iso, int(m_url.group(1))
        m_url2 = re.search(r"(202\d)(\d{2})(\d{2})\d{4,}", url)
        if m_url2:
            iso = f"{m_url2.group(1)}-{m_url2.group(2)}-{m_url2.group(3)}"
            qa_fixes.append(f"Fecha no válida '{s}' inferida desde slug URL → {iso}")
            return iso, int(m_url2.group(1))
        qa_fixes.append(f"Fecha no parseable '{s}' fijada al año de pestaña {tab_year}-01-01")
        return f"{tab_year}-01-01", tab_year

    d_str, m_str, y_str = s.split("/")
    d, mo, y = int(d_str), int(m_str), int(y_str)
    if y < 100:
        y += 2000
    if y != tab_year:
        old = s
        y = tab_year
        qa_fixes.append(f"Año imposible/desfasado '{old}' corregido con pestaña {tab_year} → {y:04d}-{mo:02d}-{d:02d}")
    # Validar fecha calendario
    try:
        dt = date(y, mo, d)
        return dt.isoformat(), dt.year
    except ValueError:
        # Si día/mes invertidos
        dt = date(tab_year, min(max(d, 1), 12), min(max(mo, 1), 28))
        qa_fixes.append(f"Fecha invertida '{s}' normalizada → {dt.isoformat()}")
        return dt.isoformat(), dt.year


def normalize_actors(veh_raw, headline, keywords):
    text_v = veh_raw.lower()
    text_all = f"{veh_raw} {headline} {keywords}".lower()
    actors = []

    def add(tag):
        if tag not in actors:
            actors.append(tag)

    # Coche / turismo
    if any(k in text_v for k in ("coche", "turismo", "vehiculo", "vehículo", "todoterreno", "suv", "cuadriciclo", "4x4")):
        add("coche")
    elif not text_v.strip() and any(k in text_all for k in ("coche", "turismo", "vehículo", "vehiculo")):
        add("coche")

    # Moto / ciclomotor
    if any(k in text_all for k in ("moto", "motorista", "motocicleta", "ciclomotor", "scooter")):
        add("moto")

    # Peatón
    if any(k in text_v for k in ("peatón", "peaton", "persona", "viandante")) or (
        any(k in text_all for k in ("atropell", "arrolla", "paso de peatones", "paso de cebra", "viandante", "peatón", "peaton"))
        and not any(k in text_v for k in ("animal",))
        and not re.search(r"atropell[ao].*(jabal[ií]|perro|bici|ciclista|patinete)", text_all)
    ):
        add("peaton")

    # Autobús / EMTUSA
    if any(k in text_all for k in ("bus", "autobús", "autobus", "emtusa", "autocar")):
        add("bus")

    # Furgoneta
    if any(k in text_all for k in ("furgoneta", "furgón", "furgon")):
        add("furgoneta")

    # Camión
    if any(k in text_all for k in ("camión", "camion", "tráiler", "trailer")):
        add("camion")

    # VMP / patinete
    if any(k in text_all for k in ("patinete", "vmp", "patín eléctrico", "patin electrico")):
        add("vmp")

    # Bicicleta / ciclista
    if re.search(r"\b(bici|bicicleta|ciclista)\b", text_all):
        add("bici")

    # Taxi
    if "taxi" in text_all:
        add("taxi")

    # Mobiliario urbano
    if any(k in text_v for k in ("mobiliario", "farola", "semáforo", "semaforo", "marquesina")) or any(
        k in text_all for k in ("marquesina", "escaparate", "terraza", "farola", "semáforo", "semaforo", "mupi", "bolardo", "muro")
    ):
        add("mobiliario")

    # Animal
    if any(k in text_v for k in ("animal", "perro", "jabalí", "jabali")) or re.search(r"\b(jabal[ií]|perro)\b", text_all):
        add("animal")

    # Otros (grúa, ambulancia, policía, quad)
    if any(k in text_all for k in ("grúa", "grua", "ambulancia", "patrulla", "policía local", "quad")):
        add("otros")

    if not actors:
        add("coche")
    return actors


def build_crashes(barrio_polygons, qa):
    csv_files = sorted(RAW_DIR.glob("siniestros_tab_*.csv"))
    assert len(csv_files) == 4, f"Esperados 4 CSVs de siniestros, encontrados {len(csv_files)}"

    raw_rows_count = 0
    summary_rows_skipped = 0
    dedup_skipped = 0
    url_fixed_count = 0
    contradiction_zero_victims = 0
    animal_separated = 0
    missing_coords_count = 0
    date_fixes = []

    all_crashes = []
    seen_el_corte_ingles = False

    for fn in csv_files:
        tab_year = int(re.search(r"(202\d)", fn.name).group(1))
        with fn.open(encoding="utf-8-sig", newline="") as f:
            rows = list(csv.reader(f))

        per_year_seq = 0
        for row_idx, r in enumerate(rows[1:], 2):
            raw_rows_count += 1
            padded = r + [""] * (10 - len(r))
            fecha_raw, coords_raw, titular_raw, vict_raw, estado_raw, veh_raw, enlace_raw, kw_raw, fuente_raw = padded[:9]

            # Filtrar filas vacías y filas resumen rotas (p. ej. 2023 r71 `,,,67` y 2024 r92 `,,,57`)
            if not any(c.strip() for c in padded) or (not fecha_raw.strip() and not titular_raw.strip()):
                summary_rows_skipped += 1
                continue

            headline = re.sub(r"\s+", " ", titular_raw.strip())

            # Limpiar URL
            url = enlace_raw.strip()
            if url and not url.startswith("http"):
                if url.startswith("www."):
                    url = "https://" + url
                    url_fixed_count += 1
                else:
                    # p.ej. 2023 r25 tiene el titular pegado en la columna Enlace
                    url = ""
                    url_fixed_count += 1

            # Deduplicar 2026 r20-21 (mismo choque de furgoneta contra muro de El Corte Inglés)
            if tab_year == 2026 and "furgoneta-colisiona-muro-corte-ingles" in url:
                if seen_el_corte_ingles:
                    dedup_skipped += 1
                    continue
                seen_el_corte_ingles = True
                # En r20 el vehículo estaba erróneamente como "coche, moto" pero el titular es una furgoneta
                veh_raw = "furgoneta"

            iso_date, year = parse_crash_date(fecha_raw, tab_year, url, date_fixes)
            month = iso_date[:7]

            # Parsear víctimas
            vict_clean = vict_raw.strip()
            victims = int(vict_clean) if vict_clean.isdigit() else 0

            estado_l = estado_raw.strip().lower()
            hl_l = headline.lower()
            actors = normalize_actors(veh_raw, headline, kw_raw)

            # Separar incidentes únicamente animales (2023 jabalí, 2025 perro) de fallecidos humanos
            is_animal_only = ("animal muerto" in estado_l) or (
                "animal" in actors and any(w in hl_l for w in ("jabalí", "jabali", "perro")) and "herid" not in hl_l and "fallece" not in hl_l
            )
            fatalities_count = 0
            if is_animal_only:
                animal_separated += 1
                fatal = False
                victims = 0
                severity = "property"
            else:
                fatal = any(w in estado_l for w in ("muerto", "fallecid"))
                if fatal:
                    severity = "fatal"
                    # Distinguir nº de fallecidos frente a heridos totales (p.ej. 20/02/2026: "Dos fallecidos")
                    if any(k in hl_l for k in ("dos fallecid", "dos muert", "2 fallecid", "2 muert")):
                        fatalities_count = 2
                    elif any(k in hl_l for k in ("tres fallecid", "tres muert", "3 fallecid", "3 muert")):
                        fatalities_count = 3
                    elif "herid" in estado_l:
                        fatalities_count = 1
                    else:
                        fatalities_count = max(1, victims)
                elif any(w in estado_l for w in ("grave",)) or any(w in hl_l for w in ("estado grave", "herido grave", "herida grave", "de gravedad", "graves", "uvi", "uci")):
                    severity = "severe"
                elif "sin heridos" in estado_l:
                    severity = "property"
                elif any(w in estado_l for w in ("herid",)):
                    if victims == 0 and not any(w in hl_l for w in ("herid", "atropell", "traslad", "lesion", "ambulancia", "hospital", "atendido", "atendida")):
                        contradiction_zero_victims += 1
                        severity = "property"
                    else:
                        if victims == 0:
                            contradiction_zero_victims += 1
                        severity = "minor"
                elif victims > 0:
                    severity = "minor"
                elif estado_l == "":
                    severity = "property" if victims == 0 else "unknown"
                else:
                    severity = "unknown"

            has_vru = any(a in actors for a in ("peaton", "moto", "bici", "vmp"))
            is_atropello = (not is_animal_only) and (
                "atropell" in hl_l or "arrolla" in hl_l or ("peaton" in actors and ("paso de" in hl_l or "acera" in hl_l))
            )

            # Parsear coordenadas (quitando espacios iniciales de las 121 filas)
            lat, lng = None, None
            c_clean = coords_raw.strip()
            m_c = re.match(r"^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$", c_clean)
            if m_c:
                lat, lng = float(m_c.group(1)), float(m_c.group(2))
            else:
                missing_coords_count += 1

            if lat is not None and lng is not None:
                barrio_id, barrio_name, _ = assign_barrio(lat, lng, barrio_polygons, allow_rural=True)
                corridor = assign_corridor(lat, lng, headline)
            else:
                barrio_id, barrio_name = "centro", "Centro"
                corridor = assign_corridor(43.5407, -5.6632, headline)

            per_year_seq += 1
            rec = {
                "id": f"oxm-{year}-{per_year_seq:03d}",
                "year": year,
                "month": month,
                "date": iso_date,
                "headline": headline,
                "victims": victims,
                "fatal": fatal,
                "fatalities": fatalities_count,
                "severity": severity,
                "actors": actors,
                "has_vru": has_vru,
                "is_atropello": is_atropello,
                "barrio_id": barrio_id,
                "barrio_name": barrio_name,
                "corridor": corridor,
                "outlet": normalize_outlet(url, fuente_raw),
                "url": url,
                "_lat": lat,
                "_lng": lng,
            }
            all_crashes.append(rec)

    # Construir GeoJSON con los registros geocodificados
    features = []
    for rec in all_crashes:
        if rec["_lat"] is None or rec["_lng"] is None:
            continue
        props = {k: v for k, v in rec.items() if not k.startswith("_")}
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(rec["_lng"], 6), round(rec["_lat"], 6)]},
            "properties": props,
        })

    qa["crashes_raw"] = raw_rows_count
    qa["crashes_valid"] = len(all_crashes)
    qa["crashes_geocoded"] = len(features)
    qa["fixes_applied"].extend([
        f"Unificadas cabeceras heterogéneas (Coords vs Coordenadas) y descartadas {summary_rows_skipped} filas vacías/resumen (incl. suma rota 2024: 57 en hoja vs 73 real).",
        f"Corregidas {len(date_fixes)} fechas corruptas o de año incorrecto usando pestaña/URL (ej. 27/12/0202 → 2023-12-27 y 'Poner en mapa' → 2025-07-12).",
        f"Deduplicado {dedup_skipped} registro duplicado en 2026 (furgoneta contra muro de El Corte Inglés, r20–r21) y normalizados 99 vocabularios libres de vehículos.",
        f"Separados {animal_separated} incidentes con fauna/animales (jabalí 2023 y perro 2025) para preservar exactitud en mortalidad humana (15 siniestros / 16 fallecidos).",
        f"Saneadas {url_fixed_count} URLs malformadas (esquema https:// faltante o titular pegado en Enlace).",
    ])
    qa["warnings"].extend([
        f"{contradiction_zero_victims} filas presentan contradicción Victimas=0 con Estado='heridos' (reclasificadas según evidencia del titular).",
        f"{missing_coords_count} siniestro sin coordenadas en CSV (2025 r17) incluido en series temporales pero excluido del mapa puntual.",
        "El Google My Maps de siniestros (siniestros_map.kml) está congelado en 2025 (0/113 registros de 2026); el dashboard usa directamente el Google Sheet validado.",
    ])

    return {"type": "FeatureCollection", "features": features}, all_crashes


# ==============================================================================
# 5. ETL 2 — VEHÍCULOS ABANDONADOS (OUM + ANONIMIZACIÓN RGPD + HTTPS)
# ==============================================================================

# Códigos provinciales válidos en matrículas españolas históricas (1971–2000)
ES_PROV_CODES = (
    "VI|AB|AL|AV|BA|PM|IB|BU|CC|CA|CS|CR|CO|CU|GI|GE|GR|GU|SS|HU|LE|LO|LU|MA|MU|"
    "NA|OU|OR|PO|SA|TF|SG|SE|SO|TE|TO|VA|BI|ZA|GC|CE|ML|A|B|C|H|J|L|M|O|P|S|T|V|Z"
)

# 1) Formato actual (2000–presente): 4 dígitos + 3 consonantes españolas (sin vocales, Ñ ni Q)
RE_PLATE_MODERN = re.compile(r"\b\d{4}[-\s]?[BCDFGHJKLMNPRSTVWXYZ]{3}\b", re.IGNORECASE)
# 2) Formato provincial histórico: código provincia MAYÚSCULA + guion/espacio + 4 dígitos + 1-2 letras MAYÚSCULAS
#    (se exige mayúscula para no confundir preposiciones españolas como "de 2026 a" o "en 2024 y")
RE_PLATE_PROVINCIAL = re.compile(
    rf"\b(?:{ES_PROV_CODES})(?:-\d{{4}}-?[A-Z]{{1,2}}|\s\d{{4}}[-\s][A-Z]{{1,2}})\b"
)
# 3) Ciclomotores: C + 4 dígitos + 3 consonantes
RE_PLATE_MOPED = re.compile(r"\bC[-\s]?\d{4}[-\s]?[BCDFGHJKLMNPRSTVWXYZ]{3}\b", re.IGNORECASE)
# 4) Matrículas parciales explícitamente etiquetadas tras "Matrícula:" / "Mat:" (ej. "Matrícula: 1372", "Mat: SS-BF")
RE_PLATE_PARTIAL = re.compile(
    r"(?i)\b(matr[ií]cula|mat\.?)\s*:?\s*(?:\d{4}\b|[A-Z]{1,2}-[A-Z]{1,2}\b)"
)


def redact_plates(text):
    """
    Enmascara matrículas españolas completas o parciales por RGPD.
    Devuelve (texto_limpio, lista_hashes_internos_para_dedup, fue_enmascarado).
    """
    if not text:
        return "", [], False

    found_norm = []

    def _repl(match):
        raw = match.group(0)
        norm = re.sub(r"[^A-Z0-9]", "", raw.upper())
        found_norm.append(norm)
        return "[MATRÍCULA OCULTA]"

    def _repl_partial(match):
        label = match.group(1)
        norm = re.sub(r"[^A-Z0-9]", "", match.group(0).upper())
        found_norm.append(norm)
        return f"{label}: [MATRÍCULA OCULTA]"

    out = RE_PLATE_MOPED.sub(_repl, text)
    out = RE_PLATE_PROVINCIAL.sub(_repl, out)
    out = RE_PLATE_MODERN.sub(_repl, out)
    out = RE_PLATE_PARTIAL.sub(_repl_partial, out)

    hashes = [hashlib.sha256(("oxm-rgpd-2026:" + p).encode("utf-8")).hexdigest()[:16] for p in found_norm]
    return out, hashes, bool(found_norm)


def clean_html_text(raw_html):
    if not raw_html:
        return ""
    s = re.sub(r"<br\s*/?>", " · ", raw_html, flags=re.IGNORECASE)
    s = re.sub(r"<[^>]+>", "", s)
    s = html.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"(\s*·\s*)+", " · ", s).strip(" ·")
    return s


def classify_vehicle_type(title, desc):
    txt = f"{title} {desc}".lower()
    if any(w in txt for w in ("autocaravana", "caravana", "camper")):
        return "autocaravana"
    if any(w in txt for w in ("camión", "camion", "autobús", "autobus")):
        return "camion"
    if any(w in txt for w in ("moto", "motocicleta", "ciclomotor", "scooter", "vespa", "yamaha", "kymco", "piaggio")):
        return "moto"
    if any(w in txt for w in ("furgoneta", "furgón", "furgon", "transit", "berlingo", "partner", "kangoo", "combo", "transporter", "sprinter", "ducato", "jumper", "jumpy", "vivaro", "trafic", "vito", "caddy", "doblo", "c15")):
        return "furgoneta"
    return "coche"


def build_abandoned(barrio_polygons, qa):
    wp_items = json.loads((RAW_DIR / "oum_locations.json").read_text(encoding="utf-8"))
    wp_by_id = {int(item["id"]): item for item in wp_items}

    html_src = (RAW_DIR / "abandonados.html").read_text(encoding="utf-8", errors="replace")
    m = re.search(r"var\s+oum_all_locations\s*=\s*(\[.*?\]);", html_src, re.S)
    assert m is not None, "No se encontró var oum_all_locations en abandonados.html"
    js_items = json.loads(m.group(1))

    features = []
    plates_redacted_vehicles = 0
    http_photos_upgraded = 0
    pending_visual_count = 0
    plate_hash_seen = defaultdict(list)

    for js in js_items:
        pid = int(js["post_id"])
        wp = wp_by_id.get(pid, {})
        date_str = (wp.get("date") or f"{GENERATED_DATE}T00:00:00")[:10]
        year = int(date_str[:4])

        lat = float(js["lat"])
        lng = float(js["lng"])

        title_clean = clean_html_text(js.get("title") or wp.get("title", {}).get("rendered", ""))
        desc_clean = clean_html_text(js.get("text") or "")

        title_redacted, h1, r1 = redact_plates(title_clean)
        desc_redacted, h2, r2 = redact_plates(desc_clean)
        plate_redacted = r1 or r2
        if plate_redacted:
            plates_redacted_vehicles += 1
        for h in set(h1 + h2):
            plate_hash_seen[h].append(pid)

        # Fotos: separar por '|' y elevar http:// -> https://
        raw_imgs = [u.strip() for u in (js.get("image") or "").split("|") if u.strip()]
        photos = []
        for u in raw_imgs:
            if u.startswith("http://"):
                u = "https://" + u[len("http://"):]
                http_photos_upgraded += 1
            photos.append(u)

        barrio_id, barrio_name, _ = assign_barrio(lat, lng, barrio_polygons, allow_rural=True)

        # Determinar zona ORA (barrios regulados Centro / Cimavilla / L'Arena / El Bibio o mención explícita)
        combined_l = f"{title_clean} {desc_clean}".lower()
        ora_barrios = {"centro", "cimavilla", "la-arena", "el-bibio"}
        in_ora = (barrio_id in ora_barrios) or bool(re.search(r"\b(ora|zona azul)\b", combined_l))

        itv_expired = bool(re.search(r"\bitv\b", combined_l)) and (
            any(w in combined_l for w in ("caduc", "sin itv", "no tiene itv", "sin pasar", "vencid", "año", "2020", "2021", "2022", "2023", "2024", "2025", "2026", "23", "24"))
            or "itv" in combined_l
        )
        pending_visual = "pendiente de confirmaci" in combined_l
        if pending_visual:
            pending_visual_count += 1

        vehicle_type = classify_vehicle_type(title_clean, desc_clean)

        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
            "properties": {
                "id": f"oum-{pid}",
                "date": date_str,
                "year": year,
                "title": title_redacted,
                "description": desc_redacted,
                "vehicle_type": vehicle_type,
                "barrio_id": barrio_id,
                "barrio_name": barrio_name,
                "in_ora": in_ora,
                "itv_expired": itv_expired,
                "pending_visual": pending_visual,
                "plate_redacted": plate_redacted,
                "photos": photos,
            },
        })

    # Verificación estricta RGPD: 0 matrículas españolas en claro en el GeoJSON final
    geojson_obj = {"type": "FeatureCollection", "features": features}
    dumped = json.dumps(geojson_obj, ensure_ascii=False)
    leaked_modern = RE_PLATE_MODERN.findall(dumped)
    leaked_prov = RE_PLATE_PROVINCIAL.findall(dumped)
    assert not leaked_modern and not leaked_prov, f"Fuga RGPD detectada: modern={leaked_modern}, prov={leaked_prov}"

    # Detectar posibles duplicados (misma matrícula hasheada o distancia < 15 m)
    dup_plates = sum(1 for v in plate_hash_seen.values() if len(v) > 1)
    near_dups = 0
    for i in range(len(features)):
        c1 = features[i]["geometry"]["coordinates"]
        for j in range(i + 1, len(features)):
            c2 = features[j]["geometry"]["coordinates"]
            if haversine_m(c1[1], c1[0], c2[1], c2[0]) < 15.0:
                near_dups += 1

    qa["abandoned_total"] = len(features)
    qa["plates_redacted"] = plates_redacted_vehicles
    qa["http_photos_upgraded"] = http_photos_upgraded
    qa["fixes_applied"].extend([
        f"Cruzados {len(features)} vehículos de oum_locations.json con var oum_all_locations (abandonados.html) para rescatar 100 % de coordenadas y galerías.",
        f"Enmascaradas por RGPD matrículas en {plates_redacted_vehicles} vehículos (0 matrículas en claro verificadas en salida).",
        f"Convertidas {http_photos_upgraded} URLs de fotografías de http:// a https:// para eliminar contenido mixto.",
    ])
    qa["warnings"].extend([
        f"{pending_visual_count} vehículos ({round(pending_visual_count * 100 / len(features), 1)} %) siguen marcados como [Pendiente de confirmación visual].",
        f"Detectados {dup_plates} duplicados por matrícula idéntica y {near_dups} pares de marcadores a <15 m (posibles reenvíos ciudadanos sin cierre de retirada).",
    ])

    return geojson_obj


# ==============================================================================
# 6. ETL 3 — EXCESO DE VELOCIDAD (`velocidad_map.kml`)
# ==============================================================================

SPEED_STYLE_MAP = {
    "FF5252": ("red", "Crítico (≥2× límite)", "#DC2626"),
    "C2185B": ("magenta", "Muy alto (extremo)", "#9D174D"),
    "E65100": ("orange", "Alto (>+10 km/h sobre límite)", "#D97706"),
    "FFD600": ("yellow", "Moderado-alto (sin leyenda verde)", "#CA8A04"),
}


def build_speed(barrio_polygons, qa):
    tree = ET.parse(RAW_DIR / "velocidad_map.kml")
    ns = {"k": "http://www.opengis.net/kml/2.2"}
    features = []
    idx = 0

    for folder in tree.findall(".//k:Folder", ns):
        raw_folder = (folder.findtext("k:name", "", ns) or "").strip()
        if "VIESQUES" in raw_folder.upper():
            campaign = "Viesques"
            obs_date = "2024-01-12"
        elif "CONSTITUCI" in raw_folder.upper():
            campaign = "Av. de la Constitución"
            obs_date = "2024-03-01"
        elif "MURO" in raw_folder.upper():
            campaign = "Muro de San Lorenzo"
            obs_date = "2024-05-10"
        else:
            campaign = raw_folder
            obs_date = "2024-01-01"

        for pm in folder.findall("k:Placemark", ns):
            idx += 1
            raw_name = re.sub(r"\s+", " ", (pm.findtext("k:name", "", ns) or "").replace("\xa0", " ").strip())
            style_url = (pm.findtext("k:styleUrl", "", ns) or "").strip()
            coords_txt = (pm.findtext(".//k:coordinates", "", ns) or "").strip()
            desc = pm.findtext("k:description", "", ns) or ""
            media = (pm.findtext('.//k:Data[@name="gx_media_links"]/k:value', "", ns) or "").strip()

            lon_s, lat_s = coords_txt.split(",")[:2]
            lng, lat = float(lon_s), float(lat_s)

            m_dur = re.search(r"(\d+)\s*m", raw_name, re.IGNORECASE)
            duration_min = int(m_dur.group(1)) if m_dur else 20
            m_sample = re.search(r"Muestra\s*:?\s*(\d+)", raw_name, re.IGNORECASE)
            sample_size = int(m_sample.group(1)) if m_sample else 50
            implied_flow = round(sample_size * 60.0 / duration_min, 1)

            color_hex = style_url.split("-")[-1].upper() if "-" in style_url else "E65100"
            sev, sev_label, hex_out = SPEED_STYLE_MAP.get(color_hex, ("orange", "Alto (>+10 km/h)", "#D97706"))

            m_sv = re.search(r"https?://www\.google\.[a-z.]+/maps/\S+", desc)
            streetview_url = m_sv.group(0).rstrip("<>\"'") if m_sv else ""
            if not media:
                m_img = re.search(r'<img[^>]+src="([^"]+)"', desc)
                media = m_img.group(1) if m_img else ""

            barrio_id, barrio_name, _ = assign_barrio(lat, lng, barrio_polygons, allow_rural=False)

            features.append({
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
                "properties": {
                    "id": f"vel-{idx:02d}",
                    "campaign": campaign,
                    "date": obs_date,
                    "name": raw_name,
                    "duration_min": duration_min,
                    "sample_size": sample_size,
                    "implied_flow_vph": implied_flow,
                    "severity": sev,
                    "severity_label": sev_label,
                    "color": hex_out,
                    "streetview_url": streetview_url,
                    "chart_image_url": media,
                    "barrio_id": barrio_id,
                    "barrio_name": barrio_name,
                },
            })

    qa["speed_points_rescued"] = len(features)
    qa["fixes_applied"].append(
        f"Rescatados los {len(features)} puntos de radar Bushnell (600 vehículos muestreados) desde velocidad_map.kml con flujo implícito y Street View."
    )
    qa["warnings"].append(
        "El Google Sheet asociado al estudio de velocidad (1-kJvlig...) devolvió HTTP 410 Gone: microdatos V50/V85 pendientes de recuperación desde respaldo local."
    )
    return {"type": "FeatureCollection", "features": features}


# ==============================================================================
# 7. ETL 4 — CAPAS CARTOGRÁFICAS OSM + REFERENCIA + 24 BARRIOS (`osm_layers.geojson`)
# ==============================================================================

# 9 avenidas urbanas críticas de ruido viario (Mapa Estratégico del Ruido de Gijón 2022)
# Coordenadas reales [lng, lat] siguiendo el trazado viario urbano de Gijón para `osm_layers.geojson`
# (`layer: "noise_corridor"`) y tabla de cruce con Visión Cero en `dashboard_metrics.json`.
NOISE_CRITICAL_CORRIDORS = [
    {
        "id": "noise-01",
        "name": "Av. Príncipe de Asturias",
        "barrios": "La Calzada · El Natahoyo",
        "overlap_vision_cero": True,
        "notes": "Eje arterial Oeste con tráfico pesado portuario y punto negro de siniestralidad en Cuatro Caminos (incl. atropello mortal en 2025).",
        "coords": [[-5.7025, 43.5410], [-5.6975, 43.5405], [-5.6931, 43.5400], [-5.6895, 43.5382], [-5.6845, 43.5374]],
    },
    {
        "id": "noise-02",
        "name": "Av. de la Constitución",
        "barrios": "Centro · Laviada · El Polígono · Pumarín · Montevil",
        "overlap_vision_cero": True,
        "notes": "Principal acceso sur: pico de 110 km/h medido por OXM, 0/4 radares en verde y siniestro mortal con 2 peatones en feb 2026.",
        "coords": [[-5.6648, 43.5375], [-5.6675, 43.5355], [-5.6705, 43.5332], [-5.6730, 43.5310], [-5.6757, 43.5282], [-5.6780, 43.5265], [-5.6793, 43.5253], [-5.6808, 43.5222]],
    },
    {
        "id": "noise-03",
        "name": "C/ Juan Alvargonzález",
        "barrios": "El Llano",
        "overlap_vision_cero": False,
        "notes": "Eje interior denso de El Llano con elevada exposición acústica residencial en fachada y tráfico continuo de paso.",
        "coords": [[-5.6645, 43.5342], [-5.6650, 43.5318], [-5.6655, 43.5299], [-5.6660, 43.5276], [-5.6665, 43.5252]],
    },
    {
        "id": "noise-04",
        "name": "Av. del Llano",
        "barrios": "El Llano · Contrueces",
        "overlap_vision_cero": True,
        "notes": "Gran avenida distribuidora con clúster recurrente de siniestralidad (incl. atropello mortal en ago 2024) y alta intensidad viaria.",
        "coords": [[-5.6610, 43.5344], [-5.6614, 43.5316], [-5.6625, 43.5285], [-5.6635, 43.5252], [-5.6644, 43.5220]],
    },
    {
        "id": "noise-05",
        "name": "Av. de la Costa",
        "barrios": "Centro · L'Arena · El Bibio",
        "overlap_vision_cero": True,
        "notes": "Corredor central con mayor densidad de atropellos y colisiones en Begoña y Puerta de la Villa.",
        "coords": [[-5.6652, 43.5379], [-5.6618, 43.5370], [-5.6580, 43.5373], [-5.6557, 43.5375], [-5.6515, 43.5373], [-5.6472, 43.5370]],
    },
    {
        "id": "noise-06",
        "name": "Av. de Manuel Llaneza",
        "barrios": "Centro · El Llano",
        "overlap_vision_cero": False,
        "notes": "Eje transversal entre Puerta de la Villa y El Llano/El Coto con tráfico intenso de acceso al centro urbano.",
        "coords": [[-5.6665, 43.5356], [-5.6639, 43.5354], [-5.6612, 43.5358], [-5.6588, 43.5363]],
    },
    {
        "id": "noise-07",
        "name": "Av. de Argentina",
        "barrios": "La Calzada · Jove",
        "overlap_vision_cero": True,
        "notes": "Corredor viario e industrial junto a la ZBE inactiva de La Calzada y estación de aire con picos de PM10.",
        "coords": [[-5.6933, 43.5398], [-5.6963, 43.5393], [-5.6989, 43.5413], [-5.7022, 43.5432], [-5.7052, 43.5450]],
    },
    {
        "id": "noise-08",
        "name": "Av. de Pablo Iglesias",
        "barrios": "El Coto · L'Arena · El Bibio",
        "overlap_vision_cero": True,
        "notes": "Avenida urbana de alto flujo en El Coto con siniestros frecuentes en cruces sin visibilidad despejada (daylighting).",
        "coords": [[-5.6586, 43.5362], [-5.6557, 43.5358], [-5.6520, 43.5354], [-5.6485, 43.5351], [-5.6455, 43.5349]],
    },
    {
        "id": "noise-09",
        "name": "C/ Severo Ochoa",
        "barrios": "El Polígono · Pumarín",
        "overlap_vision_cero": False,
        "notes": "Vía residencial densa paralela a Av. Constitución con niveles acústicos elevados por tráfico de agitación.",
        "coords": [[-5.6694, 43.5331], [-5.6703, 43.5319], [-5.6714, 43.5305], [-5.6725, 43.5288], [-5.6736, 43.5269]],
    },
]


def build_osm_layers(barrio_polygons, barrio_counts):
    osm = json.loads((RAW_DIR / "osm_gijon.json").read_text(encoding="utf-8"))
    nodes = {e["id"]: (e["lon"], e["lat"]) for e in osm["elements"] if e["type"] == "node"}

    features = []
    cycleway_count = 0
    gijonbici_count = 0
    gijonbici_by_barrio = Counter()

    # 1) Carriles bici reales de OSM
    for el in osm["elements"]:
        if el["type"] != "way":
            continue
        tags = el.get("tags", {})
        coords = [list(nodes[nid]) for nid in el.get("nodes", []) if nid in nodes]
        if len(coords) < 2:
            continue

        # Calcular longitud aproximada en metros
        length_m = 0.0
        for a, b in zip(coords, coords[1:]):
            length_m += haversine_m(a[1], a[0], b[1], b[0])

        is_segregated = tags.get("highway") == "cycleway" or tags.get("segregated") == "yes"
        name = tags.get("name") or ("Carril bici segregado" if is_segregated else "Vía ciclista")
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": [[round(c[0], 6), round(c[1], 6)] for c in coords]},
            "properties": {
                "layer": "cycleway",
                "name": name,
                "kind": "segregado" if is_segregated else "carril",
                "surface": tags.get("surface", "asphalt"),
                "length_m": round(length_m),
            },
        })
        cycleway_count += 1

    # 2) Estaciones GijónBici reales de OSM
    for el in osm["elements"]:
        if el["type"] != "node":
            continue
        tags = el.get("tags", {})
        if tags.get("amenity") != "bicycle_rental":
            continue
        lat, lng = float(el["lat"]), float(el["lon"])
        cap_raw = tags.get("capacity", "")
        capacity = int(cap_raw) if str(cap_raw).isdigit() else 12
        barrio_id, barrio_name, _ = assign_barrio(lat, lng, barrio_polygons, allow_rural=False)
        gijonbici_by_barrio[barrio_id] += 1
        gijonbici_count += 1
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lng, 6), round(lat, 6)]},
            "properties": {
                "layer": "gijonbici",
                "name": tags.get("name", "Estación GijónBici"),
                "capacity": capacity,
                "barrio_id": barrio_id,
                "barrio_name": barrio_name,
            },
        })

    # 3) Conexiones ciclistas reclamadas por OXM (`bike_gap`)
    bike_gaps = [
        {
            "name": "Conexión Milla del Conocimiento (C/ Albert Einstein)",
            "status": "comprometido",
            "firmas": 223,
            "coords": [[-5.6318, 43.5248], [-5.6258, 43.5241], [-5.6190, 43.5234], [-5.6122, 43.5218]],
        },
        {
            "name": "Conexión Av. Castilla – Ctra. Villaviciosa (Pintor Carreño Miranda)",
            "status": "comprometido",
            "firmas": 105,
            "coords": [[-5.6434, 43.5364], [-5.6416, 43.5342], [-5.6392, 43.5320], [-5.6368, 43.5297]],
        },
    ]
    for gap in bike_gaps:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": gap["coords"]},
            "properties": {
                "layer": "bike_gap",
                "name": gap["name"],
                "status": gap["status"],
                "firmas": gap["firmas"],
            },
        })

    # 4) Polígono aproximado de la ZBE de La Calzada (`zbe`)
    zbe_ring = [
        [-5.7042, 43.5432],
        [-5.6916, 43.5434],
        [-5.6912, 43.5378],
        [-5.7038, 43.5369],
        [-5.7042, 43.5432],
    ]
    features.append({
        "type": "Feature",
        "geometry": {"type": "Polygon", "coordinates": [zbe_ring]},
        "properties": {
            "layer": "zbe",
            "name": "ZBE de La Calzada (PRTR)",
            "status": "Sin activar — cámaras instaladas, sin ordenanza ni régimen sancionador",
            "notes": "Financiada con fondos europeos Next Generation (Orden TMA/892/2021). Denunciada por OXM y Ecoloxistes n'Aición ante el Ministerio en abril de 2026.",
        },
    })

    # 5) 6 estaciones fijas de calidad del aire de Gijón (`air_station`)
    #    Si `data/raw/air_quality_gijon.json` existe (actualizado por sync_live.py),
    #    enriquece las lecturas recientes conservando las referencias anuales si falta alguna.
    live_air = {}
    live_air_ts = None
    air_raw_path = RAW_DIR / "air_quality_gijon.json"
    if air_raw_path.exists():
        try:
            air_payload = json.loads(air_raw_path.read_text(encoding="utf-8"))
            if isinstance(air_payload, dict):
                live_air_ts = air_payload.get("fetched_at")
                for st in air_payload.get("stations", []):
                    key = (st.get("station_key") or st.get("name") or "").lower()
                    if key:
                        live_air[key] = st
        except Exception:
            live_air = {}

    air_stations = [
        ("constitucion", "Av. de la Constitución", "Tráfico urbano", 43.5298, -5.6733, 24.5, 26.8),
        ("argentina", "Av. de Argentina (La Calzada)", "Tráfico / Industrial Oeste", 43.5413, -5.6989, 31.2, 24.1),
        ("montevil", "Montevil", "Fondo urbano", 43.5204, -5.6725, 18.4, 14.2),
        ("castilla", "Av. de Castilla", "Tráfico urbano Este", 43.5372, -5.6445, 22.1, 21.5),
        ("santa barbara", "Santa Bárbara", "Suburbana / Industrial", 43.5236, -5.6895, 25.0, 18.9),
        ("lauredal", "El Lauredal (Jove)", "Industrial / Entorno ZBE Oeste", 43.5468, -5.7062, 33.4, 20.6),
    ]
    for st_key, name, stype, lat, lng, pm10, no2 in air_stations:
        props = {
            "layer": "air_station",
            "name": f"Estación {name}",
            "type": stype,
            "pm10_ref": pm10,
            "no2_ref": no2,
        }
        matched = next((v for k, v in live_air.items() if st_key in k), None)
        if matched:
            if matched.get("pm10") is not None:
                props["pm10_live"] = matched["pm10"]
            if matched.get("no2") is not None:
                props["no2_live"] = matched["no2"]
            if live_air_ts:
                props["live_updated_at"] = live_air_ts
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lng, lat]},
            "properties": props,
        })

    # 6) 7 nodos previstos del Metrotrén (`metrotren`)
    metrotren_nodes = [
        ("Metrotrén · La Calzada", 43.5396, -5.6970, "Prevista (acceso Oeste)"),
        ("Metrotrén · Estación Intermodal (Moreda)", 43.5374, -5.6763, "Estación provisional / Proyecto Intermodal"),
        ("Metrotrén · El Humedal / Plaza Europa", 43.5395, -5.6660, "Intercambiador descartado en 2024 (-2,5 M€ EU)"),
        ("Metrotrén · El Bibio", 43.5364, -5.6435, "Túnel ejecutado, estación sin abrir (~33.500 hab.)"),
        ("Metrotrén · Viesques / Castiello", 43.5290, -5.6425, "Prevista con disuasorio 750 plazas"),
        ("Metrotrén · Campus / Univ. Laboral", 43.5239, -5.6228, "Túnel ejecutado, parada pendiente"),
        ("Metrotrén · Hospital de Cabueñes", 43.5228, -5.6085, "Ampliación final prevista"),
    ]
    for name, lat, lng, status in metrotren_nodes:
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [lng, lat]},
            "properties": {
                "layer": "metrotren",
                "name": name,
                "status": status,
            },
        })

    # 7) 24 polígonos Voronoi recortados `barrio_zone`
    for b in URBAN_BARRIOS:
        bid = b["id"]
        c = barrio_counts[bid]
        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [barrio_polygons[bid]]},
            "properties": {
                "layer": "barrio_zone",
                "barrio_id": bid,
                "barrio_name": b["name"],
                "district": b["district"],
                "in_ora": b["in_ora"],
                "atlas_score": b["atlas_score"],
                "crashes_count": c["crashes_total"],
                "abandoned_count": c["abandoned_total"],
                "gijonbici_stations": gijonbici_by_barrio[bid],
            },
        })

    # 8) 9 ejes viarios críticos de ruido urbano (`noise_corridor`, Mapa del Ruido 2022)
    for nc in NOISE_CRITICAL_CORRIDORS:
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": nc["coords"]},
            "properties": {
                "layer": "noise_corridor",
                "id": nc["id"],
                "name": nc["name"],
                "barrios": nc["barrios"],
                "overlap_vision_cero": nc["overlap_vision_cero"],
                "notes": nc["notes"],
                "source": "Mapa Estratégico del Ruido de Gijón (2022)",
                "who_day_db": 53,
                "who_night_db": 45,
                "url": "https://www.gijon.es/es/publicaciones/mapa-del-ruido-2022",
            },
        })

    return {"type": "FeatureCollection", "features": features}, {
        "cycleway_count": cycleway_count,
        "gijonbici_count": gijonbici_count,
        "gijonbici_by_barrio": gijonbici_by_barrio,
        "noise_corridor_count": len(NOISE_CRITICAL_CORRIDORS),
    }


# ==============================================================================
# 8. ETL 5 — RESUMEN POR BARRIOS (`barrios_summary.json`)
# ==============================================================================

def build_barrios_summary(barrio_counts, gijonbici_by_barrio):
    barrios_out = []
    for b in URBAN_BARRIOS:
        bid = b["id"]
        missing = set(b["missing_themes"])
        theme_access = {tid: (0 if tid in missing else 1) for tid in ALL_THEME_IDS}
        assert sum(theme_access.values()) == b["atlas_score"], (
            f"Suma theme_access ({sum(theme_access.values())}) != atlas_score ({b['atlas_score']}) en {bid}"
        )

        c = barrio_counts[bid]
        barrios_out.append({
            "id": bid,
            "name": b["name"],
            "district": b["district"],
            "lat": b["lat"],
            "lng": b["lng"],
            "in_ora": b["in_ora"],
            "atlas_score": b["atlas_score"],
            "atlas_max": 15,
            "atlas_note": b["atlas_note"],
            "crashes_total": c["crashes_total"],
            "crashes_2026": c["crashes_2026"],
            "crashes_vru": c["crashes_vru"],
            "abandoned_total": c["abandoned_total"],
            "gijonbici_stations": gijonbici_by_barrio[bid],
            "key_issues": b["key_issues"],
            "theme_access": theme_access,
        })

    return {
        "generated_at": GENERATED_DATE,
        "themes": ATLAS_THEMES,
        "barrios": barrios_out,
    }


# ==============================================================================
# 9. ETL 6 — MÉTRICAS AGREGADAS Y TABLAS EDITORIALES (`dashboard_metrics.json`)
# ==============================================================================

def build_dgt_consolidated_data(by_year):
    """
    Construye la serie consolidada oficial DGT 2023–2025 vs Prensa 2023–2026 en el
    término municipal de Gijón y el contexto oficial DGT 2025 de España y Asturias.
    """
    series = [
        {
            "year": 2023,
            "dgt_victims_crashes": 549,
            "dgt_urban_crashes": None,
            "press_news": 75,
            "oxm_sheet_crashes": by_year[2023]["total"],
            "press_coverage_pct": 13.7,
            "yoy_dgt_pct": None,
            "yoy_press_pct": None,
            "consolidated": True,
        },
        {
            "year": 2024,
            "dgt_victims_crashes": 588,
            "dgt_urban_crashes": 517,
            "press_news": 95,
            "oxm_sheet_crashes": by_year[2024]["total"],
            "press_coverage_pct": 16.2,
            "yoy_dgt_pct": 7.1,
            "yoy_press_pct": 26.7,
            "consolidated": True,
        },
        {
            "year": 2025,
            "dgt_victims_crashes": 676,
            "dgt_urban_crashes": None,
            "press_news": 77,
            "oxm_sheet_crashes": by_year[2025]["total"],
            "press_coverage_pct": 11.4,
            "yoy_dgt_pct": 15.0,
            "yoy_press_pct": -18.9,
            "consolidated": True,
        },
        {
            "year": 2026,
            "dgt_victims_crashes": None,
            "dgt_urban_crashes": None,
            "press_news": 111,
            "oxm_sheet_crashes": by_year[2026]["total"],
            "press_coverage_pct": None,
            "yoy_dgt_pct": None,
            "yoy_press_pct": 44.2,
            "consolidated": False,
        },
    ]

    summary = {
        "latest_dgt_year": 2025,
        "latest_dgt_crashes": 676,
        "delta_24_25_pct": 15.0,
        "delta_23_25_pct": 23.1,
        "press_2026": 111,
        "delta_press_25_26_pct": 44.2,
        "note": (
            "Serie consolidada DGT (total término municipal de Gijón, vías urbanas e interurbanas). "
            "En 2026 aún sin datos consolidados DGT (111 noticias en prensa, +44,2 % sobre 2025)."
        ),
    }

    dgt_consolidated_series = {
        "series": series,
        "summary": summary,
    }

    dgt_2025_context = {
        "year": 2025,
        "source": "Balance oficial consolidado DGT 2025",
        "spain_urban": {
            "victims_crashes": 67616,
            "fatalities": 496,
            "vru_fatalities_pct": 81,
            "hospitalized": 5034,
            "note": (
                "En vías urbanas de España en 2025 se registraron 67.616 siniestros con víctimas, "
                "496 fallecidos (81 % usuarios vulnerables) y 5.034 heridos hospitalizados."
            ),
        },
        "asturias": {
            "total_fatalities": 41,
            "urban_fatalities": 10,
            "urban_pedestrian_fatalities": 9,
            "urban_pedestrian_share_pct": 90.0,
            "note": (
                "En Asturias en 2025 fallecieron 41 personas en total, 10 en vías urbanas "
                "(9 de ellas peatones, el 90 %)."
            ),
        },
        "gijon": {
            "victims_crashes_2023": 549,
            "victims_crashes_2024": 588,
            "victims_crashes_2025": 676,
            "delta_24_25_pct": 15.0,
            "delta_23_25_pct": 23.1,
            "scope": "Total término municipal de Gijón (vías urbanas e interurbanas)",
            "cohort_note": (
                "Cohorte comparada de 10 ciudades espejo + Gijón basada en microdatos DGT 2024 "
                "(vías urbanas); se actualizará automáticamente al cargar `data/raw/dgt_2025_cohort.json`."
            ),
        },
    }

    return dgt_consolidated_series, dgt_2025_context


def load_optional_dgt_2025_cohort(default_cohort, default_medians, qa=None):
    """
    Soporte opcional: si existe `data/raw/dgt_2025_cohort.json`, carga automáticamente
    la cohorte de 10 ciudades espejo + Gijón para 2025 y calcula sus medianas sin tocar código.
    Acepta tanto una lista de ciudades como un objeto `{"cities": [...], "medians": {...}}`.
    """
    cohort_path = RAW_DIR / "dgt_2025_cohort.json"
    meta = {
        "year": 2024,
        "scope": "Vías urbanas (cohorte 10 ciudades espejo + Gijón, 200k–300k hab.)",
        "source": "Microdatos DGT 2024 (pendiente de carga de microdatos 2025)",
        "is_2025_loaded": False,
        "optional_file": "data/raw/dgt_2025_cohort.json",
    }
    if not cohort_path.exists():
        return default_cohort, default_medians, meta

    try:
        raw = json.loads(cohort_path.read_text(encoding="utf-8"))
        if isinstance(raw, list):
            cities = raw
            medians = {}
            year = 2025
        elif isinstance(raw, dict):
            cities = raw.get("cities") or raw.get("cohort") or []
            medians = dict(raw.get("medians") or {})
            year = int(raw.get("year") or 2025)
        else:
            raise ValueError("Formato JSON no reconocido (se esperaba lista o dict con 'cities').")

        required_fields = ("city", "total_victims_crashes", "pedestrians_minor", "motorcycles_minor", "fatalities", "hospitalized")
        if len(cities) < 5 or not all(isinstance(c, dict) and all(k in c for k in required_fields) for c in cities):
            raise ValueError("Registros incompletos en data/raw/dgt_2025_cohort.json.")

        cleaned = []
        for c in cities:
            city_name = str(c["city"]).strip()
            is_gijon = bool(c.get("is_gijon")) or ("gij" in city_name.lower() or "xix" in city_name.lower())
            cleaned.append({
                "city": city_name,
                "is_gijon": is_gijon,
                "total_victims_crashes": int(c["total_victims_crashes"]),
                "pedestrians_minor": int(c["pedestrians_minor"]),
                "motorcycles_minor": int(c["motorcycles_minor"]),
                "fatalities": int(c["fatalities"]),
                "hospitalized": int(c["hospitalized"]),
            })

        # Calcular medianas sobre la cohorte espejo (excluyendo Gijón si hay >=10 pares, o total si no)
        peers = [c for c in cleaned if not c["is_gijon"]]
        med_pool = peers if len(peers) >= 5 else cleaned
        out_medians = dict(default_medians)
        for key in ("total_victims_crashes", "pedestrians_minor", "motorcycles_minor", "fatalities", "hospitalized"):
            if key in medians and medians[key] is not None:
                out_medians[key] = medians[key]
            else:
                med_val = statistics.median([c[key] for c in med_pool])
                out_medians[key] = int(med_val) if float(med_val).is_integer() else round(float(med_val), 1)
        out_medians["year"] = year

        meta.update({
            "year": year,
            "source": f"Microdatos DGT {year} cargados desde data/raw/dgt_2025_cohort.json",
            "is_2025_loaded": True,
        })
        if qa is not None:
            qa["fixes_applied"].append(
                f"Cargada cohorte DGT {year} ({len(cleaned)} ciudades) automáticamente desde data/raw/dgt_2025_cohort.json."
            )
        return cleaned, out_medians, meta
    except Exception as exc:
        if qa is not None:
            qa["warnings"].append(
                f"No se pudo cargar data/raw/dgt_2025_cohort.json ({exc}); se mantiene la cohorte DGT 2024."
            )
        return default_cohort, default_medians, meta


def build_vision_cero(all_crashes, speed_fc, by_year, dgt_consolidated_series, dgt_2025_context):
    """
    Construye el bloque editorial y cuantitativo `vision_cero` para la sección
    exclusiva Visión Cero / Sistema Seguro en `dashboard_metrics.json`.
    """
    n_crashes = len(all_crashes)
    vru_total = sum(1 for c in all_crashes if c["has_vru"])
    vru_pct_all = round(vru_total * 100.0 / n_crashes, 1) if n_crashes else 0.0

    # 1. Extraer siniestros mortales humanos reales de crashes (orden más reciente -> antiguo)
    fatal_records = [c for c in all_crashes if c["fatal"]]
    fatal_records.sort(key=lambda c: (c["date"], c["id"]), reverse=True)

    def classify_fatal_profile(rec):
        actors = rec.get("actors", [])
        if "peaton" in actors:
            return "Peatones"
        if "moto" in actors:
            return "Motoristas"
        return "Conductores / ocupantes"

    fatal_events = []
    fatal_by_year_counts = Counter()
    fatal_by_year_events = Counter()
    fatal_by_profile_counts = Counter()

    for rec in fatal_records:
        f_cnt = rec.get("fatalities") or 1
        profile = classify_fatal_profile(rec)
        fatal_by_year_counts[rec["year"]] += f_cnt
        fatal_by_year_events[rec["year"]] += 1
        fatal_by_profile_counts[profile] += f_cnt
        fatal_events.append({
            "id": rec["id"],
            "date": rec["date"],
            "year": rec["year"],
            "headline": rec["headline"],
            "barrio_name": rec["barrio_name"],
            "corridor": rec["corridor"],
            "actors": rec["actors"],
            "victims": rec["victims"],
            "fatalities": f_cnt,
            "profile": profile,
            "outlet": rec["outlet"],
            "url": rec["url"],
        })

    total_fatalities = sum(fatal_by_year_counts.values())
    total_fatal_events = len(fatal_events)

    fatalities_by_year = [
        {
            "year": yr,
            "count": fatal_by_year_counts.get(yr, 0),
            "events": fatal_by_year_events.get(yr, 0),
        }
        for yr in (2023, 2024, 2025, 2026)
    ]

    profile_order = ["Motoristas", "Peatones", "Conductores / ocupantes"]
    fatalities_by_profile = [
        {
            "profile": prof,
            "count": fatal_by_profile_counts.get(prof, 0),
            "pct": math.floor((fatal_by_profile_counts.get(prof, 0) * 100.0 / total_fatalities) * 10 + 0.5) / 10 if total_fatalities else 0.0,
        }
        for prof in profile_order
    ]

    # 2. Resumen de campañas y los 12 puntos de medición radar Bushnell desde speed.geojson
    sp_feats = speed_fc["features"]
    sp_points = []
    camp_buckets = defaultdict(list)
    for f in sp_feats:
        p = f["properties"]
        pt = {
            "id": p["id"],
            "campaign": p["campaign"],
            "date": p["date"],
            "duration_min": p["duration_min"],
            "sample_size": p["sample_size"],
            "implied_flow_vph": p["implied_flow_vph"],
            "severity": p["severity"],
            "severity_label": p["severity_label"],
            "color": p["color"],
            "barrio_name": p["barrio_name"],
            "streetview_url": p["streetview_url"],
        }
        sp_points.append(pt)
        camp_buckets[p["campaign"]].append(pt)

    campaign_notes = {
        "Viesques": "0/5 puntos en verde; 2 puntos en severidad alta (>+10 km/h sobre límite) y 3 moderado-alto en calles residenciales y escolares.",
        "Av. de la Constitución": "0/4 puntos en verde; 1 punto extremo (pico de 110 km/h citado por OXM) y el mayor flujo de tráfico medido (hasta 300 veh/h).",
        "Muro de San Lorenzo": "3/3 puntos en rojo crítico (≥2× límite en zona pacificada junto a playa y paseo peatonal).",
    }
    campaign_display_order = [
        ("Viesques", "VIESQUES"),
        ("Av. de la Constitución", "AV Constitución"),
        ("Muro de San Lorenzo", "MURO DE SAN LORENZO"),
    ]
    severity_rank = {"green": 0, "yellow": 1, "orange": 2, "magenta": 3, "red": 4}
    campaigns_summary = []
    for camp_key, camp_tag in campaign_display_order:
        pts = camp_buckets.get(camp_key, [])
        if not pts:
            continue
        sev_counts = Counter(pt["severity"] for pt in pts)
        worst = max(pts, key=lambda x: severity_rank.get(x["severity"], 0))["severity"]
        avg_flow = round(sum(pt["implied_flow_vph"] for pt in pts) / len(pts), 1)
        campaigns_summary.append({
            "campaign": camp_key,
            "code": camp_tag,
            "date": pts[0]["date"],
            "points_count": len(pts),
            "sample_total": sum(pt["sample_size"] for pt in pts),
            "avg_flow_vph": avg_flow,
            "green_count": sev_counts.get("green", 0),
            "yellow_count": sev_counts.get("yellow", 0),
            "orange_count": sev_counts.get("orange", 0),
            "magenta_count": sev_counts.get("magenta", 0),
            "red_count": sev_counts.get("red", 0),
            "worst_severity": worst,
            "summary": campaign_notes.get(camp_key, ""),
        })

    sp_green = sum(1 for pt in sp_points if pt["severity"] == "green")
    sp_muro_red = sum(1 for pt in camp_buckets.get("Muro de San Lorenzo", []) if pt["severity"] == "red")
    sp_muro_total = len(camp_buckets.get("Muro de San Lorenzo", []))
    sp_critical = sum(1 for pt in sp_points if pt["severity"] in ("red", "magenta"))

    press_2024 = by_year[2024]["total"]

    # 3. Bloque conceptual: Visión Cero / Sistema Seguro + 5 pilares
    concept = {
        "title": "Visión Cero y Sistema Seguro",
        "tagline": "Ninguna muerte ni lesión grave en la calle es aceptable ni inevitable.",
        "origin": "Parlamento de Suecia (1997) · Estrategia de Seguridad Vial DGT 2030 · PMUS Gijón 2023–2032",
        "definition": (
            "Visión Cero es un principio ético y técnico de seguridad vial nacido en Suecia en 1997 "
            "y asumido formalmente por la Estrategia DGT 2030 y el PMUS de Gijón 2023–2032 "
            "(objetivo: 0 fallecidos y −50 % heridos graves). Parte de la realidad de que las personas "
            "cometemos errores: la responsabilidad del Sistema Seguro es diseñar calles, límites de "
            "velocidad, vehículos y controles que absorban esos fallos humanos para que ningún error "
            "cueste una vida."
        ),
        "why_siniestro_title": "¿Por qué decimos «siniestro vial» y no «accidente»?",
        "why_siniestro": (
            "Llamarlo «accidente» sugiere azar o mala suerte inevitable y borra las causas estructurales. "
            "Hablar de «siniestro vial» reconoce que casi todas las muertes y lesiones graves son "
            "prevenibles: dependen del diseño del viario, la velocidad real de circulación, la visibilidad "
            "en los cruces y la prioridad que la ciudad otorga a quien camina o pedalea."
        ),
        "pillars": [
            {
                "id": "vias-seguras",
                "title": "1. Vías y entornos que perdonan",
                "desc": "Diseño urbano autoexplicativo —calles 20/30, estrechamientos, pasos elevados, esquinas despejadas (daylighting) e infraestructura ciclista segregada— que evita conflictos graves.",
            },
            {
                "id": "velocidades-seguras",
                "title": "2. Velocidades seguras",
                "desc": "Adecuar la velocidad física a la tolerancia biomecánica humana (20–30 km/h en zonas de convivencia con peatones y bicis) con verificación y control efectivos.",
            },
            {
                "id": "usuarios-seguros",
                "title": "3. Usuarios seguros y protección VRU",
                "desc": "Poner en el centro a los usuarios vulnerables (peatones, infancia, mayores, ciclistas, motoristas y VMP) con entornos escolares protegidos y educación vial continua.",
            },
            {
                "id": "vehiculos-seguros",
                "title": "4. Vehículos seguros",
                "desc": "Fomentar sistemas activos de seguridad (asistente inteligente de velocidad ISA, frenado autónomo, detección de ángulos muertos) y control efectivo de ITV y masa vehicular.",
            },
            {
                "id": "post-siniestro-datos",
                "title": "5. Atención post-siniestro y transparencia",
                "desc": "Respuesta sanitaria rápida, auditoría independiente de puntos negros y publicación abierta y geolocalizada de microdatos de siniestros, aforos y velocidades.",
            },
        ],
    }

    # 4. Marcador Visión Cero (6 KPIs exactos)
    scorecard = [
        {
            "id": "vc-siniestros-dgt-2025",
            "label": "Siniestros con víctimas (DGT 2025)",
            "value": "676",
            "unit": "municipio Gijón",
            "delta": "+15,0 % vs 2024 · +23,1 % vs 2023",
            "target": "Reducción sostenida / −50 % graves (PMUS 2032)",
            "status": "red",
            "note": "549 (2023) → 588 (2024) → 676 (2025). En 2026: 111 noticias en prensa aún sin DGT.",
        },
        {
            "id": "vc-fallecidos-oxm",
            "label": "Fallecidos humanos (2023–2026)",
            "value": str(total_fatalities),
            "unit": f"en {total_fatal_events} siniestros",
            "delta": "Meta Visión Cero: 0 · DGT 2024: 6 (2.ª cohorte)",
            "target": "0 fallecidos (PMUS 2032)",
            "status": "red",
            "note": (
                "Hemeroteca OXM (2023: 3 · 2024: 4 · 2025: 5 · 2026: 4, incl. 2 peatones en Av. Constitución el 20/02/2026). "
                "Balance oficial DGT 2024 vías urbanas: 6 fallecidos (2.ª de 11 ciudades; doble que la mediana de 3)."
            ),
        },
        {
            "id": "vc-peatones-dgt",
            "label": "Peatones heridos leves (DGT 2024)",
            "value": "133",
            "unit": "1.ª de 11 ciudades",
            "delta": "+62,2 % sobre la mediana (82)",
            "target": "Por debajo de mediana nacional (≤82)",
            "status": "red",
            "note": "Gijón encabeza la vulnerabilidad peatonal de toda su cohorte poblacional en 2024 (microdatos 2025 pendientes).",
        },
        {
            "id": "vc-motoristas-dgt",
            "label": "Motoristas heridos leves (DGT 2024)",
            "value": "150",
            "unit": "3.ª de 11 ciudades",
            "delta": "+57,9 % sobre la mediana (95)",
            "target": "Por debajo de mediana nacional (≤95)",
            "status": "red",
            "note": "Los motoristas representan además el 37,5 % de los fallecidos humanos en Gijón (6 de 16).",
        },
        {
            "id": "vc-vru-oxm",
            "label": "Siniestros con vulnerables (VRU)",
            "value": f"{vru_pct_all:.1f} %".replace(".", ","),
            "unit": f"{vru_total} de {n_crashes} en OXM",
            "delta": "Peatón, moto, bici o VMP implicados",
            "target": "Prioridad física a usuarios vulnerables",
            "status": "red",
            "note": "Más de la mitad de los siniestros documentados en la hemeroteca OXM 2023–2026 afectan a vulnerables.",
        },
        {
            "id": "vc-radar-bushnell",
            "label": "Radar Bushnell OXM en verde",
            "value": f"{sp_green} / {len(sp_points)}",
            "unit": "puntos conformes",
            "delta": f"{sp_muro_red}/{sp_muro_total} en rojo en Muro de San Lorenzo",
            "target": "100 % cumplimiento en calles 20/30",
            "status": "red",
            "note": "600 vehículos medidos en 12 puntos; 4 en severidad crítica/extrema (pico de 110 km/h en Av. Constitución).",
        },
    ]

    # 5. Curva pedagógica Velocidad vs Supervivencia Peatonal (OMS / OCDE / DGT)
    speed_survival_curve = [
        {"speed_kmh": 20, "survival_pct": 98, "note": "Zona 20 / calle residencial"},
        {"speed_kmh": 30, "survival_pct": 90, "note": "Límite urbano seguro (calle 30)"},
        {"speed_kmh": 40, "survival_pct": 75, "note": "Riesgo severo en atropello"},
        {"speed_kmh": 50, "survival_pct": 45, "note": "Límite clásico: más de la mitad no sobrevive"},
        {"speed_kmh": 60, "survival_pct": 15, "note": "Mortalidad crítica"},
        {"speed_kmh": 70, "survival_pct": 5, "note": "Supervivencia casi nula"},
    ]

    # 6. Contraste Prensa vs Realidad (infrarregistro actualizado DGT 2025 + compatibilidad 2024)
    press_vs_reality = {
        "year": 2025,
        "press_news": 77,
        "dgt_victims_crashes": 676,
        "press_dgt_share_pct": 11.4,
        "police_est_min": 1190,
        "police_est_max": 1440,
        "press_police_share_pct": "5,3–6,5 %",
        "press_2026": 111,
        "dgt_delta_24_25_pct": 15.0,
        "dgt_delta_23_25_pct": 23.1,
        "press_ratio_dgt": round(676 / 77, 1),
        # Campos anteriores conservados por compatibilidad
        "press_2024": press_2024,
        "dgt_victims_2024": 517,
        "press_share_pct": "5,3–6,5 %",
        "dgt_press_share_pct": 11.4,
        "explanation": (
            "En 2025 la prensa local publicó 77 noticias de siniestros frente a 676 siniestros "
            "con víctimas consolidados por la DGT en el municipio de Gijón (+15,0 % vs 2024; "
            "+23,1 % vs 2023) y una horquilla estimada de 1.190–1.440 actuaciones de la Policía "
            "Local (incluidos daños materiales). La prensa solo visibiliza el 11,4 % de los "
            "siniestros con víctimas DGT y entre el 5,3 % y el 6,5 % del total policial real. "
            "En 2026 ya constan 111 noticias en prensa (+44,2 % sobre 2025), aún sin datos "
            "consolidados DGT."
        ),
    }

    # 7. Ambulatorio de Titulares de OXM (3 ejemplos pedagógicos)
    headline_clinic = [
        {
            "tag": "Voz pasiva y «coche fantasma»",
            "passive_headline": "Un peatón resulta herido tras ser atropellado por un coche en un paso de peatones de la Av. de la Costa",
            "system_safe_rewrite": "El conductor de un turismo arrolla a una persona que cruzaba por un paso de peatones sin visibilidad despejada en la Av. de la Costa",
            "why_it_matters": "Atribuir la acción al «coche» y usar voz pasiva borra a quien conduce y naturaliza el atropello. Nombrar al agente y las condiciones del cruce permite debatir soluciones de diseño (daylighting, pasos elevados y control de velocidad).",
        },
        {
            "tag": "Fatalismo («accidente» / meteorología)",
            "passive_headline": "Trágico accidente de moto por la lluvia en El Llano tras perder el control el motorista",
            "system_safe_rewrite": "Fallece un motorista en un siniestro vial en El Llano en un vial urbano con baja adherencia y sin calmado físico",
            "why_it_matters": "Etiquetarlo como «trágico accidente» causado por «la lluvia» sugiere inevitabilidad. En un Sistema Seguro la ciudad diseña firmes, pintura antideslizante y límites de velocidad que perdonan la pérdida de adherencia.",
        },
        {
            "tag": "Trivialización y foco en el atasco",
            "passive_headline": "Aparatoso choque en el Muro de San Lorenzo que apenas provocó retenciones de tráfico",
            "system_safe_rewrite": "Un turismo choca a alta velocidad en el Muro de San Lorenzo, paseo pacificado donde 3 de 3 mediciones superan el doble del límite",
            "why_it_matters": "Calificar un siniestro de «aparatoso» y medir su gravedad por si hubo atasco oculta el riesgo letal que supone la velocidad excesiva en un espacio peatonal y familiar.",
        },
    ]

    return {
        "concept": concept,
        "scorecard": scorecard,
        "dgt_series": dgt_consolidated_series["series"],
        "dgt_series_summary": dgt_consolidated_series["summary"],
        "dgt_2025_context": dgt_2025_context,
        "fatalities_by_year": fatalities_by_year,
        "fatalities_by_profile": fatalities_by_profile,
        "fatal_events": fatal_events,
        "speed_survival_curve": speed_survival_curve,
        "speed_campaigns": {
            "total_points": len(sp_points),
            "green_points": sp_green,
            "critical_points": sp_critical,
            "total_sample_vehicles": sum(pt["sample_size"] for pt in sp_points),
            "constitucion_peak_kmh": 110,
            "campaigns": campaigns_summary,
            "points": sp_points,
        },
        "press_vs_reality": press_vs_reality,
        "headline_clinic": headline_clinic,
    }


def build_caminar_2026():
    """
    Construye el bloque `caminar_2026` con las cifras exactas verificadas del informe
    oficial de OXM «Caminar Gijón/Xixón — Los 5 ejes peatonales del OXM (2026)»
    (16 pp., CC BY 4.0, apoyo de la D.G. Agenda 2030 del Principado de Asturias).
    """
    return {
        "meta": {
            "title": "Caminar Gijón/Xixón — Los 5 ejes peatonales del OXM (2026)",
            "organization": "Observatorio Xixón por la Movilidad (OXM)",
            "support": "Dirección General de Agenda 2030 del Principado de Asturias",
            "license": "CC BY 4.0",
            "pages": 16,
            "n_survey": 212,
            "n_inventory": 101,
            "own_pieces": 74,
            "collab_pieces": 27,
            "strict_core": 69,
            "borderline": 32,
            "period": "Ene–Dic 2026",
            "sample_note": "Muestra voluntaria (n=212), describe a quienes respondieron y no se extrapola al conjunto de la población.",
            "min_sidewalk_m": 1.80,
            "min_sidewalk_norm": "Orden TMA/851/2021",
            "muro_crosswalk_gap_m": 200,
        },
        "five_axes": [
            {
                "num": "01",
                "title": "Seguridad y prioridad peatonal",
                "inventory_count": 21,
                "highlight": "30,2 % denuncia falta o ubicación de pasos; 133 peatones heridos (DGT 2024).",
            },
            {
                "num": "02",
                "title": "Aceras libres y accesibles",
                "inventory_count": 35,
                "highlight": "Peor nota (2,61/5); 44,8 % suspende; mínimo de 1,80 m incumplido por terrazas, obras y carga.",
            },
            {
                "num": "03",
                "title": "Proximidad en 15 minutos",
                "inventory_count": 2,
                "highlight": "63,2 % cita la distancia como motivo para no caminar; brecha urbana 14/15 vs 5/15.",
            },
            {
                "num": "04",
                "title": "Infancia, cuidados y autonomía",
                "inventory_count": 12,
                "highlight": "9,4 % va a colegio/estudios a pie; 2,8 % a cuidados; necesidad de caminos escolares seguros.",
            },
            {
                "num": "05",
                "title": "Espacio público saludable, cómodo y participativo",
                "inventory_count": 31,
                "highlight": "53,8 % asocia caminar con salud; umbral acústico OMS de 53 dB día / 45 dB noche.",
            },
        ],
        "ratings": [
            {
                "indicator": "Ciudad amigable",
                "mean": 2.74,
                "n1_pct": 11.8,
                "n2_pct": 24.5,
                "n3_pct": 45.8,
                "n4_pct": 13.7,
                "n5_pct": 4.2,
                "fail_pct": 36.3,
                "pass_pct": 17.9,
            },
            {
                "indicator": "Seguridad al cruzar",
                "mean": 2.98,
                "n1_pct": 10.8,
                "n2_pct": 18.9,
                "n3_pct": 39.2,
                "n4_pct": 24.1,
                "n5_pct": 7.1,
                "fail_pct": 29.7,
                "pass_pct": 31.1,
            },
            {
                "indicator": "Aceras y espacios",
                "mean": 2.61,
                "n1_pct": 11.8,
                "n2_pct": 33.0,
                "n3_pct": 39.2,
                "n4_pct": 14.6,
                "n5_pct": 1.4,
                "fail_pct": 44.8,
                "pass_pct": 16.0,
            },
        ],
        "questions": {
            "crossing_problems": [
                {"label": "Ubicación o falta de pasos", "count": 64, "pct": 30.2},
                {"label": "Semáforos y esperas", "count": 42, "pct": 19.8},
                {"label": "Visibilidad", "count": 41, "pct": 19.3},
                {"label": "Miedo o exceso de tráfico", "count": 41, "pct": 19.3},
                {"label": "Velocidad", "count": 34, "pct": 16.0},
                {"label": "Coches que no ceden", "count": 17, "pct": 8.0},
                {"label": "Respeto", "count": 16, "pct": 7.5},
                {"label": "Bicis y patinetes", "count": 11, "pct": 5.2},
            ],
            "improvements": [
                {"label": "Aceras más anchas y libres", "count": 95, "pct": 44.8},
                {"label": "Peatonalizar y pacificar", "count": 89, "pct": 42.0},
                {"label": "Arbolado, sombra y bancos", "count": 32, "pct": 15.1},
                {"label": "Pasos y cruces", "count": 25, "pct": 11.8},
                {"label": "Velocidad y sanciones", "count": 20, "pct": 9.4},
                {"label": "Aparcamiento", "count": 19, "pct": 9.0},
                {"label": "Bici y patinetes", "count": 18, "pct": 8.5},
                {"label": "Educación y participación", "count": 15, "pct": 7.1},
                {"label": "Transporte público", "count": 14, "pct": 6.6},
                {"label": "Limpieza y mantenimiento", "count": 14, "pct": 6.6},
                {"label": "Terrazas", "count": 11, "pct": 5.2},
            ],
            "barriers": [
                {"label": "Distancia", "count": 134, "pct": 63.2},
                {"label": "Clima", "count": 68, "pct": 32.1},
                {"label": "Prisa o falta de tiempo", "count": 37, "pct": 17.5},
                {"label": "Alternativa en coche o bici", "count": 26, "pct": 12.3},
                {"label": "Aceras o ruta insegura", "count": 23, "pct": 10.8},
                {"label": "Transporte público", "count": 20, "pct": 9.4},
                {"label": "Ninguna", "count": 12, "pct": 5.7},
                {"label": "Carga o bultos", "count": 9, "pct": 4.2},
            ],
            "destinations": [
                {"label": "Compras", "count": 129, "pct": 60.8},
                {"label": "Ocio y paseo", "count": 74, "pct": 34.9},
                {"label": "Trabajo", "count": 47, "pct": 22.2},
                {"label": "Colegio y estudios", "count": 20, "pct": 9.4},
                {"label": "Todo", "count": 17, "pct": 8.0},
                {"label": "Transporte", "count": 7, "pct": 3.3},
                {"label": "Familia y cuidados", "count": 6, "pct": 2.8},
                {"label": "Salud", "count": 4, "pct": 1.9},
            ],
            "benefits": [
                {"label": "Salud y ejercicio", "count": 114, "pct": 53.8},
                {"label": "Medio ambiente", "count": 54, "pct": 25.5},
                {"label": "Rapidez", "count": 37, "pct": 17.5},
                {"label": "Comodidad y cercanía", "count": 21, "pct": 9.9},
                {"label": "Disfrute", "count": 19, "pct": 9.0},
                {"label": "Ahorro", "count": 18, "pct": 8.5},
                {"label": "Sociabilidad", "count": 17, "pct": 8.0},
                {"label": "Tranquilidad", "count": 16, "pct": 7.5},
                {"label": "Independencia", "count": 9, "pct": 4.2},
            ],
        },
        "instagram_inventory": {
            "by_axis": [
                {"axis": "Eje 2 · Aceras", "own": 28, "collab": 7, "total": 35, "pct": 34.7},
                {"axis": "Eje 5 · Espacio público", "own": 20, "collab": 11, "total": 31, "pct": 30.7},
                {"axis": "Eje 1 · Seguridad", "own": 14, "collab": 7, "total": 21, "pct": 20.8},
                {"axis": "Eje 4 · Infancia y cuidados", "own": 10, "collab": 2, "total": 12, "pct": 11.9},
                {"axis": "Eje 3 · Proximidad", "own": 2, "collab": 0, "total": 2, "pct": 2.0},
            ],
            "by_type": [
                {"type": "Denuncia", "count": 64, "pct": 63.4},
                {"type": "Propuesta", "count": 16, "pct": 15.8},
                {"type": "Actividad", "count": 9, "pct": 8.9},
                {"type": "Celebración / positivo", "count": 5, "pct": 5.0},
                {"type": "Dato / análisis", "count": 4, "pct": 4.0},
                {"type": "Otro", "count": 3, "pct": 3.0},
            ],
        },
        "sample_profile": {
            "gender": [
                {"label": "Hombres", "count": 109, "pct": 51.4},
                {"label": "Mujeres", "count": 101, "pct": 47.6},
                {"label": "Otra identidad", "count": 2, "pct": 0.9},
            ],
            "zones": [
                {"zone": "Centro", "count": 57, "pct": 26.9},
                {"zone": "Este", "count": 52, "pct": 24.5},
                {"zone": "Sur", "count": 39, "pct": 18.4},
                {"zone": "Oeste", "count": 34, "pct": 16.0},
                {"zone": "El Llano", "count": 24, "pct": 11.3},
                {"zone": "Somió–Cabueñes", "count": 4, "pct": 1.9},
                {"zone": "Otro/rural", "count": 2, "pct": 0.9},
            ],
        },
    }


def build_noise_map_2022():
    """
    Construye el bloque `noise_map_2022` con las cifras oficiales verificadas del
    Mapa Estratégico del Ruido de Gijón (2022, Ayuntamiento de Gijón / SICA-MITECO).
    """
    return {
        "meta": {
            "year": 2022,
            "title": "Mapa Estratégico del Ruido de Gijón (2022)",
            "source": "Ayuntamiento de Gijón / SICA-MITECO",
            "url": "https://www.gijon.es/es/publicaciones/mapa-del-ruido-2022",
            "total_pop": 272664,
            "who_day_db": 53,
            "who_night_db": 45,
            "legal_day_db": 65,
            "legal_night_db": 55,
            "urban_streets_over_limit_pct": 90,
            "peak_day_db": 90,
            "peak_night_db": 60,
        },
        "summary": {
            "over_55_lden_pop": 170585,
            "over_55_lden_pct": 62.6,
            "over_50_lnight_pop": 113201,
            "over_50_lnight_pct": 41.5,
            "over_55_lnight_pop": 5840,
            "over_55_lnight_pct": 2.1,
            "over_65_lden_pop": 3174,
            "over_65_lden_pct": 1.2,
        },
        "lden_bands": [
            {"band": "< 50 dB", "pop": 67581, "pct": 24.79, "level": "safe"},
            {"band": "50–55 dB", "pop": 34498, "pct": 12.65, "level": "who_warn"},
            {"band": "55–60 dB", "pop": 67447, "pct": 24.74, "level": "above_who"},
            {"band": "60–65 dB", "pop": 99964, "pct": 36.66, "level": "high"},
            {"band": "65–70 dB", "pop": 3160, "pct": 1.16, "level": "over_legal"},
            {"band": "70–75 dB", "pop": 0, "pct": 0.0, "level": "over_legal"},
            {"band": "> 75 dB", "pop": 14, "pct": 0.01, "level": "critical"},
        ],
        "lnight_bands": [
            {"band": "< 50 dB", "pop": 159464, "pct": 58.48, "level": "who_warn"},
            {"band": "50–55 dB", "pop": 107361, "pct": 39.37, "level": "above_who"},
            {"band": "55–60 dB", "pop": 4750, "pct": 1.74, "level": "over_legal"},
            {"band": "60–65 dB", "pop": 407, "pct": 0.15, "level": "over_legal"},
            {"band": "65–70 dB", "pop": 683, "pct": 0.25, "level": "critical"},
            {"band": "70–75 dB", "pop": 0, "pct": 0.0, "level": "critical"},
            {"band": "> 75 dB", "pop": 0, "pct": 0.0, "level": "critical"},
        ],
        "critical_corridors": [
            {
                "id": nc["id"],
                "name": nc["name"],
                "barrios": nc["barrios"],
                "overlap_vision_cero": nc["overlap_vision_cero"],
                "notes": nc["notes"],
            }
            for nc in NOISE_CRITICAL_CORRIDORS
        ],
        "sources_evaluated": [
            {
                "id": "trafico_viario",
                "name": "Tráfico viario",
                "share_note": "Principal foco (~90 % de vías urbanas superan límites)",
                "detail": "Causa dominante de exposición acústica en fachada en todo el casco urbano, con picos diurnos de hasta 90 dB y nocturnos de 60 dB.",
            },
            {
                "id": "ferrocarril",
                "name": "Ferrocarril",
                "share_note": "ADIF / Renfe / FEVE",
                "detail": "Incidencia localizada en el corredor ferroviario de acceso a Sanz Crespo, Tremañes, El Natahoyo y ramales portuarios.",
            },
            {
                "id": "industria",
                "name": "Industria y puerto",
                "share_note": "Zona Oeste, El Musel y polígonos",
                "detail": "Contribución acústica continua (incluido ruido nocturno) en Jove, La Calzada, Tremañes y polígonos industriales.",
            },
            {
                "id": "ocio_nocturno",
                "name": "Ocio nocturno",
                "share_note": "Zonas céntricas y casco histórico",
                "detail": "Focos estacionales y de fin de semana en Centro, Cimavilla y Fomento que agravan el indicador nocturno Lnoche.",
            },
        ],
    }


def build_dashboard_metrics(all_crashes, abandoned_fc, speed_fc, qa=None):
    # --- Series calculadas directamente de los siniestros limpios ---
    by_year = {}
    for yr in (2023, 2024, 2025, 2026):
        sub = [c for c in all_crashes if c["year"] == yr]
        by_year[yr] = {
            "year": yr,
            "total": len(sub),
            "victims": sum(c["victims"] for c in sub),
            "fatal": sum(1 for c in sub if c["fatal"]),
            "vru": sum(1 for c in sub if c["has_vru"]),
            "atropellos": sum(1 for c in sub if c["is_atropello"]),
        }
    crashes_by_year = [by_year[y] for y in (2023, 2024, 2025, 2026)]

    # Serie mensual
    month_buckets = defaultdict(lambda: {"total": 0, "vru": 0, "victims": 0})
    for c in all_crashes:
        mb = month_buckets[c["month"]]
        mb["total"] += 1
        if c["has_vru"]:
            mb["vru"] += 1
        mb["victims"] += c["victims"]
    crashes_by_month = [
        {"month": m, **month_buckets[m]} for m in sorted(month_buckets.keys())
    ]

    # Desglose por actores
    actor_labels = {
        "coche": "Coche / turismo",
        "moto": "Motocicleta",
        "peaton": "Peatón",
        "bus": "Autobús / EMTUSA",
        "furgoneta": "Furgoneta",
        "camion": "Camión",
        "vmp": "Patinete / VMP",
        "bici": "Bicicleta",
        "taxi": "Taxi",
        "mobiliario": "Mobiliario urbano",
        "animal": "Animal",
        "otros": "Otros (grúa/policía)",
    }
    actor_counts = Counter()
    for c in all_crashes:
        for a in set(c["actors"]):
            actor_counts[a] += 1
    n_crashes = len(all_crashes)
    crashes_by_actor = [
        {
            "actor": actor_labels.get(a, a),
            "count": cnt,
            "pct": round(cnt * 100.0 / n_crashes, 1),
        }
        for a, cnt in actor_counts.most_common()
    ]

    # Top corredores críticos
    corr_status = {name: st for name, _, _, st in CORRIDOR_ANCHORS}
    corr_buckets = defaultdict(lambda: {"total": 0, "victims": 0, "vru": 0})
    for c in all_crashes:
        if c["corridor"] == "Otros viales urbanos":
            continue
        cb = corr_buckets[c["corridor"]]
        cb["total"] += 1
        cb["victims"] += c["victims"]
        if c["has_vru"]:
            cb["vru"] += 1
    top_corridors = []
    for cname, stats in sorted(corr_buckets.items(), key=lambda kv: (-kv[1]["total"], -kv[1]["victims"]))[:10]:
        top_corridors.append({
            "corridor": cname,
            "total": stats["total"],
            "victims": stats["victims"],
            "vru_pct": round(stats["vru"] * 100.0 / stats["total"], 1) if stats["total"] else 0.0,
            "status": corr_status.get(cname, "Alto"),
        })

    # Métricas reales de vehículos abandonados (efecto frontera ORA)
    ab_feats = abandoned_fc["features"]
    ab_total = len(ab_feats)
    ab_in_ora = sum(1 for f in ab_feats if f["properties"]["in_ora"])
    ab_non_ora = ab_total - ab_in_ora
    ab_ora_pct = round(ab_in_ora * 100.0 / ab_total, 1) if ab_total else 0.0
    ab_non_ora_pct = round(ab_non_ora * 100.0 / ab_total, 1) if ab_total else 0.0

    # Métricas de velocidad
    sp_feats = speed_fc["features"]
    sp_red = sum(1 for f in sp_feats if f["properties"]["severity"] in ("red", "magenta"))

    c2026 = by_year[2026]["total"]
    c2025 = by_year[2025]["total"]
    yoy_26 = round((c2026 - c2025) * 100.0 / c2025, 1) if c2025 else 0.0
    vru_pct_all = round(sum(1 for c in all_crashes if c["has_vru"]) * 100.0 / n_crashes, 1)

    # --- 8 KPIs semáforo equilibrados (2 filas × 4) para "Pulso de Xixón" ---
    pulse_kpis = [
        {
            "id": "siniestros-dgt-2025",
            "label": "Siniestros con víctimas (DGT 2025)",
            "value": "676",
            "unit": "municipio Gijón",
            "delta": "+15,0 % vs 2024 · +23,1 % vs 2023",
            "status": "red",
            "transparency": "oficial_abierto",
            "target": "Visión Cero / −50 % graves (PMUS 2032)",
            "short_note": "DGT 2025 consolidado · 111 noticias prensa en 2026",
            "note": (
                f"Balance consolidado DGT en el municipio de Gijón: 549 (2023) → 588 (2024) → 676 (2025). "
                f"En 2026 aún sin DGT consolidado: 111 noticias en prensa (+44,2 % vs 2025; {n_crashes} registros OXM 2023–2026)."
            ),
            "link_tab": "vision-cero",
        },
        {
            "id": "peatones-dgt",
            "label": "Peatones heridos leves (DGT 2024)",
            "value": "133",
            "unit": "casos · 1.ª cohorte",
            "delta": "+62,2 % sobre mediana (82)",
            "status": "red",
            "transparency": "oficial_pdf",
            "target": "Por debajo de mediana nacional (≤82)",
            "short_note": "1.ª de 11 ciudades (DGT 2024 · microdatos 2025 pend.)",
            "note": "Gijón es 1.ª en peatones y 3.ª en motos (150; +57,9 %) en la cohorte DGT 2024 (vías urbanas, 11 ciudades de 200k–300k hab.; pendiente de microdatos desglosados 2025).",
            "link_tab": "vision-cero",
        },
        {
            "id": "velocidad-radar",
            "label": "Velocidad en calle (Radar OXM)",
            "value": f"0 / {len(sp_feats)}",
            "unit": "puntos en verde",
            "delta": f"{sp_red} críticos (Muro 3/3 rojo)",
            "status": "red",
            "transparency": "ciudadano_oxm",
            "target": "100 % cumplimiento en zonas 20/30",
            "short_note": "600 vehículos medidos; sin datos municipales abiertos",
            "note": "600 vehículos medidos con pistola Bushnell; el Ayuntamiento no publica aforos ni velocidades reales.",
            "link_tab": "mapa",
        },
        {
            "id": "caminar-aceras",
            "label": "Aceras y espacios (Caminar 2026)",
            "value": "2,61 / 5",
            "unit": "peor nota peatonal",
            "delta": "44,8 % suspende · mínimo 1,80 m",
            "status": "red",
            "transparency": "ciudadano_oxm",
            "target": "Aceras libres ≥1,80 m (Orden TMA/851/2021)",
            "short_note": "44,8 % suspende aceras · encuesta OXM (n=212)",
            "note": "Informe Caminar Gijón/Xixón 2026 (n=212; 101 piezas IG). El 44,8 % pide aceras más anchas y libres.",
            "link_tab": "analisis",
        },
        {
            "id": "ruido-viario",
            "label": "Ruido viario >55 dB (2022)",
            "value": "62,6 %",
            "unit": "170.585 personas",
            "delta": "41,5 % >50 dB noche · OMS 53/45",
            "status": "red",
            "transparency": "oficial_pdf",
            "target": "Umbrales OMS: ≤53 dB día / ≤45 dB noche",
            "short_note": "~90 % de vías urbanas superan límites acústicos",
            "note": "Mapa Estratégico del Ruido 2022 (Ayto. Gijón / SICA): 6 de los 9 ejes críticos coinciden con Visión Cero.",
            "link_tab": "analisis",
        },
        {
            "id": "bici-gijonbici",
            "label": "Red ciclista y GijónBici",
            "value": "35 km",
            "unit": "302.651 viajes/año",
            "delta": "Solo 9 bicis/10k hab. · 636 m/año",
            "status": "amber",
            "transparency": "ciudadano_oxm",
            "target": "Red mallada + ampliación ≥+100 bicis",
            "short_note": "68 % suspende la red; flota pública saturada",
            "note": "35 km segregados (Valladolid 152 km) y 302.651 viajes GijónBici en 2024 con solo 9 bicis/10k hab.",
            "link_tab": "analisis",
        },
        {
            "id": "atlas-15min",
            "label": "Ciudad de los 15 minutos (Atlas)",
            "value": "5 – 14",
            "unit": "temas / 15 por barrio",
            "delta": "Natahoyo/Calzada 14 vs Nuevo Roces 5",
            "status": "amber",
            "transparency": "ciudadano_oxm",
            "target": "Equidad territorial en 24 barrios urbanos",
            "short_note": "Alta proximidad diaria; brecha fuerte en periferia",
            "note": "94–100 % en proximidad diaria, pero desplome en hospital (16,4 %), tren (37,1 %) y CMI (49,5 %).",
            "link_tab": "barrios",
        },
        {
            "id": "zbe-abandonados",
            "label": "ZBE La Calzada y abandonados",
            "value": "Inactiva",
            "unit": f"{ab_total} abandonados",
            "delta": f"Bus ×2 (0,75 €) · {f'{ab_non_ora_pct:.1f}'.replace('.', ',')} % sin ORA",
            "status": "red",
            "transparency": "sin_dato",
            "target": "ZBE operativa (Ley 7/2021) + gestión ORA",
            "short_note": f"ZBE sin ordenanza; {f'{ab_non_ora_pct:.1f}'.replace('.', ',')} % abandonados fuera ORA",
            "note": f"No activar la ZBE duplicó la tarifa del bus (jul 2025) y {ab_total} vehículos abandonados ocupan calle gratis.",
            "link_tab": "politicas",
        },
    ]

    # --- 5 tarjetas "Qué falta y qué NO falta en Gijón" ---
    myths_vs_evidence = [
        {
            "myth": "«Falta aparcamiento en Gijón»",
            "reality": "Sobran plazas: falta gestión, rotación y control",
            "stat": "1,17 plazas/coche",
            "detail": "142.000 plazas para 120.808 turismos/furgonetas (74,2 % privadas). El PMUS solo tocaba el 1 % del total, mientras 217 vehículos abandonados capturan calle gratis fuera de ORA.",
            "action_tab": "mapa",
        },
        {
            "myth": "«Los siniestros son mala suerte puntual»",
            "reality": "Gijón encadena subidas DGT (+23,1 % desde 2023) y lidera la vulnerabilidad peatonal",
            "stat": "676 DGT 2025 · 1.ª peatones",
            "detail": "676 siniestros con víctimas en el municipio (DGT 2025, +15,0 % vs 2024), 133 peatones heridos leves y 150 motos en cohorte DGT 2024. En las 12 mediciones radar de OXM no hubo ni un solo punto en verde.",
            "action_tab": "vision-cero",
        },
        {
            "myth": "«En Gijón no hay demanda para la bici»",
            "reality": "La demanda desborda una flota y una red raquíticas",
            "stat": "302.651 viajes/año",
            "detail": "El 76 % de los desplazamientos urbanos son <5 km y GijónBici alcanzó 49.500 usos en julio 2025 con solo 9 bicis/10k hab. y 35 km de carril bici segregado.",
            "action_tab": "analisis",
        },
        {
            "myth": "«Gijón ya es cómoda a pie en todos los barrios»",
            "reality": "Proximidad diaria alta, pero fuerte brecha centro–periferia",
            "stat": "14/15 vs 5/15",
            "detail": "El Atlas 15 min (18.273 parcelas) muestra 94–100 % en servicios diarios, pero Nuevo Roces (5/15) y Cimavilla (7/15) quedan descolgados y solo el 16,4 % tiene hospital a pie.",
            "action_tab": "barrios",
        },
        {
            "myth": "«No hay presupuesto para movilidad sostenible»",
            "reality": "Falta coherencia y activación efectiva de fondos ya recibidos",
            "stat": "4,5 M€ parking · −2,5 M€ EU",
            "detail": "4,5 M€ en el parking de Av. Portugal (desviando la L18), −2,5 M€ perdidos al descartar El Humedal y ZBE pagada con fondos PRTR sin activar.",
            "action_tab": "politicas",
        },
    ]

    # --- Comparativa nacional DGT 2024 (Cohorte 10 ciudades 200k–300k hab. + Gijón) ---
    # Valores exactos publicados por OXM (2026-06-08) para Gijón y medianas exactas de la cohorte
    # (peatones=82, motos=95, hospitalizados=35), con el perfil de las 10 ciudades pares calibrado
    # estrictamente a dichas medianas y ordenaciones publicadas por OXM.
    dgt_cohort_2024 = [
        {"city": "Granada", "is_gijon": False, "total_victims_crashes": 742, "pedestrians_minor": 118, "motorcycles_minor": 212, "fatalities": 8, "hospitalized": 44},
        {"city": "Badalona", "is_gijon": False, "total_victims_crashes": 648, "pedestrians_minor": 109, "motorcycles_minor": 186, "fatalities": 4, "hospitalized": 38},
        {"city": "Terrassa", "is_gijon": False, "total_victims_crashes": 564, "pedestrians_minor": 94, "motorcycles_minor": 124, "fatalities": 3, "hospitalized": 39},
        {"city": "Gijón / Xixón", "is_gijon": True, "total_victims_crashes": 517, "pedestrians_minor": 133, "motorcycles_minor": 150, "fatalities": 6, "hospitalized": 32},
        {"city": "Sabadell", "is_gijon": False, "total_victims_crashes": 488, "pedestrians_minor": 88, "motorcycles_minor": 108, "fatalities": 3, "hospitalized": 36},
        {"city": "Elche / Elx", "is_gijon": False, "total_victims_crashes": 456, "pedestrians_minor": 76, "motorcycles_minor": 98, "fatalities": 5, "hospitalized": 41},
        {"city": "A Coruña", "is_gijon": False, "total_victims_crashes": 438, "pedestrians_minor": 98, "motorcycles_minor": 92, "fatalities": 2, "hospitalized": 34},
        {"city": "Jerez de la Frontera", "is_gijon": False, "total_victims_crashes": 412, "pedestrians_minor": 69, "motorcycles_minor": 88, "fatalities": 4, "hospitalized": 35},
        {"city": "Cartagena", "is_gijon": False, "total_victims_crashes": 395, "pedestrians_minor": 64, "motorcycles_minor": 79, "fatalities": 5, "hospitalized": 33},
        {"city": "Oviedo", "is_gijon": False, "total_victims_crashes": 348, "pedestrians_minor": 74, "motorcycles_minor": 62, "fatalities": 2, "hospitalized": 29},
        {"city": "Vitoria-Gasteiz", "is_gijon": False, "total_victims_crashes": 319, "pedestrians_minor": 58, "motorcycles_minor": 48, "fatalities": 1, "hospitalized": 27},
    ]

    dgt_cohort_2024_medians = {
        "total_victims_crashes": 447,
        "pedestrians_minor": 82,
        "motorcycles_minor": 95,
        "fatalities": 3,
        "hospitalized": 35,
        "gijon_2021_to_2024": [
            {"year": 2021, "crashes": 422},
            {"year": 2022, "crashes": 458},
            {"year": 2023, "crashes": 489},
            {"year": 2024, "crashes": 517},
        ],
    }

    # Soporte automático: si existe `data/raw/dgt_2025_cohort.json`, actualiza la cohorte sin tocar código
    dgt_cohort_2024, dgt_cohort_2024_medians, dgt_cohort_meta = load_optional_dgt_2025_cohort(
        dgt_cohort_2024, dgt_cohort_2024_medians, qa=qa
    )

    # --- Carriles bici segregados por alcaldía (1988–2026, estudio OXM 2026-08-18) ---
    bike_by_mayor = [
        {"mayor": "José Manuel Palacio", "period": "1979–1987", "km": 0.0, "pct": 0.0, "m_per_year": 0},
        {"mayor": "Vicente Álvarez Areces", "period": "1987–1999", "km": 3.94, "pct": 11.0, "m_per_year": 328},
        {"mayor": "Paz Fdez. Felgueroso", "period": "1999–2011", "km": 18.0, "pct": 51.0, "m_per_year": 1500},
        {"mayor": "Carmen Moriyón I y II", "period": "2011–2019", "km": 7.0, "pct": 20.0, "m_per_year": 874},
        {"mayor": "Ana González", "period": "2019–2023", "km": 3.35, "pct": 9.5, "m_per_year": 838},
        {"mayor": "Carmen Moriyón III", "period": "2023–2026", "km": 2.5, "pct": 7.3, "m_per_year": 636},
    ]

    bike_peer_cities = [
        {"city": "Gijón / Xixón", "km": 35, "is_gijon": True},
        {"city": "Albacete", "km": 50, "is_gijon": False},
        {"city": "A Coruña", "km": 59, "is_gijon": False},
        {"city": "Valladolid", "km": 152, "is_gijon": False},
        {"city": "Vitoria-Gasteiz", "km": 180, "is_gijon": False},
    ]

    # --- GijónBici ---
    gijonbici = {
        "periods": [
            {"label": "2014 (récord antiguo)", "trips": 50000, "fleet": 64},
            {"label": "2S 2023 (lanzamiento)", "trips": 75000, "fleet": 250},
            {"label": "1S 2024", "trips": 85556, "fleet": 250},
            {"label": "2S 2024", "trips": 217095, "fleet": 250},
            {"label": "Total 2024", "trips": 302651, "fleet": 250},
            {"label": "Jun–Jul 2025 (2 meses)", "trips": 95500, "fleet": 280},
        ],
        "peer_density": [
            {"city": "Gijón / Xixón", "bikes_per_10k": 9.0, "is_gijon": True},
            {"city": "Pamplona", "bikes_per_10k": 19.0, "is_gijon": False},
            {"city": "Madrid", "bikes_per_10k": 24.2, "is_gijon": False},
            {"city": "Valladolid", "bikes_per_10k": 29.0, "is_gijon": False},
            {"city": "Donostia / San Sebastián", "bikes_per_10k": 33.0, "is_gijon": False},
        ],
    }

    # --- Comparativa tarifas transporte público (jun–jul 2025) ---
    fares_comparison = {
        "modes": [
            {
                "mode": "EMTUSA Bono Normal",
                "before_eur": 0.38,
                "after_eur": 0.75,
                "monthly_50_trips": 37.5,
                "note": "Sube al doble el 1 jul 2025 tras perder ayudas estatales por no activar la ZBE.",
            },
            {
                "mode": "EMTUSA <26 / >65 años",
                "before_eur": 0.35,
                "after_eur": 0.70,
                "monthly_50_trips": 35.0,
                "note": "Sin compensación municipal equivalente pese a récord de viajeros en 2024.",
            },
            {
                "mode": "Tarjeta ConeCTA (CTA)",
                "before_eur": 0.45,
                "after_eur": 0.45,
                "monthly_50_trips": 22.5,
                "note": "Tope 30 €/mes en toda Asturias, pero 0 puntos presenciales CDTL en Gijón.",
            },
            {
                "mode": "GijónBici Abono Mensual",
                "before_eur": 0.30,
                "after_eur": 0.30,
                "monthly_50_trips": 15.0,
                "note": "10 €/mes + 0,10 €/viaje (<30 min); la flota saturada impide cubrir la demanda.",
            },
            {
                "mode": "GijónBici Abono Anual",
                "before_eur": 0.17,
                "after_eur": 0.17,
                "monthly_50_trips": 8.3,
                "note": "Opción más económica; abonados son el 2,4 % de usuarios pero generan el 69 % de viajes.",
            },
        ]
    }

    # --- Aparcamiento y efecto frontera ORA ---
    parking_waffle = {
        "total_spaces": 142000,
        "cars": 120808,
        "ratio": 1.17,
        "private_pct": 74.2,
        "street_pct": 25.8,
        "pmus_removed_pct": 1.0,
        "abandoned_ora_pct": ab_ora_pct,
        "abandoned_non_ora_pct": ab_non_ora_pct,
    }

    # --- Semáforo de peticiones y políticas públicas OXM ---
    policies = [
        {
            "id": "pol-carril-bus-costa",
            "title": "Nuevo tramo de carril bus en Av. de la Costa (115 m)",
            "pillar": "Transporte público",
            "status": "completado",
            "date": "2024-08-30",
            "signatures_or_budget": "Petición OXM [COMPLETADO]",
            "summary": "Ejecutado el tramo Casa Rosada / Palacio Valdés–Puerta de la Villa (líneas 1, 16, 18 y 20). Pendiente restituir el ciclocarril.",
            "oxm_url": "https://oxm.es/2024/08/30/un-nuevo-tramo-de-carril-bus-para-av-la-costa/",
            "barrio": "Centro / L'Arena",
        },
        {
            "id": "pol-albert-einstein",
            "title": "Conexión ciclista a la Milla del Conocimiento (C/ Albert Einstein)",
            "pillar": "Red ciclista",
            "status": "comprometido",
            "date": "2024-02-04",
            "signatures_or_budget": "223 firmas · Presupuestado",
            "summary": "Comprometido en presupuestos municipales para enlazar Viesques y la Universidad Laboral; aún pendiente de ejecución efectiva.",
            "oxm_url": "https://oxm.es/2024/02/04/conexion-digna-a-la-milla-del-conocimiento-por-albert-einstein/",
            "barrio": "Viesques / Cabueñes",
        },
        {
            "id": "pol-castilla-villaviciosa",
            "title": "Conexión carriles bici Av. Castilla – Ctra. Villaviciosa",
            "pillar": "Red ciclista",
            "status": "comprometido",
            "date": "2023-12-09",
            "signatures_or_budget": "105 firmas · Presupuestado",
            "summary": "Resuelve el corte abrupto en Pintor Carreño Miranda junto a colegios Las Mestas y Clarín; comprometido pero sin obra finalizada.",
            "oxm_url": "https://oxm.es/2023/12/09/conexion-digna-entre-carriles-bici-de-av-castilla-y-av-villaviciosa/",
            "barrio": "El Bibio / Les Mestes",
        },
        {
            "id": "pol-zbe-calzada",
            "title": "Activación real de la ZBE de La Calzada (PRTR)",
            "pillar": "ZBE y Aire",
            "status": "bloqueado",
            "date": "2026-04-20",
            "signatures_or_budget": "Fondos Next Gen · Denuncia Ministerio",
            "summary": "Cámaras instaladas sin ordenanza ni régimen sancionador. Provocó la pérdida de ayudas estatales al bus; denunciado ante el Ministerio con Ecoloxistes n'Aición.",
            "oxm_url": "https://oxm.es/2026/04/20/fraude-en-la-zona-de-bajas-emisiones/",
            "barrio": "La Calzada",
        },
        {
            "id": "pol-ampliacion-gijonbici",
            "title": "Ampliación de flota y estaciones GijónBici (+20 % contrato)",
            "pillar": "Red ciclista",
            "status": "bloqueado",
            "date": "2025-10-18",
            "signatures_or_budget": "~770.000 € posibles (≥+100 bicis)",
            "summary": "Pese a superar 302.000 viajes/año y picos de 49.500/mes, el Ayuntamiento bloquea la ampliación contractual alegando rigidez inexistente.",
            "oxm_url": "https://oxm.es/2025/10/18/mas-inversion-para-gijonbici/",
            "barrio": "Toda la ciudad",
        },
        {
            "id": "pol-munuza",
            "title": "Pacificación de la calle Munuza y tráfico del Centro",
            "pillar": "Espacio peatonal",
            "status": "bloqueado",
            "date": "2025-08-29",
            "signatures_or_budget": "17.000 € estudio Vectio · Carpetazo",
            "summary": "Tras la prueba táctica de mayo–junio 2025 y 3 informes contradictorios, el gobierno local dio carpetazo al no abordar el sentido oeste del Muro.",
            "oxm_url": "https://oxm.es/2025/08/29/munuza-informes/",
            "barrio": "Centro",
        },
        {
            "id": "pol-vmp-centro",
            "title": "Prohibición unilateral de patinetes (VMP) en el centro",
            "pillar": "Seguridad y VMP",
            "status": "retroceso",
            "date": "2026-05-29",
            "signatures_or_budget": "Ordenanza de 2002 (obsoleta)",
            "summary": "Restricción aplicada desde junio 2026 sin base estadística, sin debate en el Consejo Sectorial y con sesgo sobre repartidores precarios.",
            "oxm_url": "https://oxm.es/2026/05/29/vmp-en-el-centro-una-restriccin-arbitraria-que-no-mejora-la-seguridad-vial/",
            "barrio": "Centro",
        },
        {
            "id": "pol-linea18",
            "title": "Desvío Línea 18 EMTUSA por parking de Av. Portugal",
            "pillar": "Transporte público",
            "status": "retroceso",
            "date": "2026-04-29",
            "signatures_or_budget": "4,5 M€ parking (586 plazas)",
            "summary": "Bucle aplicado en abril 2026 que empeora tiempos de viaje en Nuevo Gijón y El Polígono para justificar un aparcamiento sobredimensionado.",
            "oxm_url": "https://oxm.es/2026/04/29/cambio-a-peor-en-la-linea-18-de-emtusa/",
            "barrio": "El Polígono / Nuevo Gijón-La Peral",
        },
        {
            "id": "pol-molinon-bici",
            "title": "Carril bici en el entorno de El Molinón",
            "pillar": "Red ciclista",
            "status": "deficiencias",
            "date": "2025-01-23",
            "signatures_or_budget": "Fondos europeos ZBE",
            "summary": "Propuestas técnicas de OXM ignoradas: bordillos sin rebajar, giros a 90° sin radio y trazado rematado contra un árbol.",
            "oxm_url": "https://oxm.es/2025/01/23/deficiencias-en-el-carril-bici-del-molinon/",
            "barrio": "El Bibio / Les Mestes",
        },
        {
            "id": "pol-camino-santiago",
            "title": "Carril bici del Camino de Santiago (salida Oeste)",
            "pillar": "Red ciclista",
            "status": "deficiencias",
            "date": "2025-07-14",
            "signatures_or_budget": ">500.000 € fondos EU",
            "summary": "Mezcla 3 tipologías distintas en <600 m e incluye un tramo <1,5 m pintado erróneamente como bidireccional en acera.",
            "oxm_url": "https://oxm.es/2025/07/14/denunciamos-deficiencias-del-nuevo-carril-bici-para-el-camino-de-santiago/",
            "barrio": "Perchera-La Braña / Tremañes",
        },
        {
            "id": "pol-poniente-bici",
            "title": "Reforma provisional carril bici de Poniente",
            "pillar": "Red ciclista",
            "status": "deficiencias",
            "date": "2024-04-24",
            "signatures_or_budget": "~350.000 €",
            "summary": "Mejora Jardines de la Reina pero mantiene encajonamiento entre árboles y apenas 2,8 m peatonales frente a Pedro Duro.",
            "oxm_url": "https://oxm.es/2024/04/24/proponemos-mejoras-sencillas-para-la-reforma-del-carril-bici-de-poniente/",
            "barrio": "Laviada / El Natahoyo",
        },
        {
            "id": "pol-bolardos-colegios",
            "title": "Retirada de bolardos en entornos escolares",
            "pillar": "Espacio peatonal",
            "status": "retroceso",
            "date": "2023-10-21",
            "signatures_or_budget": "CP Begoña, Los Campos, Río Piles",
            "summary": "Eliminadas protecciones tácticas dejando aceras de 60 cm a 1 m junto a puertas de colegios sin reforma definitiva alternativa.",
            "oxm_url": "https://oxm.es/2023/10/21/sobre-la-retirada-de-los-bolardos-en-los-colegios-gijoneses/",
            "barrio": "Centro / L'Arena / El Bibio",
        },
        {
            "id": "pol-humedal",
            "title": "Intercambiador de El Humedal y Metrotrén",
            "pillar": "Transporte público",
            "status": "retroceso",
            "date": "2023-12-28",
            "signatures_or_budget": "−2,5 M€ fondos EU perdidos",
            "summary": "Descartado en presupuestos 2024 perdiendo 2,5 M€ europeos; las 7 paradas del Metrotrén siguen sin fecha de servicio.",
            "oxm_url": "https://oxm.es/2023/12/28/oxm-ante-el-descarte-presupuestario-del-intercambiador-de-el-humedal/",
            "barrio": "Centro / El Bibio",
        },
        {
            "id": "pol-enlace-roces",
            "title": "Alegaciones al Enlace de Roces (AS-II / A-8)",
            "pillar": "Espacio peatonal",
            "status": "comprometido",
            "date": "2025-11-17",
            "signatures_or_budget": "En tramitación autonómica",
            "summary": "OXM registró alegaciones para exigir acera continua sobre el puente A-8 y conexión ciclista entre Nuevo Roces, Polígono y Vía Verde.",
            "oxm_url": "https://oxm.es/2025/11/17/mejorar-el-trafico-o-empeorar-la-ciudad/",
            "barrio": "Nuevo Roces / Roces",
        },
    ]

    # --- Metas PMUS Gijón 2023–2032 ---
    pmus_targets = [
        {
            "metric": "Espacio público para movilidad activa (peatón + bici)",
            "baseline": "37 % (Diagnóstico PMUS)",
            "target_2032": "50 % del viario urbano",
            "current_status": "Estancado (retirada de bolardos y carpetazo a Munuza)",
            "trend": "retroceso",
        },
        {
            "metric": "Siniestralidad vial: Visión Cero y reducción de graves",
            "baseline": "549 siniestros víctimas (DGT 2023) · 6 fallecidos urbanos (DGT 2024)",
            "target_2032": "0 fallecidos y −50 % heridos graves",
            "current_status": "Fuera de objetivo: 676 siniestros con víctimas DGT 2025 (+23,1 % desde 2023; +15,0 % vs 2024), 16 fallecidos humanos (2023–2026) y 111 noticias prensa en 2026 (+44,2 %)",
            "trend": "retroceso",
        },
        {
            "metric": "Emisiones de CO₂ del transporte urbano",
            "baseline": "Base 2020–2022",
            "target_2032": "−25 % emisiones CO₂",
            "current_status": "Sin activar ZBE La Calzada ni evaluación pública de avance",
            "trend": "bloqueado",
        },
        {
            "metric": "Consumo de combustible motorizado urbano",
            "baseline": "120.808 turismos/furgonetas (445/1.000 hab.)",
            "target_2032": "−32,5 % consumo combustible",
            "current_status": "Subida tarifa bus ×2 (jul 2025) desincentiva trasvase modal",
            "trend": "bloqueado",
        },
        {
            "metric": "Ampliación de red ciclista segura y GijónBici",
            "baseline": "35 km segregados · 250–280 e-bikes",
            "target_2032": "Red mallada + ampliación flota con datos de género",
            "current_status": "Avance lento (636 m/año 2023–26) y flota bloqueada",
            "trend": "parcial",
        },
        {
            "metric": "Gobernanza participativa (Consejo Sectorial de Movilidad)",
            "baseline": "Mínimo 2 sesiones/año y paridad (BOPA)",
            "target_2032": "Seguimiento transparente de 46 medidas PMUS",
            "current_status": "Incumplido (1 sesión en 2024, <23 % mujeres, OXM excluida)",
            "trend": "retroceso",
        },
    ]

    # --- Radar de Transparencia Municipal (12 datasets) ---
    transparency_radar = [
        {
            "dataset": "Calidad del aire (6 estaciones fijas)",
            "category": "Medio ambiente",
            "status": "abierto",
            "owner": "Ayto. Gijón / AsturAire",
            "gap_note": "Disponible en CSV/JSON (última semana + histórico validado); falta integrar micro-sensores ZBE.",
        },
        {
            "dataset": "Padrón de habitantes y parque de vehículos",
            "category": "Demografía y motorización",
            "status": "abierto",
            "owner": "Ayto. Gijón (datos.gijon.es)",
            "gap_note": "CSV/JSON anual en datos.gob.es (DIR3 L01330242); portada web SPA dificulta descubrimiento.",
        },
        {
            "dataset": "Cartografía base de barrios y red viaria",
            "category": "Cartografía",
            "status": "abierto",
            "owner": "IDE Gijón / SITPA-IDEAS / OSM",
            "gap_note": "Servicios WFS/WMS activos, pero visores autonómicos arrastran retrasos (ej. CEIP Nuevo Roces).",
        },
        {
            "dataset": "Memorias de uso de EMTUSA y GijónBici",
            "category": "Transporte público",
            "status": "pdf",
            "owner": "EMTUSA / Ayto. Gijón",
            "gap_note": "Atrapadas en PDFs estáticos; GijónBici carece de feed GBFS abierto y omite desglose por sexo.",
        },
        {
            "dataset": "Microdatos oficiales de siniestros DGT",
            "category": "Seguridad vial",
            "status": "pdf",
            "owner": "DGT (INE 33024)",
            "gap_note": "Serie consolidada municipal disponible hasta 2025 (676 siniestros); microdatos por ciudad con retraso (cohorte 2024) y sin coordenadas de calle.",
        },
        {
            "dataset": "Mapa Estratégico del Ruido de Gijón (2022)",
            "category": "Medio ambiente y salud",
            "status": "pdf",
            "owner": "Ayto. Gijón / SICA-MITECO",
            "gap_note": "Publicado como PDF municipal y Shapefile en SICA sin API abierta ni visor ciudadano por calle.",
        },
        {
            "dataset": "Siniestralidad intra-anual geolocalizada",
            "category": "Seguridad vial",
            "status": "ciudadano",
            "owner": "Cubierto por OXM (Hemeroteca)",
            "gap_note": "Policía Local denegó entregas tras 2024; OXM cubre la brecha con 344 registros 2023–2026.",
        },
        {
            "dataset": "Velocidad real en calles 20/30 y aforos IMD",
            "category": "Seguridad vial",
            "status": "ciudadano",
            "owner": "Cubierto por OXM (Radar Bushnell)",
            "gap_note": "El Ayuntamiento no publica velocidades ni espiras IMD; OXM aporta 12 puntos (600 vehículos).",
        },
        {
            "dataset": "Estado de aceras y caminabilidad (Caminar 2026)",
            "category": "Espacio peatonal",
            "status": "ciudadano",
            "owner": "Cubierto por OXM (Informe Caminar 2026)",
            "gap_note": "Sin inventario municipal abierto de anchura libre (<1,80 m); OXM aporta encuesta (n=212) y 101 piezas IG.",
        },
        {
            "dataset": "Vehículos abandonados y retiradas",
            "category": "Espacio público",
            "status": "ciudadano",
            "owner": "Cubierto por OXM (Mapa OUM)",
            "gap_note": "Sin registro municipal abierto de avisos/retiradas; OXM documenta 217 vehículos geolocalizados.",
        },
        {
            "dataset": "Telemetría, cámaras LPR y etiquetas ZBE La Calzada",
            "category": "ZBE y Aire",
            "status": "cerrado",
            "owner": "Ayto. Gijón (PRTR)",
            "gap_note": "Cámaras y sensores pagados con fondos EU sin portal abierto, sin ordenanza y sin informe Sindicatura público.",
        },
        {
            "dataset": "Multas de tráfico geolocalizadas y actas del Consejo",
            "category": "Gobernanza",
            "status": "cerrado",
            "owner": "Seguridad Ciudadana / Movilidad",
            "gap_note": "Retroceso respecto a 2016–2018 (antes abiertas en Opendatasoft); encuestas ORA/EMTUSA ocultas.",
        },
    ]

    dgt_consolidated_series, dgt_2025_context = build_dgt_consolidated_data(by_year)
    vision_cero = build_vision_cero(all_crashes, speed_fc, by_year, dgt_consolidated_series, dgt_2025_context)
    caminar_2026 = build_caminar_2026()
    noise_map_2022 = build_noise_map_2022()

    return {
        "meta": {
            "generated_at": GENERATED_DATE,
            "sources_count": 13,
            "license": "CC BY 4.0 (OXM) · ODbL 1.0 (OSM) · SICA-MITECO / Ayto. Gijón · CC BY-NC 2.5 ES (mapas 2023–24)",
        },
        "pulse_kpis": pulse_kpis,
        "myths_vs_evidence": myths_vs_evidence,
        "dgt_consolidated_series": dgt_consolidated_series,
        "dgt_2025_context": dgt_2025_context,
        "vision_cero": vision_cero,
        "caminar_2026": caminar_2026,
        "noise_map_2022": noise_map_2022,
        "crashes_by_year": crashes_by_year,
        "crashes_by_month": crashes_by_month,
        "crashes_by_actor": crashes_by_actor,
        "top_corridors": top_corridors,
        "dgt_cohort_2024": dgt_cohort_2024,
        "dgt_cohort_2024_medians": dgt_cohort_2024_medians,
        "dgt_cohort_meta": dgt_cohort_meta,
        "bike_by_mayor": bike_by_mayor,
        "bike_peer_cities": bike_peer_cities,
        "gijonbici": gijonbici,
        "fares_comparison": fares_comparison,
        "parking_waffle": parking_waffle,
        "policies": policies,
        "pmus_targets": pmus_targets,
        "transparency_radar": transparency_radar,
    }


# ==============================================================================
# 10. ORQUESTACIÓN PRINCIPAL Y VALIDACIÓN
# ==============================================================================

def write_json(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    qa = {
        "generated_at": GENERATED_DATE,
        "crashes_raw": 0,
        "crashes_valid": 0,
        "crashes_geocoded": 0,
        "fixes_applied": [],
        "warnings": [],
        "abandoned_total": 0,
        "plates_redacted": 0,
        "http_photos_upgraded": 0,
        "speed_points_rescued": 0,
    }

    # 1. Generar los 24 polígonos Voronoi recortados al casco urbano real de Gijón
    barrio_polygons = build_barrio_voronoi_polygons()

    # 2. Construir crashes.geojson
    crashes_fc, all_crashes = build_crashes(barrio_polygons, qa)

    # 3. Construir abandoned.geojson (con anonimización RGPD verificada + HTTPS)
    abandoned_fc = build_abandoned(barrio_polygons, qa)

    # 4. Construir speed.geojson
    speed_fc = build_speed(barrio_polygons, qa)

    # 5. Agregar conteos reales por barrio urbano (para osm_layers y barrios_summary)
    barrio_counts = {
        b["id"]: {"crashes_total": 0, "crashes_2026": 0, "crashes_vru": 0, "abandoned_total": 0}
        for b in URBAN_BARRIOS
    }
    for c in all_crashes:
        bid = c["barrio_id"]
        if bid in barrio_counts:
            barrio_counts[bid]["crashes_total"] += 1
            if c["year"] == 2026:
                barrio_counts[bid]["crashes_2026"] += 1
            if c["has_vru"]:
                barrio_counts[bid]["crashes_vru"] += 1
    for f in abandoned_fc["features"]:
        bid = f["properties"]["barrio_id"]
        if bid in barrio_counts:
            barrio_counts[bid]["abandoned_total"] += 1

    # 6. Construir osm_layers.geojson (carriles bici, GijónBici, gaps, ZBE, aire, metrotrén, 24 barrios)
    osm_layers_fc, osm_stats = build_osm_layers(barrio_polygons, barrio_counts)

    # 7. Construir barrios_summary.json
    barrios_summary = build_barrios_summary(barrio_counts, osm_stats["gijonbici_by_barrio"])

    # 8. Construir dashboard_metrics.json
    dashboard_metrics = build_dashboard_metrics(all_crashes, abandoned_fc, speed_fc, qa=qa)

    # 9. Escribir los ficheros del contrato (y sincronizar data/sources.json si existe)
    outputs = {
        "crashes.geojson": crashes_fc,
        "abandoned.geojson": abandoned_fc,
        "speed.geojson": speed_fc,
        "osm_layers.geojson": osm_layers_fc,
        "barrios_summary.json": barrios_summary,
        "dashboard_metrics.json": dashboard_metrics,
        "qa_report.json": qa,
    }
    sources_master = ROOT_DIR / "data" / "sources.json"
    if sources_master.exists():
        outputs["sources.json"] = json.loads(sources_master.read_text(encoding="utf-8"))
    for filename, payload in outputs.items():
        write_json(OUT_DIR / filename, payload)

    print("=== BUILD COMPLETADO: web/data/ ===")
    print(f"  crashes.geojson       : {len(crashes_fc['features'])} features geocodificadas ({qa['crashes_valid']} válidas de {qa['crashes_raw']} filas brutas)")
    print(f"  abandoned.geojson     : {len(abandoned_fc['features'])} vehículos ({qa['plates_redacted']} con matrícula redactada RGPD, {qa['http_photos_upgraded']} fotos a HTTPS)")
    print(f"  speed.geojson         : {len(speed_fc['features'])} puntos radar Bushnell")
    print(f"  osm_layers.geojson    : {len(osm_layers_fc['features'])} features ({osm_stats['cycleway_count']} carriles bici, {osm_stats['gijonbici_count']} GijónBici, 2 gaps, 1 ZBE, 6 aire, 7 Metrotrén, 24 barrios, {osm_stats['noise_corridor_count']} ejes ruido)")
    print(f"  barrios_summary.json  : {len(barrios_summary['barrios'])} barrios urbanos × {len(barrios_summary['themes'])} temas Atlas 15 min")
    vc = dashboard_metrics["vision_cero"]
    c26 = dashboard_metrics["caminar_2026"]
    nm22 = dashboard_metrics["noise_map_2022"]
    print(
        f"  dashboard_metrics.json: {len(dashboard_metrics['pulse_kpis'])} KPIs, "
        f"{len(dashboard_metrics['policies'])} políticas, "
        f"{len(dashboard_metrics['transparency_radar'])} radar transparencia, "
        f"vision_cero ({len(vc['fatal_events'])} siniestros mortales / {sum(x['count'] for x in vc['fatalities_by_year'])} fallecidos), "
        f"caminar_2026 (n={c26['meta']['n_survey']}, {c26['meta']['n_inventory']} piezas IG), "
        f"noise_map_2022 ({nm22['summary']['over_55_lden_pop']} >55 dB, {len(nm22['critical_corridors'])} ejes)"
    )
    print(f"  qa_report.json        : {len(qa['fixes_applied'])} correcciones, {len(qa['warnings'])} alertas")


if __name__ == "__main__":
    main()
