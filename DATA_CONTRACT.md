# Data Contract — `web/data/` (Dashboard de Movilidad Sostenible de Gijón / Xixón — OXM)

Todos los ficheros generados por `pipeline/build_data.py` viven en `/Users/xd/.gemini/antigravity/scratch/dashboard-xixon/web/data/`.

## 1. `crashes.geojson` (FeatureCollection de Point)
Cada feature representa un siniestro vial limpio de las hojas Google Sheets OXM (2023–2026):
```json
{
  "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [-5.6612, 43.5391] },
  "properties": {
    "id": "oxm-2026-001",
    "year": 2026,
    "month": "2026-08",
    "date": "2026-08-21",
    "headline": "...",
    "victims": 5,
    "fatal": false,
    "severity": "fatal|severe|minor|property|unknown",
    "actors": ["moto", "peaton"],
    "has_vru": true,
    "is_atropello": true,
    "barrio_id": "somio",
    "barrio_name": "Somió",
    "corridor": "Av. Castilla / Somió",
    "outlet": "La Nueva España",
    "url": "https://..."
  }
}
```

## 2. `abandoned.geojson` (FeatureCollection de Point)
Cada feature representa un vehículo abandonado del mapa OUM de `oxm.es` (coordenadas extraídas de `abandonados.html` + fechas de `oum_locations.json`, **matrículas enmascaradas RGPD**, URLs `https://`):
```json
{
  "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [-5.6580, 43.5321] },
  "properties": {
    "id": "oum-4045",
    "date": "2026-12-30",
    "year": 2026,
    "title": "AUDI A6 RANCHERA NEGRO [MATRÍCULA OCULTA]",
    "description": "...",
    "vehicle_type": "coche|furgoneta|moto|autocaravana|camion",
    "barrio_id": "el-coto",
    "barrio_name": "El Coto",
    "in_ora": false,
    "itv_expired": true,
    "pending_visual": false,
    "plate_redacted": true,
    "photos": ["https://oxm.es/..."]
  }
}
```

## 3. `speed.geojson` (FeatureCollection de Point)
Los 12 puntos de medición con pistola radar Bushnell de `velocidad_map.kml`:
```json
{
  "type": "Feature",
  "geometry": { "type": "Point", "coordinates": [-5.6488, 43.5402] },
  "properties": {
    "id": "vel-01",
    "campaign": "Muro de San Lorenzo",
    "date": "2024-05-10",
    "name": "Tiempo 20m / Muestra 50",
    "duration_min": 20,
    "sample_size": 50,
    "implied_flow_vph": 150,
    "severity": "red|magenta|orange|yellow",
    "severity_label": "Crítico (≥2× límite)",
    "color": "#DC2626",
    "streetview_url": "https://...",
    "chart_image_url": "https://...",
    "barrio_id": "la-arena",
    "barrio_name": "L'Arena"
  }
}
```

## 4. `osm_layers.geojson` (FeatureCollection heterogénea con `layer`)
Capas cartográficas reales de Gijón (extraídas de `data/raw/osm_gijon.json` + capas de referencia verificadas):
- `properties.layer === "cycleway"`: LineString de carriles bici reales de OSM en Gijón (`name`, `kind`: `"segregado"|"carril"`)
- `properties.layer === "gijonbici"`: Point de estaciones reales de bicicleta pública en OSM (`name`, `capacity`)
- `properties.layer === "bike_gap"`: LineString de conexiones ciclistas reclamadas por OXM (`name`, `status`, `firmas`)
- `properties.layer === "zbe"`: Polygon del perímetro aproximado de la **ZBE de La Calzada** (`name`, `status`, `notes`)
- `properties.layer === "air_station"`: Point de las 6 estaciones fijas de calidad del aire de Gijón (`name`, `type`, `pm10_ref`, `no2_ref`)
- `properties.layer === "metrotren"`: Point de los 7 nodos previstos del Metrotrén (`name`, `status`)
- `properties.layer === "barrio_zone"`: Polygon aproximado (Voronoi recortado / polígono urbano limpio) de cada uno de los 24 barrios urbanos con `barrio_id`, `barrio_name`, `atlas_score`, `crashes_count`, `abandoned_count` — para coropleta inmediata del Atlas 15 min y clic por barrio en MapLibre!

## 5. `barrios_summary.json`
Array de los **24 barrios urbanos** de Gijón/Xixón:
```json
{
  "generated_at": "2026-12-30",
  "themes": [
    { "id": "parques", "label": "Parques (5m)", "city_pct": 100.0, "tier": "proximidad" },
    ...
  ],
  "barrios": [
    {
      "id": "el-natahoyo",
      "name": "El Natahoyo",
      "district": "Oeste",
      "lat": 43.5396,
      "lng": -5.6835,
      "in_ora": false,
      "atlas_score": 14,
      "atlas_max": 15,
      "atlas_note": "Líder en proximidad cotidiana (14/15).",
      "crashes_total": 18,
      "crashes_2026": 6,
      "crashes_vru": 10,
      "abandoned_total": 18,
      "gijonbici_stations": 3,
      "key_issues": ["..."],
      "theme_access": { "parques": 1, "colegios": 1, ... }
    }
  ]
}
```

## 6. `dashboard_metrics.json`
Todas las series agregadas y tablas editoriales verificadas para *Pulso de Xixón*, *Análisis y Gráficas* y *Políticas y Transparencia*:
- `meta`: `{ generated_at, sources_count, license }`
- `pulse_kpis`: array de 8 objetos `{ id, label, value, unit, delta, status: "red"|"amber"|"green"|"gray", transparency: "oficial_abierto"|"oficial_pdf"|"ciudadano_oxm"|"sin_dato", target, note, link_tab }`
- `myths_vs_evidence`: array de 5 objetos `{ myth, reality, stat, detail, action_tab }`
- `crashes_by_year`: array `{ year, total, victims, fatal, vru, atropellos }`
- `crashes_by_month`: array `{ month, total, vru, victims }`
- `crashes_by_actor`: array `{ actor, count, pct }`
- `top_corridors`: array `{ corridor, total, victims, vru_pct, status }`
- `dgt_cohort_2024`: array de 11 ciudades `{ city, is_gijon, total_victims_crashes, pedestrians_minor, motorcycles_minor, fatalities, hospitalized }` + `medians`
- `bike_by_mayor`: array `{ mayor, period, km, pct, m_per_year }` + `bike_peer_cities` (`{ city, km, is_gijon }`)
- `gijonbici`: `{ periods: [{ label, trips, fleet }], peer_density: [{ city, bikes_per_10k, is_gijon }] }`
- `fares_comparison`: `{ modes: [{ mode, before_eur, after_eur, monthly_50_trips, note }] }`
- `parking_waffle`: `{ total_spaces: 142000, cars: 120808, ratio: 1.17, private_pct: 74.2, street_pct: 25.8, pmus_removed_pct: 1.0, abandoned_ora_pct: 2.3, abandoned_non_ora_pct: 94.9 }`
- `policies`: array de peticiones y políticas OXM `{ id, title, pillar, status: "completado"|"comprometido"|"deficiencias"|"bloqueado"|"retroceso", date, signatures_or_budget, summary, oxm_url, barrio }`
- `pmus_targets`: array de metas PMUS 2023–2032 `{ metric, baseline, target_2032, current_status, trend }`
- `transparency_radar`: array de 10 datasets `{ dataset, category, status: "abierto"|"pdf"|"ciudadano"|"cerrado", owner, gap_note }`

## 7. `qa_report.json`
Resumen real generado por el ETL:
```json
{
  "generated_at": "...",
  "crashes_raw": 348,
  "crashes_valid": 344,
  "crashes_geocoded": 343,
  "fixes_applied": ["..."],
  "warnings": ["..."],
  "abandoned_total": 217,
  "plates_redacted": 30,
  "http_photos_upgraded": 212,
  "speed_points_rescued": 12
}
```
