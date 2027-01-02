/* ============================================================================
   OXM — Main Application Bootstrap, Hash Router, Live Pulse, Sources & Views
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const VALID_TABS = [
    "pulso",
    "vision-cero",
    "transporte",
    "coche",
    "mapa",
    "analisis",
    "barrios",
    "prensa",
    "politicas"
  ];
  const DATA_VER = "20270101f";
  const DEFAULT_GBFS_STATUS_URL =
    "https://gbfs.omega.fifteen.eu/gbfs/3.0/gijon/en/station_status.json";

  const LIVE_ENDPOINTS = {
    openMeteo:
      "https://api.open-meteo.com/v1/forecast?latitude=43.5357&longitude=-5.6615&current=temperature_2m,wind_speed_10m,precipitation",
    sensorCommunity:
      "https://data.sensor.community/airrohr/v1/filter/box=43.49,-5.74,43.56,-5.60"
  };

  const TRANSPARENCY_META = {
    oficial_abierto: { label: "Oficial abierto", cls: "tbadge--abierto" },
    abierto: { label: "Abierto", cls: "tbadge--abierto" },
    oficial_pdf: { label: "Oficial PDF", cls: "tbadge--pdf" },
    pdf: { label: "PDF / Opaco", cls: "tbadge--pdf" },
    ciudadano_oxm: { label: "Ciudadano OXM", cls: "tbadge--ciudadano" },
    ciudadano: { label: "Cubierto por OXM", cls: "tbadge--ciudadano" },
    sin_dato: { label: "Sin dato oficial", cls: "tbadge--cerrado" },
    cerrado: { label: "Cerrado / Sin dato", cls: "tbadge--cerrado" }
  };

  const STATUS_META = {
    red: { symbol: "▲", label: "Alerta" },
    amber: { symbol: "◆", label: "Vigilancia" },
    green: { symbol: "●", label: "Favorable" },
    gray: { symbol: "○", label: "Opaco" },
    completado: { symbol: "✓", label: "Completado" },
    comprometido: { symbol: "◐", label: "Comprometido" },
    deficiencias: { symbol: "◆", label: "Deficiencias" },
    bloqueado: { symbol: "✕", label: "Bloqueado" },
    retroceso: { symbol: "▼", label: "Retroceso" }
  };

  const SOURCE_STATUS_META = {
    activo: { label: "Activo", cls: "status-pill--green", sym: "●" },
    rescate_kml: { label: "Rescate KML", cls: "status-pill--amber", sym: "◆" },
    curado: { label: "Serie curada", cls: "status-pill--teal", sym: "◐" }
  };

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

  function renderTransparencyBadge(key) {
    const info = TRANSPARENCY_META[key] || { label: key || "Dato", cls: "tbadge--cerrado" };
    return `<span class="tbadge ${info.cls}"><span class="tbadge__dot"></span>${esc(info.label)}</span>`;
  }

  async function fetchJson(path) {
    const res = await fetch(path);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} al cargar ${path}`);
    }
    return res.json();
  }

  async function fetchJsonWithTimeout(url, timeoutMs) {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        cache: "no-store",
        signal: controller ? controller.signal : undefined
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  // Shared 60s cached & deduplicated GijónBici GBFS 3.0 live fetcher (used by transporte.js & map.js)
  let gbfsSharedCache = null;
  let gbfsSharedInflight = null;

  window.OXM.fetchGijonBiciLive = function fetchGijonBiciLive(opts) {
    const forceRefresh = Boolean(opts && opts.forceRefresh);
    const url = (opts && opts.url) || DEFAULT_GBFS_STATUS_URL;
    const now = Date.now();

    if (!forceRefresh && gbfsSharedCache && now - gbfsSharedCache.fetchedAtMs < 60000) {
      return Promise.resolve(gbfsSharedCache);
    }
    if (!forceRefresh && gbfsSharedInflight) {
      return gbfsSharedInflight;
    }

    const req = fetchJsonWithTimeout(url, 5000)
      .then((json) => {
        const stations =
          (json && json.data && Array.isArray(json.data.stations)
            ? json.data.stations
            : null) || [];
        if (!stations.length) {
          throw new Error("Respuesta GBFS vacía");
        }
        const statusById = {};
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
          statusById[sid] = {
            station_id: sid,
            bikes: Number.isFinite(bikes) ? bikes : 0,
            docks: Number.isFinite(docks) ? docks : 0,
            is_renting: s.is_renting !== false && s.is_renting !== 0,
            is_returning: s.is_returning !== false && s.is_returning !== 0,
            is_installed: s.is_installed !== false && s.is_installed !== 0,
            last_reported: s.last_reported || null
          };
        });
        const updatedAt = new Date().toLocaleTimeString("es-ES", {
          hour: "2-digit",
          minute: "2-digit"
        });
        gbfsSharedCache = {
          statusById,
          updatedAt,
          fetchedAtMs: Date.now()
        };
        return gbfsSharedCache;
      })
      .finally(() => {
        if (gbfsSharedInflight === req) {
          gbfsSharedInflight = null;
        }
      });

    gbfsSharedInflight = req;
    return req;
  };

  const App = {
    datasets: null,
    activeTab: "pulso",
    policyFilter: "all",
    liveState: {
      meteo: { status: "loading", data: null },
      air: { status: "loading", data: null },
      updatedAt: null
    },

    async start() {
      this.bindNavigation();
      this.bindLiveRefresh();

      try {
        const [crashes, abandoned, speed, osm, barrios, metrics, qa, sources, syncStatus] = await Promise.all([
          fetchJson(`./data/crashes.geojson?v=${DATA_VER}`),
          fetchJson(`./data/abandoned.geojson?v=${DATA_VER}`),
          fetchJson(`./data/speed.geojson?v=${DATA_VER}`),
          fetchJson(`./data/osm_layers.geojson?v=${DATA_VER}`),
          fetchJson(`./data/barrios_summary.json?v=${DATA_VER}`),
          fetchJson(`./data/dashboard_metrics.json?v=${DATA_VER}`),
          fetchJson(`./data/qa_report.json?v=${DATA_VER}`).catch(() => null),
          fetchJson(`./data/sources.json?v=${DATA_VER}`).catch(() => null),
          fetchJson(`./data/sync_status.json?v=${DATA_VER}`).catch(() => null)
        ]);

        this.datasets = { crashes, abandoned, speed, osm, barrios, metrics, qa, sources, syncStatus };
      } catch (err) {
        console.error("Error cargando datos OXM:", err);
        this.hideLoader();
        const banner = document.getElementById("data-error-banner");
        const detail = document.getElementById("data-error-detail");
        if (banner) banner.hidden = false;
        if (detail) {
          const isLocalFile = window.location.protocol === "file:";
          const msg = err && err.message ? err.message : "Error de conexión";
          detail.textContent = isLocalFile
            ? `${msg}. Abre el directorio web/ mediante un servidor HTTP local (p. ej. python3 -m http.server).`
            : `${msg}. Comprueba tu conexión e inténtalo de nuevo recargando la página.`;
        }
        return;
      }

      const safeInit = (label, fn) => {
        try {
          fn();
        } catch (err) {
          console.error(`Error inicializando ${label}:`, err);
        }
      };

      safeInit("meta", () => this.hydrateMeta());
      safeInit("pulseKpis", () => this.renderPulseKpis());
      safeInit("myths", () => this.renderMyths());
      safeInit("policies", () => this.renderPolicies());
      safeInit("pmusTargets", () => this.renderPmusTargets());
      safeInit("transparency", () => this.renderTransparencyRadar());
      safeInit("sources", () => this.renderSourcesArchitecture());
      safeInit("qaReport", () => this.renderQaReport());

      safeInit("MapController", () => {
        if (window.OXM.MapController) window.OXM.MapController.init(this.datasets);
      });
      safeInit("ChartsController", () => {
        if (window.OXM.ChartsController) window.OXM.ChartsController.init(this.datasets);
      });
      safeInit("VisionCeroController", () => {
        if (window.OXM.VisionCeroController) window.OXM.VisionCeroController.init(this.datasets);
      });
      safeInit("TransporteController", () => {
        if (window.OXM.TransporteController) window.OXM.TransporteController.init(this.datasets);
      });
      safeInit("CocheController", () => {
        if (window.OXM.CocheController) window.OXM.CocheController.init(this.datasets);
      });
      safeInit("BarriosController", () => {
        if (window.OXM.BarriosController) window.OXM.BarriosController.init(this.datasets);
      });
      safeInit("PrensaController", () => {
        if (window.OXM.PrensaController) window.OXM.PrensaController.init();
      });

      this.hideLoader();
      safeInit("router", () => this.handleHashChange());

      // Non-blocking browser-side real-time telemetry (Open-Meteo + Sensor.Community)
      this.fetchLivePulse();
    },

    hideLoader() {
      const loader = document.getElementById("global-loader");
      if (loader) loader.hidden = true;
    },

    hydrateMeta() {
      const meta = (this.datasets.metrics && this.datasets.metrics.meta) || {};
      const updated = document.getElementById("meta-updated");
      if (updated && meta.generated_at) {
        updated.textContent = `Actualizado · ${meta.generated_at}`;
      }
      const lic = document.getElementById("footer-license");
      if (lic && meta.license) {
        lic.textContent = `Datos abiertos · ${meta.license}`;
      }
    },

    /* ----------------------------------------------------------------------
       Hash Router & Tab Switching
       ---------------------------------------------------------------------- */
    bindNavigation() {
      const mobileBtn = document.getElementById("btn-mobile-nav");
      const mainNav = document.getElementById("main-nav");
      const closeMobileNav = () => {
        if (mainNav) mainNav.classList.remove("is-open");
        if (mobileBtn) {
          mobileBtn.setAttribute("aria-expanded", "false");
          const lbl = mobileBtn.querySelector(".mobile-nav-toggle__label");
          if (lbl) lbl.textContent = "Menú ☰";
        }
      };
      this.closeMobileNav = closeMobileNav;

      if (mobileBtn && mainNav) {
        mobileBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          const willOpen = !mainNav.classList.contains("is-open");
          mainNav.classList.toggle("is-open", willOpen);
          mobileBtn.setAttribute("aria-expanded", String(willOpen));
          const lbl = mobileBtn.querySelector(".mobile-nav-toggle__label");
          if (lbl) lbl.textContent = willOpen ? "Cerrar ✕" : "Menú ☰";
        });
        document.addEventListener("click", (e) => {
          if (!mainNav.classList.contains("is-open")) return;
          if (!e.target.closest(".site-header")) closeMobileNav();
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape" && mainNav.classList.contains("is-open")) {
            closeMobileNav();
          }
        });
      }

      document.querySelectorAll(".nav-tab[data-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          closeMobileNav();
          this.navigateTo(btn.dataset.tab);
        });
      });

      document.addEventListener("click", (e) => {
        const jump = e.target.closest("[data-goto-tab]");
        if (!jump) return;
        closeMobileNav();
        this.navigateTo(jump.dataset.gotoTab, jump.dataset.gotoParam || null);
      });

      window.addEventListener("hashchange", () => this.handleHashChange());

      // Expose global navigation helper for map & charts modules
      window.OXM.navigateTo = (tab, param) => this.navigateTo(tab, param);
    },

    navigateTo(tab, param) {
      let rawTab = String(tab || "pulso").replace(/^#/, "");
      let resolvedParam = param;
      if (!resolvedParam && rawTab.includes("/")) {
        const parts = rawTab.split("/");
        rawTab = parts[0];
        resolvedParam = parts.slice(1).join("/");
      }
      const cleanTab = VALID_TABS.includes(rawTab) ? rawTab : "pulso";
      const targetHash = resolvedParam ? `#${cleanTab}/${resolvedParam}` : `#${cleanTab}`;
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      } else {
        this.activateTab(cleanTab, resolvedParam);
      }
    },

    handleHashChange() {
      const raw = (window.location.hash || "#pulso").replace(/^#/, "");
      const [tabPart, ...rest] = raw.split("/");
      const param = rest.join("/") || null;
      const tab = VALID_TABS.includes(tabPart) ? tabPart : "pulso";
      this.activateTab(tab, param);
    },

    activateTab(tab, param) {
      this.activeTab = tab;
      if (this.closeMobileNav) this.closeMobileNav();
      if (tab !== "mapa" && window.OXM.MapController && typeof window.OXM.MapController.setFullscreen === "function") {
        window.OXM.MapController.setFullscreen(false);
      }

      let activeLabel = "";
      document.querySelectorAll(".nav-tab[data-tab]").forEach((btn) => {
        const isCurrent = btn.dataset.tab === tab;
        btn.classList.toggle("is-active", isCurrent);
        btn.setAttribute("aria-selected", String(isCurrent));
        if (isCurrent) activeLabel = btn.textContent.trim();
      });
      const mobileCur = document.getElementById("mobile-nav-current");
      if (mobileCur && activeLabel) mobileCur.textContent = activeLabel;

      VALID_TABS.forEach((t) => {
        const sec = document.getElementById(`view-${t}`);
        if (sec) sec.hidden = t !== tab;
      });

      window.scrollTo({ top: 0, behavior: "instant" });

      if (window.OXM.Analytics && typeof window.OXM.Analytics.trackTab === "function") {
        window.OXM.Analytics.trackTab(tab, param);
      }

      if (!this.datasets) return;

      if (tab === "pulso") {
        setTimeout(() => {
          window.OXM.MapController.resize();
          window.OXM.ChartsController.resizeAll();
        }, 50);
      } else if (tab === "vision-cero") {
        if (window.OXM.VisionCeroController) {
          window.OXM.VisionCeroController.ensureCharts();
        }
        setTimeout(() => window.OXM.ChartsController.resizeAll(), 60);
      } else if (tab === "transporte") {
        if (window.OXM.TransporteController) {
          window.OXM.TransporteController.ensureActivated(param);
        }
        setTimeout(() => window.OXM.ChartsController.resizeAll(), 60);
      } else if (tab === "coche") {
        if (window.OXM.CocheController) {
          window.OXM.CocheController.ensureCharts();
        }
        setTimeout(() => window.OXM.ChartsController.resizeAll(), 60);
      } else if (tab === "mapa") {
        window.OXM.MapController.ensureMainMap();
        if (param) {
          if (param.startsWith("barrio:")) {
            window.OXM.MapController.focusBarrio(param.slice(7));
          } else if (param.startsWith("gijonbici:")) {
            window.OXM.MapController.focusGijonBici(param.slice(10));
          } else {
            window.OXM.MapController.setPreset(param);
          }
        }
        setTimeout(() => window.OXM.MapController.resize(), 80);
      } else if (tab === "analisis") {
        window.OXM.ChartsController.ensureAnalysisCharts();
        if (param && typeof window.OXM.ChartsController.setTopic === "function") {
          window.OXM.ChartsController.setTopic(param);
        }
        setTimeout(() => window.OXM.ChartsController.resizeAll(), 60);
      } else if (tab === "barrios") {
        if (param) {
          window.OXM.BarriosController.selectBarrio(param, false);
        }
        setTimeout(() => window.OXM.BarriosController.resizeChart(), 60);
      } else if (tab === "prensa") {
        if (window.OXM.PrensaController) {
          window.OXM.PrensaController.ensureLoaded();
        }
      }
    },

    /* ----------------------------------------------------------------------
       LIVE PULSE: Open-Meteo Gijón + Sensor.Community Gijón
       ---------------------------------------------------------------------- */
    bindLiveRefresh() {
      const btn = document.getElementById("btn-refresh-live");
      if (btn) {
        btn.addEventListener("click", () => this.fetchLivePulse());
      }
    },

    async fetchLivePulse() {
      const sources = (this.datasets && this.datasets.sources && this.datasets.sources.realtime) || [];
      const meteoSrc = sources.find((s) => s.id === "open-meteo-gijon");
      const airSrc = sources.find((s) => s.id === "sensor-community-gijon");
      const meteoUrl = (meteoSrc && meteoSrc.endpoint) || LIVE_ENDPOINTS.openMeteo;
      const airUrl = (airSrc && airSrc.endpoint) || LIVE_ENDPOINTS.sensorCommunity;

      this.liveState = {
        meteo: { status: "loading", data: null },
        air: { status: "loading", data: null },
        updatedAt: null
      };
      this.renderLivePulse();

      const meteoPromise = fetchJsonWithTimeout(meteoUrl, 4500)
        .then((json) => {
          const cur = json && json.current ? json.current : null;
          if (!cur || typeof cur.temperature_2m !== "number") {
            throw new Error("Respuesta meteorológica incompleta");
          }
          this.liveState.meteo = {
            status: "ok",
            data: {
              temp: cur.temperature_2m,
              wind: cur.wind_speed_10m,
              rain: cur.precipitation,
              time: cur.time || ""
            }
          };
        })
        .catch(() => {
          this.liveState.meteo = { status: "offline", data: null };
        });

      const airPromise = fetchJsonWithTimeout(airUrl, 5500)
        .then((rows) => {
          if (!Array.isArray(rows)) {
            throw new Error("Formato de sensores no válido");
          }
          const sensorIds = new Set();
          const pm25Vals = [];
          const pm10Vals = [];

          rows.forEach((item) => {
            if (item && item.sensor && item.sensor.id !== undefined) {
              sensorIds.add(item.sensor.id);
            }
            const vals = (item && Array.isArray(item.sensordatavalues) && item.sensordatavalues) || [];
            vals.forEach((v) => {
              const num = Number(v.value);
              if (!Number.isFinite(num) || num < 0 || num > 500) return;
              if (v.value_type === "P2") pm25Vals.push(num);
              if (v.value_type === "P1") pm10Vals.push(num);
            });
          });

          const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
          this.liveState.air = {
            status: sensorIds.size ? "ok" : "empty",
            data: {
              sensors: sensorIds.size,
              pm25: avg(pm25Vals),
              pm10: avg(pm10Vals)
            }
          };
        })
        .catch(() => {
          this.liveState.air = { status: "offline", data: null };
        });

      await Promise.all([meteoPromise, airPromise]);
      const now = new Date();
      this.liveState.updatedAt = now.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
      this.renderLivePulse();
    },

    renderLivePulse() {
      const { meteo, air, updatedAt } = this.liveState;
      const anyLive = meteo.status === "ok" || air.status === "ok";

      // 1. Subtle strip on #pulso
      const stripDot = document.getElementById("pulso-live-dot");
      const stripMetrics = document.getElementById("pulso-live-metrics");
      if (stripDot) {
        stripDot.classList.toggle("live-dot--muted", !anyLive);
      }
      if (stripMetrics) {
        const chips = [];
        if (meteo.status === "ok" && meteo.data) {
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">Temp</span> <span class="live-chip__v">${meteo.data.temp.toFixed(1).replace(".", ",")} °C</span></span>`
          );
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">Viento</span> <span class="live-chip__v">${Math.round(meteo.data.wind)} km/h</span></span>`
          );
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">Lluvia</span> <span class="live-chip__v">${Number(meteo.data.rain || 0).toFixed(1).replace(".", ",")} mm</span></span>`
          );
        } else if (meteo.status === "loading") {
          chips.push(`<span class="live-chip"><span class="live-chip__k">Open-Meteo</span> <span class="live-chip__v">Cargando…</span></span>`);
        }

        if (air.status === "ok" && air.data) {
          const pm25Txt = air.data.pm25 !== null ? `${air.data.pm25.toFixed(1).replace(".", ",")} µg/m³` : "—";
          const pm10Txt = air.data.pm10 !== null ? `${air.data.pm10.toFixed(1).replace(".", ",")} µg/m³` : "—";
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">PM2.5</span> <span class="live-chip__v">${pm25Txt}</span></span>`
          );
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">PM10</span> <span class="live-chip__v">${pm10Txt}</span></span>`
          );
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">Sensores Gijón</span> <span class="live-chip__v">${air.data.sensors} activos</span></span>`
          );
        } else if (air.status === "empty") {
          chips.push(`<span class="live-chip"><span class="live-chip__k">Sensor.Community</span> <span class="live-chip__v">0 sensores activos ahora</span></span>`);
        } else if (air.status === "loading") {
          chips.push(`<span class="live-chip"><span class="live-chip__k">Sensor.Community</span> <span class="live-chip__v">Cargando…</span></span>`);
        }

        if (!chips.length) {
          chips.push(
            `<span class="live-chip"><span class="live-chip__k">Modo local / offline</span> <span class="live-chip__v">Sensores en vivo disponibles con conexión</span></span>`
          );
        }

        if (updatedAt && anyLive) {
          chips.push(
            `<span class="live-chip" style="background:transparent;box-shadow:none;padding-right:0"><span class="live-chip__k">Actualizado ${esc(updatedAt)}</span></span>`
          );
        }

        stripMetrics.innerHTML = chips.join("");
      }

      // 2. Detailed live cards in #politicas
      const grid = document.getElementById("politicas-live-grid");
      if (grid) {
        const meteoBadge =
          meteo.status === "ok"
            ? `<span class="status-pill status-pill--green">● En directo</span>`
            : meteo.status === "loading"
              ? `<span class="status-pill status-pill--gray">○ Consultando</span>`
              : `<span class="status-pill status-pill--gray">○ Offline / fallback</span>`;

        const airBadge =
          air.status === "ok"
            ? `<span class="status-pill status-pill--green">● ${air.data.sensors} sensores activos</span>`
            : air.status === "empty"
              ? `<span class="status-pill status-pill--amber">◆ Sin lecturas recientes</span>`
              : air.status === "loading"
                ? `<span class="status-pill status-pill--gray">○ Consultando</span>`
                : `<span class="status-pill status-pill--gray">○ Offline / fallback</span>`;

        grid.innerHTML = `
          <article class="live-card">
            <div class="card__head" style="margin-bottom:0">
              <h3 class="card__title">Meteorología (Open-Meteo)</h3>
              ${meteoBadge}
            </div>
            <div class="live-card__stats">
              <div class="live-card__stat">
                <span class="live-card__stat-k">Temperatura</span>
                <div class="live-card__stat-v mono">${meteo.status === "ok" ? `${meteo.data.temp.toFixed(1).replace(".", ",")} °C` : "—"}</div>
              </div>
              <div class="live-card__stat">
                <span class="live-card__stat-k">Viento</span>
                <div class="live-card__stat-v mono">${meteo.status === "ok" ? `${Math.round(meteo.data.wind)} km/h` : "—"}</div>
              </div>
              <div class="live-card__stat">
                <span class="live-card__stat-k">Lluvia</span>
                <div class="live-card__stat-v mono">${meteo.status === "ok" ? `${Number(meteo.data.rain || 0).toFixed(1).replace(".", ",")} mm` : "—"}</div>
              </div>
            </div>
          </article>

          <article class="live-card">
            <div class="card__head" style="margin-bottom:0">
              <h3 class="card__title">Aire ciudadano (Sensor.Community)</h3>
              ${airBadge}
            </div>
            <div class="live-card__stats">
              <div class="live-card__stat">
                <span class="live-card__stat-k">PM2.5</span>
                <div class="live-card__stat-v mono">${air.status === "ok" && air.data.pm25 !== null ? `${air.data.pm25.toFixed(1).replace(".", ",")}` : "—"} <span style="font-size:0.72rem;font-weight:400;color:#52525B">µg/m³</span></div>
              </div>
              <div class="live-card__stat">
                <span class="live-card__stat-k">PM10</span>
                <div class="live-card__stat-v mono">${air.status === "ok" && air.data.pm10 !== null ? `${air.data.pm10.toFixed(1).replace(".", ",")}` : "—"} <span style="font-size:0.72rem;font-weight:400;color:#52525B">µg/m³</span></div>
              </div>
              <div class="live-card__stat">
                <span class="live-card__stat-k">Sensores</span>
                <div class="live-card__stat-v mono">${air.status === "ok" ? air.data.sensors : air.status === "empty" ? "0" : "—"}</div>
              </div>
            </div>
          </article>
        `;
      }
    },

    /* ----------------------------------------------------------------------
       VIEW 01: Pulso KPIs & Myths vs Evidence
       ---------------------------------------------------------------------- */
    renderPulseKpis() {
      const grid = document.getElementById("pulse-kpi-grid");
      const kpis = (this.datasets.metrics && this.datasets.metrics.pulse_kpis) || [];
      if (!grid) return;

      const kpiParamMap = {
        "caminar-aceras": "caminar",
        "ruido-viario": "ruido",
        "bici-gijonbici": "bici",
        "velocidad-radar": "seguridad"
      };

      grid.innerHTML = kpis
        .map((k) => {
          const st = k.status || "gray";
          const sm = STATUS_META[st] || STATUS_META.gray;
          const targetTab = (k.link_tab || "analisis").replace(/^#/, "");
          const targetParam = k.link_param || kpiParamMap[k.id] || "";
          const microNote = k.short_note || "";
          return `
          <button type="button" class="kpi-card kpi-card--${esc(st)}" data-goto-tab="${esc(targetTab)}"${targetParam ? ` data-goto-param="${esc(targetParam)}"` : ""}>
            <div class="kpi-card__top">
              <div class="kpi-card__label-wrap">
                <span class="kpi-dot" aria-hidden="true"></span>
                <span class="kpi-card__label">${esc(k.label)}</span>
              </div>
              ${renderTransparencyBadge(k.transparency)}
            </div>
            <div class="kpi-card__value-row">
              <span class="kpi-card__value mono">${esc(k.value)}</span>
              ${k.unit ? `<span class="kpi-card__unit mono">${esc(k.unit)}</span>` : ""}
            </div>
            <div class="kpi-card__delta kpi-card__delta--${esc(st)} mono">
              <span aria-hidden="true">${sm.symbol}</span>
              <span>${esc(k.delta || "")}</span>
            </div>
            ${microNote ? `<p class="kpi-card__micro">${esc(microNote)}</p>` : ""}
          </button>`;
        })
        .join("");
    },

    renderMyths() {
      const grid = document.getElementById("myths-grid");
      const items = (this.datasets.metrics && this.datasets.metrics.myths_vs_evidence) || [];
      if (!grid) return;

      grid.innerHTML = items
        .map((m) => {
          const tab = (m.action_tab || "analisis").replace(/^#/, "");
          const mythClean = String(m.myth || "").replace(/^«|»$/g, "");
          return `
          <article class="myth-card">
            <p class="myth-card__myth"><strong>Mito habitual</strong>«${esc(mythClean)}»</p>
            <div class="myth-card__stat mono">${esc(m.stat)}</div>
            <h3 class="myth-card__reality">${esc(m.reality)}</h3>
            <p class="myth-card__detail">${esc(m.detail)}</p>
            <div class="myth-card__foot">
              <button type="button" class="btn-link mono" data-goto-tab="${esc(tab)}">Ver evidencia →</button>
            </div>
          </article>`;
        })
        .join("");
    },

    /* ----------------------------------------------------------------------
       VIEW 06: Políticas, PMUS, Transparencia, Sources & QA
       ---------------------------------------------------------------------- */
    renderPolicies() {
      const filterGroup = document.getElementById("policy-status-filters");
      const policies = (this.datasets.metrics && this.datasets.metrics.policies) || [];

      if (filterGroup) {
        const counts = { all: policies.length };
        policies.forEach((p) => {
          const st = (p.status || "").toLowerCase();
          counts[st] = (counts[st] || 0) + 1;
        });

        filterGroup.querySelectorAll("[data-policy-status]").forEach((btn) => {
          const st = btn.dataset.policyStatus;
          const base = btn.textContent.replace(/\s*\(\d+\)$/, "");
          btn.textContent = `${base} (${counts[st] || 0})`;
        });

        filterGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-policy-status]");
          if (!btn) return;
          this.policyFilter = btn.dataset.policyStatus;
          filterGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          this.paintPoliciesGrid();
        });
      }

      this.paintPoliciesGrid();
    },

    paintPoliciesGrid() {
      const grid = document.getElementById("policies-grid");
      const policies = (this.datasets.metrics && this.datasets.metrics.policies) || [];
      if (!grid) return;

      const filtered = policies.filter(
        (p) => this.policyFilter === "all" || (p.status || "").toLowerCase() === this.policyFilter
      );

      if (!filtered.length) {
        grid.innerHTML = `<p class="section-sub">No hay políticas registradas bajo este filtro.</p>`;
        return;
      }

      grid.innerHTML = filtered
        .map((p) => {
          const st = (p.status || "deficiencias").toLowerCase();
          const sm = STATUS_META[st] || { symbol: "●", label: st };
          const url = safeUrl(p.oxm_url);
          return `
          <article class="policy-card">
            <div class="policy-card__top">
              <span class="status-pill status-pill--${esc(st)}">${sm.symbol} ${esc(sm.label)}</span>
              <span class="tag">${esc(p.pillar || "Movilidad")}</span>
            </div>
            <h3 class="policy-card__title">${esc(p.title)}</h3>
            <p class="policy-card__summary">${esc(p.summary)}</p>
            <div class="policy-card__meta mono">
              ${p.date ? `<span>${esc(p.date)}</span>` : ""}
              ${p.signatures_or_budget ? `<span>· ${esc(p.signatures_or_budget)}</span>` : ""}
              ${p.barrio ? `<span>· ${esc(p.barrio)}</span>` : ""}
            </div>
            <div class="policy-card__foot">
              ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Leer análisis en oxm.es ↗</a>` : `<span class="mono" style="color:#52525B">Seguimiento OXM</span>`}
            </div>
          </article>`;
        })
        .join("");
    },

    renderPmusTargets() {
      const grid = document.getElementById("pmus-targets-grid");
      const targets = (this.datasets.metrics && this.datasets.metrics.pmus_targets) || [];
      if (!grid) return;

      grid.innerHTML = targets
        .map((t) => {
          const trendText = String(t.trend || t.current_status || "").toLowerCase();
          let fillCls = "pmus-bar-fill--amber";
          let statusCls = "amber";
          let pct = 45;
          if (/cumpl|en marcha|positivo|avanz|verde|favorable/.test(trendText)) {
            fillCls = "pmus-bar-fill--green";
            statusCls = "green";
            pct = 72;
          } else if (/retroces|estanc|bloque|rojo|empeor|incumpl|lento|crític|critic/.test(trendText)) {
            fillCls = "pmus-bar-fill--red";
            statusCls = "red";
            pct = 20;
          }
          if (typeof t.progress_pct === "number") {
            pct = Math.max(6, Math.min(100, t.progress_pct));
          }

          return `
          <article class="pmus-card">
            <div class="pmus-card__head">
              <h3 class="pmus-card__metric">${esc(t.metric)}</h3>
              <span class="status-pill status-pill--${statusCls}">${esc(t.trend || "Seguimiento")}</span>
            </div>
            <div class="pmus-bar-track" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100">
              <div class="pmus-bar-fill ${fillCls}" style="width:${pct}%"></div>
            </div>
            <div class="pmus-card__nums mono">
              <span>Base: <strong>${esc(t.baseline)}</strong></span>
              <span>Meta 2032: <strong>${esc(t.target_2032)}</strong></span>
            </div>
            <p class="card__note" style="margin:0">${esc(t.current_status)}</p>
          </article>`;
        })
        .join("");
    },

    renderTransparencyRadar() {
      const tbody = document.getElementById("transparency-table-body");
      const rows = (this.datasets.metrics && this.datasets.metrics.transparency_radar) || [];
      if (!tbody) return;

      tbody.innerHTML = rows
        .map(
          (r) => `
        <tr>
          <td><strong>${esc(r.dataset)}</strong></td>
          <td class="mono" style="font-size:0.78rem">${esc(r.category)}</td>
          <td>${renderTransparencyBadge(r.status)}</td>
          <td>${esc(r.owner)}</td>
          <td style="color:#52525B">${esc(r.gap_note)}</td>
        </tr>`
        )
        .join("");
    },

    renderSourcesArchitecture() {
      const grid = document.getElementById("sources-tiers-grid");
      if (!grid) return;

      const src = this.datasets.sources;
      const tierMeta = [
        { key: "realtime", badge: "Tiempo real", badgeCls: "status-pill--green", title: "Tiempo real (navegador)" },
        { key: "frequent_auto", badge: "Diario automático", badgeCls: "status-pill--teal", title: "Diario / 1 clic (Actions)" },
        { key: "curated_periodic", badge: "Periódico / Anual", badgeCls: "status-pill--gray", title: "Periódico y curado" }
      ];

      if (!src) {
        grid.innerHTML = `<p class="section-sub">Archivo <code>sources.json</code> no encontrado en <code>web/data/</code>.</p>`;
        return;
      }

      const tiersById = new Map();
      (src.tiers || []).forEach((t) => tiersById.set(t.id, t));

      grid.innerHTML = tierMeta
        .map((tm) => {
          const tInfo = tiersById.get(tm.key) || {};
          const items = Array.isArray(src[tm.key]) ? src[tm.key] : [];
          return `
          <div class="source-tier-col">
            <div class="source-tier-head">
              <h3 class="source-tier-title">${esc(tInfo.label || tm.title)}</h3>
              <span class="status-pill ${tm.badgeCls}">${esc(tm.badge)}</span>
            </div>
            ${tInfo.description ? `<p class="card__note" style="margin:0;font-size:0.8rem">${esc(tInfo.description)}</p>` : ""}
            <div class="source-item-list">
              ${items
                .map((item) => {
                  const st = SOURCE_STATUS_META[item.status] || { label: item.status || "Activo", cls: "status-pill--gray", sym: "●" };
                  const url = safeUrl(item.endpoint);
                  return `
                  <article class="source-item">
                    <div class="source-item__top">
                      <span class="source-item__name">${esc(item.name)}</span>
                      <span class="status-pill ${st.cls}">${st.sym} ${esc(st.label)}</span>
                    </div>
                    <p class="source-item__desc">${esc(item.how_to_update || item.provider || "")}</p>
                    <div class="source-item__meta mono">
                      <span>${esc(item.frequency || "")}</span>
                      ${item.license ? `<span>· ${esc(item.license)}</span>` : ""}
                      ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Fuente ↗</a>` : ""}
                    </div>
                  </article>`;
                })
                .join("")}
            </div>
          </div>`;
        })
        .join("");
    },

    renderQaReport() {
      const qa = this.datasets.qa || {};
      const genEl = document.getElementById("qa-generated-at");
      if (genEl && qa.generated_at) {
        genEl.textContent = `Última ejecución ETL: ${qa.generated_at}`;
      }

      const strip = document.getElementById("qa-metrics-strip");
      if (strip) {
        const cards = [
          { k: "Siniestros válidos", v: `${qa.crashes_valid ?? "—"} / ${qa.crashes_raw ?? "—"}`, sub: `${qa.crashes_geocoded ?? "—"} geocodificados` },
          { k: "Vehículos abandonados", v: qa.abandoned_total ?? "—", sub: "Mapa OUM limpio" },
          { k: "Matrículas RGPD", v: qa.plates_redacted ?? "—", sub: "Anonimizadas en ETL" },
          { k: "Fotos a HTTPS", v: qa.http_photos_upgraded ?? "—", sub: "URLs actualizadas" },
          { k: "Puntos radar", v: qa.speed_points_rescued ?? "—", sub: "Mediciones Bushnell" }
        ];
        strip.innerHTML = cards
          .map(
            (c) => `
          <div class="mini-stat" style="background:#FFFFFF">
            <span class="mini-stat__k">${esc(c.k)}</span>
            <div class="mini-stat__v mono">${esc(c.v)}</div>
            <span class="mini-stat__sub mono">${esc(c.sub)}</span>
          </div>`
          )
          .join("");
      }

      const fixesEl = document.getElementById("qa-fixes-list");
      if (fixesEl) {
        const fixes = qa.fixes_applied || [];
        fixesEl.innerHTML = fixes.length
          ? fixes.map((f) => `<li>${esc(f)}</li>`).join("")
          : "<li>No se registraron correcciones pendientes.</li>";
      }

      const warnEl = document.getElementById("qa-warnings-list");
      if (warnEl) {
        const warnings = qa.warnings || [];
        warnEl.innerHTML = warnings.length
          ? warnings.map((w) => `<li>${esc(w)}</li>`).join("")
          : "<li>Sin avisos críticos en la última compilación.</li>";
      }
    }
  };

  document.addEventListener("DOMContentLoaded", () => App.start());
})();
