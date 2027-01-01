/* ============================================================================
   OXM — Transporte Público y Bici Controller
   Bloques: Tiempo real (GBFS 3.0 + EMTUSA/Avisos), EMTUSA 2018-2025,
            GijónBici 2025 + Aparcabicis, Ferrocarril + Metrotrén
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const FONT_SANS = '"DM Sans", sans-serif';
  const FONT_MONO = '"IBM Plex Mono", monospace';

  const COLORS = {
    lime: "#BEFF5E",
    olive: "#243D08",
    forest: "#345C00",
    track: "#EDF2E4",
    teal: "#0F766E",
    blue: "#1D4ED8",
    amber: "#D97706",
    red: "#DC2626",
    ink: "#000000",
    ink2: "#27272A",
    muted: "#52525B",
    axis: "rgba(0, 0, 0, 0.14)",
    grid: "rgba(0, 0, 0, 0.06)"
  };

  const TOOLTIP_STYLE = {
    backgroundColor: "#FFFFFF",
    borderColor: "rgba(0, 0, 0, 0.08)",
    borderWidth: 1,
    textStyle: {
      color: "#000000",
      fontFamily: FONT_SANS,
      fontSize: 12
    },
    extraCssText: "box-shadow:0 8px 24px rgba(0,0,0,0.08);border-radius:0;"
  };

  const DEFAULT_GBFS_STATUS_URL =
    "https://gbfs.omega.fifteen.eu/gbfs/3.0/gijon/en/station_status.json";
  const DEFAULT_AVISOS_URL =
    "https://opendata.gijon.es/descargar.php?id=733&tipo=JSON";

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
    return /^https?:\/\//i.test(url.trim()) ? url.trim() : "";
  }

  function fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    return Math.round(num)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function fmtDec(n, decimals) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    const d = decimals === undefined ? 1 : decimals;
    const fixed = num.toFixed(d);
    const [intPart, decPart] = fixed.split(".");
    const intFmt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return decPart !== undefined ? `${intFmt},${decPart}` : intFmt;
  }

  function normalizeText(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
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

  function extractAvisosList(json) {
    if (!json) return [];
    if (Array.isArray(json)) return json;
    if (json.avisos) {
      if (Array.isArray(json.avisos)) return json.avisos;
      if (Array.isArray(json.avisos.aviso)) return json.avisos.aviso;
      if (json.avisos.aviso && typeof json.avisos.aviso === "object") {
        return [json.avisos.aviso];
      }
    }
    if (json.incidencias) {
      if (Array.isArray(json.incidencias)) return json.incidencias;
      if (Array.isArray(json.incidencias.incidencia)) {
        return json.incidencias.incidencia;
      }
    }
    if (Array.isArray(json.resultados)) return json.resultados;
    if (Array.isArray(json.items)) return json.items;
    if (Array.isArray(json.data)) return json.data;
    // Fallback: inspect first array of objects up to depth 2
    const keys = Object.keys(json);
    for (let i = 0; i < keys.length; i++) {
      const v = json[keys[i]];
      if (Array.isArray(v) && v.length && typeof v[0] === "object") return v;
      if (v && typeof v === "object") {
        const subKeys = Object.keys(v);
        for (let j = 0; j < subKeys.length; j++) {
          const sv = v[subKeys[j]];
          if (Array.isArray(sv) && sv.length && typeof sv[0] === "object") {
            return sv;
          }
        }
      }
    }
    return [];
  }

  function pickField(obj, keys) {
    if (!obj || typeof obj !== "object") return "";
    for (let i = 0; i < keys.length; i++) {
      const val = obj[keys[i]];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        if (typeof val === "object") {
          if (typeof val.content === "string" && val.content.trim()) {
            return val.content.trim();
          }
          continue;
        }
        return String(val).trim();
      }
    }
    return "";
  }

  function stripHtml(str) {
    return String(str || "")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  const TransporteController = {
    datasets: null,
    chartsInitialized: false,
    liveFetchedOnce: false,
    gbfsState: {
      mode: "loading", // loading | live | fallback
      updatedAt: null,
      statusById: {}
    },
    avisosState: {
      mode: "loading", // loading | live | offline
      items: [],
      updatedAt: null
    },
    gbfsQuery: "",
    stationsBase: [],

    init(datasets) {
      this.datasets = datasets;
      this.stationsBase = this.extractGijonBiciStations();
      this.renderEmtusaTransparency();
      this.renderEmtusaKpis();
      this.renderEmtusaBalanceAndTables();
      this.renderGijonBiciTopBases();
      this.renderAparcabicisCard();
      this.renderRailKpis();
      this.renderRailLinesTable();
      this.renderMetrotrenAndRt();
      this.renderSharedMobility();
      this.renderGbfsPanel();
      this.renderAvisosPanel();
      this.bindEvents();
    },

    getPtData() {
      return (
        (this.datasets &&
          this.datasets.metrics &&
          this.datasets.metrics.public_transport) ||
        {}
      );
    },

    getChartsCtrl() {
      return window.OXM.ChartsController || null;
    },

    extractGijonBiciStations() {
      const feats =
        (this.datasets &&
          this.datasets.osm &&
          Array.isArray(this.datasets.osm.features) &&
          this.datasets.osm.features.filter(
            (f) => f && f.properties && f.properties.layer === "gijonbici"
          )) ||
        [];
      return feats
        .map((f) => {
          const p = f.properties || {};
          return {
            station_id: String(p.station_id || p.id || ""),
            name: p.name || "Estación GijónBici",
            capacity: Number(p.capacity) || 0,
            is_charging: !!p.is_charging_station,
            barrio_id: p.barrio_id || "",
            barrio_name: p.barrio_name || "Gijón",
            lat: Number(p.lat),
            lon: Number(p.lon)
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "es"));
    },

    bindEvents() {
      const refreshBtn = document.getElementById("pt-gbfs-refresh");
      if (refreshBtn) {
        refreshBtn.addEventListener("click", () => {
          this.fetchLiveData(true);
        });
      }

      const searchInput = document.getElementById("pt-gbfs-search");
      if (searchInput) {
        searchInput.addEventListener("input", (e) => {
          this.gbfsQuery = e.target.value || "";
          this.renderGbfsTable();
        });
      }

      const tbody = document.getElementById("pt-gbfs-tbody");
      if (tbody) {
        tbody.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-focus-gijonbici]");
          if (!btn) return;
          const sid = btn.dataset.focusGijonbici;
          if (!sid) return;
          if (window.OXM.navigateTo) {
            window.OXM.navigateTo("mapa", `gijonbici:${sid}`);
          } else if (
            window.OXM.MapController &&
            typeof window.OXM.MapController.focusGijonBici === "function"
          ) {
            window.OXM.MapController.focusGijonBici(sid);
          }
        });
      }
    },

    ensureActivated() {
      this.ensureCharts();
      if (!this.liveFetchedOnce) {
        this.liveFetchedOnce = true;
        this.fetchLiveData(false);
      }
    },

    ensureCharts() {
      if (this.chartsInitialized) return;
      if (typeof echarts === "undefined" || !this.getChartsCtrl()) return;
      this.chartsInitialized = true;
      this.renderEmtusaSeriesChart();
      this.renderEmtusaLinesChart();
      this.renderConectaShiftChart();
      this.renderGijonBici2025Chart();
      this.renderRailStationsChart();
    },

    /* ----------------------------------------------------------------------
       BLOQUE A: Tiempo real (GBFS 3.0 + Avisos Movilidad + Transparencia EMTUSA)
       ---------------------------------------------------------------------- */
    async fetchLiveData(forceRefresh) {
      const pt = this.getPtData();
      const gbfsCfg = (pt.gijonbici_2025 && pt.gijonbici_2025.gbfs_live) || {};
      const gbfsUrl = gbfsCfg.station_status_url || DEFAULT_GBFS_STATUS_URL;

      const rtCfg = (pt.emtusa && pt.emtusa.realtime_transparency) || {};
      const openEps = Array.isArray(rtCfg.open_cors_endpoints)
        ? rtCfg.open_cors_endpoints
        : [];
      const avisosEp = openEps.find((e) => Number(e.id) === 733);
      const avisosUrl = (avisosEp && avisosEp.url) || DEFAULT_AVISOS_URL;

      if (forceRefresh || this.gbfsState.mode !== "live") {
        this.gbfsState.mode = "loading";
        this.renderGbfsPanel();
      }
      if (forceRefresh || this.avisosState.mode !== "live") {
        this.avisosState.mode = "loading";
        this.renderAvisosPanel();
      }

      const gbfsPromise = (
        typeof window.OXM.fetchGijonBiciLive === "function"
          ? window.OXM.fetchGijonBiciLive({
              forceRefresh: Boolean(forceRefresh),
              url: gbfsUrl
            })
          : fetchJsonWithTimeout(gbfsUrl, 5000).then((json) => {
              const stations =
                (json && json.data && Array.isArray(json.data.stations)
                  ? json.data.stations
                  : null) || [];
              if (!stations.length) throw new Error("Respuesta GBFS vacía");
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
                  is_installed: s.is_installed !== false && s.is_installed !== 0,
                  last_reported: s.last_reported || null
                };
              });
              return {
                statusById: map,
                updatedAt: new Date().toLocaleTimeString("es-ES", {
                  hour: "2-digit",
                  minute: "2-digit"
                })
              };
            })
      )
        .then((res) => {
          if (!res || !res.statusById) throw new Error("Respuesta GBFS vacía");
          this.gbfsState = {
            mode: "live",
            updatedAt: res.updatedAt || "",
            statusById: res.statusById
          };
          if (
            window.OXM.MapController &&
            typeof window.OXM.MapController.updateGijonBiciLive === "function"
          ) {
            window.OXM.MapController.updateGijonBiciLive(
              res.statusById,
              res.updatedAt || ""
            );
          }
        })
        .catch(() => {
          this.gbfsState = {
            mode: "fallback",
            updatedAt: null,
            statusById: {}
          };
        });

      const avisosPromise = fetchJsonWithTimeout(avisosUrl, 5000)
        .then((json) => {
          const list = extractAvisosList(json);
          const nowStr = new Date().toLocaleTimeString("es-ES", {
            hour: "2-digit",
            minute: "2-digit"
          });
          this.avisosState = {
            mode: "live",
            items: list,
            updatedAt: nowStr
          };
        })
        .catch(() => {
          this.avisosState = {
            mode: "offline",
            items: [],
            updatedAt: null
          };
        });

      await Promise.all([gbfsPromise, avisosPromise]);
      this.renderGbfsPanel();
      this.renderAvisosPanel();
    },

    renderGbfsPanel() {
      const pt = this.getPtData();
      const gbfsCfg = (pt.gijonbici_2025 && pt.gijonbici_2025.gbfs_live) || {};
      const snap = gbfsCfg.snapshot_totals || {
        stations_count: this.stationsBase.length || 47,
        total_capacity: 593,
        vehicles_available: 95,
        docks_available: 402,
        empty_stations_zero_bikes: 12,
        full_stations_zero_docks: 0
      };

      const pill = document.getElementById("pt-gbfs-status-pill");
      const kpisEl = document.getElementById("pt-gbfs-kpis");
      const footEl = document.getElementById("pt-gbfs-foot");

      const isLive = this.gbfsState.mode === "live";
      const isLoading = this.gbfsState.mode === "loading";

      let bikesNow = snap.vehicles_available;
      let docksNow = snap.docks_available;
      let operational = snap.stations_count;
      let emptyCount = snap.empty_stations_zero_bikes;

      if (isLive) {
        bikesNow = 0;
        docksNow = 0;
        operational = 0;
        emptyCount = 0;
        this.stationsBase.forEach((st) => {
          const live = this.gbfsState.statusById[st.station_id];
          if (!live) return;
          bikesNow += live.bikes;
          docksNow += live.docks;
          if (live.is_installed && live.is_renting) operational += 1;
          if (live.bikes === 0) emptyCount += 1;
        });
      }

      if (pill) {
        if (isLive) {
          pill.className = "status-pill status-pill--green";
          pill.textContent = `● GBFS en directo · ${this.gbfsState.updatedAt || ""}`;
        } else if (isLoading) {
          pill.className = "status-pill status-pill--gray";
          pill.textContent = "○ Consultando GBFS 3.0…";
        } else {
          pill.className = "status-pill status-pill--amber";
          pill.textContent = "◆ Modo snapshot (sin conexión GBFS)";
        }
      }

      if (kpisEl) {
        const modeTag = isLive ? "ahora" : "snapshot ref.";
        kpisEl.innerHTML = `
          <div class="pt-live-kpi">
            <span class="pt-live-kpi__k">Bicis disponibles (${esc(modeTag)})</span>
            <span class="pt-live-kpi__v mono">${esc(fmtInt(bikesNow))}</span>
          </div>
          <div class="pt-live-kpi">
            <span class="pt-live-kpi__k">Anclajes libres</span>
            <span class="pt-live-kpi__v mono">${esc(fmtInt(docksNow))}</span>
          </div>
          <div class="pt-live-kpi">
            <span class="pt-live-kpi__k">Bases operativas / sin bicis</span>
            <span class="pt-live-kpi__v mono">${esc(fmtInt(operational))} <span class="pt-live-kpi__sub">/ ${esc(fmtInt(emptyCount))} a 0</span></span>
          </div>
        `;
      }

      if (footEl) {
        footEl.textContent = isLive
          ? `GBFS 3.0 en vivo · gbfs.omega.fifteen.eu · Actualizado ${this.gbfsState.updatedAt}`
          : "Fallback offline con snapshot de referencia GBFS 3.0 (47 estaciones · 593 anclajes)";
      }

      this.renderGbfsTable();
    },

    renderGbfsTable() {
      const tbody = document.getElementById("pt-gbfs-tbody");
      const countEl = document.getElementById("pt-gbfs-count");
      if (!tbody) return;

      const isLive = this.gbfsState.mode === "live";
      const q = normalizeText(this.gbfsQuery.trim());

      const rows = this.stationsBase.filter((st) => {
        if (!q) return true;
        return (
          normalizeText(st.name).includes(q) ||
          normalizeText(st.barrio_name).includes(q)
        );
      });

      if (countEl) {
        countEl.textContent = `${rows.length} de ${this.stationsBase.length} bases`;
      }

      if (!rows.length) {
        tbody.innerHTML = `<tr><td colspan="5" class="muted-label">Sin estaciones que coincidan con «${esc(this.gbfsQuery)}».</td></tr>`;
        return;
      }

      tbody.innerHTML = rows
        .map((st) => {
          const live = isLive ? this.gbfsState.statusById[st.station_id] : null;
          const bikes = live ? live.bikes : null;
          const docks = live ? live.docks : null;
          const cap = st.capacity || (live ? live.bikes + live.docks : 0) || 1;
          const pct =
            bikes !== null ? Math.min(100, Math.round((bikes / cap) * 100)) : 0;

          let barColor = COLORS.olive;
          let badgeCls = "pt-bike-pill--ok";
          if (bikes === null) {
            barColor = "#A1A1AA";
            badgeCls = "pt-bike-pill--na";
          } else if (bikes === 0) {
            barColor = COLORS.red;
            badgeCls = "pt-bike-pill--zero";
          } else if (bikes <= 2) {
            barColor = COLORS.amber;
            badgeCls = "pt-bike-pill--low";
          }

          const countTxt =
            bikes !== null ? `${bikes} / ${docks}` : `— / ${st.capacity || "—"}`;

          return `
          <tr>
            <td>
              <strong class="pt-st-name">${esc(st.name)}</strong>
              ${st.is_charging ? '<span class="pt-charge-tag mono" title="Base con carga eléctrica">⚡</span>' : ""}
            </td>
            <td class="pt-st-barrio">${esc(st.barrio_name)}</td>
            <td style="min-width:86px">
              <div class="pt-occ-track" aria-label="Ocupación ${bikes !== null ? `${pct}%` : "sin dato"}">
                <div class="pt-occ-fill" style="width:${bikes !== null ? pct : 0}%;background:${barColor}"></div>
              </div>
            </td>
            <td class="mono"><span class="pt-bike-pill ${badgeCls}">${esc(countTxt)}</span></td>
            <td style="text-align:right">
              <button type="button" class="btn-link mono" data-focus-gijonbici="${esc(st.station_id)}">Mapa →</button>
            </td>
          </tr>`;
        })
        .join("");
    },

    renderEmtusaTransparency() {
      const wrap = document.getElementById("pt-emtusa-transparency");
      const strip = document.getElementById("pt-emtusa-opendata-strip");
      const pt = this.getPtData();
      const rt = (pt.emtusa && pt.emtusa.realtime_transparency) || {};
      const legacy = rt.legacy_busgijontr || {};
      const siri = rt.siri_api || {};
      const ab = (pt.emtusa && pt.emtusa.antibunching_2026) || {};
      const fleet26 =
        (pt.emtusa &&
          pt.emtusa.fleet_breakdown &&
          pt.emtusa.fleet_breakdown.opendata_2026_update) ||
        {};

      if (wrap) {
        wrap.innerHTML = `
          <div class="pt-api-row">
            <div class="pt-api-row__top">
              <code class="mono pt-api-code">busgijontr.json</code>
              <span class="status-pill status-pill--red">✕ HTTP ${esc(legacy.http_status || 502)} · Retirado</span>
            </div>
            <p class="pt-api-row__desc">${esc(legacy.note || "Endpoint antiguo de posiciones de bus fuera de servicio y eliminado del catálogo oficial.")}</p>
          </div>
          <div class="pt-api-row">
            <div class="pt-api-row__top">
              <code class="mono pt-api-code">emtusasiri.pub.gijon.es</code>
              <span class="status-pill status-pill--red">✕ HTTP ${esc(siri.http_status || 401)} · OAuth2 cerrado</span>
            </div>
            <p class="pt-api-row__desc">${esc(siri.note || "Requiere credenciales privadas OAuth2.")} ${esc(siri.google_maps_note || "La Memoria 2025 confirma envío de GTFS-RT a Google Maps sin feed abierto al ciudadano.")}</p>
          </div>
        `;
      }

      if (strip) {
        const eps = Array.isArray(rt.open_cors_endpoints)
          ? rt.open_cors_endpoints
          : [];
        const ep939 = eps.find((e) => Number(e.id) === 939);
        const ep934 = eps.find((e) => Number(e.id) === 934);
        const ep935 = eps.find((e) => Number(e.id) === 935);

        strip.innerHTML = `
          <div class="pt-opendata-chip">
            <span class="pt-opendata-chip__k mono">OpenData id=939 · Flota</span>
            <strong class="mono">${esc(fmtInt(fleet26.total || 93))} buses · ${esc(fmtInt(fleet26.total_places || 7862))} plazas</strong>
            <span>Actualizado dic 2026 (${esc(fleet26.as_of || "2026-12-21")}) ${ep939 && safeUrl(ep939.url) ? `· <a href="${esc(safeUrl(ep939.url))}" target="_blank" rel="noopener noreferrer">JSON ↗</a>` : ""}</span>
          </div>
          <div class="pt-opendata-chip">
            <span class="pt-opendata-chip__k mono">OpenData id=934 · Antisolapamiento</span>
            <strong class="mono">${esc(fmtInt(ab.total_alarms || 86348))} alarmas</strong>
            <span>${esc(ab.period || "jul–dic 2026")} (bus bunching) ${ep934 && safeUrl(ep934.url) ? `· <a href="${esc(safeUrl(ep934.url))}" target="_blank" rel="noopener noreferrer">JSON ↗</a>` : ""}</span>
          </div>
          <div class="pt-opendata-chip">
            <span class="pt-opendata-chip__k mono">OpenData id=935 · Ocupación</span>
            <strong class="mono">555 paradas · cada hora</strong>
            <span>Snapshot horario abierto con CORS ${ep935 && safeUrl(ep935.url) ? `· <a href="${esc(safeUrl(ep935.url))}" target="_blank" rel="noopener noreferrer">JSON ↗</a>` : ""}</span>
          </div>
        `;
      }
    },

    renderAvisosPanel() {
      const pill = document.getElementById("pt-avisos-pill");
      const listEl = document.getElementById("pt-avisos-list");
      if (!listEl) return;

      const { mode, items, updatedAt } = this.avisosState;
      if (pill) {
        if (mode === "live") {
          pill.className = "status-pill status-pill--green";
          pill.textContent = `● En directo (${items.length}) · ${updatedAt || ""}`;
        } else if (mode === "loading") {
          pill.className = "status-pill status-pill--gray";
          pill.textContent = "○ Consultando…";
        } else {
          pill.className = "status-pill status-pill--gray";
          pill.textContent = "○ Offline / sin CORS";
        }
      }

      if (mode === "loading") {
        listEl.innerHTML = `<p class="pt-avisos-empty">Consultando avisos e incidencias de movilidad (opendata.gijon.es)…</p>`;
        return;
      }

      if (mode === "offline") {
        listEl.innerHTML = `
          <p class="pt-avisos-empty">
            No se pudo consultar en directo el feed horario de incidencias municipales. Puedes abrir el JSON oficial directamente en
            <a href="${esc(DEFAULT_AVISOS_URL)}" target="_blank" rel="noopener noreferrer">Open Data Gijón (id=733) ↗</a>.
          </p>`;
        return;
      }

      if (!items.length) {
        listEl.innerHTML = `<p class="pt-avisos-empty">Sin avisos de movilidad activos en este momento en el feed municipal (id=733).</p>`;
        return;
      }

      const shown = items.slice(0, 4);
      listEl.innerHTML = shown
        .map((it) => {
          const title = stripHtml(
            pickField(it, [
              "titulo",
              "nombre",
              "asunto",
              "aviso",
              "descripcion_corta",
              "descripcion"
            ]) || "Aviso de movilidad"
          );
          const desc = stripHtml(
            pickField(it, ["descripcion", "detalle", "observaciones", "texto"])
          );
          const date = pickField(it, [
            "fecha_inicio",
            "fecha",
            "fechainicio",
            "fecha_publicacion"
          ]);
          const zone = stripHtml(
            pickField(it, ["ubicacion", "direccion", "zona", "barrio", "lugar"])
          );
          const link = safeUrl(
            pickField(it, ["url", "web", "enlace", "mas_info"])
          );
          const shortTitle =
            title.length > 96 ? `${title.slice(0, 93)}…` : title;
          const shortDesc =
            desc && desc !== title
              ? desc.length > 130
                ? `${desc.slice(0, 127)}…`
                : desc
              : "";
          return `
          <div class="pt-aviso-item">
            <div class="pt-aviso-item__head">
              <strong>${esc(shortTitle)}</strong>
              ${date ? `<span class="mono pt-aviso-item__date">${esc(String(date).slice(0, 16))}</span>` : ""}
            </div>
            ${shortDesc ? `<p class="pt-aviso-item__desc">${esc(shortDesc)}</p>` : ""}
            ${zone || link ? `<div class="pt-aviso-item__meta mono">${zone ? `<span>${esc(zone)}</span>` : ""}${link ? `<a href="${esc(link)}" target="_blank" rel="noopener noreferrer">Detalle ↗</a>` : ""}</div>` : ""}
          </div>`;
        })
        .join("");
    },

    /* ----------------------------------------------------------------------
       BLOQUE B: EMTUSA (KPIs + 3 Gráficas ECharts + Balance/Tarifas/Antisolapamiento)
       ---------------------------------------------------------------------- */
    renderEmtusaKpis() {
      const grid = document.getElementById("pt-emtusa-kpis");
      if (!grid) return;
      const s = (this.getPtData().emtusa && this.getPtData().emtusa.summary) || {};

      const busLaneShare =
        s.red_km && s.carriles_bus_osm_km
          ? fmtDec((s.carriles_bus_osm_km / s.red_km) * 100, 1)
          : "0,7";

      const cards = [
        {
          label: "Viajeros EMTUSA 2025",
          value: `${fmtDec((s.viajeros_2025 || 23526491) / 1e6, 2)} M`,
          unit: `${fmtInt(s.viajeros_2025 || 23526491)}`,
          delta: `+${fmtDec(s.crecimiento_vs_2024_pct || 5.61, 1)} % vs 2024 · +${fmtDec(s.crecimiento_vs_2019_pct || 24.4, 1)} % vs 2019`,
          status: "green",
          micro: "Récord histórico de la serie 2018–2025."
        },
        {
          label: "Velocidad comercial",
          value: `${fmtDec(s.velocidad_comercial_kmh || 14.75, 2)}`,
          unit: "km/h",
          delta: `${fmtDec((s.km_2025 || 5002417) / 1e6, 2)} M km · ${fmtInt(s.trips_2025 || 461442)} viajes`,
          status: "amber",
          micro: "Sin apenas prioridad semafórica ni plataforma reservada."
        },
        {
          label: "Ocupación media",
          value: `${fmtDec(s.ocupacion_pct || 47.02, 1)} %`,
          unit: "Memoria 2025",
          delta: `Nota ${fmtDec(s.satisfaccion || 8.1, 1)}/10 · ${fmtDec(s.quejas_variacion_pct || -21.5, 1)} % quejas`,
          status: "green",
          micro: `${fmtInt(s.quejas_2025 || 734)} quejas (935 en 2024) · n=${fmtInt(s.satisfaccion_muestra_n || 1300)}.`
        },
        {
          label: "Flota EMTUSA",
          value: `${fmtInt(s.flota_memoria_2025 || 90)} / ${fmtInt(s.flota_opendata_2026 || 93)}`,
          unit: "buses (25 / dic 26)",
          delta: `${fmtInt(s.flota_electricos_2025 || 10)} eléctricos + ${fmtInt(s.flota_hibridos_2025 || 23)} híbridos`,
          status: "green",
          micro: `${fmtInt(s.flota_diesel_2025 || 57)} diésel en 2025 · edad media ${fmtDec(s.flota_edad_media_2025 || 7.86, 2)} años.`
        },
        {
          label: "Carriles bus en red",
          value: `${fmtDec(s.carriles_bus_osm_km || 1.63, 2)} km`,
          unit: `de ${fmtDec(s.red_km || 224.6, 1)} km`,
          delta: `${busLaneShare} % de la red (${fmtInt(s.carriles_bus_osm_count || 5)} tramos OSM)`,
          status: "red",
          micro: "Infraestructura mínima frente a 86.348 alarmas de solapamiento."
        }
      ];

      grid.innerHTML = cards
        .map((c) => {
          const sym =
            c.status === "green" ? "●" : c.status === "amber" ? "◆" : "▲";
          return `
          <article class="vc-stat-card kpi-card--${esc(c.status)}">
            <div class="vc-stat-card__top">
              <div class="kpi-card__label-wrap">
                <span class="kpi-dot" aria-hidden="true"></span>
                <span class="kpi-card__label">${esc(c.label)}</span>
              </div>
            </div>
            <div class="kpi-card__value-row">
              <span class="vc-stat-card__value mono">${esc(c.value)}</span>
              <span class="kpi-card__unit mono">${esc(c.unit)}</span>
            </div>
            <div class="kpi-card__delta kpi-card__delta--${esc(c.status)} mono">
              <span aria-hidden="true">${sym}</span>
              <span>${esc(c.delta)}</span>
            </div>
            <p class="kpi-card__micro">${esc(c.micro)}</p>
          </article>`;
        })
        .join("");
    },

    renderEmtusaSeriesChart() {
      const ctrl = this.getChartsCtrl();
      const series =
        (this.getPtData().emtusa && this.getPtData().emtusa.annual_series) || [];
      if (!ctrl || !series.length) return;

      ctrl.csvStore["pt-emtusa-series"] = {
        headers: [
          "anio",
          "viajeros",
          "km",
          "velocidad_kmh",
          "ocupacion_pct",
          "viajes"
        ],
        rows: series.map((r) => [
          r.year,
          r.viajeros,
          r.km,
          r.velocidad_kmh,
          r.ocupacion_pct,
          r.trips
        ])
      };

      const years = series.map((r) => String(r.year));
      const paxM = series.map((r) => Number((r.viajeros / 1e6).toFixed(2)));
      const speed = series.map((r) => r.velocidad_kmh);

      ctrl.mountChart("pt-emtusa-series", "chart-pt-emtusa-series", {
        animationDuration: 450,
        tooltip: Object.assign({}, TOOLTIP_STYLE, {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (params) => {
            const idx = params[0] ? params[0].dataIndex : 0;
            const r = series[idx];
            if (!r) return "";
            return `<strong>EMTUSA ${esc(r.year)}</strong><br/>
              Viajeros: <span class="mono"><strong>${fmtInt(r.viajeros)}</strong></span> (${fmtDec(r.viajeros / 1e6, 2)} M)<br/>
              Velocidad comercial: <span class="mono"><strong>${fmtDec(r.velocidad_kmh, 2)} km/h</strong></span><br/>
              Ocupación media: <span class="mono">${fmtDec(r.ocupacion_pct, 1)} %</span>`;
          }
        }),
        legend: {
          top: 0,
          left: 0,
          itemWidth: 12,
          itemHeight: 8,
          textStyle: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink2 }
        },
        grid: { top: 38, right: 50, bottom: 28, left: 46 },
        xAxis: {
          type: "category",
          data: years,
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 11, color: COLORS.ink }
        },
        yAxis: [
          {
            type: "value",
            name: "M viajeros",
            nameTextStyle: {
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.muted
            },
            max: 26,
            splitLine: { lineStyle: { color: COLORS.grid } },
            axisLabel: {
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.muted,
              formatter: (v) => `${v}M`
            }
          },
          {
            type: "value",
            name: "km/h",
            nameTextStyle: {
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.amber
            },
            min: 13.5,
            max: 15.2,
            splitLine: { show: false },
            axisLabel: {
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.amber,
              formatter: (v) => fmtDec(v, 1)
            }
          }
        ],
        series: [
          {
            name: "Viajeros (millones)",
            type: "bar",
            yAxisIndex: 0,
            barMaxWidth: 34,
            showBackground: true,
            backgroundStyle: { color: COLORS.track },
            data: paxM.map((v, i) => ({
              value: v,
              itemStyle: {
                color: i === paxM.length - 1 ? COLORS.olive : "#3F6212"
              }
            })),
            label: {
              show: true,
              position: "top",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.olive,
              formatter: (p) => fmtDec(p.value, 1)
            }
          },
          {
            name: "Velocidad comercial (km/h)",
            type: "line",
            yAxisIndex: 1,
            smooth: false,
            symbol: "circle",
            symbolSize: 7,
            lineStyle: { color: COLORS.amber, width: 2.4 },
            itemStyle: {
              color: COLORS.amber,
              borderColor: "#FFFFFF",
              borderWidth: 1.5
            },
            data: speed
          }
        ]
      });
    },

    renderEmtusaLinesChart() {
      const ctrl = this.getChartsCtrl();
      const allLines =
        (this.getPtData().emtusa && this.getPtData().emtusa.lines_2025) || [];
      if (!ctrl || !allLines.length) return;

      const top12 = allLines.slice(0, 12);
      const rev = [...top12].reverse();

      ctrl.csvStore["pt-emtusa-lines"] = {
        headers: [
          "codigo",
          "nombre",
          "viajeros_2025",
          "viajeros_2024",
          "variacion_pct",
          "cuota_pct",
          "nota"
        ],
        rows: allLines.map((l) => [
          l.code,
          l.nombre,
          l.viajeros_2025,
          l.viajeros_2024,
          l.variacion_pct,
          l.share_pct,
          l.note || ""
        ])
      };

      ctrl.mountChart("pt-emtusa-lines", "chart-pt-emtusa-lines", {
        animationDuration: 450,
        tooltip: Object.assign({}, TOOLTIP_STYLE, {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (params) => {
            const idx = params[0] ? params[0].dataIndex : 0;
            const l = rev[idx];
            if (!l) return "";
            const sign = l.variacion_pct > 0 ? "+" : "";
            return `<strong>${esc(l.code)} · ${esc(l.nombre)}</strong><br/>
              Viajeros 2025: <span class="mono"><strong>${fmtInt(l.viajeros_2025)}</strong></span> (${fmtDec(l.share_pct, 1)} % red)<br/>
              Var. vs 2024: <span class="mono"><strong>${sign}${fmtDec(l.variacion_pct, 1)} %</strong></span>
              ${l.note ? `<br/><span style="color:${COLORS.teal};font-weight:700">${esc(l.note)}</span>` : ""}`;
          }
        }),
        grid: { top: 10, right: 112, bottom: 24, left: 48 },
        xAxis: {
          type: "value",
          max: 4300000,
          splitLine: { lineStyle: { color: COLORS.grid } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => (v === 0 ? "0" : `${fmtDec(v / 1e6, 1)}M`)
          }
        },
        yAxis: {
          type: "category",
          data: rev.map((l) => l.code),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontWeight: 700,
            fontSize: 11,
            color: COLORS.ink
          }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 16,
            showBackground: true,
            backgroundStyle: { color: COLORS.track },
            data: rev.map((l) => ({
              value: l.viajeros_2025,
              itemStyle: {
                color: l.code === "L4" ? COLORS.teal : COLORS.olive
              }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink2,
              formatter: (p) => {
                const l = rev[p.dataIndex];
                if (!l) return "";
                const sign = l.variacion_pct > 0 ? "+" : "";
                const extra = l.code === "L4" ? " ⚡100% eléc." : "";
                return `${fmtDec(l.viajeros_2025 / 1e6, 2)}M (${sign}${fmtDec(l.variacion_pct, 1)}%)${extra}`;
              }
            }
          }
        ]
      });
    },

    renderConectaShiftChart() {
      const ctrl = this.getChartsCtrl();
      const cs =
        (this.getPtData().emtusa && this.getPtData().emtusa.conecta_shift) || {};
      const monthly = Array.isArray(cs.monthly_2025) ? cs.monthly_2025 : [];
      if (!ctrl || !monthly.length) return;

      ctrl.csvStore["pt-conecta-shift"] = {
        headers: ["mes_2025", "viajeros_totales", "viajes_conecta", "cuota_conecta_pct"],
        rows: monthly.map((m) => [m.month, m.total_pax, m.cta_pax, m.cta_pct])
      };

      ctrl.mountChart("pt-conecta-shift", "chart-pt-conecta-shift", {
        animationDuration: 450,
        tooltip: Object.assign({}, TOOLTIP_STYLE, {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (params) => {
            const idx = params[0] ? params[0].dataIndex : 0;
            const m = monthly[idx];
            if (!m) return "";
            return `<strong>${esc(m.month)} 2025</strong><br/>
              Cuota Tarjeta ConeCTA: <span class="mono"><strong>${fmtDec(m.cta_pct, 2)} %</strong></span><br/>
              Validaciones ConeCTA: <span class="mono">${fmtInt(m.cta_pax)}</span><br/>
              Total EMTUSA mes: <span class="mono">${fmtInt(m.total_pax)}</span>`;
          }
        }),
        grid: { top: 38, right: 24, bottom: 28, left: 46 },
        xAxis: {
          type: "category",
          data: monthly.map((m) => m.month),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 11, color: COLORS.ink }
        },
        yAxis: {
          type: "value",
          max: 65,
          splitLine: { lineStyle: { color: COLORS.grid } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => `${v} %`
          }
        },
        series: [
          {
            name: "Cuota Tarjeta ConeCTA (%)",
            type: "bar",
            barMaxWidth: 34,
            showBackground: true,
            backgroundStyle: { color: COLORS.track },
            data: monthly.map((m, i) => ({
              value: m.cta_pct,
              itemStyle: {
                color: i >= 6 ? COLORS.olive : "#84CC16"
              }
            })),
            label: {
              show: true,
              position: "top",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink2,
              formatter: (p) => `${fmtDec(p.value, 1)}%`
            },
            markLine: {
              symbol: ["none", "none"],
              silent: true,
              lineStyle: { color: COLORS.red, type: "dashed", width: 1.8 },
              label: {
                show: true,
                position: "insideEndTop",
                formatter: "1 jul 2025 · Fin bonif. EMTUSA",
                fontFamily: FONT_MONO,
                fontSize: 10,
                color: COLORS.red,
                backgroundColor: "#FEF2F2",
                padding: [3, 6]
              },
              data: [{ xAxis: "Jul" }]
            }
          }
        ]
      });
    },

    renderEmtusaBalanceAndTables() {
      const pt = this.getPtData();
      const emt = pt.emtusa || {};
      const s = emt.summary || {};
      const cs = emt.conecta_shift || {};
      const ab = emt.antibunching_2026 || {};
      const ctrl = this.getChartsCtrl();

      const balanceEl = document.getElementById("pt-emtusa-balance-strip");
      if (balanceEl) {
        balanceEl.innerHTML = `
          <div class="oxm-callout oxm-callout--compact">
            <span class="oxm-callout__val mono">${fmtDec(s.cobertura_tarifaria_pct || 41.8, 1)} %</span>
            <span class="oxm-callout__label">Cobertura tarifaria 2025 (vs ${fmtDec(s.cobertura_tarifaria_2024_pct || 29.2, 1)} % en 2024)</span>
            <p class="oxm-callout__note">Recaudación ${fmtDec(s.recaudacion_m_eur || 11.66, 2)} M€ frente a ${fmtDec(s.subvenciones_m_eur || 17.57, 2)} M€ de subvenciones (ingresos totales ${fmtDec(s.ingresos_m_eur || 30.65, 2)} M€).</p>
          </div>
          <div class="oxm-callout oxm-callout--compact">
            <span class="oxm-callout__val mono">+${fmtDec(s.beneficio_neto_m_eur || 2.55, 2)} M€</span>
            <span class="oxm-callout__label">Beneficio neto EMTUSA 2025</span>
            <p class="oxm-callout__note">Con ${fmtInt(s.plantilla_2025 || 376)} personas en plantilla (${fmtInt(s.conductores_2025 || 320)} conductores) y ${fmtInt(s.lineas_total || 23)} líneas (${fmtInt(s.lineas_diurnas || 18)} diurnas + ${fmtInt(s.lineas_nocturnas || 5)} nocturnas).</p>
          </div>
          <div class="oxm-callout oxm-callout--compact">
            <span class="oxm-callout__val mono">${fmtInt(cs.annual_uses_2025 || 6671722)}</span>
            <span class="oxm-callout__label">Usos anuales ConeCTA 2025 (+${fmtDec(cs.yoy_pct || 234.4, 1)} %)</span>
            <p class="oxm-callout__note">De ${fmtDec(cs.jun_2025_pct || 12.17, 2)} % en junio a ${fmtDec(cs.nov_2025_pct || 54.13, 2)} % en noviembre tras volver a tarifas sin bonificación.</p>
          </div>
        `;
      }

      const faresBody = document.getElementById("pt-fares-tbody");
      const fares = Array.isArray(cs.fare_titles) ? cs.fare_titles : [];
      if (ctrl && fares.length) {
        ctrl.csvStore["pt-emtusa-fares"] = {
          headers: ["titulo", "hasta_2025_06_30_eur", "desde_2025_07_01_eur", "delta_pct"],
          rows: fares.map((f) => [
            f.title,
            f.until_2025_06_30_eur,
            f.from_2025_07_01_eur,
            f.delta_pct
          ])
        };
      }
      if (faresBody) {
        faresBody.innerHTML = fares
          .map((f) => {
            const before =
              Number(f.until_2025_06_30_eur) === 0
                ? "0,00 €"
                : `${fmtDec(f.until_2025_06_30_eur, 2)} €`;
            const after =
              Number(f.from_2025_07_01_eur) === 0
                ? "0,00 €"
                : `${fmtDec(f.from_2025_07_01_eur, 2)} €`;
            const d = Number(f.delta_pct) || 0;
            const dBadge =
              d > 0
                ? `<span class="status-pill status-pill--red">+${fmtDec(d, 0)} %</span>`
                : `<span class="status-pill status-pill--gray">0 %</span>`;
            return `
            <tr>
              <td>${esc(f.title)}</td>
              <td class="mono">${esc(before)}</td>
              <td class="mono"><strong>${esc(after)}</strong></td>
              <td class="mono">${dBadge}</td>
            </tr>`;
          })
          .join("");
      }

      const abPanel = document.getElementById("pt-antibunching-panel");
      const topAb = Array.isArray(ab.top_lines) ? ab.top_lines : [];
      if (ctrl && topAb.length) {
        ctrl.csvStore["pt-emtusa-antibunching"] = {
          headers: ["linea", "alarmas_jul_dic_2026", "cuota_pct"],
          rows: topAb.map((x) => [x.code, x.alarms, x.share_pct])
        };
      }
      if (abPanel) {
        const maxAlarms = topAb.length
          ? Math.max(...topAb.map((x) => Number(x.alarms) || 0), 1)
          : 1;
        abPanel.innerHTML = `
          <div class="pt-ab-summary">
            <span class="mono"><strong>${fmtInt(ab.total_alarms || 86348)}</strong> alarmas registradas (${esc(ab.period || "jul–dic 2026")})</span>
            <p>${esc(ab.note || "Cuatro líneas troncales (L1, L15, L12 y L10) concentran el 84,3 % de las alarmas por solapamiento de autobuses.")}</p>
          </div>
          <div class="pt-ab-bars">
            ${topAb
              .slice(0, 7)
              .map((row) => {
                const w = Math.max(
                  4,
                  Math.round(((Number(row.alarms) || 0) / maxAlarms) * 100)
                );
                return `
                <div class="caminar-type-row">
                  <div class="caminar-type-row__head">
                    <strong class="mono">${esc(row.code)}</strong>
                    <span class="mono">${fmtInt(row.alarms)} <span class="muted-label">(${fmtDec(row.share_pct, 1)} %)</span></span>
                  </div>
                  <div class="caminar-type-row__track">
                    <div class="caminar-type-row__fill" style="width:${w}%"></div>
                  </div>
                </div>`;
              })
              .join("")}
          </div>
        `;
      }
    },

    /* ----------------------------------------------------------------------
       BLOQUE C: GijónBici (Memoria 2025) y Aparcabicis de Gijón
       ---------------------------------------------------------------------- */
    renderGijonBici2025Chart() {
      const ctrl = this.getChartsCtrl();
      const gb = this.getPtData().gijonbici_2025 || {};
      const monthly = Array.isArray(gb.monthly_trips_2025)
        ? gb.monthly_trips_2025
        : [];
      const sum = gb.summary || {};
      if (!ctrl || !monthly.length) return;

      ctrl.csvStore["pt-gijonbici-2025"] = {
        headers: ["mes_2025", "viajes_gijonbici"],
        rows: monthly.map((m) => [m.month, m.trips])
      };

      const maxTrips = Math.max(...monthly.map((m) => Number(m.trips) || 0));

      ctrl.mountChart("pt-gijonbici-2025", "chart-pt-gijonbici-2025", {
        animationDuration: 450,
        tooltip: Object.assign({}, TOOLTIP_STYLE, {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (params) => {
            const p = params[0];
            if (!p) return "";
            return `<strong>GijónBici · ${esc(p.name)} 2025</strong><br/>
              Viajes: <span class="mono"><strong>${fmtInt(p.value)}</strong></span>`;
          }
        }),
        grid: { top: 34, right: 20, bottom: 28, left: 48 },
        xAxis: {
          type: "category",
          data: monthly.map((m) => m.month),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 11, color: COLORS.ink }
        },
        yAxis: {
          type: "value",
          max: 55000,
          splitLine: { lineStyle: { color: COLORS.grid } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => (v === 0 ? "0" : `${Math.round(v / 1000)}k`)
          }
        },
        series: [
          {
            name: "Viajes 2025",
            type: "bar",
            barMaxWidth: 30,
            showBackground: true,
            backgroundStyle: { color: COLORS.track },
            data: monthly.map((m) => ({
              value: m.trips,
              itemStyle:
                Number(m.trips) === maxTrips
                  ? {
                      color: COLORS.lime,
                      borderColor: COLORS.olive,
                      borderWidth: 1.5
                    }
                  : { color: COLORS.olive }
            })),
            label: {
              show: true,
              position: "top",
              fontFamily: FONT_MONO,
              fontSize: 9.5,
              color: COLORS.olive,
              formatter: (p) => `${fmtDec(p.value / 1000, 1)}k`
            },
            markLine: {
              symbol: ["none", "none"],
              silent: true,
              lineStyle: { color: COLORS.teal, type: "dashed", width: 1.4 },
              label: {
                show: true,
                position: "insideEndTop",
                formatter: `Media ${fmtInt(sum.monthly_avg_2025 || 38027)}/mes`,
                fontFamily: FONT_MONO,
                fontSize: 10,
                color: COLORS.teal
              },
              data: [{ yAxis: sum.monthly_avg_2025 || 38027 }]
            }
          }
        ]
      });
    },

    renderGijonBiciTopBases() {
      const wrap = document.getElementById("pt-gijonbici-top-bases");
      if (!wrap) return;
      const gb = this.getPtData().gijonbici_2025 || {};
      const sum = gb.summary || {};
      const top15 = Array.isArray(gb.top_15_stations_2025)
        ? gb.top_15_stations_2025
        : [];
      const pdfUrl = safeUrl(sum.memoria_2025_pdf);

      wrap.innerHTML = `
        <div class="pt-top-bases__meta mono">
          <span><strong>${fmtInt(sum.trips_2025 || 456325)}</strong> viajes (+${fmtDec(sum.yoy_24_25_pct || 50.8, 1)} %)</span>
          <span>·</span>
          <span><strong>${fmtInt(sum.fleet_ebikes || 250)}</strong> e-bikes · <strong>${fmtInt(sum.stations_total || 47)}</strong> bases (${fmtInt(sum.stations_with_charging || 31)} con carga)</span>
          ${pdfUrl ? `<span>·</span><a href="${esc(pdfUrl)}" target="_blank" rel="noopener noreferrer">Memoria 2025 PDF ↗</a>` : ""}
        </div>
        <div class="pt-top-bases__list">
          <span class="mono pt-top-bases__label">Top bases 2025:</span>
          ${top15
            .slice(0, 10)
            .map(
              (name, i) =>
                `<span class="pt-base-chip ${i < 3 ? "pt-base-chip--top" : ""}">${i + 1}. ${esc(name)}</span>`
            )
            .join("")}
        </div>
      `;
    },

    renderAparcabicisCard() {
      const wrap = document.getElementById("pt-aparcabicis-body");
      if (!wrap) return;
      const ap = this.getPtData().aparcabicis || {};
      const total = ap.total_unique_locations || 278;
      const onlyOff = ap.only_official_count || 148;
      const both = ap.matched_both_count || 41;
      const onlyOsm = ap.only_osm_count || 89;
      const offUrl = safeUrl(ap.official_url);

      const pct = (n) => Math.max(4, Math.round((n / total) * 100));

      wrap.innerHTML = `
        <div class="pt-apb-hero">
          <div class="pt-apb-hero__num mono">${fmtInt(total)}</div>
          <div class="pt-apb-hero__copy">
            <strong>ubicaciones únicas en Gijón</strong>
            <span>${fmtInt(ap.official_pmus_count || 189)} oficiales PMUS + ${fmtInt(ap.osm_count || 130)} OSM (${fmtInt(ap.matched_both_count || 41)} coincidentes a &lt;${esc(ap.dedup_threshold_m || 20)} m)</span>
          </div>
        </div>

        <div class="pt-apb-stat-row">
          <div class="pt-live-kpi">
            <span class="pt-live-kpi__k">Plazas conocidas (OSM)</span>
            <span class="pt-live-kpi__v mono">${fmtInt(ap.osm_known_places || 829)}</span>
          </div>
          <div class="pt-live-kpi">
            <span class="pt-live-kpi__k">Puntos con capacidad</span>
            <span class="pt-live-kpi__v mono">${fmtInt(ap.osm_with_capacity || 97)} <span class="pt-live-kpi__sub">/ ${fmtInt(ap.osm_count || 130)}</span></span>
          </div>
        </div>

        <div class="pt-ab-bars">
          <div class="caminar-type-row">
            <div class="caminar-type-row__head">
              <span>Solo inventario oficial PMUS (2019)</span>
              <strong class="mono">${fmtInt(onlyOff)}</strong>
            </div>
            <div class="caminar-type-row__track">
              <div class="caminar-type-row__fill" style="width:${pct(onlyOff)}%;background:${COLORS.teal}"></div>
            </div>
          </div>
          <div class="caminar-type-row">
            <div class="caminar-type-row__head">
              <span>Coincidentes PMUS + OSM</span>
              <strong class="mono">${fmtInt(both)}</strong>
            </div>
            <div class="caminar-type-row__track">
              <div class="caminar-type-row__fill" style="width:${pct(both)}%;background:${COLORS.olive}"></div>
            </div>
          </div>
          <div class="caminar-type-row">
            <div class="caminar-type-row__head">
              <span>Solo mapeados en OpenStreetMap</span>
              <strong class="mono">${fmtInt(onlyOsm)}</strong>
            </div>
            <div class="caminar-type-row__track">
              <div class="caminar-type-row__fill" style="width:${pct(onlyOsm)}%;background:#84CC16"></div>
            </div>
          </div>
        </div>

        <p class="pt-apb-note">${esc(ap.note || "El inventario municipal PMUS (2019) carece de nº de plazas y nombres; se enriquece con los nodos OSM.")}</p>

        <div class="pt-apb-actions">
          <button type="button" class="btn btn--black btn--sm" data-goto-tab="mapa" data-goto-param="bici">Ver aparcabicis en el mapa →</button>
          ${offUrl ? `<a class="btn btn--outline-black btn--sm" href="${esc(offUrl)}" target="_blank" rel="noopener noreferrer">KML PMUS ↗</a>` : ""}
        </div>
      `;
    },

    /* ----------------------------------------------------------------------
       BLOQUE D: Ferrocarril (KPIs, Estaciones ECharts, 6 Líneas, Metrotrén + GTFS-RT)
       ---------------------------------------------------------------------- */
    renderRailKpis() {
      const grid = document.getElementById("pt-rail-kpis");
      if (!grid) return;
      const rail = this.getPtData().rail || {};
      const s = rail.summary || {};
      const mt = rail.metrotren_intermodal || {};

      const cards = [
        {
          label: "Movimientos / día laborable",
          value: fmtInt(s.daily_weekday_movements_gijon || 6595),
          unit: `${fmtInt(s.stations_concejo_count || 11)} estaciones`,
          delta: `${fmtDec(s.gijon_share_asturias_pct || 13.2, 1)} % de Cercanías Asturias`,
          status: "amber",
          micro: "Suma de subidas y bajadas laborables (Renfe CKAN)."
        },
        {
          label: "Gijón-Sanz Crespo",
          value: `${fmtInt(s.sanz_crespo_daily_pax || 4429)}`,
          unit: "mov/día",
          delta: "67,2 % del concejo · 210 trenes/día",
          status: "amber",
          micro: "Terminal provisional desde 2011, alejada del centro histórico."
        },
        {
          label: "Calzada de Asturias",
          value: `${fmtInt(s.calzada_daily_pax || 1672)}`,
          unit: "mov/día",
          delta: "25,4 % del concejo · C1 (82 trenes/día)",
          status: "green",
          micro: "2.ª estación de Gijón en el distrito Oeste."
        },
        {
          label: "Túnel Metrotrén",
          value: `${fmtDec(mt.tunnel_excavated_km || 3.86, 2)} km`,
          unit: "excavado 2003–06",
          delta: ">20 años sin servicio comercial",
          status: "red",
          micro: `+${fmtDec(mt.tunnel_extension_km || 2.57, 2)} km proyectados a Campus y Cabueñes.`
        }
      ];

      grid.innerHTML = cards
        .map((c) => {
          const sym =
            c.status === "green" ? "●" : c.status === "amber" ? "◆" : "▲";
          return `
          <article class="vc-stat-card kpi-card--${esc(c.status)}">
            <div class="vc-stat-card__top">
              <div class="kpi-card__label-wrap">
                <span class="kpi-dot" aria-hidden="true"></span>
                <span class="kpi-card__label">${esc(c.label)}</span>
              </div>
            </div>
            <div class="kpi-card__value-row">
              <span class="vc-stat-card__value mono">${esc(c.value)}</span>
              <span class="kpi-card__unit mono">${esc(c.unit)}</span>
            </div>
            <div class="kpi-card__delta kpi-card__delta--${esc(c.status)} mono">
              <span aria-hidden="true">${sym}</span>
              <span>${esc(c.delta)}</span>
            </div>
            <p class="kpi-card__micro">${esc(c.micro)}</p>
          </article>`;
        })
        .join("");
    },

    renderRailStationsChart() {
      const ctrl = this.getChartsCtrl();
      const stations =
        (this.getPtData().rail && this.getPtData().rail.stations) || [];
      if (!ctrl || !stations.length) return;

      const sorted = [...stations].sort(
        (a, b) =>
          (Number(a.viajeros_dia_laborable) || 0) -
          (Number(b.viajeros_dia_laborable) || 0)
      );

      ctrl.csvStore["pt-rail-stations"] = {
        headers: [
          "codigo",
          "estacion",
          "ancho",
          "lineas",
          "trenes_dia",
          "viajeros_iberico",
          "viajeros_metrico",
          "viajeros_total_laborable",
          "cuota_gijon_pct"
        ],
        rows: stations.map((st) => [
          st.code,
          st.name,
          st.gauge,
          Array.isArray(st.lines) ? st.lines.join(" · ") : st.lines,
          st.trenes_dia,
          st.viajeros_dia_iberico,
          st.viajeros_dia_metrico,
          st.viajeros_dia_laborable,
          st.share_gijon_pct
        ])
      };

      ctrl.mountChart("pt-rail-stations", "chart-pt-rail-stations", {
        animationDuration: 450,
        tooltip: Object.assign({}, TOOLTIP_STYLE, {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          formatter: (params) => {
            const idx = params[0] ? params[0].dataIndex : 0;
            const st = sorted[idx];
            if (!st) return "";
            const linesTxt = Array.isArray(st.lines)
              ? st.lines.join(" · ")
              : st.lines || "";
            return `<strong>${esc(st.name)}</strong> (${esc(st.gauge)})<br/>
              Total día laborable: <span class="mono"><strong>${fmtInt(st.viajeros_dia_laborable)}</strong></span> (${fmtDec(st.share_gijon_pct, 1)} %)<br/>
              Ibérico: <span class="mono">${fmtInt(st.viajeros_dia_iberico)}</span> · Métrico/FEVE: <span class="mono">${fmtInt(st.viajeros_dia_metrico)}</span><br/>
              Trenes/día: <span class="mono">${fmtInt(st.trenes_dia)}</span> · Líneas: <span class="mono">${esc(linesTxt)}</span>`;
          }
        }),
        legend: {
          top: 0,
          left: 0,
          itemWidth: 12,
          itemHeight: 8,
          textStyle: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink2 }
        },
        grid: { top: 34, right: 64, bottom: 24, left: 138 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.grid } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => fmtInt(v)
          }
        },
        yAxis: {
          type: "category",
          data: sorted.map((st) => st.name),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: {
            fontFamily: FONT_SANS,
            fontSize: 11,
            color: COLORS.ink
          }
        },
        series: [
          {
            name: "Ancho Ibérico (1.668 mm)",
            type: "bar",
            stack: "pax",
            barMaxWidth: 18,
            itemStyle: { color: COLORS.olive },
            data: sorted.map((st) => st.viajeros_dia_iberico || 0)
          },
          {
            name: "Ancho Métrico / FEVE (1.000 mm)",
            type: "bar",
            stack: "pax",
            barMaxWidth: 18,
            itemStyle: { color: COLORS.teal },
            data: sorted.map((st) => st.viajeros_dia_metrico || 0),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink2,
              formatter: (p) => {
                const st = sorted[p.dataIndex];
                return st ? fmtInt(st.viajeros_dia_laborable) : "";
              }
            }
          }
        ]
      });
    },

    renderRailLinesTable() {
      const tbody = document.getElementById("pt-rail-lines-tbody");
      const lines = (this.getPtData().rail && this.getPtData().rail.lines) || [];
      const ctrl = this.getChartsCtrl();

      if (ctrl && lines.length) {
        ctrl.csvStore["pt-rail-lines"] = {
          headers: [
            "linea",
            "corredor",
            "ancho",
            "trenes_laborable_sentido",
            "trenes_domingo_sentido",
            "frecuencia_o_detalle"
          ],
          rows: lines.map((l) => [
            l.line,
            l.corridor,
            l.gauge,
            l.weekday_trains_per_dir_from_gijon,
            l.sunday_trains_per_dir ?? "",
            l.headway_weekday_min || l.breakdown_weekday || ""
          ])
        };
      }

      if (!tbody) return;
      tbody.innerHTML = lines
        .map((l) => {
          const isMetric = /métrico|feve/i.test(l.gauge || "");
          const isAv = /alta velocidad/i.test(l.gauge || "");
          const badgeCls = isAv
            ? "status-pill--green"
            : isMetric
              ? "status-pill--teal"
              : "status-pill--gray";

          const trainsTxt =
            l.sunday_trains_per_dir !== undefined
              ? `${l.weekday_trains_per_dir_from_gijon} lab · ${l.sunday_trains_per_dir} dom`
              : `${l.weekday_trains_per_dir_from_gijon} lab/sentido`;

          const timingParts = [];
          if (l.headway_weekday_min) {
            timingParts.push(`Cada ${l.headway_weekday_min} min`);
          }
          if (l.duration_gijon_oviedo_min) {
            timingParts.push(`Oviedo: ${l.duration_gijon_oviedo_min} min`);
          }
          if (l.duration_gijon_aviles_min) {
            timingParts.push(`Avilés: ${l.duration_gijon_aviles_min} min`);
          }
          if (l.duration_gijon_berron_min) {
            timingParts.push(`El Berrón: ${l.duration_gijon_berron_min} min`);
          }
          if (l.duration_gijon_madrid_min) {
            timingParts.push(`Madrid: ${l.duration_gijon_madrid_min} min`);
          }
          if (l.breakdown_weekday && !l.headway_weekday_min) {
            timingParts.push(l.breakdown_weekday);
          }

          return `
          <tr>
            <td><span class="status-pill ${badgeCls}">${esc(l.line)}</span></td>
            <td><strong>${esc(l.corridor)}</strong></td>
            <td style="font-size:0.82rem;color:#52525B">${esc(l.gauge)}</td>
            <td class="mono">${esc(trainsTxt)}</td>
            <td style="font-size:0.82rem">${esc(timingParts.join(" · ") || l.breakdown_weekday || "—")}</td>
          </tr>`;
        })
        .join("");
    },

    renderMetrotrenAndRt() {
      const body = document.getElementById("pt-metrotren-body");
      const rtBox = document.getElementById("pt-renfe-rt-note");
      const rail = this.getPtData().rail || {};
      const mt = rail.metrotren_intermodal || {};
      const gtfs = rail.realtime_gtfs_rt || {};

      const stageBadge = {
        existing_station: ["En servicio", "status-pill--green"],
        intermodal_planned: ["Intermodal Fase 1", "status-pill--amber"],
        tunnel_no_station: ["Túnel sin estación", "status-pill--red"],
        structure_built_closed: ["Obra cerrada", "status-pill--red"],
        tunnel_terminus_planned: ["Fin túnel 2006", "status-pill--amber"],
        projected: ["Proyectado", "status-pill--gray"]
      };

      if (body) {
        const nodes = Array.isArray(mt.nodes) ? mt.nodes : [];
        body.innerHTML = `
          <div class="pt-mt-facts">
            <div class="oxm-callout oxm-callout--compact">
              <span class="oxm-callout__val mono">${fmtDec(mt.tunnel_excavated_km || 3.86, 2)} + ${fmtDec(mt.tunnel_extension_km || 2.57, 2)} km</span>
              <span class="oxm-callout__label">Túnel ejecutado (${esc(mt.tunnel_excavated_years || "2003–2006")}) + prolongación a Cabueñes</span>
              <p class="oxm-callout__note">${esc(mt.intermodal_moreda_phase1 || "")}</p>
            </div>
          </div>
          <div class="pt-mt-nodes">
            ${nodes
              .map((n) => {
                const [lbl, cls] = stageBadge[n.stage] || [
                  "Previsto",
                  "status-pill--gray"
                ];
                return `
                <div class="pt-mt-node">
                  <div class="pt-mt-node__top">
                    <strong>${esc(String(n.name || "").replace(/^Metrotrén\s*·\s*/i, ""))}</strong>
                    <span class="status-pill ${cls}">${esc(lbl)}</span>
                  </div>
                  <p>${esc(n.status || "")}</p>
                </div>`;
              })
              .join("")}
          </div>
        `;
      }

      if (rtBox) {
        const vpUrl = safeUrl(gtfs.vehicle_positions_url);
        rtBox.innerHTML = `
          <div class="pt-rt-note__head">
            <span class="mono"><strong>Renfe GTFS-RT</strong> · HTTP ${esc(gtfs.http_status || 200)} (sin CORS en navegador)</span>
            <span class="tbadge tbadge--pdf"><span class="tbadge__dot"></span>Sin CORS</span>
          </div>
          <p>${esc(gtfs.note || "Los feeds GTFS-RT de Renfe responden HTTP 200 sin API key, pero carecen de cabecera Access-Control-Allow-Origin para consulta directa desde el navegador.")}
          (${fmtInt(gtfs.live_trains_spain_sample || 345)} trenes en vivo España / ${fmtInt(gtfs.live_trains_asturias_sample || 26)} Asturias en sonda ETL${vpUrl ? ` · <a href="${esc(vpUrl)}" target="_blank" rel="noopener noreferrer">vehicle_positions.json ↗</a>` : ""}).</p>
        `;
      }
    },

    /* ----------------------------------------------------------------------
       BLOQUE E: Flota compartida (Guppy carsharing eléctrico + Movivia / Hoppy VMP)
       ---------------------------------------------------------------------- */
    renderSharedMobility() {
      const guppyEl = document.getElementById("pt-shared-guppy");
      const vmpEl = document.getElementById("pt-shared-vmp");
      const sm = this.getPtData().shared_mobility || {};
      const guppy = sm.guppy || {};
      const vmp = sm.vmp_movivia_hoppy || {};

      if (guppyEl) {
        const gs = guppy.summary || {};
        const t26 = guppy.tariffs_2026 || {};
        const ppu = t26.pay_per_use || {};
        const bono = t26.bono_ahorro_100 || {};
        const pts = Array.isArray(guppy.points_table) ? guppy.points_table : [];
        const tarUrl = safeUrl(t26.source_url);
        const webUrl = safeUrl(guppy.website);
        const models = Array.isArray(guppy.fleet_models) ? guppy.fleet_models : [];
        const zones = Array.isArray(guppy.key_zones_included) ? guppy.key_zones_included : [];

        guppyEl.innerHTML = `
          <div class="pt-shared-kpis">
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Puntos exclusivos</span>
              <span class="pt-live-kpi__v mono">${fmtInt(gs.total_points ?? 34)}</span>
            </div>
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Plazas totales</span>
              <span class="pt-live-kpi__v mono">${fmtInt(gs.total_spaces ?? 108)} <span class="pt-live-kpi__sub">(${fmtInt(gs.available_snapshot ?? 54)} disp.*)</span></span>
            </div>
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Geolocalizados mapa</span>
              <span class="pt-live-kpi__v mono">${fmtInt(gs.geolocated_points ?? 29)} <span class="pt-live-kpi__sub">(${fmtInt(gs.geolocated_spaces ?? 94)} pl.)</span></span>
            </div>
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Zona azul ORA</span>
              <span class="pt-live-kpi__v mono" style="font-size:1.05rem">Gratis</span>
            </div>
          </div>

          <div class="pt-shared-tariffs">
            <span class="mono pt-shared-sublabel">Tarifas 2026 (pago por uso · Bono Ahorro 100)</span>
            <div class="pt-shared-tariff-grid mono">
              <div class="pt-shared-tariff-cell">
                <span>10 primeros km</span>
                <strong>${fmtDec(ppu.first_10_km_eur_km ?? 1, 2)} €/km</strong>
                <small>Bono 100: ${fmtDec(bono.first_10_km_eur_km ?? 0.66, 2)} €/km</small>
              </div>
              <div class="pt-shared-tariff-cell">
                <span>Km adicionales</span>
                <strong>${fmtDec(ppu.remaining_km_eur_km ?? 0.3, 2)} €/km</strong>
                <small>Bono 100: ${fmtDec(bono.remaining_km_eur_km ?? 0.19, 2)} €/km</small>
              </div>
              <div class="pt-shared-tariff-cell">
                <span>Tope diario</span>
                <strong>${fmtInt(ppu.daily_cap_eur ?? 60)} €/día</strong>
                <small>Bono 100: ${fmtInt(bono.daily_cap_eur ?? 40)} €/día</small>
              </div>
            </div>
            <p class="pt-shared-note">
              Standby ${fmtDec(ppu.standby_eur_min ?? 0.05, 2)} €/min (${fmtInt(ppu.free_reservation_min ?? 20)} min reserva gratis · nocturno 00–06h gratis si ≥20 €).
              ${esc(guppy.ora_parking_rule || "Aparcamiento gratuito en zona azul (ORA) dentro de la Zona Guppy sin tique.")}
            </p>
          </div>

          ${
            models.length || zones.length
              ? `<div class="pt-shared-meta mono">
                   ${models.length ? `<span><strong>Flota:</strong> ${models.map(esc).join(" · ")}</span>` : ""}
                   ${zones.length ? `<span><strong>Zonas clave:</strong> ${zones.map(esc).join(" · ")}</span>` : ""}
                 </div>`
              : ""
          }

          <details class="pt-api-details">
            <summary>Listado de los ${fmtInt(pts.length || 34)} puntos exclusivos Guppy en Gijón (${fmtInt(gs.total_spaces ?? 108)} plazas)</summary>
            <div class="pt-shared-points-wrap">
              <table class="swiss-table swiss-table--compact" aria-label="34 puntos exclusivos Guppy en Gijón">
                <thead>
                  <tr>
                    <th>Punto exclusivo</th>
                    <th class="mono">Plazas</th>
                    <th class="mono">Snapshot disp.</th>
                  </tr>
                </thead>
                <tbody>
                  ${pts
                    .map(
                      (pt) => `
                    <tr>
                      <td>${esc(pt.name)}</td>
                      <td class="mono">${fmtInt(pt.plazas_totales)}</td>
                      <td class="mono">${pt.plazas_disponibles_snapshot !== undefined && pt.plazas_disponibles_snapshot !== null ? fmtInt(pt.plazas_disponibles_snapshot) : "—"}</td>
                    </tr>`
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          </details>

          <div class="pt-shared-actions">
            <button type="button" class="btn btn--black btn--xs" data-goto-tab="mapa" data-goto-param="transporte">Ver Guppy en el mapa →</button>
            ${tarUrl ? `<a href="${esc(tarUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-black btn--xs">Tarifas 2026 ↗</a>` : ""}
            ${webUrl ? `<a href="${esc(webUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-black btn--xs">Web Guppy ↗</a>` : ""}
          </div>
        `;
      }

      if (vmpEl) {
        const tr = vmp.transition_dec_2026 || {};
        const tar = vmp.tariffs_reference || {};
        const reg = vmp.municipal_regulation_gijon || {};
        const ban = reg.centro_ban_june_2026 || {};
        const audit = vmp.api_and_gbfs_audit || {};
        const hoppy = audit.hoppy_gbfs_status || {};
        const bird = audit.bird_legacy_gbfs_forensic_audit || {};
        const birdFind = bird.live_snapshot_findings || {};

        const oxmBanUrl = "https://oxm.es/2026/05/29/vmp-en-el-centro-una-restriccin-arbitraria-que-no-mejora-la-seguridad-vial/";

        vmpEl.innerHTML = `
          <div class="pt-shared-kpis pt-shared-kpis--3">
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Flota prevista (Hoppy)</span>
              <span class="pt-live-kpi__v mono">~${fmtInt(tr.planned_fleet_size ?? 300)}</span>
            </div>
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Velocidad máx. VMP</span>
              <span class="pt-live-kpi__v mono">${fmtInt(reg.max_speed_kmh ?? 25)} <span class="pt-live-kpi__sub">km/h</span></span>
            </div>
            <div class="pt-live-kpi">
              <span class="pt-live-kpi__k">Casco / Edad app</span>
              <span class="pt-live-kpi__v mono" style="font-size:1.05rem">${reg.helmet_mandatory !== false ? "Oblig." : "Opc."} · ${fmtInt(reg.min_age_shared_app ?? 18)}+</span>
            </div>
          </div>

          <div class="pt-shared-block">
            <span class="mono pt-shared-sublabel">Relevo diciembre 2026 · ${esc(tr.previous_partner || "Bird")} → ${esc(tr.new_partner || "Hoppy")}</span>
            <p class="pt-shared-note">${esc(tr.status || "Transición operativa iniciada en diciembre de 2026 tras el cese de Bird, con despliegue previsto de ~300 patinetes Hoppy operados localmente por Movivia Ops.")}</p>
          </div>

          <div class="pt-shared-tariffs">
            <span class="mono pt-shared-sublabel">Tarifas de referencia (app Hoppy)</span>
            <p class="pt-shared-note">
              <strong>${esc(tar.hoppy_spain_reference || "Desbloqueo ~1,00 € + 0,25–0,37 €/min y pases temporales en app.")}</strong>
              ${esc(tar.status || "")}
            </p>
          </div>

          <div class="pt-shared-reg-box">
            <div class="pt-shared-reg-box__top">
              <span class="mono pt-shared-sublabel">Normativa municipal y prohibición centro (${esc(ban.signal || "R-118")})</span>
              <span class="status-pill status-pill--red">▲ Criticada por OXM</span>
            </div>
            <p class="pt-shared-note">
              Casco obligatorio, límite ${fmtInt(reg.max_speed_kmh ?? 25)} km/h, edad mínima ${fmtInt(reg.min_age_general_vmp ?? 15)} años (${fmtInt(reg.min_age_shared_app ?? 18)} en app).
              ${esc(reg.sidewalks_and_pedestrian_zones || "Prohibida circulación en aceras, Muro de San Lorenzo y Cimadevilla.")}
            </p>
            <p class="pt-shared-note">
              <strong>Prohibición R-118 (junio 2026):</strong> ${esc(ban.streets_affected || "Ejes centrales.")}
              ${esc(ban.oxm_critique || "OXM denunció que se aplicó sin estadísticas oficiales ni paso por el Consejo Sectorial de Movilidad.")}
            </p>
            <div class="pt-shared-actions" style="margin-top:6px">
              <a href="${esc(oxmBanUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-black btn--xs">Leer análisis OXM sobre R-118 ↗</a>
            </div>
          </div>

          <details class="pt-api-details">
            <summary>Auditoría técnica GBFS / APIs VMP (${fmtInt(audit.opendata_gijon_vmp_datasets ?? 0)} datasets municipales)</summary>
            <div class="pt-transparency-stack">
              <div class="pt-api-row">
                <div class="pt-api-row__top">
                  <code class="mono pt-api-code">Hoppy · ${esc(hoppy.platform || "ATOM Mobility")}</code>
                  <span class="status-pill status-pill--amber">◆ Sin system_id Gijón</span>
                </div>
                <p class="pt-api-row__desc">
                  No figura en MobilityData ni en el sitemap español de Hoppy (solo Almería). Endpoint <code>/gbfs/gijon/v3.0/gbfs</code> responde HTTP 400 al exigir system_id numérico aún no publicado.
                </p>
              </div>
              <div class="pt-api-row">
                <div class="pt-api-row__top">
                  <code class="mono pt-api-code">Bird legacy GBFS v${esc(bird.gbfs_version || "2.3")}</code>
                  <span class="status-pill status-pill--gray">○ ${fmtInt(birdFind.vehicles_in_free_bike_status ?? 36)} veh. en nave</span>
                </div>
                <p class="pt-api-row__desc">
                  ${esc(birdFind.forensic_interpretation || "Los 36 vehículos remanentes (20 e-bikes + 16 patinetes) aparecen agrupados en el Polígono de Mora Garay, confirmando la retirada de calle durante el relevo a Hoppy.")}
                </p>
              </div>
            </div>
          </details>
        `;
      }
    }
  };

  window.OXM.TransporteController = TransporteController;
})();
