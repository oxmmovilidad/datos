/* ============================================================================
   OXM — MapLibre GL JS Controller (Full Interactive Map + Homepage Preview)
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const GIJON_CENTER = [-5.6615, 43.5357];
  const GIJON_ZOOM = 12.6;
  const DEFAULT_GBFS_STATUS_URL =
    "https://gbfs.omega.fifteen.eu/gbfs/3.0/gijon/en/station_status.json";

  const ALL_LAYER_IDS = [
    "barrios-fill",
    "barrios-outline",
    "zbe-fill",
    "zbe-outline",
    "rail-line-iberian",
    "rail-line-metric",
    "metrotren-tunnel-line",
    "metrotren-tunnel-projected-line",
    "bus-lane-line",
    "cycleways-line",
    "greenways-line",
    "bike-gaps-line",
    "noise-corridor-line",
    "fixed-radar-section-line",
    "bus-stops-circle",
    "aparcabicis-circle",
    "parkings-circle",
    "abandoned-circle",
    "crashes-circle",
    "fixed-radars-circle",
    "dgt-cameras-circle",
    "speed-circle",
    "gijonbici-circle",
    "guppy-circle",
    "rail-station-circle",
    "air-circle",
    "metrotren-circle",
    "place-marker-circle"
  ];

  // Fallback extent of the whole concejo (Serín → Deva / Fano) if zone polygons are missing
  const CONCEJO_FALLBACK_BOUNDS = [
    [-5.83, 43.43],
    [-5.5, 43.63]
  ];

  function hasAtlasScore(p) {
    if (!p) return false;
    const v = p.atlas_score;
    if (v === null || v === undefined || v === "" || v === "null") return false;
    return Number.isFinite(Number(v));
  }

  function zoneTypeLabel(zt) {
    if (zt === "rural") return "Distrito Rural";
    if (zt === "periurbano") return "Periurbano";
    return "Casco urbano";
  }

  function parseJsonArray(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === "string" && v) {
      try {
        const out = JSON.parse(v);
        return Array.isArray(out) ? out : [];
      } catch (_) {
        return [];
      }
    }
    return [];
  }

  function fmtKm(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    return num.toFixed(2).replace(".", ",");
  }

  // Extend [minLng,minLat,maxLng,maxLat] with every coordinate of a GeoJSON geometry
  function extendBounds(bounds, coords) {
    if (!Array.isArray(coords)) return bounds;
    if (typeof coords[0] === "number" && typeof coords[1] === "number") {
      if (coords[0] < bounds[0]) bounds[0] = coords[0];
      if (coords[1] < bounds[1]) bounds[1] = coords[1];
      if (coords[0] > bounds[2]) bounds[2] = coords[0];
      if (coords[1] > bounds[3]) bounds[3] = coords[1];
      return bounds;
    }
    coords.forEach((c) => extendBounds(bounds, c));
    return bounds;
  }

  function geometryBounds(geom) {
    if (!geom || !geom.coordinates) return null;
    const b = extendBounds([Infinity, Infinity, -Infinity, -Infinity], geom.coordinates);
    return Number.isFinite(b[0]) ? b : null;
  }

  const PARKING_TYPE_LABELS = {
    disuasorio: "Parking disuasorio gratuito",
    subterraneo_rotacion: "Subterráneo de rotación",
    centro_comercial: "Parking centro comercial",
    subterraneo_residentes: "Subterráneo residentes",
    superficie_gran_bolsa: "Gran bolsa en superficie",
    superficie_campus: "Bolsa superficie Campus / Milla",
    superficie_ora: "Superficie regulada ORA"
  };

  function buildLayerMap(enabledList) {
    const enabled = new Set(enabledList);
    const out = {};
    ALL_LAYER_IDS.forEach((id) => {
      out[id] = enabled.has(id);
    });
    return out;
  }

  const PRESET_CONFIG = {
    seguridad: {
      title: "SEGURIDAD Y VELOCIDAD",
      caption: "Siniestros OXM (2023–2026) + 26 radares señalizados + 12 radar Bushnell",
      layers: buildLayerMap([
        "barrios-outline",
        "cycleways-line",
        "fixed-radar-section-line",
        "crashes-circle",
        "fixed-radars-circle",
        "dgt-cameras-circle",
        "speed-circle"
      ]),
      barrioMode: "neutral",
      legend: [
        { type: "dot", color: "#000000", stroke: "#DC2626", label: "Siniestro mortal" },
        { type: "dot", color: "#DC2626", label: "Siniestro grave / atropello VRU" },
        { type: "dot", color: "#D97706", label: "Siniestro leve" },
        { type: "dot", color: "#52525B", label: "Daños materiales / sin gravedad" },
        { type: "dot", color: "#9DFF20", stroke: "#000000", label: "Radar ciudadano Bushnell OXM (12 mediciones)" },
        { type: "dot", color: "#1D4ED8", stroke: "#FFFFFF", label: "Cabina radar fija DGT / Policía Local (23)" },
        { type: "dot", color: "#7C3AED", stroke: "#FFFFFF", label: "Cámara foto-rojo semáforo (2)" },
        { type: "line", color: "#1D4ED8", label: "Radar de tramo AS-19 (1.059 m · 90 km/h)" },
        { type: "dot", color: "#0F766E", stroke: "#FFFFFF", label: "Cámara tráfico DGT en directo (14 · clic para foto)" }
      ]
    },
    atlas15: {
      title: "CIUDAD 15 MINUTOS (ATLAS OXM)",
      caption: "Coropleta Atlas 0–15 en los 24 barrios urbanos · 22 zonas periurbanas/rurales fuera de ámbito",
      layers: buildLayerMap(["barrios-fill", "barrios-outline", "place-marker-circle"]),
      barrioMode: "atlas",
      legend: [
        { type: "poly", color: "#345C00", label: "Alta proximidad (12–15 / 15)" },
        { type: "poly", color: "#84CC16", label: "Media-alta (9–11 / 15)" },
        { type: "poly", color: "#FDE047", label: "Media-baja (6–8 / 15)" },
        { type: "poly", color: "#FCA5A5", label: "Déficit severo (0–5 / 15)" },
        { type: "poly", color: "#F1F5F9", label: "Periurbano / Rural (fuera de ámbito urbano Atlas OXM)" }
      ]
    },
    bici: {
      title: "BICI, GIJÓNBICI EN VIVO Y APARCABICIS",
      caption: "Carriles bici OSM + 6 sendas verdes periurbanas (36,4 km) + 4 peticiones OXM + 47 bases GijónBici (GBFS) + aparcabicis",
      layers: buildLayerMap([
        "barrios-outline",
        "cycleways-line",
        "greenways-line",
        "bike-gaps-line",
        "aparcabicis-circle",
        "gijonbici-circle",
        "place-marker-circle"
      ]),
      barrioMode: "neutral",
      legend: [
        { type: "line", color: "#0F766E", label: "Carril bici segregado / vía ciclista (OSM)" },
        { type: "line", color: "#15803D", label: "Sendas verdes periurbanas (36,4 km · OSM, distintas de los 35 km segregados)" },
        { type: "line", color: "#EA580C", label: "Petición ciclista OXM (4 conexiones)" },
        { type: "dot", color: "#BEFF5E", stroke: "#000000", label: "GijónBici: ≥3 bicis libres (o sin conexión)" },
        { type: "dot", color: "#F59E0B", stroke: "#000000", label: "GijónBici: 1–2 bicis libres" },
        { type: "dot", color: "#DC2626", stroke: "#FFFFFF", label: "GijónBici: 0 bicis disponibles" },
        { type: "dot", color: "#243D08", stroke: "#BEFF5E", label: "Aparcabicis oficial PMUS + OSM (278 pts)" }
      ]
    },
    transporte: {
      title: "TRANSPORTE PÚBLICO · TREN, BUS Y GUPPY",
      caption: "Cercanías Ibérico/FEVE + Metrotrén + 5 carriles bus + 537 paradas + 29 puntos Guppy",
      layers: buildLayerMap([
        "barrios-outline",
        "rail-line-iberian",
        "rail-line-metric",
        "metrotren-tunnel-line",
        "metrotren-tunnel-projected-line",
        "bus-lane-line",
        "bus-stops-circle",
        "guppy-circle",
        "rail-station-circle",
        "metrotren-circle"
      ]),
      barrioMode: "neutral",
      legend: [
        { type: "line", color: "#1D4ED8", label: "Vía Ancho Ibérico (C1 · AVE/Alvia · MD)" },
        { type: "line", color: "#0F766E", label: "Vía Ancho Métrico / FEVE (C4 · C5 · C5a)" },
        { type: "line", color: "#18181B", label: "Túnel Metrotrén excavado (3,86 km) / proyectado" },
        { type: "line", color: "#D97706", label: "Carril bus EMTUSA (5 tramos · 1,63 km)" },
        { type: "dot", color: "#0EA5E9", stroke: "#000000", label: "Punto exclusivo Guppy carsharing (29 pts)" },
        { type: "dot", color: "#1D4ED8", stroke: "#FFFFFF", label: "Estación ferroviaria (11 · Renfe CKAN)" },
        { type: "dot", color: "#000000", stroke: "#BEFF5E", label: "Nodo Metrotrén (7) · Paradas bus (537)" }
      ]
    },
    abandonados: {
      title: "ABANDONADOS, PARKINGS Y ZONA ORA",
      caption: "Vehículos abandonados (RGPD) + 61 parkings públicos/disuasorios + efecto frontera ORA",
      layers: buildLayerMap([
        "barrios-fill",
        "barrios-outline",
        "parkings-circle",
        "abandoned-circle"
      ]),
      barrioMode: "ora",
      legend: [
        { type: "dot", color: "#D97706", stroke: "#000000", label: "Vehículo abandonado fuera de ORA" },
        { type: "dot", color: "#52525B", stroke: "#FFFFFF", label: "Vehículo abandonado en zona ORA" },
        { type: "poly", color: "#0F766E", label: "Parking disuasorio gratuito (P)" },
        { type: "poly", color: "#1E293B", label: "Parking subterráneo rotación / C.C. (P)" },
        { type: "poly", color: "#64748B", label: "Parking subterráneo residentes (P)" },
        { type: "poly", color: "#475569", label: "Gran bolsa en superficie / Campus (P)" },
        { type: "poly", color: "#FEF3C7", label: "Barrio sin regulación ORA (efecto frontera)" }
      ]
    },
    zbe: {
      title: "ZBE, AIRE Y RUIDO (18 EJES)",
      caption: "ZBE La Calzada (109,8 ha) + 18 ejes Mapa del Ruido 2022 + 6 est. aire + Metrotrén",
      layers: buildLayerMap([
        "barrios-outline",
        "zbe-fill",
        "zbe-outline",
        "noise-corridor-line",
        "metrotren-tunnel-line",
        "metrotren-tunnel-projected-line",
        "air-circle",
        "metrotren-circle"
      ]),
      barrioMode: "neutral",
      legend: [
        { type: "line", color: "#BE123C", label: "Top 11 oficial Mapa del Ruido 2022" },
        { type: "line", color: "#E11D48", label: "Otros 7 ejes arteriales críticos (Visión Cero)" },
        { type: "poly", color: "#BEFF5E", label: "Perímetro ZBE La Calzada (109,8 ha)" },
        { type: "dot", color: "#1D4ED8", stroke: "#FFFFFF", label: "Estación fija de calidad del aire (6)" },
        { type: "dot", color: "#000000", stroke: "#BEFF5E", label: "Túnel y nodos Metrotrén (7)" }
      ]
    }
  };

  const LAYER_LABELS = [
    { id: "crashes-circle", label: "Siniestros viales (OXM)" },
    { id: "fixed-radars-circle", label: "Radares señalizados (26)" },
    { id: "dgt-cameras-circle", label: "Cámaras DGT en directo (14)" },
    { id: "speed-circle", label: "Radar Bushnell (12 pts)" },
    { id: "barrios-fill", label: "Relleno de barrios y parroquias (46)" },
    { id: "barrios-outline", label: "Contorno de barrios y parroquias" },
    { id: "place-marker-circle", label: "Núcleo La Camocha" },
    { id: "cycleways-line", label: "Carriles bici (OSM)" },
    { id: "greenways-line", label: "Sendas verdes periurbanas (6)" },
    { id: "bike-gaps-line", label: "Conexiones bici reclamadas (4)" },
    { id: "gijonbici-circle", label: "Estaciones GijónBici (47)" },
    { id: "aparcabicis-circle", label: "Aparcabicis (278)" },
    { id: "guppy-circle", label: "Puntos Guppy (29)" },
    { id: "bus-stops-circle", label: "Paradas EMTUSA (537)" },
    { id: "bus-lane-line", label: "Carriles bus (5)" },
    { id: "rail-line-iberian", label: "Vías tren (Ibérico/FEVE)" },
    { id: "rail-station-circle", label: "Estaciones tren (11)" },
    { id: "metrotren-tunnel-line", label: "Túnel Metrotrén" },
    { id: "metrotren-circle", label: "Nodos Metrotrén (7)" },
    { id: "parkings-circle", label: "Parkings y disuasorios (61)" },
    { id: "abandoned-circle", label: "Vehículos abandonados" },
    { id: "noise-corridor-line", label: "Ejes críticos de ruido (18)" },
    { id: "zbe-fill", label: "ZBE La Calzada" },
    { id: "air-circle", label: "Calidad del aire (6)" }
  ];

  const EMPTY_FC = { type: "FeatureCollection", features: [] };

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function safeUrl(url) {
    if (!url || typeof url !== "string") return "";
    const trimmed = url.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return "";
  }

  function fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    return Math.round(num)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller =
      typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), timeoutMs)
      : null;
    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function buildBaseStyle() {
    return {
      version: 8,
      sources: {
        "osm-light": {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          attribution: "&copy; OpenStreetMap contributors &copy; OXM"
        }
      },
      layers: [
        {
          id: "bg-fallback",
          type: "background",
          paint: { "background-color": "#F6F6F6" }
        },
        {
          id: "osm-raster",
          type: "raster",
          source: "osm-light",
          paint: {
            "raster-opacity": 0.72,
            "raster-saturation": -0.92,
            "raster-brightness-min": 0.14,
            "raster-contrast": -0.18
          }
        }
      ]
    };
  }

  function filterOsmByLayer(osmGeoJson, layerName, predicate) {
    const features =
      osmGeoJson && Array.isArray(osmGeoJson.features)
        ? osmGeoJson.features.filter((f) => {
            if (!f || !f.properties || f.properties.layer !== layerName) {
              return false;
            }
            return predicate ? predicate(f.properties) : true;
          })
        : [];
    return { type: "FeatureCollection", features };
  }

  function enrichBarriosGeoJson(barrioZonesFc, barriosList) {
    const byId = new Map();
    (barriosList || []).forEach((b) => byId.set(b.id, b));
    return {
      type: "FeatureCollection",
      features: (barrioZonesFc.features || []).map((f) => {
        const p = Object.assign({}, f.properties || {});
        const match = byId.get(p.barrio_id);
        if (match) {
          if (p.atlas_score === undefined) p.atlas_score = match.atlas_score;
          if (p.population === undefined) p.population = match.population;
          if (p.bus_stops_count === undefined) p.bus_stops_count = match.bus_stops_count;
          if (p.zone_type === undefined) p.zone_type = match.zone_type;
          if (p.in_ora === undefined) p.in_ora = !!match.in_ora;
          if (p.crashes_count === undefined) {
            p.crashes_count = match.crashes_total || 0;
          }
          if (p.abandoned_count === undefined) {
            p.abandoned_count = match.abandoned_total || 0;
          }
          p.district = match.district || p.district || "";
        }
        // Explicit boolean so paint expressions never depend on null handling
        p.atlas_scored = typeof p.atlas_score === "number" && Number.isFinite(p.atlas_score);
        return {
          type: "Feature",
          geometry: f.geometry,
          properties: p
        };
      })
    };
  }

  function buildGijonBiciFeatureCollection(osmGeoJson, liveStatusMap, updatedAt) {
    const base = filterOsmByLayer(osmGeoJson, "gijonbici");
    const hasLive = liveStatusMap && Object.keys(liveStatusMap).length > 0;
    return {
      type: "FeatureCollection",
      features: base.features.map((f) => {
        const p = Object.assign({}, f.properties || {});
        const sid = String(p.station_id || p.id || "");
        const st = hasLive ? liveStatusMap[sid] : null;
        if (st) {
          p.bikes_available = st.bikes;
          p.docks_available = st.docks;
          p.is_renting = st.is_renting;
          p.is_returning = st.is_returning;
          p.live_available = true;
          p.live_updated_at = updatedAt || "";
        } else {
          p.bikes_available = -1;
          p.docks_available = -1;
          p.live_available = false;
          p.live_updated_at = "";
        }
        return {
          type: "Feature",
          geometry: f.geometry,
          properties: p
        };
      })
    };
  }

  function registerParkingSquareIcons(map) {
    try {
      const specs = [
        { id: "oxm-pk-disuasorio", bg: "#0F766E", border: "#BEFF5E", fg: "#FFFFFF" },
        { id: "oxm-pk-rotacion", bg: "#1E293B", border: "#FFFFFF", fg: "#FFFFFF" },
        { id: "oxm-pk-residentes", bg: "#64748B", border: "#FFFFFF", fg: "#FFFFFF" },
        { id: "oxm-pk-bolsa", bg: "#475569", border: "#BEFF5E", fg: "#FFFFFF" }
      ];
      const size = 28;
      specs.forEach((sp) => {
        if (map.hasImage(sp.id)) return;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.fillStyle = sp.border;
        ctx.fillRect(0, 0, size, size);
        ctx.fillStyle = sp.bg;
        ctx.fillRect(3, 3, size - 6, size - 6);
        ctx.fillStyle = sp.fg;
        ctx.font = "bold 16px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("P", size / 2, size / 2 + 1);
        const imgData = ctx.getImageData(0, 0, size, size);
        map.addImage(sp.id, { width: size, height: size, data: imgData.data }, { pixelRatio: 2 });
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  function addAllSourcesAndLayers(map, datasets, isPreview, liveStatusMap, liveUpdatedAt) {
    const barriosFc = enrichBarriosGeoJson(
      filterOsmByLayer(datasets.osm, "barrio_zone"),
      datasets.barrios.barrios
    );
    const cyclewaysFc = filterOsmByLayer(datasets.osm, "cycleway");
    const greenwaysFc = filterOsmByLayer(datasets.osm, "greenway");
    const placeMarkerFc = filterOsmByLayer(datasets.osm, "place_marker");
    const bikeGapsFc = filterOsmByLayer(datasets.osm, "bike_gap");
    const gijonbiciFc = buildGijonBiciFeatureCollection(
      datasets.osm,
      liveStatusMap,
      liveUpdatedAt
    );
    const zbeFc = filterOsmByLayer(datasets.osm, "zbe");
    const noiseCorridorsFc = filterOsmByLayer(datasets.osm, "noise_corridor");
    const airFc = filterOsmByLayer(datasets.osm, "air_station");
    const metrotrenFc = filterOsmByLayer(datasets.osm, "metrotren");
    const metrotrenTunnelExecFc = filterOsmByLayer(
      datasets.osm,
      "metrotren_tunnel",
      (p) => p.segment_status !== "projected_extension"
    );
    const metrotrenTunnelProjFc = filterOsmByLayer(
      datasets.osm,
      "metrotren_tunnel",
      (p) => p.segment_status === "projected_extension"
    );
    const railIberianFc = filterOsmByLayer(
      datasets.osm,
      "rail_line",
      (p) => p.rail_class === "passenger_iberian"
    );
    const railMetricFc = filterOsmByLayer(
      datasets.osm,
      "rail_line",
      (p) => p.rail_class === "passenger_metric"
    );
    const railStationsFc = filterOsmByLayer(datasets.osm, "rail_station");
    const busLanesFc = filterOsmByLayer(datasets.osm, "bus_lane");
    const fixedRadarsFc = filterOsmByLayer(datasets.osm, "fixed_radar");
    const fixedRadarSectionFc = filterOsmByLayer(datasets.osm, "fixed_radar_section");

    const hasParkingSquares = registerParkingSquareIcons(map);

    map.addSource("barrios-src", { type: "geojson", data: barriosFc });
    map.addSource("cycleways-src", { type: "geojson", data: cyclewaysFc });
    map.addSource("greenways-src", { type: "geojson", data: greenwaysFc });
    map.addSource("place-marker-src", { type: "geojson", data: placeMarkerFc });
    map.addSource("bike-gaps-src", { type: "geojson", data: bikeGapsFc });
    map.addSource("gijonbici-src", { type: "geojson", data: gijonbiciFc });
    map.addSource("zbe-src", { type: "geojson", data: zbeFc });
    map.addSource("noise-corridors-src", {
      type: "geojson",
      data: noiseCorridorsFc
    });
    map.addSource("air-src", { type: "geojson", data: airFc });
    map.addSource("metrotren-src", { type: "geojson", data: metrotrenFc });
    map.addSource("metrotren-tunnel-exec-src", {
      type: "geojson",
      data: metrotrenTunnelExecFc
    });
    map.addSource("metrotren-tunnel-proj-src", {
      type: "geojson",
      data: metrotrenTunnelProjFc
    });
    map.addSource("rail-iberian-src", { type: "geojson", data: railIberianFc });
    map.addSource("rail-metric-src", { type: "geojson", data: railMetricFc });
    map.addSource("rail-stations-src", {
      type: "geojson",
      data: railStationsFc
    });
    map.addSource("bus-lanes-src", { type: "geojson", data: busLanesFc });
    map.addSource("fixed-radars-src", { type: "geojson", data: fixedRadarsFc });
    map.addSource("fixed-radar-section-src", {
      type: "geojson",
      data: fixedRadarSectionFc
    });
    map.addSource("bus-stops-src", { type: "geojson", data: EMPTY_FC });
    map.addSource("aparcabicis-src", { type: "geojson", data: EMPTY_FC });
    map.addSource("guppy-src", { type: "geojson", data: EMPTY_FC });
    map.addSource("parkings-src", { type: "geojson", data: EMPTY_FC });
    map.addSource("dgt-cameras-src", { type: "geojson", data: EMPTY_FC });
    map.addSource("crashes-src", { type: "geojson", data: datasets.crashes });
    map.addSource("speed-src", { type: "geojson", data: datasets.speed });
    map.addSource("abandoned-src", { type: "geojson", data: datasets.abandoned });

    // Barrio polygons
    map.addLayer({
      id: "barrios-fill",
      type: "fill",
      source: "barrios-src",
      layout: { visibility: "none" },
      paint: {
        "fill-color": "#E5E7EB",
        "fill-opacity": 0.62
      }
    });

    map.addLayer({
      id: "barrios-outline",
      type: "line",
      source: "barrios-src",
      layout: { visibility: "visible" },
      paint: {
        "line-color": "#52525B",
        "line-width": ["case", ["==", ["get", "barrio_id"], ""], 2.5, 1.1],
        "line-opacity": 0.72
      }
    });

    // ZBE Polygon (103 vertices, 109.8 ha)
    map.addLayer({
      id: "zbe-fill",
      type: "fill",
      source: "zbe-src",
      layout: { visibility: "none" },
      paint: {
        "fill-color": "#BEFF5E",
        "fill-opacity": 0.42
      }
    });

    map.addLayer({
      id: "zbe-outline",
      type: "line",
      source: "zbe-src",
      layout: { visibility: "none" },
      paint: {
        "line-color": "#000000",
        "line-width": 2.4,
        "line-dasharray": [4, 2]
      }
    });

    // Rail lines: Iberian (1668mm) & Metric/FEVE (1000mm)
    map.addLayer({
      id: "rail-line-iberian",
      type: "line",
      source: "rail-iberian-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "round"
      },
      paint: {
        "line-color": "#1D4ED8",
        "line-width": isPreview ? 2.4 : ["interpolate", ["linear"], ["zoom"], 11, 2.4, 15, 4.4],
        "line-opacity": 0.9
      }
    });

    map.addLayer({
      id: "rail-line-metric",
      type: "line",
      source: "rail-metric-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "round"
      },
      paint: {
        "line-color": "#0F766E",
        "line-width": isPreview ? 2.2 : ["interpolate", ["linear"], ["zoom"], 11, 2.2, 15, 3.8],
        "line-opacity": 0.88
      }
    });

    // Metrotrén Tunnel: executed (3.86 km solid) + projected extension (2.57 km dashed)
    map.addLayer({
      id: "metrotren-tunnel-line",
      type: "line",
      source: "metrotren-tunnel-exec-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "round"
      },
      paint: {
        "line-color": "#18181B",
        "line-width": isPreview ? 3.2 : 4.2,
        "line-opacity": 0.92
      }
    });

    map.addLayer({
      id: "metrotren-tunnel-projected-line",
      type: "line",
      source: "metrotren-tunnel-proj-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "round"
      },
      paint: {
        "line-color": "#52525B",
        "line-width": isPreview ? 2.4 : 3.2,
        "line-dasharray": [3, 2],
        "line-opacity": 0.88
      }
    });

    // Bus lanes (5 segments · 1.63 km)
    map.addLayer({
      id: "bus-lane-line",
      type: "line",
      source: "bus-lanes-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "miter"
      },
      paint: {
        "line-color": "#D97706",
        "line-width": isPreview ? 3.5 : 5,
        "line-opacity": 0.95
      }
    });

    // Cycleways
    map.addLayer({
      id: "cycleways-line",
      type: "line",
      source: "cycleways-src",
      layout: {
        visibility: "visible",
        "line-cap": "round",
        "line-join": "round"
      },
      paint: {
        "line-color": [
          "match",
          ["get", "kind"],
          "segregado",
          "#0F766E",
          "#345C00"
        ],
        "line-width": ["interpolate", ["linear"], ["zoom"], 11, 1.8, 14, 3.6],
        "line-opacity": 0.88
      }
    });

    // Periurban greenways (6 axes · 36,43 km) — dashed forest green, distinct from segregated lanes
    map.addLayer({
      id: "greenways-line",
      type: "line",
      source: "greenways-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "round"
      },
      paint: {
        "line-color": "#15803D",
        "line-width": isPreview
          ? 2.6
          : ["interpolate", ["linear"], ["zoom"], 10, 3, 14, 4],
        "line-dasharray": [4, 2],
        "line-opacity": 0.95
      }
    });

    // Bike Gaps (4 precise OXM petitions)
    map.addLayer({
      id: "bike-gaps-line",
      type: "line",
      source: "bike-gaps-src",
      layout: {
        visibility: "none",
        "line-cap": "butt"
      },
      paint: {
        "line-color": "#EA580C",
        "line-width": isPreview ? 3.2 : 4.4,
        "line-dasharray": [2.2, 1.6]
      }
    });

    // Noise Corridors (18 real Mapa del Ruido 2022 axes: Top 11 #BE123C thicker + 7 arterial #E11D48)
    map.addLayer({
      id: "noise-corridor-line",
      type: "line",
      source: "noise-corridors-src",
      layout: {
        visibility: "none",
        "line-cap": "butt",
        "line-join": "miter"
      },
      paint: {
        "line-color": [
          "case",
          ["==", ["get", "in_official_top11"], true],
          "#BE123C",
          "#E11D48"
        ],
        "line-width": isPreview
          ? ["case", ["==", ["get", "in_official_top11"], true], 3.8, 2.4]
          : [
              "interpolate",
              ["linear"],
              ["zoom"],
              11,
              ["case", ["==", ["get", "in_official_top11"], true], 3.8, 2.4],
              14,
              ["case", ["==", ["get", "in_official_top11"], true], 5.4, 3.4]
            ],
        "line-opacity": [
          "case",
          ["==", ["get", "in_official_top11"], true],
          0.95,
          0.78
        ]
      }
    });

    // Fixed Radar Section (AS-19 · 1.059 m · 90 km/h)
    map.addLayer({
      id: "fixed-radar-section-line",
      type: "line",
      source: "fixed-radar-section-src",
      layout: {
        visibility: "visible",
        "line-cap": "butt",
        "line-join": "round"
      },
      paint: {
        "line-color": "#1D4ED8",
        "line-width": isPreview ? 3.2 : 4,
        "line-dasharray": [3, 2],
        "line-opacity": 0.94
      }
    });

    // Bus stops (537 stops, lazy-loaded on demand)
    map.addLayer({
      id: "bus-stops-circle",
      type: "circle",
      source: "bus-stops-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview
          ? 2.2
          : ["interpolate", ["linear"], ["zoom"], 11, 2.2, 14, 4.2, 16, 6],
        "circle-color": "#243D08",
        "circle-stroke-width": 1,
        "circle-stroke-color": "#FFFFFF",
        "circle-opacity": 0.8
      }
    });

    // Aparcabicis (278 locations, lazy-loaded on demand)
    map.addLayer({
      id: "aparcabicis-circle",
      type: "circle",
      source: "aparcabicis-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview
          ? 2.8
          : ["interpolate", ["linear"], ["zoom"], 11, 3.2, 14, 4.8, 16, 6.5],
        "circle-color": [
          "match",
          ["get", "source"],
          "oficial+osm",
          "#243D08",
          "oficial_pmus",
          "#0F766E",
          "#84CC16"
        ],
        "circle-stroke-width": [
          "match",
          ["get", "source"],
          "oficial+osm",
          1.6,
          1.1
        ],
        "circle-stroke-color": [
          "match",
          ["get", "source"],
          "oficial+osm",
          "#BEFF5E",
          "oficial_pmus",
          "#FFFFFF",
          "#243D08"
        ],
        "circle-opacity": 0.9
      }
    });

    // Parkings públicos y disuasorios (61 facilities, lazy-loaded on demand)
    if (hasParkingSquares) {
      map.addLayer({
        id: "parkings-circle",
        type: "symbol",
        source: "parkings-src",
        layout: {
          visibility: "none",
          "icon-image": [
            "match",
            ["get", "tipo"],
            "disuasorio",
            "oxm-pk-disuasorio",
            "subterraneo_rotacion",
            "oxm-pk-rotacion",
            "centro_comercial",
            "oxm-pk-rotacion",
            "subterraneo_residentes",
            "oxm-pk-residentes",
            "oxm-pk-bolsa"
          ],
          "icon-size": isPreview
            ? 0.72
            : ["interpolate", ["linear"], ["zoom"], 11, 0.8, 15, 1.15],
          "icon-allow-overlap": true,
          "icon-ignore-placement": true
        }
      });
    } else {
      map.addLayer({
        id: "parkings-circle",
        type: "circle",
        source: "parkings-src",
        layout: { visibility: "none" },
        paint: {
          "circle-radius": isPreview
            ? 4.4
            : ["interpolate", ["linear"], ["zoom"], 11, 5.5, 15, 7.5],
          "circle-color": [
            "match",
            ["get", "tipo"],
            "disuasorio",
            "#0F766E",
            "subterraneo_rotacion",
            "#1E293B",
            "centro_comercial",
            "#1E293B",
            "subterraneo_residentes",
            "#64748B",
            "#475569"
          ],
          "circle-stroke-width": 1.6,
          "circle-stroke-color": "#FFFFFF",
          "circle-opacity": 0.92
        }
      });
    }

    // Abandoned vehicles
    map.addLayer({
      id: "abandoned-circle",
      type: "circle",
      source: "abandoned-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview
          ? 4
          : ["interpolate", ["linear"], ["zoom"], 11, 4, 15, 7],
        "circle-color": [
          "case",
          ["==", ["get", "in_ora"], true],
          "#52525B",
          "#D97706"
        ],
        "circle-stroke-width": 1.2,
        "circle-stroke-color": [
          "case",
          ["==", ["get", "in_ora"], true],
          "#FFFFFF",
          "#000000"
        ],
        "circle-opacity": 0.9
      }
    });

    // Crashes
    map.addLayer({
      id: "crashes-circle",
      type: "circle",
      source: "crashes-src",
      layout: { visibility: "visible" },
      paint: {
        "circle-radius": isPreview
          ? 4
          : [
              "case",
              ["==", ["get", "fatal"], true],
              8,
              ["==", ["get", "has_vru"], true],
              6,
              4.8
            ],
        "circle-color": [
          "case",
          ["==", ["get", "fatal"], true],
          "#000000",
          ["==", ["get", "severity"], "severe"],
          "#DC2626",
          ["==", ["get", "has_vru"], true],
          "#DC2626",
          ["==", ["get", "severity"], "minor"],
          "#D97706",
          "#52525B"
        ],
        "circle-stroke-width": [
          "case",
          ["==", ["get", "fatal"], true],
          2.5,
          1.2
        ],
        "circle-stroke-color": [
          "case",
          ["==", ["get", "fatal"], true],
          "#DC2626",
          "#FFFFFF"
        ],
        "circle-opacity": 0.88
      }
    });

    // Fixed radars (25 points: 23 fixed cabinets #1D4ED8 + 2 foto-rojo #7C3AED, white border)
    map.addLayer({
      id: "fixed-radars-circle",
      type: "circle",
      source: "fixed-radars-src",
      layout: { visibility: "visible" },
      paint: {
        "circle-radius": isPreview ? 5 : 7,
        "circle-color": [
          "match",
          ["get", "radar_type"],
          "foto_rojo",
          "#7C3AED",
          "#1D4ED8"
        ],
        "circle-stroke-width": 2,
        "circle-stroke-color": "#FFFFFF",
        "circle-opacity": 0.95
      }
    });

    // Speed radar points (Bushnell)
    map.addLayer({
      id: "speed-circle",
      type: "circle",
      source: "speed-src",
      layout: { visibility: "visible" },
      paint: {
        "circle-radius": isPreview ? 6.5 : 8.5,
        "circle-color": ["coalesce", ["get", "color"], "#9DFF20"],
        "circle-stroke-width": 2.4,
        "circle-stroke-color": "#000000",
        "circle-opacity": 0.96
      }
    });

    // GijónBici Stations (47 GBFS 3.0 stations, color-coded by live availability)
    map.addLayer({
      id: "gijonbici-circle",
      type: "circle",
      source: "gijonbici-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview
          ? 5.2
          : ["interpolate", ["linear"], ["zoom"], 11, 6, 15, 8.5],
        "circle-color": [
          "case",
          ["!=", ["get", "live_available"], true],
          "#BEFF5E",
          [">=", ["get", "bikes_available"], 3],
          "#BEFF5E",
          [">=", ["get", "bikes_available"], 1],
          "#F59E0B",
          "#DC2626"
        ],
        "circle-stroke-width": 2,
        "circle-stroke-color": [
          "case",
          [
            "all",
            ["==", ["get", "live_available"], true],
            ["==", ["get", "bikes_available"], 0]
          ],
          "#FFFFFF",
          "#000000"
        ]
      }
    });

    // DGT live traffic cameras (14, lazy-loaded; JPEG fetched ONLY on user click)
    map.addLayer({
      id: "dgt-cameras-circle",
      type: "circle",
      source: "dgt-cameras-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview ? 4.5 : ["interpolate", ["linear"], ["zoom"], 10.5, 5.5, 14, 8],
        "circle-color": "#0F766E",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#FFFFFF",
        "circle-opacity": 0.95
      }
    });

    // Guppy carsharing points (29 geolocated points, lazy-loaded on demand)
    map.addLayer({
      id: "guppy-circle",
      type: "circle",
      source: "guppy-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview
          ? 4.6
          : ["interpolate", ["linear"], ["zoom"], 11, 5.5, 15, 8],
        "circle-color": "#0EA5E9",
        "circle-stroke-width": 1.8,
        "circle-stroke-color": "#000000",
        "circle-opacity": 0.95
      }
    });

    // Rail stations (11 stations enriched with Renfe CKAN demand)
    map.addLayer({
      id: "rail-station-circle",
      type: "circle",
      source: "rail-stations-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview
          ? 5.5
          : [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "viajeros_dia_laborable"], 10],
              5,
              5.5,
              150,
              7,
              1700,
              9.5,
              4500,
              12
            ],
        "circle-color": [
          "case",
          [">", ["coalesce", ["get", "viajeros_dia_iberico"], 0], 0],
          [
            "case",
            [">", ["coalesce", ["get", "viajeros_dia_metrico"], 0], 0],
            "#000000",
            "#1D4ED8"
          ],
          "#0F766E"
        ],
        "circle-stroke-width": 2.2,
        "circle-stroke-color": "#FFFFFF"
      }
    });

    // Air Quality Stations
    map.addLayer({
      id: "air-circle",
      type: "circle",
      source: "air-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": 8,
        "circle-color": "#1D4ED8",
        "circle-stroke-width": 2.2,
        "circle-stroke-color": "#FFFFFF"
      }
    });

    // Metrotrén nodes (7)
    map.addLayer({
      id: "metrotren-circle",
      type: "circle",
      source: "metrotren-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview ? 6.5 : 8,
        "circle-color": "#000000",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#BEFF5E"
      }
    });

    // Núcleo La Camocha (discreet place marker, visible from z11.5)
    map.addLayer({
      id: "place-marker-circle",
      type: "circle",
      source: "place-marker-src",
      minzoom: 11.5,
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview ? 3.5 : 5,
        "circle-color": "#243D08",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#BEFF5E"
      }
    });
  }

  function applyBarrioPaint(map, mode) {
    if (!map || !map.getLayer("barrios-fill")) return;
    if (mode === "atlas") {
      // Zones without Atlas score (periurban / rural) stay neutral, never "severe deficit" red
      map.setPaintProperty("barrios-fill", "fill-color", [
        "case",
        ["==", ["get", "atlas_scored"], true],
        [
          "step",
          ["coalesce", ["to-number", ["get", "atlas_score"], 0], 0],
          "#FCA5A5",
          6,
          "#FDE047",
          9,
          "#84CC16",
          12,
          "#345C00"
        ],
        "#F1F5F9"
      ]);
      map.setPaintProperty("barrios-fill", "fill-opacity", [
        "case",
        ["==", ["get", "atlas_scored"], true],
        0.56,
        0.85
      ]);
    } else if (mode === "ora") {
      map.setPaintProperty("barrios-fill", "fill-color", [
        "case",
        ["==", ["get", "in_ora"], true],
        "#E4E4E7",
        "#FEF3C7"
      ]);
      map.setPaintProperty("barrios-fill", "fill-opacity", 0.5);
    } else {
      map.setPaintProperty("barrios-fill", "fill-color", "#F4F4F5");
      map.setPaintProperty("barrios-fill", "fill-opacity", 0.25);
    }
  }

  function isWebGLSupported() {
    try {
      const canvas = document.createElement("canvas");
      const gl =
        canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
        canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) ||
        canvas.getContext("experimental-webgl", {
          failIfMajorPerformanceCaveat: false
        });
      if (!gl) return false;
      const ext = gl.getExtension("WEBGL_lose_context");
      if (ext) ext.loseContext();
      return true;
    } catch (_) {
      return false;
    }
  }

  function renderNoWebGLFallback(container, isPreview) {
    if (!container) return;
    container.innerHTML = `
      <div class="map-fallback ${isPreview ? "map-fallback--preview" : ""}">
        <span class="map-fallback__tag mono">MAPA · WEBGL DESACTIVADO</span>
        <h4 class="map-fallback__title">Mapa interactivo no disponible en este navegador</h4>
        <p class="map-fallback__desc">
          Tu navegador bloquea WebGL (aceleración gráfica). El resto del observatorio —Visión Cero, transporte, gráficas, barrios y políticas— funciona con normalidad.
        </p>
        ${
          isPreview
            ? ""
            : `<div class="map-fallback__actions">
                 <button type="button" class="btn btn--black btn--sm" data-goto-tab="vision-cero">Visión Cero →</button>
                 <button type="button" class="btn btn--outline-black btn--sm" data-goto-tab="transporte">Transporte →</button>
                 <button type="button" class="btn btn--outline-black btn--sm" data-goto-tab="barrios">Explorar 46 barrios y parroquias</button>
               </div>`
        }
        <p class="map-fallback__hint mono">Para activar el mapa: habilita WebGL o la aceleración por hardware en los ajustes del navegador.</p>
      </div>
    `;
  }

  const MapController = {
    mainMap: null,
    previewMap: null,
    datasets: null,
    currentPreset: "seguridad",
    currentPreviewPreset: "seguridad",
    yearFilter: "all",
    vruOnly: false,
    mainReady: false,
    previewReady: false,
    webglAvailable: true,
    pendingFocusBarrio: null,
    pendingFocusGijonBici: null,
    pendingPreset: null,

    // Lazy-loaded GeoJSON caches (loaded strictly on demand)
    lazyData: {
      aparcabicis: null,
      busStops: null,
      guppy: null,
      parkings: null
    },
    lazyLoading: {
      aparcabicis: false,
      busStops: false,
      guppy: false,
      parkings: false
    },

    // Live GijónBici GBFS status cache
    gbfsLiveMap: null,
    gbfsUpdatedAt: null,
    gbfsFetchedAtMs: 0,
    gbfsFetching: false,

    init(datasets) {
      this.datasets = datasets;
      if (typeof maplibregl === "undefined") {
        console.error("MapLibre GL JS no está disponible.");
        this.webglAvailable = false;
        return;
      }

      this.webglAvailable = isWebGLSupported();
      this.initPreviewMap();
      this.bindUI();
    },

    initPreviewMap() {
      const el = document.getElementById("home-map-canvas");
      if (!el || this.previewMap) return;

      if (!this.webglAvailable) {
        renderNoWebGLFallback(el, true);
        return;
      }

      try {
        const map = new maplibregl.Map({
          container: el,
          style: buildBaseStyle(),
          center: GIJON_CENTER,
          zoom: 12.1,
          attributionControl: { compact: true },
          failIfMajorPerformanceCaveat: false
        });

        map.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          "top-right"
        );

        map.on("error", () => {
          // Silent fallback to #F6F6F6 + GeoJSON layers offline
        });

        const onReady = () => {
          if (this.previewReady) return;
          addAllSourcesAndLayers(
            map,
            this.datasets,
            true,
            this.gbfsLiveMap,
            this.gbfsUpdatedAt
          );
          this.previewReady = true;
          this.setPreviewPreset(this.currentPreviewPreset);
        };
        map.once("style.load", onReady);
        map.once("load", onReady);

        this.previewMap = map;
      } catch (err) {
        console.warn("Mapa vista previa sin WebGL:", err);
        this.webglAvailable = false;
        this.previewMap = null;
        renderNoWebGLFallback(el, true);
      }
    },

    ensureMainMap() {
      if (this.mainMap) {
        setTimeout(() => this.mainMap.resize(), 60);
        return;
      }

      const el = document.getElementById("main-map-canvas");
      if (!el) return;

      if (!this.webglAvailable) {
        renderNoWebGLFallback(el, false);
        const cfg =
          PRESET_CONFIG[this.pendingPreset || this.currentPreset] ||
          PRESET_CONFIG.seguridad;
        this.renderLegend(cfg);
        return;
      }

      try {
        const map = new maplibregl.Map({
          container: el,
          style: buildBaseStyle(),
          center: GIJON_CENTER,
          zoom: GIJON_ZOOM,
          failIfMajorPerformanceCaveat: false
        });

        map.addControl(new maplibregl.NavigationControl(), "top-left");
        map.addControl(
          new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }),
          "bottom-right"
        );

        let rasterErrorReported = false;
        map.on("error", (e) => {
          if (!rasterErrorReported && e && e.sourceId === "osm-light") {
            rasterErrorReported = true;
            const st = document.getElementById("map-basemap-status");
            if (st) st.textContent = "Modo cartografía local (barrios + OSM)";
          }
        });

        const onMainReady = () => {
          if (this.mainReady) return;
          addAllSourcesAndLayers(
            map,
            this.datasets,
            false,
            this.gbfsLiveMap,
            this.gbfsUpdatedAt
          );
          this.mainReady = true;
          this.renderLayerToggles();
          this.bindMapInteractions(map);
          this.initPlaceLabel(map);
          this.setPreset(this.pendingPreset || this.currentPreset);
          this.pendingPreset = null;
          if (this.pendingFocusBarrio) {
            const bid = this.pendingFocusBarrio;
            this.pendingFocusBarrio = null;
            this.focusBarrio(bid);
          }
          if (this.pendingFocusGijonBici) {
            const sid = this.pendingFocusGijonBici;
            this.pendingFocusGijonBici = null;
            this.focusGijonBici(sid);
          }
        };
        map.once("style.load", onMainReady);
        map.once("load", onMainReady);

        this.mainMap = map;
      } catch (err) {
        console.warn("Mapa principal sin WebGL:", err);
        this.webglAvailable = false;
        this.mainMap = null;
        renderNoWebGLFallback(el, false);
        const cfg =
          PRESET_CONFIG[this.pendingPreset || this.currentPreset] ||
          PRESET_CONFIG.seguridad;
        this.renderLegend(cfg);
      }
    },

    /* ----------------------------------------------------------------------
       On-demand GeoJSON loading (Aparcabicis, Bus Stops, Guppy, Parkings)
       ---------------------------------------------------------------------- */
    async ensureLazyGeoJson(kind) {
      const cfgMap = {
        aparcabicis: { path: "./data/aparcabicis.geojson?v=20270101e", sourceId: "aparcabicis-src" },
        busStops: { path: "./data/bus_stops.geojson?v=20270101e", sourceId: "bus-stops-src" },
        guppy: { path: "./data/guppy_points.geojson?v=20270101e", sourceId: "guppy-src" },
        parkings: { path: "./data/parkings_gijon.geojson?v=20270101e", sourceId: "parkings-src" },
        dgtCameras: { path: "./data/dgt_cameras.geojson?v=20270101e", sourceId: "dgt-cameras-src" }
      };
      const cfg = cfgMap[kind];
      if (!cfg) return null;

      const applyToMaps = (fc) => {
        if (this.mainReady && this.mainMap) {
          const src = this.mainMap.getSource(cfg.sourceId);
          if (src) src.setData(fc);
        }
        if (this.previewReady && this.previewMap) {
          const src = this.previewMap.getSource(cfg.sourceId);
          if (src) src.setData(fc);
        }
      };

      if (this.lazyData[kind]) {
        applyToMaps(this.lazyData[kind]);
        return this.lazyData[kind];
      }
      if (this.lazyLoading[kind]) return null;
      this.lazyLoading[kind] = true;

      try {
        const fc = await fetchJsonWithTimeout(cfg.path, 8000);
        if (fc && Array.isArray(fc.features)) {
          this.lazyData[kind] = fc;
          applyToMaps(fc);
          this.updateFeatureCount();
        }
      } catch (err) {
        console.warn(`No se pudo cargar ${cfg.path}:`, err);
      } finally {
        this.lazyLoading[kind] = false;
      }
      return this.lazyData[kind];
    },

    /* ----------------------------------------------------------------------
       Live GijónBici GBFS 3.0 integration for map dots & drawer
       ---------------------------------------------------------------------- */
    updateGijonBiciLive(statusMap, updatedAt) {
      if (!statusMap || !this.datasets) return;
      this.gbfsLiveMap = statusMap;
      this.gbfsUpdatedAt = updatedAt || "";
      this.gbfsFetchedAtMs = Date.now();

      const fc = buildGijonBiciFeatureCollection(
        this.datasets.osm,
        statusMap,
        updatedAt
      );
      if (this.mainReady && this.mainMap) {
        const src = this.mainMap.getSource("gijonbici-src");
        if (src) src.setData(fc);
      }
      if (this.previewReady && this.previewMap) {
        const src = this.previewMap.getSource("gijonbici-src");
        if (src) src.setData(fc);
      }
      if (this.currentPreset === "bici") {
        this.updateFeatureCount();
      }
    },

    async fetchGijonBiciLiveIfNeeded() {
      const now = Date.now();
      if (this.gbfsFetching) return;
      if (this.gbfsLiveMap && now - this.gbfsFetchedAtMs < 60000) return;

      const pt =
        (this.datasets &&
          this.datasets.metrics &&
          this.datasets.metrics.public_transport) ||
        {};
      const gbfsUrl =
        (pt.gijonbici_2025 &&
          pt.gijonbici_2025.gbfs_live &&
          pt.gijonbici_2025.gbfs_live.station_status_url) ||
        DEFAULT_GBFS_STATUS_URL;

      this.gbfsFetching = true;
      try {
        if (typeof window.OXM.fetchGijonBiciLive === "function") {
          const res = await window.OXM.fetchGijonBiciLive({
            forceRefresh: false,
            url: gbfsUrl
          });
          if (res && res.statusById) {
            this.updateGijonBiciLive(res.statusById, res.updatedAt || "");
          }
          return;
        }
        const json = await fetchJsonWithTimeout(gbfsUrl, 5000);
        const stations =
          (json && json.data && Array.isArray(json.data.stations)
            ? json.data.stations
            : null) || [];
        if (!stations.length) return;
        const map = {};
        stations.forEach((s) => {
          const sid = String(s.station_id || "");
          if (!sid) return;
          const bikes = Number(
            s.num_vehicles_available !== undefined
              ? s.num_vehicles_available
              : s.num_bikes_available !== undefined
                ? s.num_bikes_available
                : 0
          );
          const docks = Number(
            s.num_docks_available !== undefined ? s.num_docks_available : 0
          );
          map[sid] = {
            station_id: sid,
            bikes: Number.isFinite(bikes) ? bikes : 0,
            docks: Number.isFinite(docks) ? docks : 0,
            is_renting: s.is_renting !== false && s.is_renting !== 0,
            is_returning: s.is_returning !== false && s.is_returning !== 0,
            is_installed: s.is_installed !== false && s.is_installed !== 0
          };
        });
        const timeStr = new Date().toLocaleTimeString("es-ES", {
          hour: "2-digit",
          minute: "2-digit"
        });
        this.updateGijonBiciLive(map, timeStr);
      } catch (_) {
        // Silent fallback: static 47 stations remain rendered
      } finally {
        this.gbfsFetching = false;
      }
    },

    bindUI() {
      // Homepage preview preset pills
      const previewGroup = document.getElementById("preview-map-presets");
      if (previewGroup) {
        previewGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-preview-preset]");
          if (!btn) return;
          const preset = btn.dataset.previewPreset;
          previewGroup
            .querySelectorAll(".pill")
            .forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          this.setPreviewPreset(preset);
        });
      }

      // Main map preset buttons
      const mainPresets = document.getElementById("map-presets");
      if (mainPresets) {
        mainPresets.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-preset]");
          if (!btn) return;
          this.setPreset(btn.dataset.preset);
        });
      }

      // Year filter & VRU toggle
      const yearSel = document.getElementById("map-year-filter");
      if (yearSel) {
        yearSel.addEventListener("change", () => {
          this.yearFilter = yearSel.value;
          if (this.currentPreset !== "seguridad") {
            this.setPreset("seguridad");
          } else {
            this.applyCrashFilters();
          }
        });
      }

      const vruCheck = document.getElementById("map-vru-only");
      if (vruCheck) {
        vruCheck.addEventListener("change", () => {
          this.vruOnly = vruCheck.checked;
          if (this.currentPreset !== "seguridad") {
            this.setPreset("seguridad");
          } else {
            this.applyCrashFilters();
          }
        });
      }

      // Layer popover toggle
      const btnLayers = document.getElementById("btn-toggle-layers");
      const popover = document.getElementById("map-layers-popover");
      const btnCloseLayers = document.getElementById("btn-close-layers");
      if (btnLayers && popover) {
        btnLayers.addEventListener("click", () => {
          const isHidden = popover.hidden;
          popover.hidden = !isHidden;
          btnLayers.setAttribute("aria-expanded", String(isHidden));
        });
      }
      if (btnCloseLayers && popover && btnLayers) {
        btnCloseLayers.addEventListener("click", () => {
          popover.hidden = true;
          btnLayers.setAttribute("aria-expanded", "false");
        });
      }

      // Reset map view (casco urbano) + fit whole concejo
      const btnReset = document.getElementById("btn-reset-map");
      if (btnReset) {
        btnReset.addEventListener("click", () => {
          if (this.mainMap) {
            this.mainMap.flyTo({
              center: GIJON_CENTER,
              zoom: GIJON_ZOOM,
              duration: 650
            });
          }
        });
      }
      const btnConcejo = document.getElementById("btn-fit-concejo");
      if (btnConcejo) {
        btnConcejo.addEventListener("click", () => this.fitConcejo());
      }

      // Close drawer
      const btnCloseDrawer = document.getElementById("btn-close-drawer");
      if (btnCloseDrawer) {
        btnCloseDrawer.addEventListener("click", () => this.closeDrawer());
      }

      // Collapsible map legend (starts collapsed on mobile <= 768px so map is wide open)
      const btnLegend = document.getElementById("btn-toggle-legend");
      if (btnLegend) {
        const isMobileInit = window.innerWidth <= 768;
        this.setLegendCollapsed(isMobileInit);
        btnLegend.addEventListener("click", () => {
          const legendEl = document.getElementById("map-legend");
          const collapsed = legendEl ? legendEl.classList.contains("is-collapsed") : false;
          this.setLegendCollapsed(!collapsed);
        });
      }

      // Fullscreen map mode (CSS viewport fullscreen works identically on iOS Safari, Android & Desktop)
      const btnFs = document.getElementById("btn-fullscreen-map");
      const btnExitFs = document.getElementById("btn-exit-fullscreen");
      const btnFsLayers = document.getElementById("btn-fs-layers");
      if (btnFs) {
        btnFs.addEventListener("click", () => {
          const ws = document.getElementById("map-workspace");
          const isFs = ws ? ws.classList.contains("is-fullscreen") : false;
          this.setFullscreen(!isFs);
        });
      }
      if (btnExitFs) {
        btnExitFs.addEventListener("click", () => this.setFullscreen(false));
      }
      if (btnFsLayers && popover && btnLayers) {
        btnFsLayers.addEventListener("click", () => {
          const isHidden = popover.hidden;
          popover.hidden = !isHidden;
          btnLayers.setAttribute("aria-expanded", String(isHidden));
        });
      }
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          const ws = document.getElementById("map-workspace");
          if (ws && ws.classList.contains("is-fullscreen")) {
            this.setFullscreen(false);
          }
        }
      });
    },

    setLegendCollapsed(collapsed) {
      const legendEl = document.getElementById("map-legend");
      const btnLegend = document.getElementById("btn-toggle-legend");
      const lbl = document.getElementById("map-legend-toggle-label");
      const content = document.getElementById("map-legend-content");
      if (!legendEl) return;
      legendEl.classList.toggle("is-collapsed", !!collapsed);
      if (content) content.hidden = !!collapsed;
      if (btnLegend) btnLegend.setAttribute("aria-expanded", String(!collapsed));
      if (lbl) lbl.textContent = collapsed ? "Leyenda +" : "Ocultar −";
    },

    setFullscreen(enable) {
      const ws = document.getElementById("map-workspace");
      const fsBar = document.getElementById("map-fs-controls");
      const btnFs = document.getElementById("btn-fullscreen-map");
      if (!ws) return;
      const active = !!enable;
      ws.classList.toggle("is-fullscreen", active);
      document.body.classList.toggle("is-map-fullscreen", active);
      if (fsBar) fsBar.hidden = !active;
      if (btnFs) {
        btnFs.setAttribute("aria-pressed", String(active));
        btnFs.textContent = active ? "✕ Salir pantalla completa" : "⛶ Pantalla completa";
      }
      if (active && window.innerWidth <= 768) {
        this.setLegendCollapsed(true);
      }
      setTimeout(() => this.resize(), 60);
      setTimeout(() => this.resize(), 240);
    },

    setPreviewPreset(presetKey) {
      const cfg = PRESET_CONFIG[presetKey] || PRESET_CONFIG.seguridad;
      this.currentPreviewPreset = presetKey;
      const cap = document.getElementById("preview-map-caption");
      if (cap) cap.textContent = cfg.caption;

      if (!this.previewReady || !this.previewMap) return;
      Object.entries(cfg.layers).forEach(([layerId, visible]) => {
        // Keep preview lightweight: skip dense 537 bus stops on tiny preview canvas
        const effectiveVis =
          layerId === "bus-stops-circle" ? false : visible;
        if (this.previewMap.getLayer(layerId)) {
          this.previewMap.setLayoutProperty(
            layerId,
            "visibility",
            effectiveVis ? "visible" : "none"
          );
        }
      });
      applyBarrioPaint(this.previewMap, cfg.barrioMode);

      if (presetKey === "bici") {
        this.ensureLazyGeoJson("aparcabicis");
        this.fetchGijonBiciLiveIfNeeded();
      } else if (presetKey === "transporte") {
        this.ensureLazyGeoJson("guppy");
      } else if (presetKey === "abandonados") {
        this.ensureLazyGeoJson("parkings");
      }
    },

    setPreset(presetKey) {
      const resolvedKey = PRESET_CONFIG[presetKey] ? presetKey : "seguridad";
      const cfg = PRESET_CONFIG[resolvedKey];
      this.currentPreset = resolvedKey;

      // Update active pill UI
      document.querySelectorAll("#map-presets [data-preset]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.preset === resolvedKey);
      });

      // Show/hide crash filters only when relevant
      const crashFilterEl = document.getElementById("map-crash-filters");
      if (crashFilterEl) {
        crashFilterEl.style.opacity = resolvedKey === "seguridad" ? "1" : "0.55";
      }

      if (!this.mainReady || !this.mainMap) {
        this.pendingPreset = resolvedKey;
        return;
      }

      Object.entries(cfg.layers).forEach(([layerId, visible]) => {
        if (this.mainMap.getLayer(layerId)) {
          this.mainMap.setLayoutProperty(
            layerId,
            "visibility",
            visible ? "visible" : "none"
          );
        }
      });
      applyBarrioPaint(this.mainMap, cfg.barrioMode);
      this.syncLayerToggleCheckboxes();
      this.renderLegend(cfg);
      this.applyCrashFilters();
      this.syncPlaceLabel();

      // Trigger on-demand data loading only for the active preset
      if (resolvedKey === "seguridad") {
        this.ensureLazyGeoJson("dgtCameras");
      } else if (resolvedKey === "bici") {
        this.ensureLazyGeoJson("aparcabicis");
        this.fetchGijonBiciLiveIfNeeded();
      } else if (resolvedKey === "transporte") {
        this.ensureLazyGeoJson("busStops");
        this.ensureLazyGeoJson("guppy");
      } else if (resolvedKey === "abandonados") {
        this.ensureLazyGeoJson("parkings");
      }
    },

    applyCrashFilters() {
      if (!this.mainReady || !this.mainMap || !this.datasets) return;
      const raw = (this.datasets.crashes && this.datasets.crashes.features) || [];
      const filtered = raw.filter((f) => {
        const p = f.properties || {};
        if (this.yearFilter !== "all" && String(p.year) !== String(this.yearFilter)) {
          return false;
        }
        if (this.vruOnly && !p.has_vru) return false;
        return true;
      });
      const src = this.mainMap.getSource("crashes-src");
      if (src) {
        src.setData({ type: "FeatureCollection", features: filtered });
      }
      this.updateFeatureCount(filtered.length);
    },

    updateFeatureCount(crashesCount) {
      const countEl = document.getElementById("map-feature-count");
      if (!countEl || !this.datasets) return;
      const p = this.currentPreset;
      if (p === "seguridad") {
        const c =
          crashesCount !== undefined
            ? crashesCount
            : (this.datasets.crashes.features || []).length;
        const sp = (this.datasets.speed.features || []).length;
        const fr =
          filterOsmByLayer(this.datasets.osm, "fixed_radar").features.length +
          filterOsmByLayer(this.datasets.osm, "fixed_radar_section").features.length;
        countEl.textContent = `${c} siniestros · ${fr} radares señalizados · ${sp} Bushnell`;
      } else if (p === "atlas15") {
        const urbanN = (this.datasets.barrios.barrios || []).filter((b) => typeof b.atlas_score === "number").length;
        const ruralN = (this.datasets.barrios.barrios || []).length - urbanN;
        countEl.textContent = `${urbanN} barrios con nota Atlas · ${ruralN} zonas periurbanas/rurales sin puntuar`;
      } else if (p === "bici") {
        const gb = filterOsmByLayer(this.datasets.osm, "gijonbici").features.length;
        const apb = this.lazyData.aparcabicis
          ? this.lazyData.aparcabicis.features.length
          : 278;
        const liveTag = this.gbfsLiveMap ? " · GBFS vivo" : "";
        countEl.textContent = `${gb} GijónBici · ${apb} aparcabicis · 6 sendas verdes · 4 peticiones${liveTag}`;
      } else if (p === "transporte") {
        const rs = filterOsmByLayer(this.datasets.osm, "rail_station").features.length;
        const bl = filterOsmByLayer(this.datasets.osm, "bus_lane").features.length;
        const bs = this.lazyData.busStops
          ? this.lazyData.busStops.features.length
          : 537;
        const gp = this.lazyData.guppy ? this.lazyData.guppy.features.length : 29;
        countEl.textContent = `${rs} tren · ${bl} carriles bus · ${bs} paradas · ${gp} Guppy`;
      } else if (p === "abandonados") {
        const ab = (this.datasets.abandoned.features || []).length;
        const pk = this.lazyData.parkings ? this.lazyData.parkings.features.length : 61;
        countEl.textContent = `${ab} abandonados · ${pk} parkings`;
      } else if (p === "zbe") {
        const nc = filterOsmByLayer(this.datasets.osm, "noise_corridor").features.length;
        const air = filterOsmByLayer(this.datasets.osm, "air_station").features.length;
        const mt = filterOsmByLayer(this.datasets.osm, "metrotren").features.length;
        countEl.textContent = `1 ZBE · ${nc} ejes ruido · ${air} aire · ${mt} Metrotrén`;
      }
    },

    renderLegend(cfg) {
      const titleEl = document.getElementById("map-legend-title");
      const bodyEl = document.getElementById("map-legend-body");
      if (titleEl) titleEl.textContent = cfg.title;
      if (!bodyEl) return;

      bodyEl.innerHTML = cfg.legend
        .map((item) => {
          let cls = "legend-swatch";
          let style = `background:${item.color};`;
          if (item.type === "line") cls += " legend-swatch--line";
          if (item.type === "poly") cls += " legend-swatch--poly";
          if (item.stroke) style += `border:2px solid ${item.stroke};`;
          return `<div class="legend-row"><span class="${cls}" style="${style}"></span><span>${esc(item.label)}</span></div>`;
        })
        .join("");
    },

    renderLayerToggles() {
      const container = document.getElementById("map-layer-toggles");
      if (!container || !this.mainMap) return;
      container.innerHTML = LAYER_LABELS.map(
        (l) => `
        <label class="layer-toggle-item">
          <span class="layer-toggle-item__left">
            <input type="checkbox" data-layer-toggle="${l.id}" />
            <span>${esc(l.label)}</span>
          </span>
        </label>`
      ).join("");

      container.addEventListener("change", (e) => {
        const input = e.target.closest("[data-layer-toggle]");
        if (!input || !this.mainMap) return;
        const layerId = input.dataset.layerToggle;
        const vis = input.checked ? "visible" : "none";
        if (this.mainMap.getLayer(layerId)) {
          this.mainMap.setLayoutProperty(layerId, "visibility", vis);
        }
        if (layerId === "place-marker-circle") this.syncPlaceLabel();
        // Sync companion sub-layers
        if (layerId === "zbe-fill" && this.mainMap.getLayer("zbe-outline")) {
          this.mainMap.setLayoutProperty("zbe-outline", "visibility", vis);
        }
        if (
          layerId === "fixed-radars-circle" &&
          this.mainMap.getLayer("fixed-radar-section-line")
        ) {
          this.mainMap.setLayoutProperty("fixed-radar-section-line", "visibility", vis);
        }
        if (
          layerId === "rail-line-iberian" &&
          this.mainMap.getLayer("rail-line-metric")
        ) {
          this.mainMap.setLayoutProperty("rail-line-metric", "visibility", vis);
        }
        if (
          layerId === "metrotren-tunnel-line" &&
          this.mainMap.getLayer("metrotren-tunnel-projected-line")
        ) {
          this.mainMap.setLayoutProperty(
            "metrotren-tunnel-projected-line",
            "visibility",
            vis
          );
        }
        // Trigger lazy fetches if user toggles them on manually
        if (input.checked && layerId === "aparcabicis-circle") {
          this.ensureLazyGeoJson("aparcabicis");
        }
        if (input.checked && layerId === "bus-stops-circle") {
          this.ensureLazyGeoJson("busStops");
        }
        if (input.checked && layerId === "guppy-circle") {
          this.ensureLazyGeoJson("guppy");
        }
        if (input.checked && layerId === "parkings-circle") {
          this.ensureLazyGeoJson("parkings");
        }
        if (input.checked && layerId === "dgt-cameras-circle") {
          this.ensureLazyGeoJson("dgtCameras");
        }
        if (input.checked && layerId === "gijonbici-circle") {
          this.fetchGijonBiciLiveIfNeeded();
        }
      });
    },

    syncLayerToggleCheckboxes() {
      if (!this.mainMap) return;
      document.querySelectorAll("[data-layer-toggle]").forEach((cb) => {
        const lid = cb.dataset.layerToggle;
        if (this.mainMap.getLayer(lid)) {
          const vis = this.mainMap.getLayoutProperty(lid, "visibility");
          cb.checked = vis !== "none";
        }
      });
    },

    bindMapInteractions(map) {
      const clickableLayers = [
        "speed-circle",
        "fixed-radars-circle",
        "fixed-radar-section-line",
        "dgt-cameras-circle",
        "crashes-circle",
        "guppy-circle",
        "rail-station-circle",
        "metrotren-circle",
        "gijonbici-circle",
        "aparcabicis-circle",
        "parkings-circle",
        "bus-stops-circle",
        "abandoned-circle",
        "air-circle",
        "bike-gaps-line",
        "greenways-line",
        "place-marker-circle",
        "bus-lane-line",
        "noise-corridor-line",
        "metrotren-tunnel-line",
        "metrotren-tunnel-projected-line",
        "rail-line-iberian",
        "rail-line-metric",
        "zbe-fill",
        "barrios-fill"
      ];

      const hoverPopup = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 10
      });

      map.on("mousemove", (e) => {
        const visibleClickable = clickableLayers.filter(
          (lid) =>
            map.getLayer(lid) &&
            map.getLayoutProperty(lid, "visibility") !== "none"
        );
        const features = map.queryRenderedFeatures(e.point, {
          layers: visibleClickable
        });
        if (!features.length) {
          map.getCanvas().style.cursor = "";
          hoverPopup.remove();
          return;
        }
        map.getCanvas().style.cursor = "pointer";
        const top = features[0];
        const p = top.properties || {};
        const lid = top.layer.id;
        let tip = "";
        if (lid === "crashes-circle") {
          tip = `<strong>${esc(p.date || p.year || "")}</strong> · ${esc((p.headline || "Siniestro").slice(0, 72))}`;
        } else if (lid === "speed-circle") {
          tip = `<strong>Radar Bushnell:</strong> ${esc(p.campaign || p.name || "")}`;
        } else if (lid === "fixed-radars-circle" || lid === "fixed-radar-section-line") {
          const rLbl =
            p.radar_type === "foto_rojo"
              ? "Foto-rojo"
              : p.radar_type === "tramo"
                ? "Radar de tramo"
                : "Radar fijo";
          const lim = p.speed_limit ? ` · <strong>${esc(p.speed_limit)} km/h</strong>` : "";
          tip = `<strong>${rLbl} (${esc(p.road || "Gijón")}):</strong> ${esc(p.name || "")}${lim}`;
        } else if (lid === "dgt-cameras-circle") {
          tip = `<strong>Cámara DGT (${esc(p.road || "")} PK ${esc(p.pk || "")}):</strong> ${esc(p.name || "")} · Clic para ver foto en directo`;
        } else if (lid === "guppy-circle") {
          tip = `<strong>Guppy:</strong> ${esc(p.name || "Punto carsharing")} · ${esc(p.plazas_totales ?? "—")} plazas (${esc(p.plazas_disponibles_snapshot ?? "—")} disp.*)`;
        } else if (lid === "parkings-circle") {
          const pl = p.plazas_totales ? ` · ${fmtInt(p.plazas_totales)} plazas` : "";
          const freeTag = p.gratuito === true || p.gratuito === "true" ? " · Gratis" : "";
          tip = `<strong>${esc(p.name || "Parking")}</strong>${pl}${freeTag}`;
        } else if (lid === "abandoned-circle") {
          tip = `<strong>${esc(p.barrio_name || "Vehículo")}</strong> · ${esc((p.title || "").slice(0, 56))}`;
        } else if (lid === "barrios-fill") {
          tip = hasAtlasScore(p)
            ? `<strong>${esc(p.barrio_name || "")}</strong> · Atlas ${esc(p.atlas_score)}/15`
            : `<strong>${esc(p.barrio_name || "")}</strong> · ${esc(zoneTypeLabel(p.zone_type))} · Fuera ámbito Atlas`;
        } else if (lid === "greenways-line") {
          tip = `<strong>Senda verde:</strong> ${esc(p.name || "")} · ${fmtKm(p.length_km)} km`;
        } else if (lid === "place-marker-circle") {
          tip = `<strong>${esc(p.name || "La Camocha")}</strong> · núcleo`;
        } else if (lid === "gijonbici-circle") {
          const isLive = p.live_available === true || p.live_available === "true";
          const liveTxt = isLive
            ? ` · <strong>${esc(p.bikes_available)} bicis</strong> / ${esc(p.docks_available)} libres`
            : ` · ${esc(p.capacity || "—")} anclajes`;
          tip = `<strong>GijónBici:</strong> ${esc(p.name || "Estación")}${liveTxt}`;
        } else if (lid === "aparcabicis-circle") {
          const cap = p.capacity ? ` · ${esc(p.capacity)} plazas` : "";
          tip = `<strong>Aparcabicis</strong> (${esc(p.barrio_name || "Gijón")})${cap}`;
        } else if (lid === "bus-stops-circle") {
          tip = `<strong>Parada EMTUSA:</strong> ${esc(p.name || "Parada")}${p.barrio_name ? ` · ${esc(p.barrio_name)}` : ""}`;
        } else if (lid === "bus-lane-line") {
          tip = `<strong>${esc(p.name || "Carril bus")}</strong> · ${esc(p.length_m || "—")} m`;
        } else if (lid === "rail-station-circle") {
          tip = `<strong>${esc(p.name || "Estación tren")}</strong> · ${fmtInt(p.viajeros_dia_laborable)} mov/día`;
        } else if (lid === "rail-line-iberian" || lid === "rail-line-metric") {
          tip = `<strong>${esc(p.name || "Red ferroviaria")}</strong>`;
        } else if (
          lid === "metrotren-tunnel-line" ||
          lid === "metrotren-tunnel-projected-line"
        ) {
          tip = `<strong>${esc(p.name || "Túnel Metrotrén")}</strong> · ${fmtInt(p.length_m)} m`;
        } else if (lid === "bike-gaps-line") {
          tip = `<strong>Petición OXM:</strong> ${esc(p.name || "")} (${esc(p.length_m || "—")} m)`;
        } else if (lid === "noise-corridor-line") {
          const isTop =
            p.in_official_top11 === true || p.in_official_top11 === "true";
          const rankTxt =
            isTop && p.official_noise_2022_rank
              ? ` #${esc(p.official_noise_2022_rank)}`
              : " (Arterial)";
          const isVc =
            p.overlap_vision_cero === true || p.overlap_vision_cero === "true";
          tip = `<strong>Ruido 2022${rankTxt}:</strong> ${esc(p.name || "")}${isVc ? " · ▲ Visión Cero" : ""}`;
        } else if (lid === "air-circle") {
          tip = `<strong>Calidad del aire:</strong> ${esc(p.name || "")}`;
        } else if (lid === "metrotren-circle") {
          tip = `<strong>Metrotrén:</strong> ${esc(p.name || "")}`;
        } else if (lid === "zbe-fill") {
          tip = `<strong>${esc(p.name || "ZBE La Calzada")}</strong> · 109,8 ha`;
        }
        if (tip) {
          hoverPopup
            .setLngLat(e.lngLat)
            .setHTML(
              `<div style="font-family:'DM Sans',sans-serif;font-size:12px;line-height:1.3;max-width:260px">${tip}</div>`
            )
            .addTo(map);
        }
      });

      map.on("mouseleave", () => hoverPopup.remove());

      map.on("click", (e) => {
        const visibleClickable = clickableLayers.filter(
          (lid) =>
            map.getLayer(lid) &&
            map.getLayoutProperty(lid, "visibility") !== "none"
        );
        const features = map.queryRenderedFeatures(e.point, {
          layers: visibleClickable
        });
        if (!features.length) return;
        const top = features[0];
        this.openDrawer(top.layer.id, top.properties || {}, e.lngLat);
      });
    },

    openDrawer(layerId, p, lngLat) {
      const drawer = document.getElementById("map-drawer");
      const kicker = document.getElementById("drawer-kicker");
      const body = document.getElementById("drawer-content");
      if (!drawer || !kicker || !body) return;

      let html = "";

      if (layerId === "crashes-circle") {
        kicker.textContent = "✴︎ SINIESTRO VIAL · REGISTRO OXM";
        let actors = [];
        try {
          actors =
            typeof p.actors === "string"
              ? JSON.parse(p.actors)
              : Array.isArray(p.actors)
                ? p.actors
                : [];
        } catch (_) {
          actors = p.actors ? [p.actors] : [];
        }
        const sevMap = {
          fatal: ["Mortal", "red"],
          severe: ["Grave", "red"],
          minor: ["Leve", "amber"],
          property: ["Daños materiales", "gray"],
          unknown: ["Sin clasificar", "gray"]
        };
        const [sevLbl, sevCls] = sevMap[p.severity] || ["Registrado", "gray"];
        const newsUrl = safeUrl(p.url);

        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${sevCls}">${esc(sevLbl)}</span>
            ${p.has_vru ? '<span class="status-pill status-pill--red">● Usuario vulnerable (VRU)</span>' : ""}
            ${p.is_atropello ? '<span class="status-pill status-pill--amber">Atropello</span>' : ""}
          </div>
          <h3 class="drawer-title">${esc(p.headline || "Siniestro registrado")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Fecha</span><span class="drawer-meta-cell__v mono">${esc(p.date || p.year || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Víctimas</span><span class="drawer-meta-cell__v mono">${esc(p.victims ?? "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Eje / Corredor</span><span class="drawer-meta-cell__v">${esc(p.corridor || "—")}</span></div>
          </div>
          ${actors.length ? `<div><span class="drawer-meta-cell__k">Implicados</span><div class="drawer-tags" style="margin-top:6px">${actors.map((a) => `<span class="tag">${esc(a)}</span>`).join("")}</div></div>` : ""}
          <div class="drawer-actions">
            ${newsUrl ? `<a class="btn btn--black btn--sm" href="${esc(newsUrl)}" target="_blank" rel="noopener noreferrer">Noticia (${esc(p.outlet || "fuente")}) ↗</a>` : ""}
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Ficha de ${esc(p.barrio_name || "barrio")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "speed-circle") {
        kicker.textContent = "✴︎ MEDICIÓN RADAR BUSHNELL · OXM";
        const svUrl = safeUrl(p.streetview_url);
        const chartUrl = safeUrl(p.chart_image_url);
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--red">${esc(p.severity_label || p.severity || "Medición")}</span>
            <span class="tbadge tbadge--ciudadano"><span class="tbadge__dot"></span>Radar ciudadano</span>
          </div>
          <h3 class="drawer-title">${esc(p.campaign || "Campaña de velocidad")}</h3>
          <p class="card__note" style="margin:0">${esc(p.name || "")}</p>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Fecha</span><span class="drawer-meta-cell__v mono">${esc(p.date || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Muestra / Duración</span><span class="drawer-meta-cell__v mono">${esc(p.sample_size ?? "—")} veh · ${esc(p.duration_min ?? "—")} min</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Intensidad estimada</span><span class="drawer-meta-cell__v mono">${esc(p.implied_flow_vph ?? "—")} veh/h</span></div>
          </div>
          ${chartUrl ? `<a class="drawer-photo-link" href="${esc(chartUrl)}" target="_blank" rel="noopener noreferrer" style="aspect-ratio:16/10"><img src="${esc(chartUrl)}" alt="Gráfica de velocidad ${esc(p.campaign)}" loading="lazy" onerror="this.parentElement.style.display='none'" /></a>` : ""}
          <div class="drawer-actions">
            ${svUrl ? `<a class="btn btn--black btn--sm" href="${esc(svUrl)}" target="_blank" rel="noopener noreferrer">Ver en Street View ↗</a>` : ""}
            ${chartUrl ? `<a class="btn btn--outline-black btn--sm" href="${esc(chartUrl)}" target="_blank" rel="noopener noreferrer">Abrir gráfica ↗</a>` : ""}
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Ficha de ${esc(p.barrio_name || "barrio")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "fixed-radars-circle" || layerId === "fixed-radar-section-line") {
        const isSection = p.radar_type === "tramo" || layerId === "fixed-radar-section-line";
        const isRedLight = p.radar_type === "foto_rojo";
        kicker.textContent = isSection
          ? "✴︎ RADAR DE TRAMO · DGT / OSM"
          : isRedLight
            ? "✴︎ CÁMARA FOTO-ROJO · SEMÁFORO"
            : "✴︎ RADAR FIJO SEÑALIZADO · DGT / POLICÍA LOCAL";
        const typeLabel = isSection
          ? "Radar de tramo (velocidad media)"
          : isRedLight
            ? "Cámara foto-rojo (cruce semáforo)"
            : "Cabina radar fija";
        const typeCls = isRedLight ? "magenta" : "teal";
        const lenTxt =
          p.length_m !== null && p.length_m !== undefined && Number(p.length_m) > 0
            ? `${fmtInt(p.length_m)} m (${(Number(p.length_m) / 1000).toFixed(2).replace(".", ",")} km)`
            : null;
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${typeCls}">${esc(typeLabel)}</span>
            ${p.speed_limit ? `<span class="status-pill status-pill--red">Límite ${esc(p.speed_limit)} km/h</span>` : ""}
          </div>
          <h3 class="drawer-title">${esc(p.name || "Radar señalizado")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Vía</span><span class="drawer-meta-cell__v mono">${esc(p.road || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Límite</span><span class="drawer-meta-cell__v mono">${p.speed_limit ? `${esc(p.speed_limit)} km/h` : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Titular / Operador</span><span class="drawer-meta-cell__v">${esc(p.operator || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio / Zona</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
            ${lenTxt ? `<div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud tramo</span><span class="drawer-meta-cell__v mono">${esc(lenTxt)}</span></div>` : ""}
            ${p.dgt_datex2_id ? `<div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Ref. DGT DATEX2</span><span class="drawer-meta-cell__v mono" style="font-size:0.72rem;word-break:break-all">${esc(p.dgt_datex2_id)}</span></div>` : ""}
          </div>
          ${p.direction ? `<p class="card__note" style="margin:0"><strong>Sentido:</strong> ${esc(p.direction)}</p>` : ""}
          ${p.source ? `<p class="mono" style="margin:0;font-size:0.72rem;color:#52525B">Fuente: ${esc(p.source)}</p>` : ""}
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="vision-cero">Visión Cero →</button>
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Barrio ${esc(p.barrio_name || "")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "dgt-cameras-circle") {
        kicker.textContent = "✴︎ CÁMARA DE TRÁFICO EN DIRECTO · DGT";
        const imgUrl = safeUrl(p.image_url);
        const liveUrl = imgUrl ? `${imgUrl}?t=${Date.now()}` : "";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--teal">● Directo DGT</span>
            <span class="tbadge tbadge--abierto"><span class="tbadge__dot"></span>NAP DATEX2 v3.7</span>
          </div>
          <h3 class="drawer-title">${esc(p.name || "Cámara DGT")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Vía</span><span class="drawer-meta-cell__v mono">${esc(p.road || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">PK</span><span class="drawer-meta-cell__v mono">${esc(p.pk || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Zona</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Titular</span><span class="drawer-meta-cell__v">${esc(p.operator || "DGT")}</span></div>
          </div>
          ${
            liveUrl
              ? `<div class="dgt-cam-frame">
                   <img id="drawer-dgt-cam-img" src="${esc(liveUrl)}" alt="Imagen en directo ${esc(p.name || "DGT")}" loading="eager" referrerpolicy="no-referrer" />
                   <p id="drawer-dgt-cam-err" class="card__note" hidden style="margin:8px 0 0">Imagen temporalmente no disponible desde DGT; inténtalo en unos segundos.</p>
                 </div>`
              : ""
          }
          <div class="drawer-actions">
            ${imgUrl ? `<button type="button" class="btn btn--black btn--sm" id="btn-refresh-dgt-cam" data-cam-base="${esc(imgUrl)}">Actualizar imagen ↻</button>` : ""}
            <a class="btn btn--outline-black btn--sm" href="https://infocar.dgt.es/etraffic/" target="_blank" rel="noopener noreferrer">eTraffic DGT ↗</a>
          </div>
        `;
      } else if (layerId === "guppy-circle") {
        kicker.textContent = "✴︎ PUNTO EXCLUSIVO GUPPY · CARSHARING ELÉCTRICO";
        const gUrl = safeUrl(p.official_source);
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--teal">100 % eléctrico</span>
            <span class="tbadge tbadge--abierto">ORA azul gratis</span>
          </div>
          <h3 class="drawer-title">${esc(p.name || "Punto Guppy")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Plazas totales</span><span class="drawer-meta-cell__v mono">${fmtInt(p.plazas_totales)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Disponibles (snapshot)</span><span class="drawer-meta-cell__v mono">${p.plazas_disponibles_snapshot !== undefined && p.plazas_disponibles_snapshot !== null ? fmtInt(p.plazas_disponibles_snapshot) : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Referencia</span><span class="drawer-meta-cell__v mono">${esc(p.source_ref || p.id || "—")}</span></div>
          </div>
          <p class="card__note" style="margin:0">29 de los 34 puntos oficiales de Guppy geolocalizados en mapa. Disponibilidad según último snapshot (sin API pública en tiempo real).</p>
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="transporte">Ver flota compartida →</button>
            ${gUrl ? `<a class="btn btn--outline-black btn--sm" href="${esc(gUrl)}" target="_blank" rel="noopener noreferrer">guppy.es ↗</a>` : ""}
          </div>
        `;
      } else if (layerId === "parkings-circle") {
        kicker.textContent = "✴︎ APARCAMIENTO PÚBLICO / DISUASORIO";
        const isFree = p.gratuito === true || p.gratuito === "true";
        const tipoLbl = PARKING_TYPE_LABELS[p.tipo] || p.tipo || "Aparcamiento";
        const plazasTxt =
          p.plazas_totales !== null && p.plazas_totales !== undefined && p.plazas_totales !== ""
            ? fmtInt(p.plazas_totales)
            : "Sin dato en KML";
        const rotTxt =
          p.plazas_rotacion !== null && p.plazas_rotacion !== undefined && p.plazas_rotacion !== ""
            ? fmtInt(p.plazas_rotacion)
            : "—";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${isFree ? "green" : "gray"}">${isFree ? "● Gratuito" : "○ De pago / Residentes"}</span>
            <span class="tag">${esc(tipoLbl)}</span>
          </div>
          <h3 class="drawer-title">${esc(p.name || "Aparcamiento")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Plazas totales</span><span class="drawer-meta-cell__v mono">${esc(plazasTxt)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Plazas rotación</span><span class="drawer-meta-cell__v mono">${esc(rotTxt)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Ocupación TR</span><span class="drawer-meta-cell__v mono">Sin API (502)</span></div>
          </div>
          ${p.nota ? `<p class="card__note" style="margin:0">${esc(p.nota)}</p>` : ""}
          ${p.fuente ? `<p class="mono" style="margin:0;font-size:0.72rem;color:#52525B">Fuente: ${esc(p.fuente)}</p>` : ""}
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="coche">Ver Vehículo privado →</button>
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Barrio ${esc(p.barrio_name || "")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "abandoned-circle") {
        kicker.textContent = "✴︎ VEHÍCULO ABANDONADO · MAPA OUM";
        let photos = [];
        try {
          photos =
            typeof p.photos === "string"
              ? JSON.parse(p.photos)
              : Array.isArray(p.photos)
                ? p.photos
                : [];
        } catch (_) {
          photos = [];
        }
        const validPhotos = photos.map(safeUrl).filter(Boolean).slice(0, 4);

        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${p.in_ora ? "gray" : "amber"}">${p.in_ora ? "En zona ORA" : "Fuera de ORA"}</span>
            ${p.itv_expired ? '<span class="status-pill status-pill--red">ITV caducada</span>' : ""}
            ${p.plate_redacted ? '<span class="tbadge tbadge--abierto">RGPD: matrícula oculta</span>' : ""}
          </div>
          <h3 class="drawer-title">${esc(p.title || "Vehículo reportado")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Fecha registro</span><span class="drawer-meta-cell__v mono">${esc(p.date || p.year || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Tipo</span><span class="drawer-meta-cell__v">${esc(p.vehicle_type || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">ID OUM</span><span class="drawer-meta-cell__v mono">${esc(p.id || "—")}</span></div>
          </div>
          ${p.description ? `<p class="card__note" style="margin:0">${esc(p.description)}</p>` : ""}
          ${
            validPhotos.length
              ? `
            <div>
              <span class="drawer-meta-cell__k" style="margin-bottom:6px;display:block">Evidencia fotográfica (HTTPS)</span>
              <div class="drawer-photos">
                ${validPhotos.map((u, i) => `<a class="drawer-photo-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><img src="${esc(u)}" alt="Foto ${i + 1} vehículo abandonado" loading="lazy" onerror="this.parentElement.style.display='none'" /></a>`).join("")}
              </div>
            </div>`
              : ""
          }
          <div class="drawer-actions">
            ${p.barrio_id ? `<button class="btn btn--black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Abrir ficha de ${esc(p.barrio_name || "barrio")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "barrios-fill") {
        const scored = hasAtlasScore(p);
        kicker.textContent = scored
          ? "✴︎ BARRIO URBANO · ATLAS 15 MINUTOS"
          : `✴︎ ${zoneTypeLabel(p.zone_type).toUpperCase()} · FUERA DEL ATLAS URBANO`;
        const popTxt =
          p.population !== undefined && p.population !== null && p.population !== "" && Number.isFinite(Number(p.population))
            ? `${fmtInt(p.population)} hab.`
            : "—";
        html = `
          <h3 class="drawer-title">${esc(p.barrio_name || "Barrio")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Atlas 15 min</span><span class="drawer-meta-cell__v mono">${scored ? `${esc(p.atlas_score)} / 15` : "Fuera ámbito Atlas"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Población (Padrón)</span><span class="drawer-meta-cell__v mono">${esc(popTxt)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Paradas bus</span><span class="drawer-meta-cell__v mono">${esc(p.bus_stops_count ?? "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Siniestros OXM</span><span class="drawer-meta-cell__v mono">${esc(p.crashes_count ?? "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Regulación ORA</span><span class="drawer-meta-cell__v">${p.in_ora === true || p.in_ora === "true" ? "Sí (zona ORA)" : "No (sin ORA)"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Abandonados</span><span class="drawer-meta-cell__v mono">${esc(p.abandoned_count ?? "—")}</span></div>
          </div>
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-open-barrio="${esc(p.barrio_id)}">${scored ? "Abrir Ficha completa del barrio →" : "Abrir ficha de la parroquia →"}</button>
          </div>
        `;
      } else if (layerId === "greenways-line") {
        kicker.textContent = "✴︎ SENDA VERDE PERIURBANA · OSM";
        const through = parseJsonArray(p.parishes);
        const border = parseJsonArray(p.parishes_border);
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--green">Senda verde</span>
            <span class="tag">No cuenta en los 35 km segregados</span>
          </div>
          <h3 class="drawer-title">${esc(p.name || "Senda verde")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud</span><span class="drawer-meta-cell__v mono">${fmtKm(p.length_km)} km</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Fuente</span><span class="drawer-meta-cell__v mono">${esc(p.source || "OpenStreetMap")}${p.osm ? ` · ${esc(p.osm)}` : ""}</span></div>
          </div>
          ${through.length ? `<div><span class="drawer-meta-cell__k">Atraviesa</span><div class="drawer-tags" style="margin-top:6px">${through.map((z) => `<span class="tag">${esc(z.name || z.zone_id)}${z.km !== undefined ? ` · ${fmtKm(z.km)} km` : ""}</span>`).join("")}</div></div>` : ""}
          ${border.length ? `<div><span class="drawer-meta-cell__k">Bordea</span><div class="drawer-tags" style="margin-top:6px">${border.map((z) => `<span class="tag">${esc(z.name || z.zone_id)}</span>`).join("")}</div></div>` : ""}
          <p class="card__note" style="margin:0">${esc(p.note || "Longitud geométrica de la relación OSM; las sendas verdes periurbanas se contabilizan aparte de los carriles bici segregados urbanos.")}</p>
          <div class="drawer-actions">
            ${through[0] && through[0].zone_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(through[0].zone_id)}">Ficha de ${esc(through[0].name || "la parroquia")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "place-marker-circle") {
        kicker.textContent = "✴︎ NÚCLEO · LA CAMOCHA";
        html = `
          <h3 class="drawer-title">${esc(p.name || "La Camocha")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Poblado (INE/SADEI)</span><span class="drawer-meta-cell__v mono">~${fmtInt(p.population_ine_sadei)} hab.</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Parroquia</span><span class="drawer-meta-cell__v">Vega – La Camocha</span></div>
          </div>
          ${p.note ? `<p class="card__note" style="margin:0">${esc(p.note)}</p>` : ""}
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-open-barrio="${esc(p.barrio_id || "vega-la-camocha")}">Abrir ficha de la parroquia →</button>
          </div>
        `;
      } else if (layerId === "gijonbici-circle") {
        kicker.textContent = "✴︎ ESTACIÓN GIJÓNBICI · GBFS 3.0";
        const isLive = p.live_available === true || p.live_available === "true";
        const bikes = Number(p.bikes_available);
        const docks = Number(p.docks_available);
        const liveCls = !isLive
          ? "gray"
          : bikes >= 3
            ? "green"
            : bikes >= 1
              ? "amber"
              : "red";
        const liveLabel = !isLive
          ? "○ Sin conexión GBFS"
          : bikes >= 3
            ? `● ${bikes} bicis disponibles`
            : bikes >= 1
              ? `◆ Quedan ${bikes} bicis`
              : "▲ Sin bicis (0)";
        const isCharging =
          p.is_charging_station === true || p.is_charging_station === "true";

        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${liveCls}">${esc(liveLabel)}</span>
            ${isCharging ? '<span class="tbadge tbadge--abierto">⚡ Carga eléctrica</span>' : ""}
          </div>
          <h3 class="drawer-title">${esc(p.name || "Estación GijónBici")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Bicis libres ahora</span><span class="drawer-meta-cell__v mono">${isLive ? esc(bikes) : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Anclajes libres</span><span class="drawer-meta-cell__v mono">${isLive ? esc(docks) : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Capacidad total</span><span class="drawer-meta-cell__v mono">${esc(p.capacity || "—")} anclajes</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
          </div>
          ${isLive && p.live_updated_at ? `<p class="mono" style="margin:0;font-size:0.72rem;color:#52525B">GBFS 3.0 en vivo · Actualizado ${esc(p.live_updated_at)}</p>` : ""}
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="transporte">Panel Transporte →</button>
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Barrio ${esc(p.barrio_name || "")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "aparcabicis-circle") {
        kicker.textContent = "✴︎ APARCABICIS · INVENTARIO PMUS + OSM";
        const srcMap = {
          "oficial+osm": ["Oficial PMUS + OSM", "green"],
          oficial_pmus: ["Oficial PMUS (2019)", "teal"],
          osm: ["OpenStreetMap", "amber"]
        };
        const [srcLbl, srcCls] = srcMap[p.source] || [p.source || "Inventario", "gray"];
        const capTxt =
          p.capacity !== null && p.capacity !== undefined && p.capacity !== ""
            ? `${esc(p.capacity)} plazas`
            : "Sin dato en PMUS";
        const covTxt =
          p.covered === "yes"
            ? "Sí (cubierto)"
            : p.covered === "no"
              ? "Descubierto"
              : "No consta";

        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${srcCls}">${esc(srcLbl)}</span>
            ${p.bicycle_parking ? `<span class="tag">${esc(p.bicycle_parking)}</span>` : ""}
          </div>
          <h3 class="drawer-title">${esc(p.name || "Aparcabicis")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Capacidad</span><span class="drawer-meta-cell__v mono">${capTxt}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Cubierto</span><span class="drawer-meta-cell__v">${esc(covTxt)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Referencia</span><span class="drawer-meta-cell__v mono">${esc(p.official_id || p.osm_ref || p.id || "—")}</span></div>
          </div>
          ${p.match_distance_m ? `<p class="card__note" style="margin:0">Punto validado en PMUS y OSM (distancia de cruce: ${esc(p.match_distance_m)} m).</p>` : ""}
          <div class="drawer-actions">
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Ficha de ${esc(p.barrio_name || "barrio")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "bike-gaps-line") {
        kicker.textContent = "✴︎ PETICIÓN CICLISTA OXM · TRAZADO OSM";
        const oxmUrl = safeUrl(p.oxm_url);
        const stRaw = String(p.status || "pendiente").toLowerCase();
        const stCls =
          stRaw === "comprometido"
            ? "teal"
            : stRaw === "alegaciones"
              ? "amber"
              : "red";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${stCls}">${esc(p.status || "Pendiente")}</span>
            ${p.firmas ? `<span class="tbadge tbadge--ciudadano">${fmtInt(p.firmas)} firmas</span>` : ""}
          </div>
          <h3 class="drawer-title">${esc(p.name || "Conexión ciclista reclamada")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud eje</span><span class="drawer-meta-cell__v mono">${p.length_m ? `${fmtInt(p.length_m)} m` : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrios</span><span class="drawer-meta-cell__v">${esc(p.barrios || "Gijón")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Respaldo</span><span class="drawer-meta-cell__v mono">${p.firmas ? `${fmtInt(p.firmas)} firmas` : "Alegación / campaña OXM"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Estado</span><span class="drawer-meta-cell__v">${esc(p.status || "Pendiente")}</span></div>
          </div>
          ${p.summary ? `<p class="card__note" style="margin:0">${esc(p.summary)}</p>` : ""}
          <div class="drawer-actions">
            ${oxmUrl ? `<a class="btn btn--black btn--sm" href="${esc(oxmUrl)}" target="_blank" rel="noopener noreferrer">Leer petición en oxm.es ↗</a>` : ""}
          </div>
        `;
      } else if (layerId === "bus-stops-circle") {
        kicker.textContent = "✴︎ PARADA AUTOBÚS · EMTUSA / CTA (OSM)";
        html = `
          <div class="drawer-tags">
            <span class="tbadge tbadge--abierto">${esc(p.operator || "EMTUSA / CTA")}</span>
            ${p.shelter === "yes" ? '<span class="tag">Marquesina</span>' : ""}
            ${p.bench === "yes" ? '<span class="tag">Banco</span>' : ""}
          </div>
          <h3 class="drawer-title">${esc(p.name || "Parada de autobús")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrio</span><span class="drawer-meta-cell__v">${esc(p.barrio_name || "Gijón")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Ref. / OSM</span><span class="drawer-meta-cell__v mono">${esc(p.ref || p.osm_id || "—")}</span></div>
          </div>
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="transporte">Datos EMTUSA →</button>
          </div>
        `;
      } else if (layerId === "bus-lane-line") {
        kicker.textContent = "✴︎ CARRIL BUS · OSM (1,63 KM TOTAL EN GIJÓN)";
        html = `
          <div class="drawer-tags"><span class="status-pill status-pill--amber">Plataforma bus (${fmtInt(p.length_m)} m)</span></div>
          <h3 class="drawer-title">${esc(p.name || "Carril bus EMTUSA")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Vía</span><span class="drawer-meta-cell__v">${esc(p.street || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud</span><span class="drawer-meta-cell__v mono">${fmtInt(p.length_m)} m</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Etiqueta OSM</span><span class="drawer-meta-cell__v mono">${esc(p.osm_bus_tags || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Total ciudad</span><span class="drawer-meta-cell__v mono">1,63 km / 224,6 km red</span></div>
          </div>
        `;
      } else if (layerId === "rail-station-circle") {
        kicker.textContent = "✴︎ ESTACIÓN FERROVIARIA · RENFE CKAN + OSM";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--teal">${esc(p.gauge || "Ferrocarril")}</span>
            ${p.renfe_code ? `<span class="tag mono">Renfe #${esc(p.renfe_code)}</span>` : ""}
          </div>
          <h3 class="drawer-title">${esc(p.name || "Estación de tren")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Movimientos / día lab.</span><span class="drawer-meta-cell__v mono">${fmtInt(p.viajeros_dia_laborable)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Trenes / día</span><span class="drawer-meta-cell__v mono">${fmtInt(p.trenes_dia)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Ibérico / Métrico</span><span class="drawer-meta-cell__v mono">${fmtInt(p.viajeros_dia_iberico)} / ${fmtInt(p.viajeros_dia_metrico)}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Líneas</span><span class="drawer-meta-cell__v mono">${esc(p.lines || "—")}</span></div>
          </div>
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="transporte">Panel Ferrocarril →</button>
            ${p.barrio_id ? `<button class="btn btn--outline-black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Barrio ${esc(p.barrio_name || "")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "rail-line-iberian" || layerId === "rail-line-metric") {
        kicker.textContent = "✴︎ RED FERROVIARIA DE PASAJEROS · ADIF / OSM";
        html = `
          <div class="drawer-tags"><span class="status-pill status-pill--teal">${esc(p.gauge || "")}</span></div>
          <h3 class="drawer-title">${esc(p.name || "Corredor ferroviario")}</h3>
          <p class="card__note" style="margin:0">${esc(p.services || "")}</p>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Operador</span><span class="drawer-meta-cell__v">${esc(p.operator || "Adif / Renfe")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud trazado</span><span class="drawer-meta-cell__v mono">${p.track_length_m ? `${(Number(p.track_length_m) / 1000).toFixed(1).replace(".", ",")} km` : "—"}</span></div>
          </div>
        `;
      } else if (
        layerId === "metrotren-tunnel-line" ||
        layerId === "metrotren-tunnel-projected-line"
      ) {
        kicker.textContent = "✴︎ TÚNEL DEL METROTRÉN DE GIJÓN · OSM";
        const isProj = p.segment_status === "projected_extension";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--${isProj ? "amber" : "red"}">${isProj ? "Ampliación proyectada" : "Excavado 2003–2006 (sin servicio)"}</span>
          </div>
          <h3 class="drawer-title">${esc(p.name || "Túnel del Metrotrén")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud</span><span class="drawer-meta-cell__v mono">${p.length_m ? `${(Number(p.length_m) / 1000).toFixed(2).replace(".", ",")} km (${fmtInt(p.length_m)} m)` : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Convenio</span><span class="drawer-meta-cell__v">Fase 1 BOE 2026 (&gt;50 M€)</span></div>
          </div>
          ${p.status ? `<p class="card__note" style="margin:0">${esc(p.status)}</p>` : ""}
        `;
      } else if (layerId === "noise-corridor-line") {
        kicker.textContent = "✴︎ EJE CRÍTICO DE RUIDO VIARIO · MAPA RUIDO 2022";
        const isVc =
          p.overlap_vision_cero === true || p.overlap_vision_cero === "true";
        const isTop11 =
          p.in_official_top11 === true || p.in_official_top11 === "true";
        const rankLabel =
          isTop11 && p.official_noise_2022_rank
            ? `Ranking oficial #${p.official_noise_2022_rank} (Top 11)`
            : "Eje arterial adicional · Visión Cero";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--magenta">▲ ${esc(rankLabel)}</span>
            ${
              isVc
                ? '<span class="status-pill status-pill--red">▲ Coincide con Visión Cero</span>'
                : '<span class="status-pill status-pill--amber">◆ Alta exposición acústica</span>'
            }
          </div>
          <h3 class="drawer-title">${esc(p.name || "Eje viario ruidoso")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrios</span><span class="drawer-meta-cell__v">${esc(p.barrios || "Gijón urbano")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Longitud eje</span><span class="drawer-meta-cell__v mono">${p.axis_length_m ? `${fmtInt(p.axis_length_m)} m` : "—"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Umbral OMS</span><span class="drawer-meta-cell__v mono">${esc(p.who_day_db || 53)} dB día / ${esc(p.who_night_db || 45)} dB noche</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Cruce Visión Cero</span><span class="drawer-meta-cell__v">${isVc ? "Sí · Corredor crítico" : "No en Top siniestralidad"}</span></div>
          </div>
          ${p.notes ? `<p class="card__note" style="margin:0">${esc(p.notes)}</p>` : ""}
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="analisis" data-goto-param="ruido">Ver análisis de Ruido →</button>
            ${isVc ? '<button class="btn btn--outline-black btn--sm" data-goto-tab="vision-cero">Visión Cero →</button>' : ""}
            <a class="btn btn--outline-black btn--sm" href="https://www.gijon.es/es/publicaciones/mapa-del-ruido-2022" target="_blank" rel="noopener noreferrer">Mapa Ruido 2022 ↗</a>
          </div>
        `;
      } else if (layerId === "air-circle") {
        kicker.textContent = "✴︎ ESTACIÓN CALIDAD DEL AIRE";
        html = `
          <h3 class="drawer-title">${esc(p.name || "Estación fija")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Tipo</span><span class="drawer-meta-cell__v">${esc(p.type || "Urbana")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">PM10 ref.</span><span class="drawer-meta-cell__v mono">${esc(p.pm10_ref ?? "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">NO₂ ref.</span><span class="drawer-meta-cell__v mono">${esc(p.no2_ref ?? "—")}</span></div>
          </div>
        `;
      } else if (layerId === "metrotren-circle") {
        kicker.textContent = "✴︎ NODO METROTRÉN GIJÓN";
        html = `
          <div class="drawer-tags"><span class="status-pill status-pill--amber">${esc(p.stage || "Previsto / En ejecución")}</span></div>
          <h3 class="drawer-title">${esc(p.name || "Estación Metrotrén")}</h3>
          ${p.status ? `<p class="card__note" style="margin:0">${esc(p.status)}</p>` : ""}
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-goto-tab="transporte">Ficha Metrotrén →</button>
          </div>
        `;
      } else if (layerId === "zbe-fill") {
        kicker.textContent = "✴︎ ZONA DE BAJAS EMISIONES · LA CALZADA";
        html = `
          <div class="drawer-tags"><span class="status-pill status-pill--red">${esc(p.status || "Sin activar")}</span></div>
          <h3 class="drawer-title">${esc(p.name || "ZBE La Calzada")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Superficie OSM</span><span class="drawer-meta-cell__v mono">${p.area_ha ? `${String(p.area_ha).replace(".", ",")} ha` : "109,8 ha"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Perímetro</span><span class="drawer-meta-cell__v mono">${p.perimeter_km ? `${String(p.perimeter_km).replace(".", ",")} km` : "4,38 km"}</span></div>
          </div>
          ${p.notes ? `<p class="card__note" style="margin:0">${esc(p.notes)}</p>` : ""}
        `;
      }

      if (lngLat) {
        html += `<p class="mono" style="font-size:0.68rem;color:#52525B;margin:4px 0 0">Coord: ${lngLat.lat.toFixed(5)}, ${lngLat.lng.toFixed(5)}</p>`;
      }

      body.innerHTML = html;
      drawer.hidden = false;
      if (window.innerWidth <= 768) {
        this.setLegendCollapsed(true);
      }

      // Bind DGT camera refresh + fallback inside drawer
      const dgtImg = body.querySelector("#drawer-dgt-cam-img");
      const dgtErr = body.querySelector("#drawer-dgt-cam-err");
      const dgtRefresh = body.querySelector("#btn-refresh-dgt-cam");
      if (dgtImg && dgtErr) {
        dgtImg.addEventListener("error", () => {
          dgtImg.hidden = true;
          dgtErr.hidden = false;
        });
      }
      if (dgtRefresh && dgtImg) {
        dgtRefresh.addEventListener("click", () => {
          const base = dgtRefresh.dataset.camBase;
          if (!base) return;
          if (dgtErr) dgtErr.hidden = true;
          dgtImg.hidden = false;
          dgtImg.src = `${base}?t=${Date.now()}`;
        });
      }

      // Bind barrio jump buttons inside drawer
      body.querySelectorAll("[data-open-barrio]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const bid = btn.dataset.openBarrio;
          if (window.OXM.navigateTo) {
            window.OXM.navigateTo("barrios", bid);
          }
        });
      });
    },

    closeDrawer() {
      const drawer = document.getElementById("map-drawer");
      if (drawer) drawer.hidden = true;
    },

    focusBarrio(barrioId) {
      if (!this.datasets) return;
      const b = (this.datasets.barrios.barrios || []).find(
        (x) => x.id === barrioId
      );
      if (!b) return;

      if (!this.mainReady || !this.mainMap) {
        this.pendingFocusBarrio = barrioId;
        this.pendingPreset = "atlas15";
        this.ensureMainMap();
        return;
      }

      this.setPreset("atlas15");
      this.mainMap.resize();
      if (this.mainMap.getLayer("barrios-outline")) {
        this.mainMap.setPaintProperty("barrios-outline", "line-width", [
          "case",
          ["==", ["get", "barrio_id"], barrioId],
          3.2,
          1.1
        ]);
        this.mainMap.setPaintProperty("barrios-outline", "line-color", [
          "case",
          ["==", ["get", "barrio_id"], barrioId],
          "#000000",
          "#52525B"
        ]);
      }

      const isUrban = (b.zone_type || "urbano") === "urbano";
      const zoneFeat = filterOsmByLayer(
        this.datasets.osm,
        "barrio_zone",
        (pp) => pp.barrio_id === barrioId
      ).features[0];
      let zb = zoneFeat ? geometryBounds(zoneFeat.geometry) : null;
      if (zb && barrioId === "vega-la-camocha") {
        // Frame Vega + the La Camocha núcleo together
        const pm = filterOsmByLayer(this.datasets.osm, "place_marker").features[0];
        if (pm && pm.geometry && Array.isArray(pm.geometry.coordinates)) {
          extendBounds(zb, pm.geometry.coordinates);
        }
      }

      if (!isUrban && zb) {
        // Large rural / periurban zones: fit polygon (zoom capped 13.0)
        this.mainMap.fitBounds(
          [
            [zb[0], zb[1]],
            [zb[2], zb[3]]
          ],
          { padding: 48, maxZoom: 13, duration: 800 }
        );
      } else if (typeof b.lng === "number" && typeof b.lat === "number") {
        this.mainMap.flyTo({
          center: [b.lng, b.lat],
          zoom: isUrban ? 14.3 : 12.8,
          duration: 800
        });
      }

      if (typeof b.lng === "number" && typeof b.lat === "number") {
        this.openDrawer(
          "barrios-fill",
          {
            barrio_id: b.id,
            barrio_name: b.name,
            atlas_score: b.atlas_score,
            zone_type: b.zone_type,
            population: b.population,
            bus_stops_count: b.bus_stops_count,
            in_ora: b.in_ora,
            crashes_count: b.crashes_total,
            abandoned_count: b.abandoned_total
          },
          { lng: b.lng, lat: b.lat }
        );
      }
    },

    fitConcejo() {
      if (!this.mainMap) return;
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      filterOsmByLayer(this.datasets.osm, "barrio_zone").features.forEach((f) => {
        extendBounds(b, f.geometry && f.geometry.coordinates);
      });
      const bounds = Number.isFinite(b[0])
        ? [
            [b[0], b[1]],
            [b[2], b[3]]
          ]
        : CONCEJO_FALLBACK_BOUNDS;
      this.mainMap.resize();
      this.mainMap.fitBounds(bounds, { padding: 32, duration: 800 });
    },

    /* La Camocha: discreet HTML label tied to the place-marker layer (z >= 11.5) */
    initPlaceLabel(map) {
      if (this.placeLabel || !map) return;
      const pm = filterOsmByLayer(this.datasets.osm, "place_marker").features[0];
      if (!pm || !pm.geometry || !Array.isArray(pm.geometry.coordinates)) return;
      const el = document.createElement("div");
      el.className = "map-place-label";
      el.textContent = (pm.properties && pm.properties.name) || "La Camocha";
      el.style.display = "none";
      this.placeLabel = new maplibregl.Marker({ element: el, anchor: "left", offset: [9, 0] })
        .setLngLat(pm.geometry.coordinates)
        .addTo(map);
      this.placeLabelEl = el;
      map.on("zoom", () => this.syncPlaceLabel());
      this.syncPlaceLabel();
    },

    syncPlaceLabel() {
      if (!this.placeLabelEl || !this.mainMap || !this.mainMap.getLayer("place-marker-circle")) return;
      const visible =
        this.mainMap.getLayoutProperty("place-marker-circle", "visibility") !== "none" &&
        this.mainMap.getZoom() >= 11.5;
      this.placeLabelEl.style.display = visible ? "block" : "none";
    },

    focusGijonBici(stationId) {
      if (!this.datasets || !stationId) return;
      const stations = filterOsmByLayer(this.datasets.osm, "gijonbici").features;
      const feat = stations.find(
        (f) =>
          f.properties &&
          String(f.properties.station_id || f.properties.id) === String(stationId)
      );
      if (!feat) return;

      if (!this.mainReady || !this.mainMap) {
        this.pendingFocusGijonBici = stationId;
        this.pendingPreset = "bici";
        this.ensureMainMap();
        return;
      }

      this.setPreset("bici");
      const p = Object.assign({}, feat.properties || {});
      const coords =
        feat.geometry && Array.isArray(feat.geometry.coordinates)
          ? feat.geometry.coordinates
          : [Number(p.lon), Number(p.lat)];
      const lng = Number(coords[0]);
      const lat = Number(coords[1]);

      const live = this.gbfsLiveMap ? this.gbfsLiveMap[String(stationId)] : null;
      if (live) {
        p.bikes_available = live.bikes;
        p.docks_available = live.docks;
        p.live_available = true;
        p.live_updated_at = this.gbfsUpdatedAt || "";
      }

      if (Number.isFinite(lng) && Number.isFinite(lat)) {
        this.mainMap.flyTo({ center: [lng, lat], zoom: 15.4, duration: 800 });
        this.openDrawer("gijonbici-circle", p, { lng, lat });
      }
    },

    resize() {
      if (this.mainMap) this.mainMap.resize();
      if (this.previewMap) this.previewMap.resize();
    }
  };

  window.OXM.MapController = MapController;
})();
