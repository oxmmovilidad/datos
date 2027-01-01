/* ============================================================================
   OXM — MapLibre GL JS Controller (Full Interactive Map + Homepage Preview)
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const GIJON_CENTER = [-5.6615, 43.5357];
  const GIJON_ZOOM = 12.6;

  const PRESET_CONFIG = {
    seguridad: {
      title: "SEGURIDAD Y VELOCIDAD",
      caption: "Siniestros OXM (2023–2026) + 12 puntos radar Bushnell",
      layers: {
        "barrios-fill": false,
        "barrios-outline": true,
        "cycleways-line": true,
        "bike-gaps-line": false,
        "gijonbici-circle": false,
        "crashes-circle": true,
        "speed-circle": true,
        "abandoned-circle": false,
        "zbe-fill": false,
        "zbe-outline": false,
        "noise-corridor-line": false,
        "air-circle": false,
        "metrotren-circle": false
      },
      barrioMode: "neutral",
      legend: [
        { type: "dot", color: "#000000", stroke: "#DC2626", label: "Siniestro mortal" },
        { type: "dot", color: "#DC2626", label: "Siniestro grave / atropello VRU" },
        { type: "dot", color: "#D97706", label: "Siniestro leve" },
        { type: "dot", color: "#52525B", label: "Daños materiales / sin gravedad" },
        { type: "dot", color: "#9DFF20", stroke: "#000000", label: "Punto radar Bushnell (12 mediciones)" }
      ]
    },
    atlas15: {
      title: "CIUDAD 15 MINUTOS (ATLAS OXM)",
      caption: "Coropleta de los 24 barrios urbanos por puntuación 0–15",
      layers: {
        "barrios-fill": true,
        "barrios-outline": true,
        "cycleways-line": false,
        "bike-gaps-line": false,
        "gijonbici-circle": false,
        "crashes-circle": false,
        "speed-circle": false,
        "abandoned-circle": false,
        "zbe-fill": false,
        "zbe-outline": false,
        "noise-corridor-line": false,
        "air-circle": false,
        "metrotren-circle": false
      },
      barrioMode: "atlas",
      legend: [
        { type: "poly", color: "#345C00", label: "Alta proximidad (12–15 / 15)" },
        { type: "poly", color: "#84CC16", label: "Media-alta (9–11 / 15)" },
        { type: "poly", color: "#FDE047", label: "Media-baja (6–8 / 15)" },
        { type: "poly", color: "#FCA5A5", label: "Déficit severo (0–5 / 15)" }
      ]
    },
    bici: {
      title: "BICI Y GIJÓNBICI",
      caption: "Carriles bici reales OSM + conexiones reclamadas + estaciones GijónBici",
      layers: {
        "barrios-fill": false,
        "barrios-outline": true,
        "cycleways-line": true,
        "bike-gaps-line": true,
        "gijonbici-circle": true,
        "crashes-circle": false,
        "speed-circle": false,
        "abandoned-circle": false,
        "zbe-fill": false,
        "zbe-outline": false,
        "noise-corridor-line": false,
        "air-circle": false,
        "metrotren-circle": false
      },
      barrioMode: "neutral",
      legend: [
        { type: "line", color: "#0F766E", label: "Carril bici segregado / vía ciclista (OSM)" },
        { type: "line", color: "#EA580C", label: "Conexión ciclista reclamada por OXM" },
        { type: "dot", color: "#BEFF5E", stroke: "#000000", label: "Estación GijónBici" }
      ]
    },
    abandonados: {
      title: "ABANDONADOS Y ESPACIO PÚBLICO",
      caption: "Vehículos abandonados anonimizados (RGPD) y efecto frontera ORA",
      layers: {
        "barrios-fill": true,
        "barrios-outline": true,
        "cycleways-line": false,
        "bike-gaps-line": false,
        "gijonbici-circle": false,
        "crashes-circle": false,
        "speed-circle": false,
        "abandoned-circle": true,
        "zbe-fill": false,
        "zbe-outline": false,
        "noise-corridor-line": false,
        "air-circle": false,
        "metrotren-circle": false
      },
      barrioMode: "ora",
      legend: [
        { type: "dot", color: "#D97706", stroke: "#000000", label: "Vehículo abandonado fuera de ORA" },
        { type: "dot", color: "#52525B", stroke: "#FFFFFF", label: "Vehículo abandonado en zona ORA" },
        { type: "poly", color: "#F4F4F5", label: "Barrio con regulación ORA" },
        { type: "poly", color: "#FEF3C7", label: "Barrio sin regulación ORA (efecto frontera)" }
      ]
    },
    zbe: {
      title: "ZBE, AIRE Y RUIDO",
      caption: "Perímetro ZBE La Calzada + 9 ejes críticos de ruido + 6 est. aire + 7 nodos Metrotrén",
      layers: {
        "barrios-fill": false,
        "barrios-outline": true,
        "cycleways-line": false,
        "bike-gaps-line": false,
        "gijonbici-circle": false,
        "crashes-circle": false,
        "speed-circle": false,
        "abandoned-circle": false,
        "zbe-fill": true,
        "zbe-outline": true,
        "noise-corridor-line": true,
        "air-circle": true,
        "metrotren-circle": true
      },
      barrioMode: "neutral",
      legend: [
        { type: "line", color: "#BE123C", label: "Eje crítico de ruido viario (Mapa Ruido 2022)" },
        { type: "poly", color: "#BEFF5E", label: "Perímetro ZBE La Calzada" },
        { type: "dot", color: "#1D4ED8", stroke: "#FFFFFF", label: "Estación fija de calidad del aire (6)" },
        { type: "dot", color: "#000000", stroke: "#BEFF5E", label: "Nodo previsto Metrotrén (7)" }
      ]
    }
  };

  const LAYER_LABELS = [
    { id: "crashes-circle", label: "Siniestros viales (OXM)" },
    { id: "speed-circle", label: "Radar Bushnell (12 pts)" },
    { id: "barrios-fill", label: "Relleno de barrios (24)" },
    { id: "barrios-outline", label: "Contorno de barrios" },
    { id: "cycleways-line", label: "Carriles bici (OSM)" },
    { id: "bike-gaps-line", label: "Conexiones bici reclamadas" },
    { id: "gijonbici-circle", label: "Estaciones GijónBici" },
    { id: "abandoned-circle", label: "Vehículos abandonados" },
    { id: "noise-corridor-line", label: "Ejes críticos de ruido (9)" },
    { id: "zbe-fill", label: "ZBE La Calzada" },
    { id: "air-circle", label: "Calidad del aire (6)" },
    { id: "metrotren-circle", label: "Nodos Metrotrén (7)" }
  ];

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

  function buildBaseStyle() {
    return {
      version: 8,
      sources: {
        "osm-light": {
          type: "raster",
          tiles: [
            "https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          ],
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

  function filterOsmByLayer(osmGeoJson, layerName) {
    const features = (osmGeoJson && Array.isArray(osmGeoJson.features))
      ? osmGeoJson.features.filter((f) => f && f.properties && f.properties.layer === layerName)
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
          if (p.in_ora === undefined) p.in_ora = !!match.in_ora;
          if (p.crashes_count === undefined) p.crashes_count = match.crashes_total || 0;
          if (p.abandoned_count === undefined) p.abandoned_count = match.abandoned_total || 0;
          p.district = match.district || p.district || "";
        }
        return {
          type: "Feature",
          geometry: f.geometry,
          properties: p
        };
      })
    };
  }

  function addAllSourcesAndLayers(map, datasets, isPreview) {
    const barriosFc = enrichBarriosGeoJson(
      filterOsmByLayer(datasets.osm, "barrio_zone"),
      datasets.barrios.barrios
    );
    const cyclewaysFc = filterOsmByLayer(datasets.osm, "cycleway");
    const bikeGapsFc = filterOsmByLayer(datasets.osm, "bike_gap");
    const gijonbiciFc = filterOsmByLayer(datasets.osm, "gijonbici");
    const zbeFc = filterOsmByLayer(datasets.osm, "zbe");
    const noiseCorridorsFc = filterOsmByLayer(datasets.osm, "noise_corridor");
    const airFc = filterOsmByLayer(datasets.osm, "air_station");
    const metrotrenFc = filterOsmByLayer(datasets.osm, "metrotren");

    map.addSource("barrios-src", { type: "geojson", data: barriosFc });
    map.addSource("cycleways-src", { type: "geojson", data: cyclewaysFc });
    map.addSource("bike-gaps-src", { type: "geojson", data: bikeGapsFc });
    map.addSource("gijonbici-src", { type: "geojson", data: gijonbiciFc });
    map.addSource("zbe-src", { type: "geojson", data: zbeFc });
    map.addSource("noise-corridors-src", { type: "geojson", data: noiseCorridorsFc });
    map.addSource("air-src", { type: "geojson", data: airFc });
    map.addSource("metrotren-src", { type: "geojson", data: metrotrenFc });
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

    // ZBE Polygon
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
          "segregado", "#0F766E",
          "#345C00"
        ],
        "line-width": [
          "interpolate", ["linear"], ["zoom"],
          11, 1.8,
          14, 3.6
        ],
        "line-opacity": 0.88
      }
    });

    // Bike Gaps (OXM demanded connections)
    map.addLayer({
      id: "bike-gaps-line",
      type: "line",
      source: "bike-gaps-src",
      layout: {
        visibility: "none",
        "line-cap": "round"
      },
      paint: {
        "line-color": "#EA580C",
        "line-width": 3.8,
        "line-dasharray": [2.2, 1.8]
      }
    });

    // Noise Corridors (Mapa del Ruido 2022)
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
        "line-color": "#BE123C",
        "line-width": 4,
        "line-opacity": 0.92
      }
    });

    // Abandoned vehicles
    map.addLayer({
      id: "abandoned-circle",
      type: "circle",
      source: "abandoned-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview ? 4 : ["interpolate", ["linear"], ["zoom"], 11, 4, 15, 7],
        "circle-color": [
          "case",
          ["==", ["get", "in_ora"], true], "#52525B",
          "#D97706"
        ],
        "circle-stroke-width": 1.2,
        "circle-stroke-color": [
          "case",
          ["==", ["get", "in_ora"], true], "#FFFFFF",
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
              ["==", ["get", "fatal"], true], 8,
              ["==", ["get", "has_vru"], true], 6,
              4.8
            ],
        "circle-color": [
          "case",
          ["==", ["get", "fatal"], true], "#000000",
          ["==", ["get", "severity"], "severe"], "#DC2626",
          ["==", ["get", "has_vru"], true], "#DC2626",
          ["==", ["get", "severity"], "minor"], "#D97706",
          "#52525B"
        ],
        "circle-stroke-width": [
          "case",
          ["==", ["get", "fatal"], true], 2.5,
          1.2
        ],
        "circle-stroke-color": [
          "case",
          ["==", ["get", "fatal"], true], "#DC2626",
          "#FFFFFF"
        ],
        "circle-opacity": 0.88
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

    // GijónBici Stations
    map.addLayer({
      id: "gijonbici-circle",
      type: "circle",
      source: "gijonbici-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": isPreview ? 5 : 6.5,
        "circle-color": "#BEFF5E",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#000000"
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

    // Metrotrén nodes
    map.addLayer({
      id: "metrotren-circle",
      type: "circle",
      source: "metrotren-src",
      layout: { visibility: "none" },
      paint: {
        "circle-radius": 8.5,
        "circle-color": "#000000",
        "circle-stroke-width": 2.6,
        "circle-stroke-color": "#BEFF5E"
      }
    });
  }

  function applyBarrioPaint(map, mode) {
    if (!map || !map.getLayer("barrios-fill")) return;
    if (mode === "atlas") {
      map.setPaintProperty("barrios-fill", "fill-color", [
        "step",
        ["coalesce", ["get", "atlas_score"], 0],
        "#FCA5A5",
        6, "#FDE047",
        9, "#84CC16",
        12, "#345C00"
      ]);
      map.setPaintProperty("barrios-fill", "fill-opacity", 0.56);
    } else if (mode === "ora") {
      map.setPaintProperty("barrios-fill", "fill-color", [
        "case",
        ["==", ["get", "in_ora"], true], "#E4E4E7",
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
        canvas.getContext("experimental-webgl", { failIfMajorPerformanceCaveat: false });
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
          Tu navegador bloquea WebGL (aceleración gráfica). El resto del observatorio —Visión Cero, gráficas, barrios y políticas— funciona con normalidad.
        </p>
        ${
          isPreview
            ? ""
            : `<div class="map-fallback__actions">
                 <button type="button" class="btn btn--black btn--sm" data-goto-tab="vision-cero">Visión Cero →</button>
                 <button type="button" class="btn btn--outline-black btn--sm" data-goto-tab="barrios">Explorar 24 barrios</button>
                 <button type="button" class="btn btn--outline-black btn--sm" data-goto-tab="analisis">Ver gráficas</button>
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
    pendingPreset: null,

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
          attributionControl: false,
          failIfMajorPerformanceCaveat: false
        });

        map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

        map.on("error", () => {
          // Silent fallback to #F6F6F6 + GeoJSON layers offline
        });

        const onReady = () => {
          if (this.previewReady) return;
          addAllSourcesAndLayers(map, this.datasets, true);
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
        const cfg = PRESET_CONFIG[this.pendingPreset || this.currentPreset] || PRESET_CONFIG.seguridad;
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
        map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-right");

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
          addAllSourcesAndLayers(map, this.datasets, false);
          this.mainReady = true;
          this.renderLayerToggles();
          this.bindMapInteractions(map);
          this.setPreset(this.pendingPreset || this.currentPreset);
          this.pendingPreset = null;
          if (this.pendingFocusBarrio) {
            const bid = this.pendingFocusBarrio;
            this.pendingFocusBarrio = null;
            this.focusBarrio(bid);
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
        const cfg = PRESET_CONFIG[this.pendingPreset || this.currentPreset] || PRESET_CONFIG.seguridad;
        this.renderLegend(cfg);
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
          previewGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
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

      // Reset map view
      const btnReset = document.getElementById("btn-reset-map");
      if (btnReset) {
        btnReset.addEventListener("click", () => {
          if (this.mainMap) {
            this.mainMap.flyTo({ center: GIJON_CENTER, zoom: GIJON_ZOOM, duration: 650 });
          }
        });
      }

      // Close drawer
      const btnCloseDrawer = document.getElementById("btn-close-drawer");
      if (btnCloseDrawer) {
        btnCloseDrawer.addEventListener("click", () => this.closeDrawer());
      }
    },

    setPreviewPreset(presetKey) {
      const cfg = PRESET_CONFIG[presetKey] || PRESET_CONFIG.seguridad;
      this.currentPreviewPreset = presetKey;
      const cap = document.getElementById("preview-map-caption");
      if (cap) cap.textContent = cfg.caption;

      if (!this.previewReady || !this.previewMap) return;
      Object.entries(cfg.layers).forEach(([layerId, visible]) => {
        if (this.previewMap.getLayer(layerId)) {
          this.previewMap.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
        }
      });
      applyBarrioPaint(this.previewMap, cfg.barrioMode);
    },

    setPreset(presetKey) {
      const cfg = PRESET_CONFIG[presetKey] || PRESET_CONFIG.seguridad;
      this.currentPreset = presetKey;

      // Update active pill UI
      document.querySelectorAll("#map-presets [data-preset]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.preset === presetKey);
      });

      // Show/hide crash filters only when relevant
      const crashFilterEl = document.getElementById("map-crash-filters");
      if (crashFilterEl) {
        crashFilterEl.style.opacity = presetKey === "seguridad" ? "1" : "0.55";
      }

      if (!this.mainReady || !this.mainMap) {
        this.pendingPreset = presetKey;
        return;
      }

      Object.entries(cfg.layers).forEach(([layerId, visible]) => {
        if (this.mainMap.getLayer(layerId)) {
          this.mainMap.setLayoutProperty(layerId, "visibility", visible ? "visible" : "none");
        }
      });
      applyBarrioPaint(this.mainMap, cfg.barrioMode);
      this.syncLayerToggleCheckboxes();
      this.renderLegend(cfg);
      this.applyCrashFilters();
    },

    applyCrashFilters() {
      if (!this.mainReady || !this.mainMap || !this.datasets) return;
      const raw = (this.datasets.crashes && this.datasets.crashes.features) || [];
      const filtered = raw.filter((f) => {
        const p = f.properties || {};
        if (this.yearFilter !== "all" && String(p.year) !== String(this.yearFilter)) return false;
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
        const sp = (this.datasets.speed.features || []).length;
        countEl.textContent = `${crashesCount} siniestros · ${sp} radares`;
      } else if (p === "atlas15") {
        countEl.textContent = `${(this.datasets.barrios.barrios || []).length} barrios urbanos`;
      } else if (p === "bici") {
        const gb = filterOsmByLayer(this.datasets.osm, "gijonbici").features.length;
        const cw = filterOsmByLayer(this.datasets.osm, "cycleway").features.length;
        countEl.textContent = `${cw} tramos bici · ${gb} est. GijónBici`;
      } else if (p === "abandonados") {
        const ab = (this.datasets.abandoned.features || []).length;
        countEl.textContent = `${ab} vehículos (RGPD)`;
      } else if (p === "zbe") {
        const nc = filterOsmByLayer(this.datasets.osm, "noise_corridor").features.length;
        const air = filterOsmByLayer(this.datasets.osm, "air_station").features.length;
        const mt = filterOsmByLayer(this.datasets.osm, "metrotren").features.length;
        countEl.textContent = `1 ZBE · ${nc} ruido · ${air} aire · ${mt} Metrotrén`;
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
        if (layerId === "zbe-fill" && this.mainMap.getLayer("zbe-outline")) {
          this.mainMap.setLayoutProperty("zbe-outline", "visibility", vis);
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
        "crashes-circle",
        "abandoned-circle",
        "gijonbici-circle",
        "air-circle",
        "metrotren-circle",
        "noise-corridor-line",
        "bike-gaps-line",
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
          (lid) => map.getLayer(lid) && map.getLayoutProperty(lid, "visibility") !== "none"
        );
        const features = map.queryRenderedFeatures(e.point, { layers: visibleClickable });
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
        } else if (lid === "abandoned-circle") {
          tip = `<strong>${esc(p.barrio_name || "Vehículo")}</strong> · ${esc((p.title || "").slice(0, 56))}`;
        } else if (lid === "barrios-fill") {
          tip = `<strong>${esc(p.barrio_name || "")}</strong> · Atlas ${esc(p.atlas_score ?? "—")}/15`;
        } else if (lid === "gijonbici-circle") {
          tip = `<strong>GijónBici:</strong> ${esc(p.name || "Estación")}`;
        } else if (lid === "bike-gaps-line") {
          tip = `<strong>Conexión reclamada:</strong> ${esc(p.name || "")}`;
        } else if (lid === "noise-corridor-line") {
          const isVc = p.overlap_vision_cero === true || p.overlap_vision_cero === "true";
          tip = `<strong>Eje crítico de ruido (2022):</strong> ${esc(p.name || "")}${isVc ? " · ▲ Visión Cero" : ""}`;
        } else if (lid === "air-circle") {
          tip = `<strong>Calidad del aire:</strong> ${esc(p.name || "")}`;
        } else if (lid === "metrotren-circle") {
          tip = `<strong>Metrotrén:</strong> ${esc(p.name || "")}`;
        } else if (lid === "zbe-fill") {
          tip = `<strong>${esc(p.name || "ZBE La Calzada")}</strong>`;
        }
        if (tip) {
          hoverPopup
            .setLngLat(e.lngLat)
            .setHTML(`<div style="font-family:'DM Sans',sans-serif;font-size:12px;line-height:1.3;max-width:240px">${tip}</div>`)
            .addTo(map);
        }
      });

      map.on("mouseleave", () => hoverPopup.remove());

      map.on("click", (e) => {
        const visibleClickable = clickableLayers.filter(
          (lid) => map.getLayer(lid) && map.getLayoutProperty(lid, "visibility") !== "none"
        );
        const features = map.queryRenderedFeatures(e.point, { layers: visibleClickable });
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
          actors = typeof p.actors === "string" ? JSON.parse(p.actors) : (Array.isArray(p.actors) ? p.actors : []);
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
      } else if (layerId === "abandoned-circle") {
        kicker.textContent = "✴︎ VEHÍCULO ABANDONADO · MAPA OUM";
        let photos = [];
        try {
          photos = typeof p.photos === "string" ? JSON.parse(p.photos) : (Array.isArray(p.photos) ? p.photos : []);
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
          ${validPhotos.length ? `
            <div>
              <span class="drawer-meta-cell__k" style="margin-bottom:6px;display:block">Evidencia fotográfica (HTTPS)</span>
              <div class="drawer-photos">
                ${validPhotos.map((u, i) => `<a class="drawer-photo-link" href="${esc(u)}" target="_blank" rel="noopener noreferrer"><img src="${esc(u)}" alt="Foto ${i + 1} vehículo abandonado" loading="lazy" onerror="this.parentElement.style.display='none'" /></a>`).join("")}
              </div>
            </div>` : ""}
          <div class="drawer-actions">
            ${p.barrio_id ? `<button class="btn btn--black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Abrir ficha de ${esc(p.barrio_name || "barrio")} →</button>` : ""}
          </div>
        `;
      } else if (layerId === "barrios-fill") {
        kicker.textContent = "✴︎ BARRIO URBANO · ATLAS 15 MINUTOS";
        html = `
          <h3 class="drawer-title">${esc(p.barrio_name || "Barrio")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Atlas 15 min</span><span class="drawer-meta-cell__v mono">${esc(p.atlas_score ?? "—")} / 15</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Regulación ORA</span><span class="drawer-meta-cell__v">${p.in_ora ? "Sí (zona ORA)" : "No (sin ORA)"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Siniestros OXM</span><span class="drawer-meta-cell__v mono">${esc(p.crashes_count ?? "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Abandonados</span><span class="drawer-meta-cell__v mono">${esc(p.abandoned_count ?? "—")}</span></div>
          </div>
          <div class="drawer-actions">
            <button class="btn btn--black btn--sm" data-open-barrio="${esc(p.barrio_id)}">Abrir Ficha completa del barrio →</button>
          </div>
        `;
      } else if (layerId === "gijonbici-circle") {
        kicker.textContent = "✴︎ ESTACIÓN GIJÓNBICI · OSM";
        html = `
          <h3 class="drawer-title">${esc(p.name || "Estación GijónBici")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Anclajes / Capacidad</span><span class="drawer-meta-cell__v mono">${esc(p.capacity || "—")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Fuente</span><span class="drawer-meta-cell__v">OpenStreetMap</span></div>
          </div>
        `;
      } else if (layerId === "bike-gaps-line") {
        kicker.textContent = "✴︎ CONEXIÓN CICLISTA RECLAMADA · OXM";
        html = `
          <div class="drawer-tags"><span class="status-pill status-pill--amber">${esc(p.status || "Pendiente")}</span></div>
          <h3 class="drawer-title">${esc(p.name || "Conexión ciclista reclamada")}</h3>
          ${p.firmas ? `<p class="mono" style="margin:0;font-weight:700">Respaldo ciudadano: ${esc(p.firmas)}</p>` : ""}
        `;
      } else if (layerId === "noise-corridor-line") {
        kicker.textContent = "✴︎ EJE CRÍTICO DE RUIDO VIARIO · MAPA RUIDO 2022";
        const isVc = p.overlap_vision_cero === true || p.overlap_vision_cero === "true";
        html = `
          <div class="drawer-tags">
            <span class="status-pill status-pill--magenta">▲ Ruido viario crítico</span>
            ${
              isVc
                ? '<span class="status-pill status-pill--red">▲ Coincide con corredor crítico Visión Cero</span>'
                : '<span class="status-pill status-pill--amber">◆ Alta exposición acústica</span>'
            }
          </div>
          <h3 class="drawer-title">${esc(p.name || "Eje viario ruidoso")}</h3>
          <div class="drawer-meta-grid">
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Barrios</span><span class="drawer-meta-cell__v">${esc(p.barrios || "Gijón urbano")}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Cruce Visión Cero</span><span class="drawer-meta-cell__v">${isVc ? "Sí · Punto negro siniestralidad" : "No en Top 10 siniestralidad"}</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Umbral OMS</span><span class="drawer-meta-cell__v mono">53 dB día / 45 dB noche</span></div>
            <div class="drawer-meta-cell"><span class="drawer-meta-cell__k">Límite legal</span><span class="drawer-meta-cell__v mono">65 dB día / 55 dB noche</span></div>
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
          <div class="drawer-tags"><span class="status-pill status-pill--amber">${esc(p.status || "Previsto / En ejecución")}</span></div>
          <h3 class="drawer-title">${esc(p.name || "Estación Metrotrén")}</h3>
        `;
      } else if (layerId === "zbe-fill") {
        kicker.textContent = "✴︎ ZONA DE BAJAS EMISIONES";
        html = `
          <div class="drawer-tags"><span class="status-pill status-pill--amber">${esc(p.status || "En implantación")}</span></div>
          <h3 class="drawer-title">${esc(p.name || "ZBE La Calzada")}</h3>
          ${p.notes ? `<p class="card__note" style="margin:0">${esc(p.notes)}</p>` : ""}
        `;
      }

      if (lngLat) {
        html += `<p class="mono" style="font-size:0.68rem;color:#52525B;margin:4px 0 0">Coord: ${lngLat.lat.toFixed(5)}, ${lngLat.lng.toFixed(5)}</p>`;
      }

      body.innerHTML = html;
      drawer.hidden = false;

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
      const b = (this.datasets.barrios.barrios || []).find((x) => x.id === barrioId);
      if (!b) return;

      if (!this.mainReady || !this.mainMap) {
        this.pendingFocusBarrio = barrioId;
        this.pendingPreset = "atlas15";
        this.ensureMainMap();
        return;
      }

      this.setPreset("atlas15");
      if (this.mainMap.getLayer("barrios-outline")) {
        this.mainMap.setPaintProperty("barrios-outline", "line-width", [
          "case",
          ["==", ["get", "barrio_id"], barrioId], 3.2,
          1.1
        ]);
        this.mainMap.setPaintProperty("barrios-outline", "line-color", [
          "case",
          ["==", ["get", "barrio_id"], barrioId], "#000000",
          "#52525B"
        ]);
      }

      if (typeof b.lng === "number" && typeof b.lat === "number") {
        this.mainMap.flyTo({ center: [b.lng, b.lat], zoom: 14.3, duration: 800 });
        this.openDrawer("barrios-fill", {
          barrio_id: b.id,
          barrio_name: b.name,
          atlas_score: b.atlas_score,
          in_ora: b.in_ora,
          crashes_count: b.crashes_total,
          abandoned_count: b.abandoned_total
        }, { lng: b.lng, lat: b.lat });
      }
    },

    resize() {
      if (this.mainMap) this.mainMap.resize();
      if (this.previewMap) this.previewMap.resize();
    }
  };

  window.OXM.MapController = MapController;
})();
