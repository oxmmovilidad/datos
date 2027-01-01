/* ============================================================================
   OXM — Apache ECharts Controller & Editorial Data Exports (PNG / CSV)
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const FONT_SANS = '"DM Sans", sans-serif';
  const FONT_MONO = '"IBM Plex Mono", monospace';

  const COLORS = {
    lime: "#BEFF5E",
    limeBright: "#9DFF20",
    olive: "#243D08",
    track: "#EDF2E4",
    noise: "#BE123C",
    ink: "#000000",
    muted: "#52525B",
    border: "rgba(0, 0, 0, 0.06)",
    axis: "rgba(0, 0, 0, 0.14)",
    forest: "#345C00",
    teal: "#0F766E",
    red: "#DC2626",
    amber: "#D97706",
    orange: "#EA580C",
    gray: "#A1A1AA",
    lightGray: "#D4D4D8"
  };

  const BASE_TOOLTIP = {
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

  const FALLBACK_DGT_SERIES = {
    rows: [
      { year: 2023, dgt_victims_crashes: 549, dgt_urban_crashes: null, press_news: 75, oxm_sheet_crashes: 69, press_coverage_pct: 13.7, yoy_dgt_pct: null, yoy_press_pct: null, consolidated: true },
      { year: 2024, dgt_victims_crashes: 588, dgt_urban_crashes: 517, press_news: 95, oxm_sheet_crashes: 89, press_coverage_pct: 16.2, yoy_dgt_pct: 7.1, yoy_press_pct: 26.7, consolidated: true },
      { year: 2025, dgt_victims_crashes: 676, dgt_urban_crashes: null, press_news: 77, oxm_sheet_crashes: 74, press_coverage_pct: 11.4, yoy_dgt_pct: 15.0, yoy_press_pct: -18.9, consolidated: true },
      { year: 2026, dgt_victims_crashes: null, dgt_urban_crashes: null, press_news: 111, oxm_sheet_crashes: 112, press_coverage_pct: null, yoy_dgt_pct: null, yoy_press_pct: 44.2, consolidated: false }
    ],
    summary: {
      latest_dgt_year: 2025,
      latest_dgt_crashes: 676,
      delta_24_25_pct: 15.0,
      delta_23_25_pct: 23.1,
      press_2026: 111,
      delta_press_25_26_pct: 44.2,
      note: "Serie consolidada DGT (total término municipal de Gijón, vías urbanas e interurbanas). En 2026 aún sin datos consolidados DGT (111 noticias en prensa, +44,2 % sobre 2025)."
    }
  };

  const FALLBACK_DGT_2025_CONTEXT = {
    year: 2025,
    spain_urban: {
      victims_crashes: 67616,
      fatalities: 496,
      vru_fatalities_pct: 81,
      hospitalized: 5034
    },
    asturias: {
      total_fatalities: 41,
      urban_fatalities: 10,
      urban_pedestrian_fatalities: 9,
      urban_pedestrian_share_pct: 90.0
    }
  };

  const FALLBACK_CAMINAR = {
    meta: {
      n_survey: 212,
      n_inventory: 101,
      own_pieces: 74,
      collab_pieces: 27,
      min_sidewalk_m: 1.8
    },
    ratings: [
      { indicator: "Ciudad amigable", mean: 2.74, fail_pct: 36.3, pass_pct: 17.9 },
      { indicator: "Seguridad al cruzar", mean: 2.98, fail_pct: 29.7, pass_pct: 31.1 },
      { indicator: "Aceras y espacios", mean: 2.61, fail_pct: 44.8, pass_pct: 16.0 }
    ],
    questions: {
      crossing_problems: [
        { label: "Ubicación o falta de pasos", count: 64, pct: 30.2 },
        { label: "Semáforos y esperas", count: 42, pct: 19.8 },
        { label: "Visibilidad", count: 41, pct: 19.3 },
        { label: "Miedo o exceso de tráfico", count: 41, pct: 19.3 },
        { label: "Velocidad", count: 34, pct: 16.0 },
        { label: "Coches que no ceden", count: 17, pct: 8.0 },
        { label: "Respeto", count: 16, pct: 7.5 },
        { label: "Bicis y patinetes", count: 11, pct: 5.2 }
      ],
      improvements: [
        { label: "Aceras más anchas y libres", count: 95, pct: 44.8 },
        { label: "Peatonalizar y pacificar", count: 89, pct: 42.0 },
        { label: "Arbolado, sombra y bancos", count: 32, pct: 15.1 },
        { label: "Pasos y cruces", count: 25, pct: 11.8 },
        { label: "Velocidad y sanciones", count: 20, pct: 9.4 },
        { label: "Aparcamiento", count: 19, pct: 9.0 },
        { label: "Bici y patinetes", count: 18, pct: 8.5 },
        { label: "Educación y participación", count: 15, pct: 7.1 },
        { label: "Transporte público", count: 14, pct: 6.6 },
        { label: "Limpieza y mantenimiento", count: 14, pct: 6.6 },
        { label: "Terrazas", count: 11, pct: 5.2 }
      ],
      barriers: [
        { label: "Distancia", count: 134, pct: 63.2 },
        { label: "Clima", count: 68, pct: 32.1 },
        { label: "Prisa o falta de tiempo", count: 37, pct: 17.5 },
        { label: "Alternativa en coche o bici", count: 26, pct: 12.3 },
        { label: "Aceras o ruta insegura", count: 23, pct: 10.8 },
        { label: "Transporte público", count: 20, pct: 9.4 },
        { label: "Ninguna", count: 12, pct: 5.7 },
        { label: "Carga o bultos", count: 9, pct: 4.2 }
      ],
      destinations: [
        { label: "Compras", count: 129, pct: 60.8 },
        { label: "Ocio y paseo", count: 74, pct: 34.9 },
        { label: "Trabajo", count: 47, pct: 22.2 },
        { label: "Colegio y estudios", count: 20, pct: 9.4 },
        { label: "Todo", count: 17, pct: 8.0 },
        { label: "Transporte", count: 7, pct: 3.3 },
        { label: "Familia y cuidados", count: 6, pct: 2.8 },
        { label: "Salud", count: 4, pct: 1.9 }
      ],
      benefits: [
        { label: "Salud y ejercicio", count: 114, pct: 53.8 },
        { label: "Medio ambiente", count: 54, pct: 25.5 },
        { label: "Rapidez", count: 37, pct: 17.5 },
        { label: "Comodidad y cercanía", count: 21, pct: 9.9 },
        { label: "Disfrute", count: 19, pct: 9.0 },
        { label: "Ahorro", count: 18, pct: 8.5 },
        { label: "Sociabilidad", count: 17, pct: 8.0 },
        { label: "Tranquilidad", count: 16, pct: 7.5 },
        { label: "Independencia", count: 9, pct: 4.2 }
      ]
    },
    instagram_inventory: {
      by_axis: [
        { axis: "Eje 2 · Aceras", own: 28, collab: 7, total: 35, pct: 34.7 },
        { axis: "Eje 5 · Espacio público", own: 20, collab: 11, total: 31, pct: 30.7 },
        { axis: "Eje 1 · Seguridad", own: 14, collab: 7, total: 21, pct: 20.8 },
        { axis: "Eje 4 · Infancia y cuidados", own: 10, collab: 2, total: 12, pct: 11.9 },
        { axis: "Eje 3 · Proximidad", own: 2, collab: 0, total: 2, pct: 2.0 }
      ],
      by_type: [
        { type: "Denuncia", count: 64, pct: 63.4 },
        { type: "Propuesta", count: 16, pct: 15.8 },
        { type: "Actividad", count: 9, pct: 8.9 },
        { type: "Celebración / positivo", count: 5, pct: 5.0 },
        { type: "Dato / análisis", count: 4, pct: 4.0 },
        { type: "Otro", count: 3, pct: 3.0 }
      ]
    }
  };

  const FALLBACK_NOISE = {
    meta: {
      year: 2022,
      url: "https://www.gijon.es/es/publicaciones/mapa-del-ruido-2022",
      total_pop: 272664,
      who_day_db: 53,
      who_night_db: 45,
      legal_day_db: 65,
      legal_night_db: 55,
      urban_streets_over_limit_pct: 90
    },
    summary: {
      over_55_lden_pop: 170585,
      over_55_lden_pct: 62.6,
      over_50_lnight_pop: 113201,
      over_50_lnight_pct: 41.5
    },
    lden_bands: [
      { band: "< 50 dB", pop: 67581, pct: 24.79, level: "safe" },
      { band: "50–55 dB", pop: 34498, pct: 12.65, level: "who_warn" },
      { band: "55–60 dB", pop: 67447, pct: 24.74, level: "above_who" },
      { band: "60–65 dB", pop: 99964, pct: 36.66, level: "high" },
      { band: "65–70 dB", pop: 3160, pct: 1.16, level: "over_legal" },
      { band: "70–75 dB", pop: 0, pct: 0.0, level: "over_legal" },
      { band: "> 75 dB", pop: 14, pct: 0.01, level: "critical" }
    ],
    lnight_bands: [
      { band: "< 50 dB", pop: 159464, pct: 58.48, level: "who_warn" },
      { band: "50–55 dB", pop: 107361, pct: 39.37, level: "above_who" },
      { band: "55–60 dB", pop: 4750, pct: 1.74, level: "over_legal" },
      { band: "60–65 dB", pop: 407, pct: 0.15, level: "over_legal" },
      { band: "65–70 dB", pop: 683, pct: 0.25, level: "critical" },
      { band: "70–75 dB", pop: 0, pct: 0.0, level: "critical" },
      { band: "> 75 dB", pop: 0, pct: 0.0, level: "critical" }
    ],
    critical_corridors: [
      { name: "Av. Príncipe de Asturias", barrios: "La Calzada / Natahoyo", overlap_vision_cero: true, notes: "Eje arterial oeste con tráfico pesado y elevada siniestralidad." },
      { name: "Av. de la Constitución", barrios: "Centro / Pumarín / Polígono", overlap_vision_cero: true, notes: "Corredor de entrada sur; pico radar OXM de 110 km/h." },
      { name: "C/ Juan Alvargonzález", barrios: "El Llano", overlap_vision_cero: false, notes: "Tráfico denso urbano con efecto cañón en fachada residencial." },
      { name: "Av. del Llano", barrios: "El Llano / Centro", overlap_vision_cero: true, notes: "Uno de los principales ejes con atropellos y exposición >60 dB." },
      { name: "Av. de la Costa", barrios: "Centro / La Arena / El Bibio", overlap_vision_cero: true, notes: "Arteria central transversal con alta intensidad diaria." },
      { name: "Av. de Manuel Llaneza", barrios: "Centro / El Llano", overlap_vision_cero: false, notes: "Tráfico constante en tejido residencial compacto." },
      { name: "Av. de Argentina", barrios: "La Calzada", overlap_vision_cero: true, notes: "Eje oeste vinculado a accesos portuarios e industriales." },
      { name: "Av. de Pablo Iglesias", barrios: "La Arena / El Bibio / El Coto", overlap_vision_cero: true, notes: "Eje este-oeste con alta siniestralidad y ruido continuo." },
      { name: "C/ Severo Ochoa", barrios: "Pumarín / Polígono", overlap_vision_cero: false, notes: "Vía colectora sur con tráfico de paso residencial." }
    ],
    sources_evaluated: [
      { name: "Tráfico viario", detail: "Principal foco acústico: ~90 % de vías urbanas superan límites." },
      { name: "Ferrocarril", detail: "Red ADIF / Renfe / FEVE en corredores de entrada." },
      { name: "Industria", detail: "Zona oeste, puerto de El Musel y polígonos industriales." },
      { name: "Ocio nocturno", detail: "Zonas de concentración de hostelería en horario nocturno." }
    ]
  };

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadCsv(filename, headers, rows) {
    const escapeCell = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [headers.map(escapeCell).join(",")];
    rows.forEach((r) => lines.push(r.map(escapeCell).join(",")));
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    downloadBlob(blob, filename);
  }

  function downloadDataUrl(dataUrl, filename) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  const ChartsController = {
    instances: {},
    csvStore: {},
    datasets: null,
    currentDgtMetric: "pedestrians_minor",
    currentCaminarQuestion: "crossing_problems",
    currentRuidoPeriod: "lden",
    analysisInitialized: false,

    init(datasets) {
      this.datasets = datasets;
      if (typeof echarts === "undefined") {
        console.error("Apache ECharts no está disponible.");
        return;
      }

      this.renderHomeCharts();
      this.bindAnalysisControls();
      this.bindExportButtons();

      let resizeTimer = null;
      window.addEventListener("resize", () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          this.resizeAll();
        }, 180);
      });
    },

    mountChart(key, elementId, option) {
      const el = document.getElementById(elementId);
      if (!el) return null;
      if (this.instances[key]) {
        this.instances[key].dispose();
      }
      const chart = echarts.init(el, null, { renderer: "canvas" });
      chart.setOption(option);
      this.instances[key] = chart;
      return chart;
    },

    /* ----------------------------------------------------------------------
       Shared DGT 2023-2025 + Press 2023-2026 Consolidated Series Helpers
       ---------------------------------------------------------------------- */
    getDgtConsolidatedData() {
      const m = (this.datasets && this.datasets.metrics) || {};
      const vc = m.vision_cero || {};
      const raw = m.dgt_consolidated_series || vc.dgt_series || null;

      let rawRows = null;
      let rawSummary = null;
      if (Array.isArray(raw)) {
        rawRows = raw;
      } else if (raw && typeof raw === "object") {
        rawSummary = raw.summary || null;
        if (Array.isArray(raw.years)) rawRows = raw.years;
        else if (Array.isArray(raw.series)) rawRows = raw.series;
        else if (Array.isArray(raw.rows)) rawRows = raw.rows;
        else if (Array.isArray(raw.data)) rawRows = raw.data;
        else {
          const yearKeys = Object.keys(raw).filter((k) => /^\d{4}$/.test(k)).sort();
          if (yearKeys.length) {
            rawRows = yearKeys.map((k) => Object.assign({ year: Number(k) }, raw[k]));
          }
        }
      }

      const sourceRows = Array.isArray(rawRows) && rawRows.length ? rawRows : FALLBACK_DGT_SERIES.rows;
      const rows = sourceRows.map((r) => ({
        year: Number(r.year),
        dgt_victims_crashes:
          r.dgt_victims_crashes !== undefined && r.dgt_victims_crashes !== null
            ? Number(r.dgt_victims_crashes)
            : null,
        dgt_urban_crashes:
          r.dgt_urban_crashes !== undefined && r.dgt_urban_crashes !== null
            ? Number(r.dgt_urban_crashes)
            : null,
        press_news:
          r.press_news !== undefined && r.press_news !== null ? Number(r.press_news) : null,
        oxm_sheet_crashes:
          r.oxm_sheet_crashes !== undefined && r.oxm_sheet_crashes !== null
            ? Number(r.oxm_sheet_crashes)
            : null,
        press_coverage_pct:
          r.press_coverage_pct !== undefined && r.press_coverage_pct !== null
            ? Number(r.press_coverage_pct)
            : null,
        yoy_dgt_pct:
          r.yoy_dgt_pct !== undefined && r.yoy_dgt_pct !== null ? Number(r.yoy_dgt_pct) : null,
        yoy_press_pct:
          r.yoy_press_pct !== undefined && r.yoy_press_pct !== null ? Number(r.yoy_press_pct) : null,
        consolidated: r.consolidated !== undefined ? Boolean(r.consolidated) : r.dgt_victims_crashes != null
      }));

      const summary = Object.assign({}, FALLBACK_DGT_SERIES.summary, rawSummary || {});
      return { rows, summary };
    },

    getDgt2025Context() {
      const m = (this.datasets && this.datasets.metrics) || {};
      const vc = m.vision_cero || {};
      const raw = m.dgt_2025_context || vc.dgt_2025_context || {};
      const spainRaw = raw.spain_urban || {};
      const astRaw = raw.asturias || {};
      return {
        year: raw.year || FALLBACK_DGT_2025_CONTEXT.year,
        spain_urban: Object.assign({}, FALLBACK_DGT_2025_CONTEXT.spain_urban, spainRaw),
        asturias: Object.assign({}, FALLBACK_DGT_2025_CONTEXT.asturias, astRaw),
        gijon: raw.gijon || null
      };
    },

    buildDgtSeriesCsv(rows) {
      return {
        headers: [
          "anio",
          "siniestros_victimas_dgt",
          "siniestros_urbanos_dgt",
          "noticias_prensa",
          "hemeroteca_oxm",
          "cobertura_prensa_dgt_pct",
          "var_interanual_dgt_pct",
          "var_interanual_prensa_pct",
          "dgt_consolidado"
        ],
        rows: rows.map((r) => [
          r.year,
          r.dgt_victims_crashes ?? "",
          r.dgt_urban_crashes ?? "",
          r.press_news ?? "",
          r.oxm_sheet_crashes ?? "",
          r.press_coverage_pct ?? "",
          r.yoy_dgt_pct ?? "",
          r.yoy_press_pct ?? "",
          r.consolidated ? "si" : "pendiente"
        ])
      };
    },

    buildDgtSeriesOption(opts) {
      const compact = Boolean(opts && opts.compact);
      const { rows } = this.getDgtConsolidatedData();
      const lineColor = (opts && opts.lineColor) || COLORS.orange;
      const pointColor = (opts && opts.pointColor) || COLORS.red;

      const xLabels = rows.map((r) =>
        r.consolidated ? String(r.year) : compact ? `${r.year}*` : `${r.year}\n(sin DGT)`
      );

      const barData = rows.map((r) => {
        if (r.dgt_victims_crashes === null) return null;
        // Shift 2024 bar label slightly left so it never collides with the 95 press point directly above it
        const nearLine =
          r.press_news !== null && Math.abs(r.dgt_victims_crashes / 800 - r.press_news / 125) < 0.08;
        return {
          value: r.dgt_victims_crashes,
          label: nearLine
            ? {
                show: true,
                position: "top",
                distance: compact ? 3 : 5,
                offset: [compact ? -18 : -22, 0]
              }
            : {
                show: true,
                position: "top",
                distance: compact ? 4 : 6
              }
        };
      });

      const lineData = rows.map((r) => {
        if (r.press_news === null) return null;
        const barRatio = r.dgt_victims_crashes !== null ? r.dgt_victims_crashes / 800 : -1;
        const lineRatio = r.press_news / 125;
        let labelCfg;
        if (r.dgt_victims_crashes === null) {
          labelCfg = { show: true, position: "top", distance: compact ? 6 : 8 };
        } else if (Math.abs(barRatio - lineRatio) < 0.08) {
          labelCfg = {
            show: true,
            position: "top",
            distance: compact ? 6 : 8,
            offset: [compact ? 18 : 22, -2]
          };
        } else if (lineRatio < barRatio) {
          labelCfg = { show: true, position: "bottom", distance: compact ? 6 : 8 };
        } else {
          labelCfg = { show: true, position: "top", distance: compact ? 6 : 8 };
        }
        return {
          value: r.press_news,
          label: labelCfg
        };
      });

      return {
        animationDuration: 450,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const idx = params && params[0] ? params[0].dataIndex : 0;
              const row = rows[idx];
              if (!row) return "";
              const dgtLine =
                row.dgt_victims_crashes !== null
                  ? `Siniestros con víctimas DGT: <b class="mono" style="color:${COLORS.olive}">${row.dgt_victims_crashes}</b>${
                      row.yoy_dgt_pct !== null
                        ? ` <span class="mono" style="color:${COLORS.muted}">(${row.yoy_dgt_pct > 0 ? "+" : ""}${row.yoy_dgt_pct.toFixed(1).replace(".", ",")} % vs ${row.year - 1})</span>`
                        : ""
                    }`
                  : `Siniestros con víctimas DGT: <span style="color:${COLORS.muted}">Pendiente de consolidación</span>`;
              const urbanNote =
                row.dgt_urban_crashes !== null
                  ? `<br/><span style="color:${COLORS.muted};font-size:11px">De ellos, ${row.dgt_urban_crashes} en vías urbanas (Anuario DGT ${row.year}).</span>`
                  : "";
              const pressExtra =
                row.press_coverage_pct !== null
                  ? ` <span class="mono" style="color:${COLORS.muted}">(${row.press_coverage_pct.toFixed(1).replace(".", ",")} % de DGT)</span>`
                  : row.yoy_press_pct !== null
                    ? ` <span class="mono" style="color:${COLORS.red}">(${row.yoy_press_pct > 0 ? "+" : ""}${row.yoy_press_pct.toFixed(1).replace(".", ",")} % vs ${row.year - 1})</span>`
                    : "";
              const pressLine = `Noticias registradas en prensa: <b class="mono" style="color:${lineColor}">${row.press_news ?? "—"}</b>${pressExtra}`;
              return `<strong>${row.year}${row.consolidated ? "" : " · Sin DGT consolidado"}</strong><br/>${dgtLine}${urbanNote}<br/>${pressLine}`;
            }
          },
          BASE_TOOLTIP
        ),
        legend: {
          top: 0,
          right: 0,
          itemWidth: compact ? 10 : 12,
          itemHeight: compact ? 10 : 10,
          textStyle: { fontFamily: FONT_MONO, fontSize: compact ? 10 : 11, color: COLORS.muted }
        },
        grid: compact
          ? { top: 36, left: 38, right: 34, bottom: 26 }
          : { top: 48, left: 58, right: 58, bottom: 44 },
        xAxis: {
          type: "category",
          data: xLabels,
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisTick: { alignWithLabel: true },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: compact ? 11 : 12,
            fontWeight: 700,
            color: COLORS.ink,
            lineHeight: 15
          }
        },
        yAxis: [
          {
            type: "value",
            name: compact ? "DGT" : "Siniestros DGT",
            min: 0,
            max: 800,
            interval: 200,
            nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.olive, align: "left" },
            splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
            axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.olive }
          },
          {
            type: "value",
            name: compact ? "Prensa" : "Noticias prensa",
            min: 0,
            max: 125,
            interval: 25,
            nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10, color: lineColor, align: "right" },
            splitLine: { show: false },
            axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: lineColor }
          }
        ],
        series: [
          {
            name: "Siniestros DGT",
            type: "bar",
            yAxisIndex: 0,
            barMaxWidth: compact ? 32 : 52,
            data: barData,
            itemStyle: { color: COLORS.olive, borderRadius: 0 },
            label: {
              show: true,
              position: "top",
              fontFamily: FONT_MONO,
              fontSize: compact ? 10 : 12,
              fontWeight: 700,
              color: COLORS.olive,
              formatter: (p) => (p.value !== null && p.value !== undefined ? String(p.value) : "")
            }
          },
          {
            name: "Noticias prensa",
            type: "line",
            yAxisIndex: 1,
            smooth: false,
            symbol: "circle",
            symbolSize: compact ? 7 : 9,
            z: 5,
            data: lineData,
            lineStyle: { color: lineColor, width: compact ? 2.4 : 2.8 },
            itemStyle: { color: pointColor, borderColor: "#FFFFFF", borderWidth: 1.8 },
            label: {
              show: true,
              fontFamily: FONT_MONO,
              fontSize: compact ? 10 : 11.5,
              fontWeight: 700,
              color: pointColor,
              backgroundColor: "rgba(255, 255, 255, 0.94)",
              borderColor: "rgba(234, 88, 12, 0.35)",
              borderWidth: 1,
              borderRadius: 0,
              padding: compact ? [1, 4] : [2, 6],
              formatter: (p) => (p.value !== null && p.value !== undefined ? String(p.value) : "")
            }
          }
        ]
      };
    },

    /* ----------------------------------------------------------------------
       Homepage 2 Featured Charts
       ---------------------------------------------------------------------- */
    renderHomeCharts() {
      this.mountChart(
        "home-crashes",
        "chart-home-crashes",
        this.buildDgtSeriesOption({
          compact: true,
          lineColor: COLORS.amber,
          pointColor: COLORS.red
        })
      );

      // Home Atlas 15 min contrast (top 4 + bottom 4 barrios)
      const barriosSorted = [...(this.datasets.barrios.barrios || [])]
        .filter((b) => typeof b.atlas_score === "number")
        .sort((a, b) => b.atlas_score - a.atlas_score);
      const featured = [
        ...barriosSorted.slice(0, 4),
        ...barriosSorted.slice(-4)
      ].reverse();

      const homeAtlas = this.mountChart("home-atlas", "chart-home-atlas", {
        animationDuration: 450,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const p = params[0];
              return `<strong>${esc(p.name)}</strong><br/>Atlas 15 min: <span class="mono"><strong>${p.value}/15</strong></span>`;
            }
          },
          BASE_TOOLTIP
        ),
        grid: { top: 8, left: 108, right: 32, bottom: 22 },
        xAxis: {
          type: "value",
          max: 15,
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted }
        },
        yAxis: {
          type: "category",
          data: featured.map((b) => b.name),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 15,
            data: featured.map((b) => ({
              value: b.atlas_score,
              barrioId: b.id,
              itemStyle: {
                color: b.atlas_score >= 11 ? COLORS.forest : b.atlas_score <= 5 ? COLORS.red : COLORS.amber,
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink,
              formatter: "{c}/15"
            }
          }
        ]
      });

      if (homeAtlas) {
        homeAtlas.on("click", (params) => {
          if (params.data && params.data.barrioId && window.OXM.navigateTo) {
            window.OXM.navigateTo("barrios", params.data.barrioId);
          }
        });
      }
    },

    /* ----------------------------------------------------------------------
       Full Analysis Tab Charts (lazy-rendered when tab opens)
       ---------------------------------------------------------------------- */
    ensureAnalysisCharts() {
      if (this.analysisInitialized) {
        this.resizeAll();
        return;
      }
      this.analysisInitialized = true;
      this.renderDgtConsolidated();
      this.renderCrashesYear();
      this.renderTopCorridors();
      this.renderDgtCohort(this.currentDgtMetric);
      this.renderCaminarBlock();
      this.renderRuidoBlock();
      this.renderBikeByMayor();
      this.renderBikePeers();
      this.renderGijonBiciDemand();
      this.renderGijonBiciPeers();
      this.renderAtlasMatrix();
      this.renderParkingWaffle();
      this.renderOraBorder();
      this.renderFaresComparison();
    },

    renderDgtConsolidated() {
      const { rows } = this.getDgtConsolidatedData();
      this.csvStore["dgt-consolidated"] = this.buildDgtSeriesCsv(rows);
      this.mountChart(
        "dgt-consolidated",
        "chart-dgt-consolidated",
        this.buildDgtSeriesOption({
          compact: false,
          lineColor: COLORS.orange,
          pointColor: COLORS.orange
        })
      );
    },

    renderCrashesYear() {
      const data = this.datasets.metrics.crashes_by_year || [];
      this.csvStore["crashes-year"] = {
        headers: ["anio", "siniestros", "victimas", "fallecidos", "vru", "atropellos"],
        rows: data.map((d) => [d.year, d.total, d.victims, d.fatal, d.vru, d.atropellos])
      };

      this.mountChart("crashes-year", "chart-crashes-year", {
        tooltip: Object.assign({ trigger: "axis" }, BASE_TOOLTIP),
        legend: {
          top: 0,
          right: 0,
          textStyle: { fontFamily: FONT_MONO, fontSize: 11 }
        },
        grid: { top: 38, left: 42, right: 20, bottom: 30 },
        xAxis: {
          type: "category",
          data: data.map((d) => String(d.year)),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontWeight: 700, color: COLORS.ink }
        },
        yAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, color: COLORS.muted }
        },
        series: [
          {
            name: "Siniestros",
            type: "bar",
            barMaxWidth: 28,
            data: data.map((d) => d.total),
            itemStyle: { color: COLORS.lime, borderColor: COLORS.ink, borderWidth: 1, borderRadius: 0 }
          },
          {
            name: "Víctimas",
            type: "bar",
            barMaxWidth: 28,
            data: data.map((d) => d.victims),
            itemStyle: { color: COLORS.ink, borderRadius: 0 }
          },
          {
            name: "Con VRU (vulnerables)",
            type: "line",
            symbol: "circle",
            symbolSize: 8,
            data: data.map((d) => d.vru),
            lineStyle: { color: COLORS.red, width: 2.5 },
            itemStyle: { color: COLORS.red }
          }
        ]
      });
    },

    renderTopCorridors() {
      const data = [...(this.datasets.metrics.top_corridors || [])].slice(0, 10).reverse();
      this.csvStore["top-corridors"] = {
        headers: ["corredor", "siniestros", "victimas", "vru_pct", "estado"],
        rows: [...data].reverse().map((d) => [d.corridor, d.total, d.victims, d.vru_pct, d.status || ""])
      };

      this.mountChart("top-corridors", "chart-top-corridors", {
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const idx = params[0].dataIndex;
              const row = data[idx];
              return `<strong>${esc(row.corridor)}</strong><br/>Siniestros: <b>${row.total}</b> · Víctimas: <b>${row.victims ?? "—"}</b><br/>% VRU: <b>${row.vru_pct ?? "—"}%</b>`;
            }
          },
          BASE_TOOLTIP
        ),
        grid: { top: 12, left: 155, right: 112, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted }
        },
        yAxis: {
          type: "category",
          data: data.map((d) => d.corridor),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: {
            fontFamily: FONT_SANS,
            fontSize: 11,
            color: COLORS.ink,
            width: 145,
            overflow: "truncate"
          }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 18,
            data: data.map((d) => ({
              value: d.total,
              itemStyle: {
                color: (d.vru_pct || 0) >= 65 ? COLORS.red : (d.vru_pct || 0) >= 45 ? COLORS.amber : COLORS.ink,
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink,
              formatter: (p) => {
                const row = data[p.dataIndex];
                return `${row.total} (${row.vru_pct ?? 0}% VRU)`;
              }
            }
          }
        ]
      });
    },

    renderDgtCohort(metricKey) {
      this.currentDgtMetric = metricKey;
      const raw = this.datasets.metrics.dgt_cohort_2024;
      const cities = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.cities) ? raw.cities : []);
      const mediansObj = (!Array.isArray(raw) && raw && raw.medians)
        ? raw.medians
        : (this.datasets.metrics.dgt_cohort_2024_medians || this.datasets.metrics.dgt_medians || {});

      const metricLabels = {
        pedestrians_minor: "Peatones heridos leves (DGT 2024)",
        motorcycles_minor: "Motoristas heridos leves (DGT 2024)",
        total_victims_crashes: "Total siniestros con víctimas (DGT 2024)",
        hospitalized: "Heridos hospitalizados (DGT 2024)"
      };

      const sorted = [...cities].sort((a, b) => (a[metricKey] || 0) - (b[metricKey] || 0));
      const vals = sorted.map((c) => Number(c[metricKey] || 0));
      const computedMedian = vals.length
        ? (vals.length % 2 ? vals[Math.floor(vals.length / 2)] : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2)
        : 0;
      const medianVal = mediansObj && mediansObj[metricKey] !== undefined ? Number(mediansObj[metricKey]) : computedMedian;

      this.csvStore["dgt-cohort"] = {
        headers: ["ciudad", "es_gijon", "total_siniestros_victimas", "peatones_leves", "motos_leves", "fallecidos", "hospitalizados"],
        rows: [...sorted].reverse().map((c) => [
          c.city, c.is_gijon ? "si" : "no", c.total_victims_crashes, c.pedestrians_minor, c.motorcycles_minor, c.fatalities, c.hospitalized
        ])
      };

      const gijonObj = sorted.find((c) => c.is_gijon);
      const gijonCityName = gijonObj ? gijonObj.city : "Gijón";

      this.mountChart("dgt-cohort", "chart-dgt-cohort", {
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "line" },
            formatter: (params) => {
              const p = params[0];
              const row = sorted[p.dataIndex];
              return `<strong>${esc(row.city)}</strong>${row.is_gijon ? " (Gijón)" : ""}<br/>${metricLabels[metricKey]}: <b class="mono">${row[metricKey]}</b><br/>Mediana cohorte: <span class="mono">${medianVal.toFixed(1)}</span>`;
            }
          },
          BASE_TOOLTIP
        ),
        grid: { top: 30, left: 132, right: 92, bottom: 36 },
        xAxis: {
          type: "value",
          name: metricLabels[metricKey] || metricKey,
          nameLocation: "middle",
          nameGap: 24,
          nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted },
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted }
        },
        yAxis: {
          type: "category",
          data: sorted.map((c) => c.city),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: {
            formatter: (val) => (val === gijonCityName ? `{gijon|${val}}` : `{norm|${val}}`),
            rich: {
              gijon: { fontFamily: FONT_SANS, fontWeight: 700, fontSize: 12, color: COLORS.red },
              norm: { fontFamily: FONT_SANS, fontWeight: 400, fontSize: 12, color: COLORS.ink }
            }
          }
        },
        series: [
          // Stem lines for clean lollipop dot plot
          {
            type: "bar",
            barWidth: 2,
            silent: true,
            data: sorted.map((c) => ({
              value: c[metricKey] || 0,
              itemStyle: { color: c.is_gijon ? COLORS.ink : "#D4D4D8" }
            }))
          },
          {
            name: metricLabels[metricKey],
            type: "scatter",
            symbolSize: (val, params) => (sorted[params.dataIndex].is_gijon ? 15 : 10),
            data: sorted.map((c) => ({
              value: c[metricKey] || 0,
              itemStyle: {
                color: c.is_gijon ? COLORS.red : COLORS.ink,
                borderColor: c.is_gijon ? COLORS.ink : "#FFFFFF",
                borderWidth: c.is_gijon ? 2 : 1
              }
            })),
            label: {
              show: true,
              position: "right",
              distance: 8,
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink,
              formatter: (p) => {
                const c = sorted[p.dataIndex];
                return c.is_gijon ? `${c[metricKey]} ◀ GIJÓN` : String(c[metricKey]);
              }
            },
            markLine: {
              silent: true,
              symbol: "none",
              lineStyle: { color: COLORS.ink, type: "dashed", width: 1.5 },
              label: {
                formatter: `Mediana: ${medianVal.toFixed(1)}`,
                fontFamily: FONT_MONO,
                fontSize: 10,
                backgroundColor: COLORS.lime,
                color: COLORS.ink,
                padding: [3, 6],
                borderRadius: 0
              },
              data: [{ xAxis: medianVal }]
            }
          }
        ]
      });
    },

    /* ----------------------------------------------------------------------
       Caminar Gijón/Xixón (2026) — Survey & Instagram Inventory
       ---------------------------------------------------------------------- */
    getCaminarData() {
      const raw = this.datasets && this.datasets.metrics && this.datasets.metrics.caminar_2026;
      return raw && raw.questions ? raw : FALLBACK_CAMINAR;
    },

    renderCaminarBlock() {
      const data = this.getCaminarData();
      const meta = data.meta || FALLBACK_CAMINAR.meta;
      const ratings = Array.isArray(data.ratings) && data.ratings.length ? data.ratings : FALLBACK_CAMINAR.ratings;
      const inv = data.instagram_inventory || FALLBACK_CAMINAR.instagram_inventory;
      const aceras = ratings.find((r) => /acera/i.test(r.indicator || "")) || ratings[ratings.length - 1] || { mean: 2.61, fail_pct: 44.8 };
      const topType = (inv.by_type && inv.by_type[0]) || { type: "Denuncia", count: 64, pct: 63.4 };

      // 1. 3 Editorial Callouts (border-left: 4px solid #BEFF5E on #F4F8EC, 0px corners)
      const calloutsEl = document.getElementById("caminar-callouts");
      if (calloutsEl) {
        const minW = Number(meta.min_sidewalk_m || 1.8).toFixed(2).replace(".", ",");
        calloutsEl.innerHTML = `
          <div class="oxm-callout">
            <span class="oxm-callout__val mono">${Number(aceras.mean || 2.61).toFixed(2).replace(".", ",")} / 5</span>
            <span class="oxm-callout__label">Aceras y espacios · peor valoración</span>
            <p class="oxm-callout__note">${Number(aceras.fail_pct || 44.8).toFixed(1).replace(".", ",")} % suspende (nota 1–2) en la encuesta ciudadana (n=${meta.n_survey || 212}).</p>
          </div>
          <div class="oxm-callout">
            <span class="oxm-callout__val mono">${minW} m</span>
            <span class="oxm-callout__label">Anchura mínima accesible obligatoria</span>
            <p class="oxm-callout__note">Orden TMA/851/2021 · Incumplida por terrazas, obras, mobiliario y carga.</p>
          </div>
          <div class="oxm-callout">
            <span class="oxm-callout__val mono">${meta.n_inventory || 101} piezas</span>
            <span class="oxm-callout__label">Inventario peatonal Instagram 2026</span>
            <p class="oxm-callout__note">${meta.own_pieces || 74} propias OXM + ${meta.collab_pieces || 27} colaborativas · ${Number(topType.pct || 63.4).toFixed(1).replace(".", ",")} % denuncias.</p>
          </div>
        `;
      }

      // 2. Valoraciones sobre 5 (n=212) editorial bars
      const ratingsEl = document.getElementById("caminar-ratings-strip");
      if (ratingsEl) {
        ratingsEl.innerHTML = ratings
          .map((r) => {
            const pctFill = Math.max(0, Math.min(100, (Number(r.mean || 0) / 5) * 100));
            return `
            <div class="caminar-rating-box">
              <div class="caminar-rating-box__top">
                <span class="caminar-rating-box__name">${esc(r.indicator)}</span>
                <span class="caminar-rating-box__score mono">${Number(r.mean).toFixed(2).replace(".", ",")} / 5</span>
              </div>
              <div class="caminar-rating-track" role="progressbar" aria-valuenow="${r.mean}" aria-valuemin="0" aria-valuemax="5">
                <div class="caminar-rating-fill" style="width:${pctFill.toFixed(1)}%"></div>
              </div>
              <div class="caminar-rating-box__meta mono">
                <span>Suspende (1–2): <strong>${Number(r.fail_pct).toFixed(1).replace(".", ",")} %</strong></span>
                <span>Alta (4–5): ${Number(r.pass_pct).toFixed(1).replace(".", ",")} %</span>
              </div>
            </div>`;
          })
          .join("");
      }

      this.renderCaminarSurvey(this.currentCaminarQuestion);
      this.renderCaminarInventory();
    },

    renderCaminarSurvey(questionKey) {
      this.currentCaminarQuestion = questionKey;
      const data = this.getCaminarData();
      const questions = data.questions || FALLBACK_CAMINAR.questions;
      const qLabels = {
        crossing_problems: "Qué falla al cruzar",
        improvements: "Qué cambiarías para caminar mejor",
        barriers: "Por qué no vas caminando",
        destinations: "Destinos habituales a pie",
        benefits: "Ventajas de caminar"
      };

      const rows = [...(questions[questionKey] || questions.crossing_problems || [])].sort(
        (a, b) => Number(a.pct || 0) - Number(b.pct || 0)
      );
      const maxPct = rows.reduce((m, r) => Math.max(m, Number(r.pct || 0)), 10);
      const axisMax = Math.min(100, Math.max(40, Math.ceil((maxPct + 12) / 10) * 10));

      this.csvStore["caminar-survey"] = {
        headers: ["pregunta", "respuesta", "menciones_n", "porcentaje_n212"],
        rows: [...rows].reverse().map((r) => [qLabels[questionKey] || questionKey, r.label, r.count, r.pct])
      };

      this.mountChart("caminar-survey", "chart-caminar-survey", {
        animationDuration: 420,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const p = params[0];
              const row = rows[p.dataIndex];
              if (!row) return "";
              return `<strong>${esc(row.label)}</strong><br/>Menciones: <b class="mono">${row.count}</b> / ${data.meta ? data.meta.n_survey : 212} (<b class="mono">${Number(row.pct).toFixed(1).replace(".", ",")} %</b>)`;
            }
          },
          BASE_TOOLTIP
        ),
        grid: { top: 14, left: 190, right: 98, bottom: 28 },
        xAxis: {
          type: "value",
          min: 0,
          max: axisMax,
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted, formatter: "{value} %" }
        },
        yAxis: {
          type: "category",
          data: rows.map((r) => r.label),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: {
            fontFamily: FONT_SANS,
            fontSize: 11.5,
            color: COLORS.ink,
            width: 180,
            overflow: "truncate"
          }
        },
        series: [
          {
            name: qLabels[questionKey] || questionKey,
            type: "bar",
            barMaxWidth: 20,
            showBackground: true,
            backgroundStyle: { color: COLORS.track, borderRadius: 0 },
            data: rows.map((r) => ({
              value: Number(r.pct || 0),
              itemStyle: { color: COLORS.olive, borderRadius: 0 }
            })),
            label: {
              show: true,
              position: "right",
              distance: 8,
              fontFamily: FONT_MONO,
              fontSize: 10.5,
              fontWeight: 700,
              color: COLORS.olive,
              formatter: (p) => {
                const row = rows[p.dataIndex];
                return `${Number(row.pct).toFixed(1).replace(".", ",")} % (${row.count})`;
              }
            }
          }
        ]
      });
    },

    renderCaminarInventory() {
      const data = this.getCaminarData();
      const inv = data.instagram_inventory || FALLBACK_CAMINAR.instagram_inventory;
      const byAxis = [...(inv.by_axis || FALLBACK_CAMINAR.instagram_inventory.by_axis)].sort(
        (a, b) => Number(a.total || 0) - Number(b.total || 0)
      );
      const byType = inv.by_type || FALLBACK_CAMINAR.instagram_inventory.by_type;

      this.csvStore["caminar-inventory"] = {
        headers: ["eje_peatonal", "propias_oxm", "colaborativas", "total", "porcentaje"],
        rows: [...byAxis].reverse().map((d) => [d.axis, d.own, d.collab, d.total, d.pct])
      };

      this.mountChart("caminar-inventory", "chart-caminar-inventory", {
        animationDuration: 420,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const row = byAxis[params[0].dataIndex];
              if (!row) return "";
              return `<strong>${esc(row.axis)}</strong><br/>Propias OXM: <b class="mono">${row.own}</b> · Colaborativas: <b class="mono">${row.collab}</b><br/>Total: <b class="mono">${row.total} piezas</b> (${Number(row.pct).toFixed(1).replace(".", ",")} %)`;
            }
          },
          BASE_TOOLTIP
        ),
        legend: {
          top: 0,
          right: 0,
          itemWidth: 12,
          itemHeight: 12,
          textStyle: { fontFamily: FONT_MONO, fontSize: 10.5, color: COLORS.ink }
        },
        grid: { top: 36, left: 170, right: 86, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted }
        },
        yAxis: {
          type: "category",
          data: byAxis.map((d) => d.axis),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11.5, color: COLORS.ink, width: 160, overflow: "truncate" }
        },
        series: [
          {
            name: "Propias OXM (74)",
            type: "bar",
            stack: "piezas",
            barMaxWidth: 24,
            data: byAxis.map((d) => d.own),
            itemStyle: { color: COLORS.olive, borderRadius: 0 }
          },
          {
            name: "Colaborativas (27)",
            type: "bar",
            stack: "piezas",
            barMaxWidth: 24,
            data: byAxis.map((d) => d.collab),
            itemStyle: { color: COLORS.lime, borderColor: COLORS.olive, borderWidth: 1, borderRadius: 0 },
            label: {
              show: true,
              position: "right",
              distance: 8,
              fontFamily: FONT_MONO,
              fontSize: 10.5,
              fontWeight: 700,
              color: COLORS.ink,
              formatter: (p) => {
                const row = byAxis[p.dataIndex];
                return `${row.total} (${Number(row.pct).toFixed(1).replace(".", ",")} %)`;
              }
            }
          }
        ]
      });

      const typeWrap = document.getElementById("caminar-type-breakdown");
      if (typeWrap) {
        const maxPct = byType.reduce((m, t) => Math.max(m, Number(t.pct || 0)), 1);
        typeWrap.innerHTML = `
          <h3 class="caminar-type-panel__title mono">DESGLOSE POR TIPO (101 PIEZAS)</h3>
          ${byType
            .map((t) => {
              const w = Math.max(3, (Number(t.pct || 0) / maxPct) * 100);
              return `
              <div class="caminar-type-row">
                <div class="caminar-type-row__head">
                  <span><strong>${esc(t.type)}</strong></span>
                  <span class="mono">${t.count} · ${Number(t.pct).toFixed(1).replace(".", ",")} %</span>
                </div>
                <div class="caminar-type-row__track">
                  <div class="caminar-type-row__fill" style="width:${w.toFixed(1)}%"></div>
                </div>
              </div>`;
            })
            .join("")}
        `;
      }
    },

    /* ----------------------------------------------------------------------
       Mapa del Ruido de Gijón (2022) — Bands vs OMS & 9 Corridors
       ---------------------------------------------------------------------- */
    getNoiseData() {
      const raw = this.datasets && this.datasets.metrics && this.datasets.metrics.noise_map_2022;
      return raw && (raw.lden_bands || raw.critical_corridors) ? raw : FALLBACK_NOISE;
    },

    renderRuidoBlock() {
      const nm = this.getNoiseData();
      const meta = nm.meta || FALLBACK_NOISE.meta;
      const sum = nm.summary || FALLBACK_NOISE.summary;

      // 1. 3 Editorial Callouts (border-left: 4px solid #BEFF5E on #F4F8EC, 0px corners)
      const calloutsEl = document.getElementById("ruido-callouts");
      if (calloutsEl) {
        calloutsEl.innerHTML = `
          <div class="oxm-callout">
            <span class="oxm-callout__val mono">${Number(sum.over_55_lden_pop || 170585).toLocaleString("es-ES")}</span>
            <span class="oxm-callout__label">Personas >55 dB (Lden · día-tarde-noche)</span>
            <p class="oxm-callout__note">${Number(sum.over_55_lden_pct || 62.6).toFixed(1).replace(".", ",")} % de la población de Gijón sobre el umbral OMS de tráfico viario.</p>
          </div>
          <div class="oxm-callout">
            <span class="oxm-callout__val mono">${Number(sum.over_50_lnight_pop || 113201).toLocaleString("es-ES")}</span>
            <span class="oxm-callout__label">Personas >50 dB en horario nocturno (Lnoche)</span>
            <p class="oxm-callout__note">${Number(sum.over_50_lnight_pct || 41.5).toFixed(1).replace(".", ",")} % de residentes con exposición nocturna elevada en fachada.</p>
          </div>
          <div class="oxm-callout">
            <span class="oxm-callout__val mono">${meta.who_day_db || 53} / ${meta.who_night_db || 45} dB</span>
            <span class="oxm-callout__label">Umbrales OMS (día / noche)</span>
            <p class="oxm-callout__note">~${meta.urban_streets_over_limit_pct || 90} % de las vías urbanas de Gijón superan los límites recomendados.</p>
          </div>
        `;
      }

      this.renderRuidoBands(this.currentRuidoPeriod);
      this.renderRuidoSourcesAndCorridors();
    },

    renderRuidoBands(periodKey) {
      this.currentRuidoPeriod = periodKey;
      const nm = this.getNoiseData();
      const isNight = periodKey === "lnight";
      const bands = isNight
        ? (nm.lnight_bands || FALLBACK_NOISE.lnight_bands)
        : (nm.lden_bands || FALLBACK_NOISE.lden_bands);

      const levelColor = {
        safe: COLORS.forest,
        who_warn: "#84CC16",
        above_who: COLORS.amber,
        high: COLORS.orange,
        over_legal: COLORS.red,
        critical: COLORS.noise
      };

      const levelLabel = {
        safe: "Bajo umbral OMS",
        who_warn: "Zona transición OMS",
        above_who: "Supera umbral OMS",
        high: "Exposición alta (>OMS)",
        over_legal: "Supera límite legal",
        critical: "Exposición crítica"
      };

      this.csvStore["ruido-bands"] = {
        headers: ["indicador", "banda_db", "poblacion", "porcentaje", "clasificacion"],
        rows: bands.map((b) => [isNight ? "Lnoche" : "Lden", b.band, b.pop, b.pct, levelLabel[b.level] || b.level || ""])
      };

      const markLines = isNight
        ? [
            {
              xAxis: "50–55 dB",
              lineStyle: { color: COLORS.amber, type: "dashed", width: 1.8 },
              label: {
                formatter: "OMS noche: 45 dB (>50 dB: 41,5 %)",
                fontFamily: FONT_MONO,
                fontSize: 10,
                backgroundColor: "#FFFBEB",
                color: "#92400E",
                padding: [3, 6],
                borderRadius: 0
              }
            },
            {
              xAxis: "55–60 dB",
              lineStyle: { color: COLORS.noise, type: "dashed", width: 1.8 },
              label: {
                formatter: "Límite legal noche: 55 dB",
                fontFamily: FONT_MONO,
                fontSize: 10,
                backgroundColor: "#FFF1F2",
                color: COLORS.noise,
                padding: [3, 6],
                borderRadius: 0
              }
            }
          ]
        : [
            {
              xAxis: "55–60 dB",
              lineStyle: { color: COLORS.amber, type: "dashed", width: 1.8 },
              label: {
                formatter: "OMS día: 53 dB (>55 dB: 62,6 %)",
                fontFamily: FONT_MONO,
                fontSize: 10,
                backgroundColor: "#FFFBEB",
                color: "#92400E",
                padding: [3, 6],
                borderRadius: 0
              }
            },
            {
              xAxis: "65–70 dB",
              lineStyle: { color: COLORS.noise, type: "dashed", width: 1.8 },
              label: {
                formatter: "Límite legal día: 65 dB",
                fontFamily: FONT_MONO,
                fontSize: 10,
                backgroundColor: "#FFF1F2",
                color: COLORS.noise,
                padding: [3, 6],
                borderRadius: 0
              }
            }
          ];

      this.mountChart("ruido-bands", "chart-ruido-bands", {
        animationDuration: 420,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const p = params[0];
              const row = bands[p.dataIndex];
              if (!row) return "";
              return `<strong>${esc(row.band)}</strong> (${isNight ? "Lnoche" : "Lden"})<br/>Población: <b class="mono">${Number(row.pop).toLocaleString("es-ES")}</b> (<b class="mono">${Number(row.pct).toFixed(2).replace(".", ",")} %</b>)<br/><span style="color:#52525B">${esc(levelLabel[row.level] || "")}</span>`;
            }
          },
          BASE_TOOLTIP
        ),
        grid: { top: 54, left: 64, right: 24, bottom: 38 },
        xAxis: {
          type: "category",
          data: bands.map((b) => b.band),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 11, fontWeight: 700, color: COLORS.ink }
        },
        yAxis: {
          type: "value",
          name: "Habitantes",
          nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted },
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)
          }
        },
        series: [
          {
            name: isNight ? "Población expuesta (Lnoche)" : "Población expuesta (Lden)",
            type: "bar",
            barMaxWidth: 48,
            data: bands.map((b) => ({
              value: b.pop,
              itemStyle: {
                color: levelColor[b.level] || COLORS.ink,
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "top",
              fontFamily: FONT_MONO,
              fontSize: 10,
              fontWeight: 700,
              color: COLORS.ink,
              formatter: (p) => {
                const row = bands[p.dataIndex];
                if (!row || !row.pop) return "0";
                return `${Number(row.pop).toLocaleString("es-ES")}\n(${Number(row.pct).toFixed(1).replace(".", ",")} %)`;
              }
            },
            markLine: {
              silent: true,
              symbol: "none",
              data: markLines
            }
          }
        ]
      });
    },

    renderRuidoSourcesAndCorridors() {
      const nm = this.getNoiseData();
      const sources = Array.isArray(nm.sources_evaluated) && nm.sources_evaluated.length
        ? nm.sources_evaluated
        : FALLBACK_NOISE.sources_evaluated;

      const srcWrap = document.getElementById("ruido-sources-strip");
      if (srcWrap) {
        srcWrap.innerHTML = sources
          .map((s) => {
            if (typeof s === "string") {
              const parts = s.split(/[:—(]/);
              const title = parts[0].trim();
              const rest = s.slice(title.length).replace(/^[:—\s]+/, "").trim();
              return `<div class="ruido-source-chip"><strong>${esc(title)}</strong>${rest ? `<span>${esc(rest)}</span>` : ""}</div>`;
            }
            return `<div class="ruido-source-chip"><strong>${esc(s.name || s.source || "Foco")}</strong>${s.share_note ? `<span class="mono" style="font-size:0.69rem;color:#243D08;margin-bottom:3px">${esc(s.share_note)}</span>` : ""}<span>${esc(s.detail || s.note || s.description || "")}</span></div>`;
          })
          .join("");
      }

      const corridors = Array.isArray(nm.critical_corridors) && nm.critical_corridors.length
        ? nm.critical_corridors
        : FALLBACK_NOISE.critical_corridors;

      this.csvStore["ruido-corridors"] = {
        headers: ["eje", "barrios", "coincide_vision_cero", "diagnostico"],
        rows: corridors.map((c) => [c.name, c.barrios || "", c.overlap_vision_cero ? "si" : "no", c.notes || ""])
      };

      const tbody = document.getElementById("ruido-corridors-tbody");
      if (tbody) {
        tbody.innerHTML = corridors
          .map((c) => {
            const vc = !!c.overlap_vision_cero;
            return `
            <tr>
              <td><strong>${esc(c.name)}</strong></td>
              <td class="mono" style="font-size:0.78rem;color:#52525B">${esc(c.barrios || "Gijón urbano")}</td>
              <td>
                ${
                  vc
                    ? `<span class="status-pill status-pill--red">▲ Coincide Visión Cero</span>`
                    : `<span class="status-pill status-pill--gray">● Eje acústico prioritario</span>`
                }
              </td>
              <td style="color:#52525B;font-size:0.82rem">${esc(c.notes || "")}</td>
            </tr>`;
          })
          .join("");
      }
    },

    setTopic(topic) {
      const topicGroup = document.getElementById("analysis-topic-filters");
      const valid = ["all", "seguridad", "caminar", "ruido", "bici", "atlas", "espacio", "tarifas"];
      const resolved = valid.includes(topic) ? topic : "all";
      if (topicGroup) {
        topicGroup.querySelectorAll(".pill").forEach((p) => {
          p.classList.toggle("is-active", p.dataset.topic === resolved);
        });
      }
      document.querySelectorAll("[data-topic-block]").forEach((block) => {
        block.hidden = resolved !== "all" && block.dataset.topicBlock !== resolved;
      });
      setTimeout(() => this.resizeAll(), 40);
    },

    renderBikeByMayor() {
      const raw = this.datasets.metrics.bike_by_mayor;
      const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.mayors) ? raw.mayors : []);
      this.csvStore["bike-mayor"] = {
        headers: ["alcaldia", "periodo", "km", "porcentaje", "metros_por_anio"],
        rows: list.map((d) => [d.mayor, d.period, d.km, d.pct, d.m_per_year])
      };

      this.mountChart("bike-mayor", "chart-bike-mayor", {
        tooltip: Object.assign({ trigger: "axis" }, BASE_TOOLTIP),
        legend: { top: 0, right: 0, textStyle: { fontFamily: FONT_MONO, fontSize: 10 } },
        grid: { top: 38, left: 42, right: 56, bottom: 64 },
        xAxis: {
          type: "category",
          data: list.map((d) => {
            const parts = String(d.mayor || "").trim().split(/\s+/);
            const shortName = parts.length > 2 ? `${parts[0]} ${parts[parts.length - 1]}` : d.mayor;
            return `${shortName}\n${d.period}`;
          }),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 10, interval: 0, width: 84, overflow: "truncate", color: COLORS.ink }
        },
        yAxis: [
          {
            type: "value",
            name: "km",
            nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10 },
            splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
            axisLabel: { fontFamily: FONT_MONO, fontSize: 10 }
          },
          {
            type: "value",
            name: "m/año",
            nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10 },
            splitLine: { show: false },
            axisLabel: { fontFamily: FONT_MONO, fontSize: 10 }
          }
        ],
        series: [
          {
            name: "km ejecutados",
            type: "bar",
            barMaxWidth: 32,
            data: list.map((d) => d.km),
            itemStyle: { color: COLORS.lime, borderColor: COLORS.ink, borderWidth: 1, borderRadius: 0 }
          },
          {
            name: "Ritmo (m/año)",
            type: "line",
            yAxisIndex: 1,
            symbol: "diamond",
            symbolSize: 8,
            data: list.map((d) => d.m_per_year),
            lineStyle: { color: COLORS.ink, width: 2.2 },
            itemStyle: { color: COLORS.ink, borderRadius: 0 }
          }
        ]
      });
    },

    renderBikePeers() {
      const m = this.datasets.metrics;
      const list = Array.isArray(m.bike_peer_cities)
        ? m.bike_peer_cities
        : (m.bike_by_mayor && Array.isArray(m.bike_by_mayor.bike_peer_cities) ? m.bike_by_mayor.bike_peer_cities : []);
      const sorted = [...list].sort((a, b) => a.km - b.km);

      this.csvStore["bike-peers"] = {
        headers: ["ciudad", "km_red_ciclista", "es_gijon"],
        rows: [...sorted].reverse().map((d) => [d.city, d.km, d.is_gijon ? "si" : "no"])
      };

      this.mountChart("bike-peers", "chart-bike-peers", {
        tooltip: Object.assign({ trigger: "axis", axisPointer: { type: "shadow" } }, BASE_TOOLTIP),
        grid: { top: 14, left: 120, right: 48, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, formatter: "{value} km" }
        },
        yAxis: {
          type: "category",
          data: sorted.map((d) => d.city),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 20,
            data: sorted.map((d) => ({
              value: d.km,
              itemStyle: {
                color: d.is_gijon ? COLORS.red : COLORS.teal,
                borderColor: COLORS.ink,
                borderWidth: d.is_gijon ? 1.5 : 0,
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink,
              formatter: "{c} km"
            }
          }
        ]
      });
    },

    renderGijonBiciDemand() {
      const gb = this.datasets.metrics.gijonbici || {};
      const periods = gb.periods || [];
      this.csvStore["gijonbici-demand"] = {
        headers: ["periodo", "viajes", "flota_bicis"],
        rows: periods.map((d) => [d.label, d.trips, d.fleet])
      };

      this.mountChart("gijonbici-demand", "chart-gijonbici-demand", {
        tooltip: Object.assign({ trigger: "axis" }, BASE_TOOLTIP),
        legend: { top: 0, right: 0, textStyle: { fontFamily: FONT_MONO, fontSize: 10 } },
        grid: { top: 38, left: 56, right: 48, bottom: 32 },
        xAxis: {
          type: "category",
          data: periods.map((d) => d.label),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.ink }
        },
        yAxis: [
          {
            type: "value",
            name: "Viajes",
            nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10 },
            splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
            axisLabel: {
              fontFamily: FONT_MONO,
              fontSize: 10,
              formatter: (v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)
            }
          },
          {
            type: "value",
            name: "Flota",
            min: 0,
            nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10 },
            splitLine: { show: false },
            axisLabel: { fontFamily: FONT_MONO, fontSize: 10 }
          }
        ],
        series: [
          {
            name: "Viajes",
            type: "bar",
            barMaxWidth: 34,
            data: periods.map((d) => d.trips),
            itemStyle: { color: COLORS.lime, borderColor: COLORS.ink, borderWidth: 1, borderRadius: 0 }
          },
          {
            name: "Flota fija (bicis)",
            type: "line",
            yAxisIndex: 1,
            symbol: "circle",
            symbolSize: 8,
            data: periods.map((d) => d.fleet),
            lineStyle: { color: COLORS.red, width: 2.5, type: "dashed" },
            itemStyle: { color: COLORS.red }
          }
        ]
      });
    },

    renderGijonBiciPeers() {
      const gb = this.datasets.metrics.gijonbici || {};
      const list = [...(gb.peer_density || [])].sort((a, b) => a.bikes_per_10k - b.bikes_per_10k);
      this.csvStore["gijonbici-peers"] = {
        headers: ["ciudad", "bicis_por_10k_hab", "es_gijon"],
        rows: [...list].reverse().map((d) => [d.city, d.bikes_per_10k, d.is_gijon ? "si" : "no"])
      };

      this.mountChart("gijonbici-peers", "chart-gijonbici-peers", {
        tooltip: Object.assign({ trigger: "axis", axisPointer: { type: "shadow" } }, BASE_TOOLTIP),
        grid: { top: 14, left: 118, right: 54, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10 }
        },
        yAxis: {
          type: "category",
          data: list.map((d) => d.city),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 20,
            data: list.map((d) => ({
              value: d.bikes_per_10k,
              itemStyle: {
                color: d.is_gijon ? COLORS.red : COLORS.ink,
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10,
              color: COLORS.ink,
              formatter: "{c} / 10k"
            }
          }
        ]
      });
    },

    renderAtlasMatrix() {
      const themes = this.datasets.barrios.themes || [];
      const barrios = [...(this.datasets.barrios.barrios || [])]
        .filter((b) => typeof b.atlas_score === "number")
        .sort((a, b) => b.atlas_score - a.atlas_score);

      this.csvStore["atlas-matrix"] = {
        headers: ["barrio", "distrito", "puntuacion_15m", ...themes.map((t) => t.label)],
        rows: barrios.map((b) => [
          b.name,
          b.district,
          b.atlas_score,
          ...themes.map((t) => (b.theme_access && b.theme_access[t.id] ? 1 : 0))
        ])
      };

      // 1. Clean interactive HTML matrix table
      const wrap = document.getElementById("atlas-matrix-table-wrap");
      if (wrap) {
        const thead = `
          <thead>
            <tr>
              <th class="col-barrio">Barrio</th>
              <th>Nota</th>
              ${themes.map((t) => `<th title="${esc(t.label)} (${t.city_pct ?? "—"}% ciudad)">${esc(t.label.replace(/\s*\([^)]*\)/g, ""))}</th>`).join("")}
            </tr>
          </thead>`;
        const tbody = barrios
          .map((b) => {
            const cells = themes
              .map((t) => {
                const ok = !!(b.theme_access && b.theme_access[t.id]);
                return `<td class="${ok ? "atlas-cell-yes" : "atlas-cell-no"}" title="${esc(b.name)} · ${esc(t.label)}: ${ok ? "Sí" : "Déficit"}">${ok ? "✓" : "·"}</td>`;
              })
              .join("");
            return `<tr data-atlas-barrio="${esc(b.id)}">
              <td class="col-barrio"><strong>${esc(b.name)}</strong></td>
              <td class="atlas-score-cell">${b.atlas_score}/${b.atlas_max || 15}</td>
              ${cells}
            </tr>`;
          })
          .join("");

        wrap.innerHTML = `<table class="atlas-matrix">${thead}<tbody>${tbody}</tbody></table>`;
        wrap.querySelectorAll("tr[data-atlas-barrio]").forEach((tr) => {
          tr.addEventListener("click", () => {
            if (window.OXM.navigateTo) {
              window.OXM.navigateTo("barrios", tr.dataset.atlasBarrio);
            }
          });
        });
      }

      // 2. ECharts Heatmap (for visual toggle + PNG export)
      const reversedBarrios = [...barrios].reverse();
      const heatData = [];
      reversedBarrios.forEach((b, yIdx) => {
        themes.forEach((t, xIdx) => {
          heatData.push([xIdx, yIdx, b.theme_access && b.theme_access[t.id] ? 1 : 0]);
        });
      });

      const hm = this.mountChart("atlas-heatmap", "chart-atlas-heatmap", {
        tooltip: Object.assign(
          {
            position: "top",
            formatter: (p) => {
              const b = reversedBarrios[p.value[1]];
              const t = themes[p.value[0]];
              return `<strong>${esc(b.name)}</strong> (${b.atlas_score}/15)<br/>${esc(t.label)}: <b>${p.value[2] ? "Cubierto ✓" : "Déficit ✕"}</b>`;
            }
          },
          BASE_TOOLTIP
        ),
        grid: { top: 14, left: 132, right: 20, bottom: 96 },
        xAxis: {
          type: "category",
          data: themes.map((t) => t.label.replace(/\s*\([^)]*\)/g, "")),
          axisLabel: { rotate: 38, fontFamily: FONT_MONO, fontSize: 10, color: COLORS.ink },
          splitArea: { show: true }
        },
        yAxis: {
          type: "category",
          data: reversedBarrios.map((b) => `${b.name} (${b.atlas_score})`),
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        visualMap: {
          show: false,
          min: 0,
          max: 1,
          inRange: { color: ["#F4F4F5", "#84CC16"] }
        },
        series: [
          {
            name: "Atlas 15 min",
            type: "heatmap",
            data: heatData,
            itemStyle: { borderColor: "#FFFFFF", borderWidth: 1.5 }
          }
        ]
      });

      if (hm) {
        hm.on("click", (p) => {
          const b = reversedBarrios[p.value[1]];
          if (b && window.OXM.navigateTo) {
            window.OXM.navigateTo("barrios", b.id);
          }
        });
      }
    },

    renderParkingWaffle() {
      const pw = this.datasets.metrics.parking_waffle || {};
      const privateCount = Math.round(pw.private_pct || 74);
      const pmusCount = Math.max(1, Math.round(pw.pmus_removed_pct || 1));
      const streetCount = Math.max(0, 100 - privateCount - pmusCount);

      this.csvStore["parking-waffle"] = {
        headers: ["concepto", "porcentaje", "plazas_aprox"],
        rows: [
          ["Plazas privadas / garajes", pw.private_pct ?? 74.2, Math.round((pw.total_spaces || 142000) * ((pw.private_pct ?? 74.2) / 100))],
          ["Plazas en calle que se mantienen", Number(((pw.street_pct ?? 25.8) - (pw.pmus_removed_pct ?? 1.0)).toFixed(1)), Math.round((pw.total_spaces || 142000) * (((pw.street_pct ?? 25.8) - (pw.pmus_removed_pct ?? 1.0)) / 100))],
          ["Plazas transformadas por PMUS", pw.pmus_removed_pct ?? 1.0, Math.round((pw.total_spaces || 142000) * ((pw.pmus_removed_pct ?? 1.0) / 100))]
        ]
      };

      const container = document.getElementById("parking-waffle-container");
      if (!container) return;

      const cells = [];
      for (let i = 0; i < 100; i++) {
        let cls = "waffle-cell--private";
        let title = "Aparcamiento privado / garajes (~74,2 %)";
        if (i >= privateCount && i < privateCount + streetCount) {
          cls = "waffle-cell--street";
          title = "Aparcamiento en superficie que permanece (~24,8 %)";
        } else if (i >= privateCount + streetCount) {
          cls = "waffle-cell--pmus";
          title = "Transformado por PMUS (1 % del total)";
        }
        cells.push(`<div class="waffle-cell ${cls}" title="${title}"></div>`);
      }

      container.innerHTML = `
        <div class="waffle-grid" role="img" aria-label="Gráfico waffle 10 por 10 de plazas de aparcamiento en Gijón">${cells.join("")}</div>
        <div class="waffle-legend">
          <div class="waffle-stat-item waffle-stat-item--private">
            <div class="waffle-stat-item__val mono">${(pw.private_pct ?? 74.2).toFixed(1)} %</div>
            <div class="waffle-stat-item__lbl">Plazas privadas / garajes subterráneos</div>
          </div>
          <div class="waffle-stat-item">
            <div class="waffle-stat-item__val mono">${(pw.street_pct ?? 25.8).toFixed(1)} %</div>
            <div class="waffle-stat-item__lbl">Plazas en calle (total ciudad: ${Number(pw.total_spaces || 142000).toLocaleString("es-ES")} plazas · ratio ${pw.ratio ?? 1.17} plazas/coche)</div>
          </div>
          <div class="waffle-stat-item waffle-stat-item--pmus">
            <div class="waffle-stat-item__val mono">${(pw.pmus_removed_pct ?? 1.0).toFixed(1)} %</div>
            <div class="waffle-stat-item__lbl">Espacio reordenado por el PMUS (1 cuadro lima de 100)</div>
          </div>
        </div>
      `;
    },

    exportWafflePng() {
      const pw = this.datasets.metrics.parking_waffle || {};
      const privateCount = Math.round(pw.private_pct || 74);
      const pmusCount = Math.max(1, Math.round(pw.pmus_removed_pct || 1));
      const streetCount = Math.max(0, 100 - privateCount - pmusCount);

      const canvas = document.createElement("canvas");
      canvas.width = 760;
      canvas.height = 420;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.fillStyle = "#000000";
      ctx.font = "bold 18px 'DM Sans', sans-serif";
      ctx.fillText("OXM · Aparcamiento en Gijón: 142.000 plazas (Waffle 10×10)", 28, 42);

      const startX = 28;
      const startY = 70;
      const cell = 26;
      const gap = 5;
      for (let i = 0; i < 100; i++) {
        const col = i % 10;
        const row = Math.floor(i / 10);
        let fill = "#E4E4E7";
        if (i >= privateCount && i < privateCount + streetCount) fill = "#18181B";
        else if (i >= privateCount + streetCount) fill = "#9DFF20";
        ctx.fillStyle = fill;
        ctx.fillRect(startX + col * (cell + gap), startY + row * (cell + gap), cell, cell);
        ctx.strokeStyle = "#00000022";
        ctx.strokeRect(startX + col * (cell + gap), startY + row * (cell + gap), cell, cell);
      }

      ctx.fillStyle = "#000000";
      ctx.font = "bold 16px 'IBM Plex Mono', monospace";
      ctx.fillText(`${(pw.private_pct ?? 74.2).toFixed(1)}% Plazas privadas`, 375, 130);
      ctx.fillText(`${(pw.street_pct ?? 25.8).toFixed(1)}% En superficie`, 375, 190);
      ctx.fillText(`${(pw.pmus_removed_pct ?? 1.0).toFixed(1)}% Transformado PMUS`, 375, 250);
      ctx.font = "13px 'DM Sans', sans-serif";
      ctx.fillStyle = "#52525B";
      ctx.fillText(`Total: ${(pw.total_spaces || 142000).toLocaleString("es-ES")} plazas · ${pw.ratio ?? 1.17} plazas/coche`, 375, 310);

      downloadDataUrl(canvas.toDataURL("image/png"), "oxm-aparcamiento-waffle.png");
    },

    renderOraBorder() {
      const pw = this.datasets.metrics.parking_waffle || {};
      const nonOra = pw.abandoned_non_ora_pct ?? 94.9;
      const ora = pw.abandoned_ora_pct ?? 2.3;
      const other = Math.max(0, Number((100 - nonOra - ora).toFixed(1)));

      const titleEl = document.getElementById("ora-border-title");
      if (titleEl) {
        titleEl.textContent = `${nonOra.toFixed(1).replace(".", ",")} % de los vehículos abandonados están fuera de zona ORA`;
      }

      const cats = ["Fuera de zona ORA", "Dentro de zona ORA"];
      const barData = [
        { value: nonOra, itemStyle: { color: COLORS.amber, borderColor: COLORS.ink, borderWidth: 1, borderRadius: 0 } },
        { value: ora, itemStyle: { color: COLORS.ink, borderRadius: 0 } }
      ];
      const csvRows = [
        ["Fuera de zona ORA (barrios limítrofes)", nonOra],
        ["Dentro de zona ORA", ora]
      ];
      if (other > 0.1) {
        cats.push("Otros / borde");
        barData.push({ value: other, itemStyle: { color: COLORS.lightGray, borderRadius: 0 } });
        csvRows.push(["Otros / límite", other]);
      }

      this.csvStore["ora-border"] = {
        headers: ["zona", "porcentaje_vehiculos_abandonados"],
        rows: csvRows
      };

      this.mountChart("ora-border", "chart-ora-border", {
        tooltip: Object.assign({ trigger: "axis", axisPointer: { type: "shadow" } }, BASE_TOOLTIP),
        grid: { top: 28, left: 24, right: 24, bottom: 42, containLabel: true },
        xAxis: {
          type: "category",
          data: cats,
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 12, color: COLORS.ink }
        },
        yAxis: {
          type: "value",
          max: 100,
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, formatter: "{value}%" }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 72,
            data: barData,
            label: {
              show: true,
              position: "top",
              fontFamily: FONT_MONO,
              fontWeight: 700,
              fontSize: 13,
              color: COLORS.ink,
              formatter: "{c} %"
            }
          }
        ]
      });
    },

    renderFaresComparison() {
      const fc = this.datasets.metrics.fares_comparison || {};
      const modes = fc.modes || [];
      this.csvStore["fares-comparison"] = {
        headers: ["modo", "antes_eur", "despues_eur", "coste_mensual_50_viajes_eur", "nota"],
        rows: modes.map((m) => [m.mode, m.before_eur, m.after_eur, m.monthly_50_trips, m.note || ""])
      };

      this.mountChart("fares-comparison", "chart-fares-comparison", {
        tooltip: Object.assign({ trigger: "axis", axisPointer: { type: "shadow" } }, BASE_TOOLTIP),
        legend: { top: 0, right: 0, textStyle: { fontFamily: FONT_MONO, fontSize: 11 } },
        grid: { top: 38, left: 48, right: 20, bottom: 32 },
        xAxis: {
          type: "category",
          data: modes.map((m) => m.mode),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        yAxis: {
          type: "value",
          name: "€ / viaje",
          nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10 },
          splitLine: { lineStyle: { color: COLORS.border, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, formatter: "{value} €" }
        },
        series: [
          {
            name: "Tarifa anterior (€/viaje)",
            type: "bar",
            barMaxWidth: 32,
            data: modes.map((m) => m.before_eur),
            itemStyle: { color: COLORS.lime, borderColor: COLORS.ink, borderWidth: 1, borderRadius: 0 },
            label: { show: true, position: "top", fontFamily: FONT_MONO, fontSize: 10, formatter: "{c} €" }
          },
          {
            name: "Tarifa actual (€/viaje)",
            type: "bar",
            barMaxWidth: 32,
            data: modes.map((m) => m.after_eur),
            itemStyle: { color: COLORS.ink, borderRadius: 0 },
            label: { show: true, position: "top", fontFamily: FONT_MONO, fontSize: 10, formatter: "{c} €" }
          }
        ]
      });

      const notesEl = document.getElementById("fares-notes-strip");
      if (notesEl) {
        notesEl.innerHTML = modes
          .map(
            (m) => `
          <div class="fare-note-item">
            <strong>${esc(m.mode)}</strong>
            <div class="mono" style="font-size:0.76rem;margin-bottom:3px">50 viajes/mes: <b>${m.monthly_50_trips !== undefined && m.monthly_50_trips !== null ? `${Number(m.monthly_50_trips).toFixed(2)} €` : "—"}</b></div>
            <span style="color:#52525B">${esc(m.note || "")}</span>
          </div>`
          )
          .join("");
      }
    },

    bindAnalysisControls() {
      // Topic sub-filters
      const topicGroup = document.getElementById("analysis-topic-filters");
      if (topicGroup) {
        topicGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-topic]");
          if (!btn) return;
          this.setTopic(btn.dataset.topic);
        });
      }

      // Caminar 2026 survey question selector
      const caminarGroup = document.getElementById("caminar-question-selector");
      if (caminarGroup) {
        caminarGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-caminar-q]");
          if (!btn) return;
          caminarGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          this.renderCaminarSurvey(btn.dataset.caminarQ);
        });
      }

      // Ruido 2022 period selector (Lden vs Lnoche)
      const ruidoGroup = document.getElementById("ruido-period-selector");
      if (ruidoGroup) {
        ruidoGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-ruido-period]");
          if (!btn) return;
          ruidoGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          this.renderRuidoBands(btn.dataset.ruidoPeriod);
        });
      }

      // DGT 2024 metric selector
      const dgtGroup = document.getElementById("dgt-metric-selector");
      if (dgtGroup) {
        dgtGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-dgt-metric]");
          if (!btn) return;
          dgtGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          this.renderDgtCohort(btn.dataset.dgtMetric);
        });
      }

      // Atlas Table vs Heatmap toggle
      const atlasGroup = document.getElementById("atlas-view-toggle");
      const tableWrap = document.getElementById("atlas-matrix-table-wrap");
      const heatEl = document.getElementById("chart-atlas-heatmap");
      if (atlasGroup && tableWrap && heatEl) {
        atlasGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-atlas-mode]");
          if (!btn) return;
          const mode = btn.dataset.atlasMode;
          atlasGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          tableWrap.hidden = mode !== "table";
          heatEl.hidden = mode !== "heatmap";
          if (mode === "heatmap" && this.instances["atlas-heatmap"]) {
            setTimeout(() => this.instances["atlas-heatmap"].resize(), 30);
          }
        });
      }
    },

    bindExportButtons() {
      document.addEventListener("click", (e) => {
        const pngBtn = e.target.closest("[data-export-png]");
        if (pngBtn) {
          const key = pngBtn.dataset.exportPng;
          if (key === "parking-waffle") {
            this.exportWafflePng();
            return;
          }
          const chart = this.instances[key];
          if (chart) {
            // If chart was hidden (e.g. atlas-heatmap while in table mode), temporarily size it cleanly
            const dom = chart.getDom();
            const wasHidden = dom && dom.hidden;
            if (wasHidden) {
              dom.hidden = false;
              chart.resize({ width: 1080, height: 600 });
            }
            const url = chart.getDataURL({
              type: "png",
              pixelRatio: 2,
              backgroundColor: "#FFFFFF"
            });
            if (wasHidden) {
              dom.hidden = true;
            }
            downloadDataUrl(url, `oxm-${key}.png`);
          }
          return;
        }

        const csvBtn = e.target.closest("[data-export-csv]");
        if (csvBtn) {
          const key = csvBtn.dataset.exportCsv;
          const entry = this.csvStore[key];
          if (entry) {
            downloadCsv(`oxm-${key}.csv`, entry.headers, entry.rows);
          }
        }
      });
    },

    resizeAll() {
      Object.values(this.instances).forEach((chart) => {
        if (!chart || chart.isDisposed()) return;
        const dom = typeof chart.getDom === "function" ? chart.getDom() : null;
        if (dom && dom.offsetParent !== null) {
          chart.resize();
        }
      });
    }
  };

  window.OXM.ChartsController = ChartsController;
})();
