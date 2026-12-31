/* ============================================================================
   OXM — Visión Cero Dedicated Section Controller (Charts, Tables, Evidence)
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const FONT_SANS = '"DM Sans", sans-serif';
  const FONT_MONO = '"IBM Plex Mono", monospace';

  const COLORS = {
    lime: "#BEFF5E",
    limeBright: "#9DFF20",
    ink: "#000000",
    ink2: "#27272A",
    muted: "#52525B",
    axis: "rgba(0, 0, 0, 0.14)",
    grid: "rgba(0, 0, 0, 0.06)",
    forest: "#345C00",
    teal: "#0F766E",
    red: "#DC2626",
    amber: "#D97706",
    magenta: "#9D174D"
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

  const FALLBACK_CONCEPT = {
    title: "Visión Cero y Sistema Seguro",
    origin: "Suecia (1997) · Estrategia DGT 2030 · PMUS Gijón 2023–2032",
    definition:
      "Visión Cero es un principio ético y técnico nacido en Suecia en 1997 y asumido en el PMUS Gijón 2023–2032 (meta: 0 fallecidos y −50 % heridos graves). Parte de una premisa sencilla: las personas cometemos errores, pero el diseño de las calles, las velocidades y el control urbano deben absorber esos fallos para que ningún error cueste una vida.",
    why_siniestro_title: "¿Por qué hablamos de «siniestro» y no de «accidente»?",
    why_siniestro:
      "«Accidente» sugiere azar inevitable. «Siniestro vial» reconoce que casi todas las muertes y lesiones graves son evitables mediante diseño urbano seguro, calmado del tráfico y control de velocidad.",
    pillars: [
      { title: "1. Vías que perdonan", desc: "Calles 20/30 autoexplicativas, pasos elevados, esquinas despejadas y carriles bici segregados." },
      { title: "2. Velocidades seguras", desc: "Ajustar la velocidad física a la tolerancia humana (20–30 km/h en convivencia con peatones y bicis)." },
      { title: "3. Usuarios protegidos", desc: "Prioridad real para peatones, infancia, mayores, ciclistas, motoristas y VMP." },
      { title: "4. Vehículos seguros", desc: "Asistentes activos (ISA, frenado autónomo), control de masa vehicular e ITV." },
      { title: "5. Post-siniestro y datos", desc: "Respuesta sanitaria ágil y publicación abierta y geolocalizada de siniestros y velocidades." }
    ]
  };

  const FALLBACK_CURVE = [
    { speed_kmh: 20, survival_pct: 98, note: "Zona 20 / calle residencial" },
    { speed_kmh: 30, survival_pct: 90, note: "Límite urbano seguro (calle 30)" },
    { speed_kmh: 40, survival_pct: 75, note: "Riesgo severo en atropello" },
    { speed_kmh: 50, survival_pct: 45, note: "Límite clásico: más de la mitad no sobrevive" },
    { speed_kmh: 60, survival_pct: 15, note: "Mortalidad crítica" },
    { speed_kmh: 70, survival_pct: 5, note: "Supervivencia casi nula" }
  ];

  const ACTOR_LABELS = {
    coche: "Turismo",
    moto: "Moto",
    peaton: "Peatón",
    bici: "Bicicleta",
    vmp: "VMP",
    bus: "Autobús",
    furgoneta: "Furgoneta",
    camion: "Camión",
    taxi: "Taxi",
    mobiliario: "Mobiliario",
    otros: "Otros"
  };

  function fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "";
    return Math.round(num).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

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

  function severityClass(sev) {
    const s = String(sev || "").toLowerCase();
    if (s === "red") return "status-pill--red";
    if (s === "magenta") return "status-pill--magenta";
    if (s === "orange" || s === "yellow") return "status-pill--amber";
    if (s === "green") return "status-pill--green";
    return "status-pill--gray";
  }

  function severitySymbol(sev) {
    const s = String(sev || "").toLowerCase();
    if (s === "red" || s === "magenta") return "▲";
    if (s === "orange" || s === "yellow") return "◆";
    if (s === "green") return "●";
    return "○";
  }

  const VisionCeroController = {
    datasets: null,
    chartsInitialized: false,
    currentDgtMetric: "pedestrians_minor",

    init(datasets) {
      this.datasets = datasets;
      this.renderConceptAndPillars();
      this.renderScorecard();
      this.renderDgt2025ContextCallouts();
      this.renderSpeedCallouts();
      this.renderFatalTable();
      this.renderSpeedPointsTable();
      this.renderUnderreportingAndClinic();
      this.bindDgtSelector();
    },

    getVcData() {
      return (this.datasets && this.datasets.metrics && this.datasets.metrics.vision_cero) || {};
    },

    getChartsCtrl() {
      return window.OXM.ChartsController || null;
    },

    /* ----------------------------------------------------------------------
       1. Editorial Concept & 5 Safe System Pillars
       ---------------------------------------------------------------------- */
    renderConceptAndPillars() {
      const vc = this.getVcData();
      const concept = vc.concept || FALLBACK_CONCEPT;
      const conceptEl = document.getElementById("vc-concept-block");
      if (conceptEl) {
        conceptEl.innerHTML = `
          <div>
            <p class="vc-concept-card__body" style="font-size:1.02rem;color:#000;font-weight:500;margin-bottom:12px">
              Principio ético (Suecia, 1997) asumido por la DGT y el PMUS de Gijón 2023–2032: <strong>ninguna muerte ni lesión grave en la calle es aceptable</strong>. Las personas cometemos errores; el diseño urbano y la velocidad deben absorberlos para que ningún fallo cueste una vida.
            </p>
            <div class="drawer-tags">
              <span class="tag">Meta PMUS 2032: 0 fallecidos</span>
              <span class="tag">−50 % heridos graves</span>
              <span class="tag">Sistema Seguro · DGT 2030</span>
            </div>
          </div>
          <aside class="vc-concept-callout" aria-label="Por qué decimos siniestro vial">
            <h3 class="vc-concept-callout__title">«Siniestro», no «accidente»</h3>
            <p>«Accidente» sugiere azar inevitable. «Siniestro» reconoce que las muertes en calle son prevenibles mediante diseño viario, velocidad 20/30 y prioridad peatonal.</p>
          </aside>
        `;
      }

      const pillarsEl = document.getElementById("vc-pillars-grid");
      const pillars = Array.isArray(concept.pillars) && concept.pillars.length ? concept.pillars : FALLBACK_CONCEPT.pillars;
      if (pillarsEl) {
        pillarsEl.innerHTML = pillars
          .map((p, idx) => {
            const cleanTitle = String(p.title || "").replace(/^\d+\.\s*/, "");
            return `
            <article class="vc-pillar-card">
              <span class="vc-pillar-card__num">0${idx + 1}</span>
              <h3 class="vc-pillar-card__title">${esc(cleanTitle)}</h3>
              <p class="vc-pillar-card__desc">${esc(p.desc || "")}</p>
            </article>`;
          })
          .join("");
      }
    },

    /* ----------------------------------------------------------------------
       2. Scorecard (6 Clean Cards)
       ---------------------------------------------------------------------- */
    renderScorecard() {
      const grid = document.getElementById("vc-scorecard-grid");
      if (!grid) return;

      const vc = this.getVcData();
      const cards =
        Array.isArray(vc.scorecard) && vc.scorecard.length
          ? vc.scorecard
          : [
              { label: "Siniestros con víctimas (DGT 2025)", value: "676", unit: "municipio Gijón", delta: "+15,0 % vs 2024 · +23,1 % vs 2023", target: "Reducir siniestralidad", status: "red", note: "549 (2023) → 588 (2024) → 676 (2025). En 2026: 111 noticias en prensa aún sin DGT." },
              { label: "Fallecidos humanos (2023–2026)", value: "16", unit: "en 15 siniestros", delta: "Meta Visión Cero: 0", target: "0 fallecidos", status: "red", note: "Hemeroteca OXM verificada." },
              { label: "Peatones heridos leves (DGT 2024)", value: "133", unit: "1.ª de 11 ciudades", delta: "+62,2 % sobre mediana (82)", target: "≤82", status: "red", note: "Cohorte DGT 200k–300k hab." },
              { label: "Motoristas heridos leves (DGT 2024)", value: "150", unit: "3.ª de 11 ciudades", delta: "+57,9 % sobre mediana (95)", target: "≤95", status: "red", note: "37,5 % de los fallecidos." },
              { label: "Siniestros con vulnerables (VRU)", value: "52,0 %", unit: "179 de 344", delta: "Peatón, moto, bici o VMP", target: "Prioridad física VRU", status: "red", note: "Hemeroteca OXM 2023–2026." },
              { label: "Puntos radar Bushnell en verde", value: "0 / 12", unit: "600 vehículos", delta: "3/3 rojo en Muro de San Lorenzo", target: "100 % cumplimiento", status: "red", note: "Campañas OXM 2024." }
            ];

      grid.innerHTML = cards
        .map((c) => {
          const st = c.status || "red";
          const sym = st === "green" ? "●" : st === "amber" ? "◆" : "▲";
          return `
          <article class="vc-stat-card kpi-card--${esc(st)}">
            <div class="vc-stat-card__top">
              <div class="kpi-card__label-wrap">
                <span class="kpi-dot" aria-hidden="true"></span>
                <span class="kpi-card__label">${esc(c.label)}</span>
              </div>
            </div>
            <div class="kpi-card__value-row">
              <span class="vc-stat-card__value mono">${esc(c.value)}</span>
              ${c.unit ? `<span class="kpi-card__unit mono">${esc(c.unit)}</span>` : ""}
            </div>
            <div class="kpi-card__delta kpi-card__delta--${esc(st)} mono">
              <span aria-hidden="true">${sym}</span>
              <span>${esc(c.delta || "")}</span>
            </div>
          </article>`;
        })
        .join("");
    },

    /* ----------------------------------------------------------------------
       2B. DGT 2023-2025 + Press 2023-2026 Featured Chart & DGT 2025 Callouts
       ---------------------------------------------------------------------- */
    renderDgt2025ContextCallouts() {
      const wrap = document.getElementById("vc-dgt-2025-callouts");
      if (!wrap) return;

      const ctrl = this.getChartsCtrl();
      const ctx =
        ctrl && typeof ctrl.getDgt2025Context === "function"
          ? ctrl.getDgt2025Context()
          : {
              year: 2025,
              spain_urban: { victims_crashes: 67616, fatalities: 496, vru_fatalities_pct: 81, hospitalized: 5034 },
              asturias: { total_fatalities: 41, urban_fatalities: 10, urban_pedestrian_fatalities: 9, urban_pedestrian_share_pct: 90.0 }
            };

      const sp = ctx.spain_urban || {};
      const ast = ctx.asturias || {};
      const spCrashes = fmtInt(sp.victims_crashes ?? sp.crashes_with_victims ?? 67616);
      const spFatal = fmtInt(sp.fatalities ?? 496);
      const spVruPct = Number(sp.vru_fatalities_pct ?? 81);
      const spHosp = fmtInt(sp.hospitalized ?? 5034);
      const astPed = Number(ast.urban_pedestrian_fatalities ?? ast.urban_pedestrians ?? 9);
      const astUrb = Number(ast.urban_fatalities ?? ast.fatalities_urban ?? 10);
      const astTot = Number(ast.total_fatalities ?? ast.fatalities_total ?? 41);
      const astPedPct = Math.round(Number(ast.urban_pedestrian_share_pct ?? (astUrb ? (astPed / astUrb) * 100 : 90)));

      wrap.innerHTML = `
        <div class="oxm-callout oxm-callout--compact">
          <span class="oxm-callout__val mono">${esc(spVruPct)} % vulnerables</span>
          <span class="oxm-callout__label">En los ${esc(spFatal)} fallecidos en vías urbanas en España (DGT ${esc(ctx.year || 2025)})</span>
          <p class="oxm-callout__note">${esc(spCrashes)} siniestros urbanos con víctimas y ${esc(spHosp)} heridos hospitalizados (balance DGT ${esc(ctx.year || 2025)}).</p>
        </div>
        <div class="oxm-callout oxm-callout--compact">
          <span class="oxm-callout__val mono">${esc(astPed)} de ${esc(astUrb)} peatones</span>
          <span class="oxm-callout__label">Fallecidos urbanos en Asturias (${esc(ctx.year || 2025)}) fueron peatones</span>
          <p class="oxm-callout__note">El ${esc(astPedPct)} % de las víctimas mortales urbanas en Asturias caminaban (${esc(astTot)} fallecidos totales en Asturias en ${esc(ctx.year || 2025)}).</p>
        </div>
      `;
    },

    renderDgtConsolidatedSeriesChart() {
      const ctrl = this.getChartsCtrl();
      if (!ctrl || typeof ctrl.buildDgtSeriesOption !== "function") return;
      const { rows } = ctrl.getDgtConsolidatedData();
      ctrl.csvStore["vc-dgt-series"] = ctrl.buildDgtSeriesCsv(rows);
      ctrl.mountChart(
        "vc-dgt-series",
        "chart-vc-dgt-series",
        ctrl.buildDgtSeriesOption({
          compact: false,
          lineColor: "#EA580C",
          pointColor: "#EA580C"
        })
      );
    },

    /* ----------------------------------------------------------------------
       3. Speed vs Survival Callouts & Pedagogical ECharts Curve
       ---------------------------------------------------------------------- */
    renderSpeedCallouts() {
      const wrap = document.getElementById("vc-speed-callouts");
      if (!wrap) return;
      const vc = this.getVcData();
      const sc = vc.speed_campaigns || {};
      const campaigns = Array.isArray(sc.campaigns) ? sc.campaigns : [];

      if (campaigns.length) {
        wrap.innerHTML = campaigns
          .map((c) => {
            const sevCls = severityClass(c.worst_severity);
            return `
            <div class="vc-speed-badge">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px">
                <span class="vc-speed-badge__k" style="margin:0">${esc(c.campaign)} · ${esc(c.date || "")}</span>
                <span class="status-pill ${sevCls}">${c.green_count ?? 0}/${c.points_count ?? 0} verde</span>
              </div>
              <div class="vc-speed-badge__v mono">${c.sample_total ?? 0} veh. · ${c.avg_flow_vph ?? "—"} veh/h</div>
              <span class="vc-speed-badge__d">${esc(c.summary || "")}</span>
            </div>`;
          })
          .join("");
      } else {
        wrap.innerHTML = `
          <div class="vc-speed-badge">
            <span class="vc-speed-badge__k">Muro de San Lorenzo · 3/3 rojo</span>
            <div class="vc-speed-badge__v mono">100 % crítico (≥2× límite)</div>
            <span class="vc-speed-badge__d">Paseo marítimo pacificado con incumplimiento sistemático.</span>
          </div>
          <div class="vc-speed-badge">
            <span class="vc-speed-badge__k">Av. de la Constitución · 0/4 verde</span>
            <div class="vc-speed-badge__v mono">Pico 110 km/h · 300 veh/h</div>
            <span class="vc-speed-badge__d">Mayor flujo medido y un punto extremo en velocidad.</span>
          </div>
          <div class="vc-speed-badge">
            <span class="vc-speed-badge__k">Viesques · 0/5 verde</span>
            <div class="vc-speed-badge__v mono">250 vehículos medidos</div>
            <span class="vc-speed-badge__d">Entornos residenciales y escolares por encima del límite.</span>
          </div>`;
      }
    },

    renderSurvivalChart() {
      const ctrl = this.getChartsCtrl();
      if (!ctrl) return;
      const vc = this.getVcData();
      const curve = Array.isArray(vc.speed_survival_curve) && vc.speed_survival_curve.length ? vc.speed_survival_curve : FALLBACK_CURVE;

      ctrl.csvStore["vc-survival"] = {
        headers: ["velocidad_kmh", "supervivencia_peaton_pct", "referencia_vision_cero"],
        rows: curve.map((d) => [d.speed_kmh, d.survival_pct, d.note || ""])
      };

      ctrl.mountChart("vc-survival", "chart-vc-survival", {
        animationDuration: 500,
        tooltip: Object.assign(
          {
            trigger: "axis",
            formatter: (params) => {
              const p = params[0];
              const row = curve[p.dataIndex];
              if (!row) return "";
              return `<strong>${row.speed_kmh} km/h</strong><br/>Supervivencia peatonal estimada: <b class="mono">${row.survival_pct} %</b><br/><span style="color:#52525B">${esc(row.note || "")}</span>`;
            }
          },
          TOOLTIP_STYLE
        ),
        grid: { top: 52, left: 62, right: 32, bottom: 44 },
        xAxis: {
          type: "category",
          boundaryGap: false,
          data: curve.map((d) => `${d.speed_kmh} km/h`),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 11, color: COLORS.ink, fontWeight: 700 }
        },
        yAxis: {
          type: "value",
          min: 0,
          max: 100,
          name: "Supervivencia (%)",
          nameLocation: "middle",
          nameGap: 44,
          nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted },
          splitLine: { lineStyle: { color: COLORS.grid, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted, formatter: "{value}%" }
        },
        series: [
          {
            name: "Probabilidad de supervivencia peatonal",
            type: "line",
            smooth: 0.35,
            symbol: "circle",
            symbolSize: 10,
            lineStyle: { width: 3, color: COLORS.ink },
            areaStyle: {
              color: {
                type: "linear",
                x: 0,
                y: 0,
                x2: 1,
                y2: 0,
                colorStops: [
                  { offset: 0, color: "rgba(190, 255, 94, 0.55)" },
                  { offset: 0.45, color: "rgba(217, 119, 6, 0.28)" },
                  { offset: 1, color: "rgba(220, 38, 38, 0.28)" }
                ]
              }
            },
            data: curve.map((d) => ({
              value: d.survival_pct,
              itemStyle: {
                color: d.speed_kmh <= 30 ? COLORS.forest : d.speed_kmh <= 40 ? COLORS.amber : COLORS.red,
                borderColor: "#FFFFFF",
                borderWidth: 2
              }
            })),
            label: {
              show: true,
              position: "top",
              distance: 8,
              fontFamily: FONT_MONO,
              fontWeight: 700,
              fontSize: 11,
              color: COLORS.ink,
              formatter: "{c}%"
            },
            markLine: {
              silent: true,
              symbol: "none",
              lineStyle: { type: "dashed", width: 1.5 },
              data: [
                {
                  xAxis: "20 km/h",
                  lineStyle: { color: COLORS.forest },
                  label: { formatter: "Zona 20 · 98%", fontFamily: FONT_MONO, fontSize: 10, color: COLORS.forest, backgroundColor: "#F2FFDC", padding: [3, 6], borderRadius: 0 }
                },
                {
                  xAxis: "30 km/h",
                  lineStyle: { color: COLORS.forest },
                  label: { formatter: "Calle 30 · 90%", fontFamily: FONT_MONO, fontSize: 10, color: COLORS.forest, backgroundColor: "#F2FFDC", padding: [3, 6], borderRadius: 0 }
                },
                {
                  xAxis: "50 km/h",
                  lineStyle: { color: COLORS.red },
                  label: { formatter: "50 km/h · 45% (Muro 3/3 rojo · pico 110 km/h Const.)", fontFamily: FONT_MONO, fontSize: 10, color: "#991B1B", backgroundColor: "#FEF2F2", padding: [3, 6], borderRadius: 0 }
                }
              ]
            }
          }
        ]
      });
    },

    /* ----------------------------------------------------------------------
       4. Fatalities by Profile / Year + Verifiable Fatal Events Table
       ---------------------------------------------------------------------- */
    renderProfilesChart() {
      const ctrl = this.getChartsCtrl();
      if (!ctrl) return;
      const vc = this.getVcData();
      const profiles =
        Array.isArray(vc.fatalities_by_profile) && vc.fatalities_by_profile.length
          ? vc.fatalities_by_profile
          : [
              { profile: "Motoristas", count: 6, pct: 37.5 },
              { profile: "Peatones", count: 5, pct: 31.3 },
              { profile: "Conductores / ocupantes", count: 5, pct: 31.3 }
            ];

      ctrl.csvStore["vc-profiles"] = {
        headers: ["perfil", "fallecidos_2023_2026", "porcentaje"],
        rows: profiles.map((p) => [p.profile, p.count, p.pct])
      };

      const palette = [COLORS.red, COLORS.amber, COLORS.ink2];
      const ordered = [...profiles].reverse();

      ctrl.mountChart("vc-profiles", "chart-vc-profiles", {
        animationDuration: 450,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const p = params[0];
              const row = ordered[p.dataIndex];
              return `<strong>${esc(row.profile)}</strong><br/>Fallecidos (2023–2026): <b class="mono">${row.count}</b> (${row.pct} %)`;
            }
          },
          TOOLTIP_STYLE
        ),
        grid: { top: 18, left: 148, right: 82, bottom: 26 },
        xAxis: {
          type: "value",
          minInterval: 1,
          splitLine: { lineStyle: { color: COLORS.grid, type: "dashed" } },
          axisLabel: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted }
        },
        yAxis: {
          type: "category",
          data: ordered.map((p) => p.profile),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 12, fontWeight: 700, color: COLORS.ink }
        },
        series: [
          {
            type: "bar",
            barMaxWidth: 26,
            data: ordered.map((p, idx) => ({
              value: p.count,
              itemStyle: {
                color: palette[(ordered.length - 1 - idx) % palette.length],
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "right",
              distance: 8,
              fontFamily: FONT_MONO,
              fontWeight: 700,
              fontSize: 11,
              color: COLORS.ink,
              formatter: (p) => {
                const row = ordered[p.dataIndex];
                return `${row.count} (${String(row.pct).replace(".", ",")} %)`;
              }
            }
          }
        ]
      });

      const yearsStrip = document.getElementById("vc-years-strip");
      const byYear =
        Array.isArray(vc.fatalities_by_year) && vc.fatalities_by_year.length
          ? vc.fatalities_by_year
          : [
              { year: 2023, count: 3, events: 3 },
              { year: 2024, count: 4, events: 4 },
              { year: 2025, count: 5, events: 5 },
              { year: 2026, count: 4, events: 3 }
            ];
      if (yearsStrip) {
        yearsStrip.style.gridTemplateColumns = `repeat(${byYear.length}, minmax(0, 1fr))`;
        yearsStrip.innerHTML = byYear
          .map(
            (y) => `
          <div class="fare-note-item" style="text-align:center">
            <span class="mono" style="font-size:0.7rem;color:#52525B">${esc(y.year)}</span>
            <strong class="mono" style="font-size:1.25rem;margin-top:2px">${esc(y.count)}</strong>
            <span style="font-size:0.7rem;color:#52525B">fallecidos</span>
          </div>`
          )
          .join("");
      }
    },

    renderFatalTable() {
      const tbody = document.getElementById("vc-fatal-tbody");
      if (!tbody) return;
      const vc = this.getVcData();

      let events = Array.isArray(vc.fatal_events) ? vc.fatal_events : [];
      if (!events.length && this.datasets && this.datasets.crashes && Array.isArray(this.datasets.crashes.features)) {
        events = this.datasets.crashes.features
          .filter((f) => f.properties && f.properties.fatal && !(f.properties.actors || []).includes("animal"))
          .map((f) => f.properties)
          .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      }

      const totalFatalities = events.reduce((acc, ev) => acc + Number(ev.fatalities || 1), 0);
      const summaryNote = document.getElementById("vc-fatal-summary-note");
      if (summaryNote && events.length) {
        summaryNote.textContent = `${totalFatalities} personas fallecidas en ${events.length} siniestros mortales humanos documentados (2023–2026).`;
      }

      const ctrl = this.getChartsCtrl();
      if (ctrl) {
        ctrl.csvStore["vc-fatal-events"] = {
          headers: ["fecha", "barrio", "corredor", "perfil", "actores", "fallecidos", "titular", "medio", "enlace"],
          rows: events.map((ev) => [
            ev.date || ev.year || "",
            ev.barrio_name || "",
            ev.corridor || "",
            ev.profile || "",
            (ev.actors || []).join(" + "),
            ev.fatalities || 1,
            ev.headline || "",
            ev.outlet || "",
            ev.url || ""
          ])
        };
      }

      if (!events.length) {
        tbody.innerHTML = `<tr><td colspan="4" style="color:#52525B">Sin registros mortales disponibles.</td></tr>`;
        return;
      }

      tbody.innerHTML = events
        .map((ev) => {
          const url = safeUrl(ev.url);
          const actorsText = (ev.actors || [])
            .map((a) => ACTOR_LABELS[a] || a)
            .join(", ");
          const multiTag =
            Number(ev.fatalities || 1) > 1
              ? ` <span class="status-pill status-pill--red">${ev.fatalities} fallecidos</span>`
              : "";
          return `
          <tr>
            <td class="mono" style="white-space:nowrap;font-size:0.78rem">${esc(ev.date || ev.year)}</td>
            <td>
              <strong>${esc(ev.barrio_name || "Gijón")}</strong>
              ${ev.corridor && ev.corridor !== "Otros viales urbanos" ? `<div style="font-size:0.74rem;color:#52525B">${esc(ev.corridor)}</div>` : ""}
            </td>
            <td>
              <span class="tag">${esc(ev.profile || actorsText || "—")}</span>
              ${actorsText ? `<div style="font-size:0.72rem;color:#52525B;margin-top:3px">${esc(actorsText)}</div>` : ""}
            </td>
            <td>
              <div style="font-size:0.82rem;line-height:1.4">${esc(ev.headline || "Siniestro mortal")}${multiTag}</div>
              ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer" class="mono" style="font-size:0.72rem">${esc(ev.outlet || "Fuente hemeroteca")} ↗</a>` : ""}
            </td>
          </tr>`;
        })
        .join("");
    },

    /* ----------------------------------------------------------------------
       5A. DGT 2024 Dot Plot inside Visión Cero
       ---------------------------------------------------------------------- */
    renderDgtChart(metricKey) {
      this.currentDgtMetric = metricKey;
      const ctrl = this.getChartsCtrl();
      if (!ctrl || !this.datasets || !this.datasets.metrics) return;

      const raw = this.datasets.metrics.dgt_cohort_2024;
      const cities = Array.isArray(raw) ? raw : raw && Array.isArray(raw.cities) ? raw.cities : [];
      const mediansObj =
        !Array.isArray(raw) && raw && raw.medians
          ? raw.medians
          : this.datasets.metrics.dgt_cohort_2024_medians || {};

      const metricLabels = {
        pedestrians_minor: "Peatones heridos leves (DGT 2024)",
        motorcycles_minor: "Motoristas heridos leves (DGT 2024)",
        fatalities: "Personas fallecidas en vías urbanas (DGT 2024)",
        total_victims_crashes: "Total siniestros con víctimas (DGT 2024)"
      };

      const sorted = [...cities].sort((a, b) => (a[metricKey] || 0) - (b[metricKey] || 0));
      const vals = sorted.map((c) => Number(c[metricKey] || 0));
      const computedMedian = vals.length
        ? vals.length % 2
          ? vals[Math.floor(vals.length / 2)]
          : (vals[vals.length / 2 - 1] + vals[vals.length / 2]) / 2
        : 0;
      const medianVal = mediansObj && mediansObj[metricKey] !== undefined ? Number(mediansObj[metricKey]) : computedMedian;

      ctrl.csvStore["vc-dgt"] = {
        headers: ["ciudad", "es_gijon", "peatones_leves", "motos_leves", "fallecidos", "total_siniestros_victimas", "hospitalizados"],
        rows: [...sorted]
          .reverse()
          .map((c) => [c.city, c.is_gijon ? "si" : "no", c.pedestrians_minor, c.motorcycles_minor, c.fatalities, c.total_victims_crashes, c.hospitalized])
      };

      const gijonObj = sorted.find((c) => c.is_gijon);
      const gijonCityName = gijonObj ? gijonObj.city : "Gijón / Xixón";

      ctrl.mountChart("vc-dgt", "chart-vc-dgt", {
        animationDuration: 450,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "line" },
            formatter: (params) => {
              const p = params[0];
              const row = sorted[p.dataIndex];
              if (!row) return "";
              return `<strong>${esc(row.city)}</strong><br/>${metricLabels[metricKey]}: <b class="mono">${row[metricKey]}</b><br/>Mediana cohorte: <span class="mono">${medianVal.toFixed(1)}</span>`;
            }
          },
          TOOLTIP_STYLE
        ),
        grid: { top: 32, left: 136, right: 98, bottom: 38 },
        xAxis: {
          type: "value",
          name: metricLabels[metricKey] || metricKey,
          nameLocation: "middle",
          nameGap: 24,
          nameTextStyle: { fontFamily: FONT_MONO, fontSize: 10, color: COLORS.muted },
          splitLine: { lineStyle: { color: COLORS.grid, type: "dashed" } },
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
          {
            type: "bar",
            barWidth: 2,
            silent: true,
            data: sorted.map((c) => ({
              value: c[metricKey] || 0,
              itemStyle: { color: c.is_gijon ? COLORS.red : "#D4D4D8" }
            }))
          },
          {
            name: metricLabels[metricKey],
            type: "scatter",
            symbolSize: (val, params) => (sorted[params.dataIndex].is_gijon ? 15 : 10),
            data: sorted.map((c) => ({
              value: c[metricKey] || 0,
              itemStyle: {
                color: c.is_gijon ? COLORS.red : COLORS.ink2,
                borderColor: "#FFFFFF",
                borderWidth: 2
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
              lineStyle: { color: COLORS.ink2, type: "dashed", width: 1.5 },
              label: {
                formatter: `Mediana: ${medianVal.toFixed(1)}`,
                fontFamily: FONT_MONO,
                fontSize: 10,
                backgroundColor: COLORS.lime,
                color: COLORS.ink,
                padding: [3, 7],
                borderRadius: 0
              },
              data: [{ xAxis: medianVal }]
            }
          }
        ]
      });
    },

    bindDgtSelector() {
      const group = document.getElementById("vc-dgt-metric-selector");
      if (!group) return;
      group.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-vc-dgt-metric]");
        if (!btn) return;
        group.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
        btn.classList.add("is-active");
        this.renderDgtChart(btn.dataset.vcDgtMetric);
      });
    },

    /* ----------------------------------------------------------------------
       5B. 12 Bushnell Radar Speed Points Table
       ---------------------------------------------------------------------- */
    renderSpeedPointsTable() {
      const tbody = document.getElementById("vc-speed-tbody");
      if (!tbody) return;
      const vc = this.getVcData();

      let points = vc.speed_campaigns && Array.isArray(vc.speed_campaigns.points) ? vc.speed_campaigns.points : [];
      if (!points.length && this.datasets && this.datasets.speed && Array.isArray(this.datasets.speed.features)) {
        points = this.datasets.speed.features.map((f) => f.properties || {});
      }

      const ctrl = this.getChartsCtrl();
      if (ctrl) {
        ctrl.csvStore["vc-speed-points"] = {
          headers: ["id", "campana", "barrio", "fecha", "duracion_min", "muestra_veh", "flujo_veh_h", "severidad", "streetview_url"],
          rows: points.map((p) => [
            p.id || "",
            p.campaign || "",
            p.barrio_name || "",
            p.date || "",
            p.duration_min ?? "",
            p.sample_size ?? "",
            p.implied_flow_vph ?? "",
            p.severity_label || p.severity || "",
            p.streetview_url || ""
          ])
        };
      }

      tbody.innerHTML = points
        .map((p) => {
          const svUrl = safeUrl(p.streetview_url);
          const sevCls = severityClass(p.severity);
          const sym = severitySymbol(p.severity);
          return `
          <tr>
            <td class="mono" style="font-size:0.76rem;font-weight:700">${esc(p.id || "—")}</td>
            <td>
              <strong>${esc(p.campaign || "—")}</strong>
              <div style="font-size:0.74rem;color:#52525B">${esc(p.barrio_name || "")}</div>
            </td>
            <td class="mono" style="font-size:0.78rem;white-space:nowrap">${esc(p.date || "—")}</td>
            <td class="mono" style="font-size:0.78rem">${esc(p.sample_size ?? 50)} veh. <span style="color:#52525B">(${esc(p.duration_min ?? "—")} min)</span></td>
            <td class="mono" style="font-weight:700">${p.implied_flow_vph !== undefined && p.implied_flow_vph !== null ? `${Number(p.implied_flow_vph).toFixed(1)} veh/h` : "—"}</td>
            <td><span class="status-pill ${sevCls}">${sym} ${esc(p.severity_label || p.severity || "—")}</span></td>
            <td>${svUrl ? `<a href="${esc(svUrl)}" target="_blank" rel="noopener noreferrer" class="mono" style="font-size:0.75rem">Street View ↗</a>` : "—"}</td>
          </tr>`;
        })
        .join("");
    },

    /* ----------------------------------------------------------------------
       5C. Underreporting Funnel + Ambulatorio de Titulares
       ---------------------------------------------------------------------- */
    renderUnderreportingAndClinic() {
      const vc = this.getVcData();
      const ctrl = this.getChartsCtrl();
      const seriesData = ctrl && typeof ctrl.getDgtConsolidatedData === "function" ? ctrl.getDgtConsolidatedData() : null;
      const summary = (seriesData && seriesData.summary) || {};
      const pr = vc.press_vs_reality || {};

      const refYear = pr.year || summary.latest_dgt_year || 2025;
      const pressCount = pr.press_news ?? pr.press_2025 ?? 77;
      const dgtCount = pr.dgt_victims_crashes ?? pr.dgt_victims_2025 ?? summary.latest_dgt_crashes ?? 676;
      const pressDgtPct =
        pr.press_dgt_share_pct !== undefined && pr.press_dgt_share_pct !== null
          ? Number(pr.press_dgt_share_pct)
          : dgtCount
            ? Number(((pressCount / dgtCount) * 100).toFixed(1))
            : 11.4;
      const policeMin = Number(pr.police_est_min || 1190);
      const policeMax = Number(pr.police_est_max || 1440);
      const pressPolicePct = pr.press_police_share_pct || pr.press_share_pct || "5,3–6,5 %";
      const press2026 = pr.press_2026 ?? summary.press_2026 ?? 111;
      const dgtYoy =
        pr.dgt_delta_24_25_pct !== undefined && pr.dgt_delta_24_25_pct !== null
          ? Number(pr.dgt_delta_24_25_pct)
          : summary.delta_24_25_pct !== undefined && summary.delta_24_25_pct !== null
            ? Number(summary.delta_24_25_pct)
            : 15.0;
      const dgtMultiple =
        pr.press_ratio_dgt !== undefined && pr.press_ratio_dgt !== null
          ? Number(pr.press_ratio_dgt).toFixed(1).replace(".", ",")
          : pressCount
            ? (dgtCount / pressCount).toFixed(1).replace(".", ",")
            : "8,8";
      const policeMid = (policeMin + policeMax) / 2 || 1315;
      const pressBarPct = Math.max(5, Math.min(100, Math.round((pressCount / policeMid) * 100)));
      const dgtBarPct = Math.max(15, Math.min(100, Math.round((dgtCount / policeMid) * 100)));

      const funnelEl = document.getElementById("vc-underreporting-funnel");
      if (funnelEl) {
        funnelEl.innerHTML = `
          <div class="vc-funnel-step vc-funnel-step--highlight">
            <span class="card__kicker mono">1 · LO QUE SALE EN PRENSA (${esc(refYear)})</span>
            <div class="vc-funnel-step__num mono">${esc(pressCount)}</div>
            <div style="font-size:0.84rem;font-weight:700">${esc(pressDgtPct.toFixed(1).replace(".", ","))} % de DGT · ~${esc(pressPolicePct)} del total policial</div>
            <div class="vc-funnel-bar"><div class="vc-funnel-bar__fill" style="width:${pressBarPct}%;background:#EA580C"></div></div>
            <p class="vc-stat-card__meta">Noticias registradas en prensa local en ${esc(refYear)}. <strong>Nota 2026:</strong> ya constan <strong>${esc(press2026)}</strong> noticias en prensa, aún sin balance DGT consolidado.</p>
          </div>
          <div class="vc-funnel-step">
            <span class="card__kicker mono">2 · SINIESTROS CON VÍCTIMAS (DGT ${esc(refYear)})</span>
            <div class="vc-funnel-step__num mono">${esc(dgtCount)}</div>
            <div style="font-size:0.84rem;font-weight:700">+${esc(dgtYoy.toFixed(1).replace(".", ","))} % vs ${esc(refYear - 1)} · ${esc(dgtMultiple)}× más que la prensa</div>
            <div class="vc-funnel-bar"><div class="vc-funnel-bar__fill" style="width:${dgtBarPct}%;background:#243D08"></div></div>
            <p class="vc-stat-card__meta">Balance oficial consolidado DGT en el término municipal de Gijón (+23,1 % desde 2023: 549 → 588 → 676).</p>
          </div>
          <div class="vc-funnel-step">
            <span class="card__kicker mono">3 · SINIESTROS POLICIALES ESTIMADOS / AÑO</span>
            <div class="vc-funnel-step__num mono">${fmtInt(policeMin)}–${fmtInt(policeMax)}</div>
            <div style="font-size:0.84rem;font-weight:700">Base completa (sin publicar en abierto)</div>
            <div class="vc-funnel-bar"><div class="vc-funnel-bar__fill" style="width:100%;background:#000000"></div></div>
            <p class="vc-stat-card__meta">${esc(pr.explanation || `En ${refYear} la prensa recogió ${pressCount} noticias (${pressDgtPct.toFixed(1).replace(".", ",")} % de DGT) frente a ${dgtCount} siniestros con víctimas consolidados por la DGT y ${fmtInt(policeMin)}–${fmtInt(policeMax)} actuaciones policiales estimadas al año.`)}</p>
          </div>
        `;
      }

      const clinicEl = document.getElementById("vc-headline-clinic");
      const examples =
        Array.isArray(vc.headline_clinic) && vc.headline_clinic.length
          ? vc.headline_clinic
          : [
              {
                tag: "Voz pasiva y «coche fantasma»",
                passive_headline: "Un peatón resulta herido tras ser atropellado por un coche en un paso de peatones",
                system_safe_rewrite: "El conductor de un turismo arrolla a una persona en un cruce sin visibilidad despejada",
                why_it_matters: "Nombrar la agencia y el diseño del cruce permite debatir medidas de prevención."
              }
            ];

      if (clinicEl) {
        clinicEl.innerHTML = examples
          .map(
            (ex) => `
          <article class="vc-clinic-card">
            <span class="tag" style="align-self:flex-start">${esc(ex.tag || "Ambulatorio de Titulares")}</span>
            <div class="vc-clinic-before">
              <span class="vc-clinic-label">✕ Titular habitual (voz pasiva / fatalista)</span>
              «${esc(ex.passive_headline)}»
            </div>
            <div class="vc-clinic-after">
              <span class="vc-clinic-label">✓ Enfoque Sistema Seguro (OXM)</span>
              «${esc(ex.system_safe_rewrite)}»
            </div>
            <p class="vc-clinic-why">${esc(ex.why_it_matters)}</p>
          </article>`
          )
          .join("");
      }
    },

    ensureCharts() {
      if (this.chartsInitialized) {
        const ctrl = this.getChartsCtrl();
        if (ctrl) ctrl.resizeAll();
        return;
      }
      this.chartsInitialized = true;
      this.renderDgtConsolidatedSeriesChart();
      this.renderSurvivalChart();
      this.renderProfilesChart();
      this.renderDgtChart(this.currentDgtMetric);
    }
  };

  window.OXM.VisionCeroController = VisionCeroController;
})();
