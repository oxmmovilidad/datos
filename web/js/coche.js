/* ============================================================================
   OXM — Vehículo Privado y Aparcamiento Controller (#coche)
   Fuente: dashboard_metrics.json -> private_vehicle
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
    slate: "#334155",
    amber: "#D97706",
    red: "#DC2626",
    ink: "#000000",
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

  const CocheController = {
    datasets: null,
    chartsInitialized: false,

    init(datasets) {
      this.datasets = datasets;
      this.renderKpis();
      this.renderPadronTrendNote();
      this.renderSupplyCallouts();
      this.renderCaseCards();
      this.renderOxmStudies();
      this.renderDgtCamerasViewer();
      this.renderTransparencyGaps();
    },

    getPv() {
      return (
        (this.datasets &&
          this.datasets.metrics &&
          this.datasets.metrics.private_vehicle) ||
        {}
      );
    },

    getChartsCtrl() {
      return window.OXM.ChartsController || null;
    },

    ensureCharts() {
      if (this.chartsInitialized) return;
      if (typeof echarts === "undefined" || !this.getChartsCtrl()) return;
      this.chartsInitialized = true;
      this.renderPadronChart();
      this.renderSupplyChart();
    },

    /* ----------------------------------------------------------------------
       5 Editorial KPIs
       ---------------------------------------------------------------------- */
    renderKpis() {
      const grid = document.getElementById("car-kpi-grid");
      if (!grid) return;

      const pv = this.getPv();
      const fp = pv.fleet_padron || {};
      const b25 = fp.breakdown_2025 || {};
      const mr25 = (fp.motorization_rates && fp.motorization_rates.padron_2025_estimated) || {};
      const growth = fp.turismos_growth_2023_2025 || {};

      const ps = pv.parking_supply || {};
      const wf = ps.waffle_oxm || {};
      const avp = ps.av_portugal_case || {};

      const ext = pv.oxm_externalities_crossref || {};
      const ab = ext.abandoned_vehicles || {};
      const noise = ext.noise_exposure_2022 || {};

      const cards = [
        {
          label: "Turismos (Padrón 2025)",
          value: fmtInt(b25.turismos ?? 122971),
          unit: `~${Math.round(mr25.turismos_per_1000_hab_approx ?? 458)}/1.000 hab.`,
          delta: `+${fmtInt(growth.delta ?? 1672)} (+${fmtDec(growth.pct ?? 1.38, 2)} %) vs 2023`,
          status: "amber",
          micro: `${fmtInt(b25.total_vehiculos ?? 163891)} vehículos totales censados en el Padrón Municipal 2025.`
        },
        {
          label: "Plazas de aparcamiento",
          value: fmtInt(wf.total_spaces ?? 142000),
          unit: `${fmtDec(wf.spaces_per_vehicle ?? 1.17, 2)} pl./veh.`,
          delta: `${fmtDec(wf.private_spaces_pct ?? 74.2, 1)} % privadas · ${fmtDec(wf.street_public_spaces_pct ?? 25.8, 1)} % calle`,
          status: "amber",
          micro: `~${fmtInt(wf.private_spaces_approx ?? 105364)} garajes privados frente a ~${fmtInt(wf.street_public_spaces_approx ?? 36636)} en calle.`
        },
        {
          label: "Vehículos abandonados",
          value: fmtInt(ab.total ?? wf.abandoned_vehicles_oxm ?? 217),
          unit: "Mapa OUM",
          delta: `${fmtDec(ab.outside_ora_pct ?? wf.abandoned_outside_ora_pct ?? 97.2, 1)} % fuera de zona ORA`,
          status: "red",
          micro: `${fmtInt(ab.outside_ora_count ?? 211)} en calle gratuita frente a solo ${fmtInt(ab.inside_ora_count ?? 6)} dentro de ORA.`
        },
        {
          label: "Coste / plaza neta Av. Portugal",
          value: `${fmtInt(avp.cost_per_net_space_eur ?? 21635)} €`,
          unit: "+208 netas",
          delta: `${fmtDec((avp.budget_eur ?? 4500000) / 1e6, 1)} M€ NextGen (${fmtInt(avp.spaces ?? 486)} vs ${fmtInt(avp.previous_spaces ?? 278)} prev.)`,
          status: "red",
          micro: "Aparcamiento disuasorio gratuito que motivó el desvío en bucle de la L18."
        },
        {
          label: "Población >55 dB tráfico",
          value: `${fmtDec(noise.over_55_lden_pct ?? 62.6, 1)} %`,
          unit: "Lden 2022",
          delta: `${fmtInt(noise.over_55_lden_pop ?? 170585)} hab. · ${fmtDec(noise.over_50_lnight_pct ?? 41.5, 1)} % noche (>50 dB)`,
          status: "red",
          micro: "El tráfico rodado es la fuente dominante del ruido urbano en Gijón."
        }
      ];

      grid.innerHTML = cards
        .map((c) => {
          const sym = c.status === "green" ? "●" : c.status === "amber" ? "◆" : "▲";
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

    /* ----------------------------------------------------------------------
       Chart 1: Padrón Municipal de Vehículos 2025 por categoría
       ---------------------------------------------------------------------- */
    renderPadronTrendNote() {
      const el = document.getElementById("car-padron-trend");
      if (!el) return;

      const fp = this.getPv().fleet_padron || {};
      const series = Array.isArray(fp.turismos_series) ? fp.turismos_series : [];
      const growth = fp.turismos_growth_2023_2025 || {};
      const b25 = fp.breakdown_2025 || {};

      const trendText = series.length
        ? series.map((s) => `${s.year}: ${fmtInt(s.turismos)}`).join(" → ")
        : "2023: 121.299 → 2024: 121.695 → 2025: 122.971";

      el.innerHTML = `
        <div class="car-note-chip">
          <span class="car-note-chip__k mono">Tendencia turismos 2023–2025</span>
          <strong class="mono">${esc(trendText)}</strong>
          <span>+${fmtInt(growth.delta ?? 1672)} turismos (+${fmtDec(growth.pct ?? 1.38, 2)} %) en 2 años.</span>
        </div>
        <div class="car-note-chip">
          <span class="car-note-chip__k mono">Parque motorizado total (2025)</span>
          <strong class="mono">${fmtInt(b25.total_vehiculos ?? 163891)} vehículos</strong>
          <span>Turismos + camiones/furgonetas: ${fmtInt(b25.turismos_mas_camiones ?? 132470)}.</span>
        </div>
      `;
    },

    renderPadronChart() {
      const ctrl = this.getChartsCtrl();
      const fp = this.getPv().fleet_padron || {};
      const b = fp.breakdown_2025 || {};
      if (!ctrl) return;

      const rows = [
        { label: "Turismos", val: b.turismos ?? 122971 },
        { label: "Motocicletas", val: b.motocicletas ?? 21165 },
        { label: "Camiones y furgonetas", val: b.camiones_y_furgonetas ?? 9499 },
        { label: "Ciclomotores", val: b.ciclomotores ?? 4495 },
        { label: "Tractores", val: b.tractores ?? 2824 },
        { label: "Remolques", val: b.remolques ?? 1457 },
        { label: "Semirremolques", val: b.semiremolques ?? 798 },
        { label: "Autobuses", val: b.autobuses ?? 682 }
      ];

      const total = b.total_vehiculos || rows.reduce((a, r) => a + r.val, 0);

      ctrl.csvStore["car-padron"] = {
        headers: ["categoria", "vehiculos_2025", "cuota_pct"],
        rows: rows.map((r) => [
          r.label,
          r.val,
          total ? ((r.val / total) * 100).toFixed(2) : ""
        ])
      };

      const rev = [...rows].reverse();

      ctrl.mountChart("car-padron", "chart-car-padron", {
        animationDuration: 450,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const idx = params && params[0] ? params[0].dataIndex : 0;
              const r = rev[idx];
              if (!r) return "";
              const pct = total ? ((r.val / total) * 100).toFixed(1).replace(".", ",") : "—";
              return `<strong>${esc(r.label)}</strong><br/>Padrón 2025: <b class="mono">${fmtInt(r.val)}</b> (${pct} %)`;
            }
          },
          TOOLTIP_STYLE
        ),
        grid: { top: 10, left: 150, right: 86, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.grid, type: "dashed" } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))
          }
        },
        yAxis: {
          type: "category",
          data: rev.map((r) => r.label),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisTick: { show: false },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        series: [
          {
            name: "Vehículos 2025",
            type: "bar",
            barMaxWidth: 18,
            showBackground: true,
            backgroundStyle: { color: COLORS.track, borderRadius: 0 },
            data: rev.map((r) => ({
              value: r.val,
              itemStyle: {
                color: r.label === "Turismos" ? COLORS.olive : "#4D6B26",
                borderRadius: 0
              }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10.5,
              fontWeight: 700,
              color: COLORS.olive,
              formatter: (p) => fmtInt(p.value)
            }
          }
        ]
      });
    },

    /* ----------------------------------------------------------------------
       Chart 2: Oferta de aparcamiento (estudio OXM + desglose OpenData) + VE
       ---------------------------------------------------------------------- */
    renderSupplyCallouts() {
      const topEl = document.getElementById("car-supply-macro");
      const evEl = document.getElementById("car-ev-contrast");
      const pv = this.getPv();
      const ps = pv.parking_supply || {};
      const wf = ps.waffle_oxm || {};
      const ev = (pv.special_parking_and_ev && pv.special_parking_and_ev.ev_charging) || {};

      if (topEl) {
        const privPct = wf.private_spaces_pct ?? 74.2;
        const pubPct = wf.street_public_spaces_pct ?? 25.8;
        topEl.innerHTML = `
          <div class="car-macro-bar">
            <div class="car-macro-bar__head mono">
              <span><strong>${fmtInt(wf.total_spaces ?? 142000)} plazas totales</strong> (Estudio OXM / PMUS)</span>
              <span>${fmtDec(privPct, 1)} % privadas · ${fmtDec(pubPct, 1)} % calle</span>
            </div>
            <div class="car-macro-track" aria-label="Reparto privado frente a calle">
              <div class="car-macro-seg car-macro-seg--priv" style="width:${privPct}%">
                <span class="mono">Privadas ~${fmtInt(wf.private_spaces_approx ?? 105364)} (${fmtDec(privPct, 1)} %)</span>
              </div>
              <div class="car-macro-seg car-macro-seg--pub" style="width:${pubPct}%">
                <span class="mono">Calle ~${fmtInt(wf.street_public_spaces_approx ?? 36636)}</span>
              </div>
            </div>
          </div>
        `;
      }

      if (evEl) {
        const osmEv = ev.osm_overpass_2027 ?? 70;
        const muniEv = ev.opendata_gijon_id795_2019 ?? 9;
        const ratio = ev.gap_factor ?? 7.8;
        const ops = Array.isArray(ev.top_operators_osm) ? ev.top_operators_osm.slice(0, 5) : [];
        const opsTxt = ops.map((o) => `${o.operator} (${o.stations})`).join(" · ");

        evEl.innerHTML = `
          <div class="car-ev-box">
            <div class="car-ev-box__head">
              <span class="mono car-ev-box__k">Recarga vehículo eléctrico · Contraste OSM vs OpenData</span>
              <span class="status-pill status-pill--amber">◆ Desfase ${fmtDec(ratio, 1)}×</span>
            </div>
            <div class="car-ev-bars">
              <div class="car-ev-row">
                <span class="car-ev-row__lbl">OpenStreetMap (2027)</span>
                <div class="car-ev-track"><div class="car-ev-fill" style="width:100%"></div></div>
                <strong class="mono">${fmtInt(osmEv)} pts</strong>
              </div>
              <div class="car-ev-row">
                <span class="car-ev-row__lbl">Catálogo municipal id=795 (2019)</span>
                <div class="car-ev-track"><div class="car-ev-fill car-ev-fill--stale" style="width:${Math.max(8, Math.round((muniEv / Math.max(osmEv, 1)) * 100))}%"></div></div>
                <strong class="mono">${fmtInt(muniEv)} pts</strong>
              </div>
            </div>
            ${opsTxt ? `<p class="car-ev-box__ops mono">Operadores OSM: ${esc(opsTxt)}</p>` : ""}
          </div>
        `;
      }
    },

    renderSupplyChart() {
      const ctrl = this.getChartsCtrl();
      const pv = this.getPv();
      const ps = pv.parking_supply || {};
      const ora = pv.ora_regulated_parking || {};
      const surf = ps.surface_lots_id452 || {};
      const rot = ps.underground_rotation_id453 || {};
      const res = ps.underground_residents_id451 || {};
      const avp = ps.av_portugal_case || {};
      if (!ctrl) return;

      const oraMid =
        ora.estimated_spaces && ora.estimated_spaces.min && ora.estimated_spaces.max
          ? Math.round((ora.estimated_spaces.min + ora.estimated_spaces.max) / 2)
          : 5500;

      const rows = [
        {
          label: `Superficie OpenData (${surf.lots_count_2019 ?? 59} bolsas)`,
          val: surf.total_spaces_2019 ?? 9446,
          note: "Inventario municipal id=452 (2019)",
          color: COLORS.olive
        },
        {
          label: `Zona ORA (${ora.sectors_count ?? 13} sectores, est.)`,
          val: oraMid,
          note: "Estimación 5.000–6.000 plazas reguladas",
          color: "#3F6212"
        },
        {
          label: `Subt. rotación (${rot.facilities_count ?? 24} parkings*)`,
          val: rot.known_total_spaces_subset ?? 4466,
          note: "Plazas declaradas en KML id=453 (subconjunto con dato)",
          color: COLORS.slate
        },
        {
          label: `Subt. residentes (${res.facilities_count ?? 7} parkings)`,
          val: res.total_spaces ?? 1647,
          note: "Inventario municipal id=451",
          color: "#64748B"
        },
        {
          label: "Disuasorio Av. Portugal (2026)",
          val: avp.spaces ?? 486,
          note: `4,5 M€ NextGen (+${avp.net_new_spaces ?? 208} netas · 21.635 €/plaza)`,
          color: COLORS.teal
        }
      ];

      ctrl.csvStore["car-supply"] = {
        headers: ["segmento_oferta", "plazas", "nota"],
        rows: rows.map((r) => [r.label, r.val, r.note])
      };

      const rev = [...rows].reverse();

      ctrl.mountChart("car-supply", "chart-car-supply", {
        animationDuration: 450,
        tooltip: Object.assign(
          {
            trigger: "axis",
            axisPointer: { type: "shadow" },
            formatter: (params) => {
              const idx = params && params[0] ? params[0].dataIndex : 0;
              const r = rev[idx];
              if (!r) return "";
              return `<strong>${esc(r.label)}</strong><br/>Plazas: <b class="mono">${fmtInt(r.val)}</b><br/><span style="color:#52525B;font-size:11px">${esc(r.note)}</span>`;
            }
          },
          TOOLTIP_STYLE
        ),
        grid: { top: 10, left: 192, right: 72, bottom: 26 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: COLORS.grid, type: "dashed" } },
          axisLabel: {
            fontFamily: FONT_MONO,
            fontSize: 10,
            color: COLORS.muted,
            formatter: (v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))
          }
        },
        yAxis: {
          type: "category",
          data: rev.map((r) => r.label),
          axisLine: { lineStyle: { color: COLORS.axis } },
          axisTick: { show: false },
          axisLabel: { fontFamily: FONT_SANS, fontSize: 11, color: COLORS.ink }
        },
        series: [
          {
            name: "Plazas",
            type: "bar",
            barMaxWidth: 20,
            showBackground: true,
            backgroundStyle: { color: COLORS.track, borderRadius: 0 },
            data: rev.map((r) => ({
              value: r.val,
              itemStyle: { color: r.color, borderRadius: 0 }
            })),
            label: {
              show: true,
              position: "right",
              fontFamily: FONT_MONO,
              fontSize: 10.5,
              fontWeight: 700,
              color: COLORS.olive,
              formatter: (p) => fmtInt(p.value)
            }
          }
        ]
      });
    },

    /* ----------------------------------------------------------------------
       4 Case / Evidence Cards: Av. Portugal, ORA, Special/EV, Externalities
       ---------------------------------------------------------------------- */
    renderCaseCards() {
      const pv = this.getPv();
      const ps = pv.parking_supply || {};
      const avp = ps.av_portugal_case || {};
      const ora = pv.ora_regulated_parking || {};
      const sp = pv.special_parking_and_ev || {};
      const ext = pv.oxm_externalities_crossref || {};

      // 1. Caso Av. Portugal
      const portEl = document.getElementById("car-case-portugal");
      if (portEl) {
        const avpUrl = safeUrl(avp.oxm_url);
        portEl.innerHTML = `
          <div class="car-mini-kpis">
            <div class="car-mini-kpi">
              <span class="car-mini-kpi__k">Plazas finales / previas</span>
              <strong class="mono">${fmtInt(avp.spaces ?? 486)} / ${fmtInt(avp.previous_spaces ?? 278)}</strong>
            </div>
            <div class="car-mini-kpi">
              <span class="car-mini-kpi__k">Plazas netas nuevas</span>
              <strong class="mono">+${fmtInt(avp.net_new_spaces ?? 208)}</strong>
            </div>
            <div class="car-mini-kpi">
              <span class="car-mini-kpi__k">Coste por plaza neta</span>
              <strong class="mono">${fmtInt(avp.cost_per_net_space_eur ?? 21635)} €</strong>
            </div>
          </div>
          <p class="card__note" style="margin:0">
            Reconstruido en 2 niveles con <strong>${fmtDec((avp.budget_eur ?? 4500000) / 1e6, 1)} M€</strong> (${esc(avp.funding || "NextGenerationEU")}) en régimen gratuito.
          </p>
          <div class="car-callout-warn">
            <strong>Impacto en transporte público (L18):</strong>
            <span>${esc(avp.emtusa_l18_impact || "El desvío en bucle de la Línea 18 de EMTUSA penaliza los tiempos de viaje de Nuevo Gijón y El Polígono.")}</span>
          </div>
          <div class="car-card-actions">
            <button type="button" class="btn btn--black btn--xs" data-goto-tab="mapa" data-goto-param="abandonados">Ver en el mapa →</button>
            ${avpUrl ? `<a href="${esc(avpUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-black btn--xs">Análisis OXM L18 ↗</a>` : ""}
          </div>
        `;
      }

      // 2. Zona ORA
      const oraEl = document.getElementById("car-case-ora");
      if (oraEl) {
        const tar = ora.tariffs_reference || {};
        const sch = ora.schedule || {};
        const crit = ora.oxm_policy_critique || {};
        const pts = Array.isArray(crit.key_points) ? crit.key_points : [];
        const critUrl = safeUrl(crit.source);

        oraEl.innerHTML = `
          <div class="car-mini-kpis">
            <div class="car-mini-kpi">
              <span class="car-mini-kpi__k">Sectores ORA</span>
              <strong class="mono">${fmtInt(ora.sectors_count ?? 13)} zonas</strong>
            </div>
            <div class="car-mini-kpi">
              <span class="car-mini-kpi__k">Tarifa zona azul</span>
              <strong class="mono">${fmtDec(tar.blue_zone_eur_hour ?? 0.95, 2)} €/h</strong>
            </div>
            <div class="car-mini-kpi">
              <span class="car-mini-kpi__k">Tope diario (${tar.max_stay_hours ?? 9}h)</span>
              <strong class="mono">${fmtDec(tar.max_daily_eur ?? 8.55, 2)} €</strong>
            </div>
          </div>
          <div class="car-meta-lines mono">
            <span><strong>Gestor:</strong> ${esc(ora.manager || "Empresa Mixta de Tráfico")}</span>
            <span><strong>Horario:</strong> ${esc(sch.weekdays || "L–V 09–14 / 16–20")} · ${esc(sch.saturday || "S 09–14")} · ${esc(sch.sunday_holidays || "D y fest. gratis")}</span>
            <span><strong>Apps:</strong> ${(tar.payment_apps || ["Telpark", "ElParking"]).map(esc).join(", ")} · Anulación denuncia ~${fmtInt(tar.fine_cancellation_approx_eur ?? 7)} €</span>
          </div>
          ${pts.length ? `<ul class="car-bullet-list">${pts.slice(0, 3).map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""}
          <div class="car-card-actions">
            <button type="button" class="btn btn--black btn--xs" data-goto-tab="analisis" data-goto-param="espacio">Efecto frontera ORA →</button>
            ${critUrl ? `<a href="${esc(critUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn--outline-black btn--xs">Xixón free parking ↗</a>` : ""}
          </div>
        `;
      }

      // 3. Plazas especiales y recarga VE
      const specEl = document.getElementById("car-case-special");
      if (specEl) {
        const pmr = sp.pmr_spaces_id449 || {};
        const moto = sp.moto_zones_id450 || {};
        const load = sp.loading_unloading_id826 || {};
        const taxi = sp.taxis_id539 || {};
        const z30 = sp.zonas_30_id842 || {};
        const ev = sp.ev_charging || {};

        const items = [
          { k: "Plazas PMR (id=449)", v: fmtInt(pmr.count ?? 399), sub: `Act. ${(pmr.updated || "2019").slice(0, 4)}` },
          { k: "Zonas motos (id=450)", v: fmtInt(moto.count ?? 254), sub: `Act. ${(moto.updated || "2019").slice(0, 4)}` },
          { k: "Carga y descarga (id=826)", v: fmtInt(load.count ?? 227), sub: `Act. ${(load.updated || "2019").slice(0, 4)}` },
          { k: "Licencias taxi (id=539)", v: fmtInt(taxi.licenses ?? 306), sub: "OpenData activo" },
          { k: "Recarga VE (OSM vs muni.)", v: `${fmtInt(ev.osm_overpass_2027 ?? 70)} / ${fmtInt(ev.opendata_gijon_id795_2019 ?? 9)}`, sub: `${fmtDec(ev.gap_factor ?? 7.8, 1)}× desfase` },
          { k: "Tramos Zona 30 (id=842)", v: fmtInt(z30.segments_count ?? 20), sub: `Act. ${(z30.updated || "2019").slice(0, 4)}` }
        ];

        specEl.innerHTML = `
          <div class="car-special-grid">
            ${items
              .map(
                (it) => `
              <div class="car-special-cell">
                <span class="car-special-cell__k">${esc(it.k)}</span>
                <strong class="mono car-special-cell__v">${esc(it.v)}</strong>
                <span class="mono car-special-cell__sub">${esc(it.sub)}</span>
              </div>`
              )
              .join("")}
          </div>
          <p class="card__note" style="margin:0">${esc(ev.note || "Los inventarios municipales de reservas especiales llevan congelados desde marzo de 2019.")}</p>
        `;
      }

      // 4. Externalidades
      const extEl = document.getElementById("car-case-externalities");
      if (extEl) {
        const spd = ext.speed_campaigns || {};
        const noise = ext.noise_exposure_2022 || {};
        const cam = ext.pedestrian_sidewalks_caminar_2026 || {};
        const rad = ext.fixed_radars || {};

        extEl.innerHTML = `
          <div class="car-ext-list">
            <div class="car-ext-row">
              <div>
                <strong>Velocidad (Radar ciudadano Bushnell OXM)</strong>
                <p>${esc(spd.note || "0 de 12 puntos cumplen el límite 20/30 (600 vehículos medidos; 4 puntos en nivel crítico).")}</p>
              </div>
              <span class="status-pill status-pill--red">${fmtInt(spd.green_compliant_points ?? 0)}/${fmtInt(spd.total_points ?? 12)} verde</span>
            </div>
            <div class="car-ext-row">
              <div>
                <strong>Ruido viario (Mapa del Ruido 2022)</strong>
                <p>${fmtInt(noise.over_55_lden_pop ?? 170585)} hab. (${fmtDec(noise.over_55_lden_pct ?? 62.6, 1)} %) &gt;55 dB día · ${fmtInt(noise.over_50_lnight_pop ?? 113201)} hab. (${fmtDec(noise.over_50_lnight_pct ?? 41.5, 1)} %) &gt;50 dB noche.</p>
              </div>
              <span class="status-pill status-pill--red">${fmtDec(noise.over_55_lden_pct ?? 62.6, 1)} % &gt;55 dB</span>
            </div>
            <div class="car-ext-row">
              <div>
                <strong>Aceras y espacio peatonal (Caminar 2026)</strong>
                <p>Nota media ${fmtDec(cam.sidewalks_rating_mean ?? 2.61, 2)}/5 · ${fmtDec(cam.sidewalks_fail_pct ?? 44.8, 1)} % suspende · ${fmtInt(cam.sidewalks_inventory_pieces ?? 35)} piezas IG (${fmtDec(cam.sidewalks_inventory_pct ?? 34.7, 1)} %) denuncian invasión o estrechez.</p>
              </div>
              <span class="status-pill status-pill--amber">${fmtDec(cam.sidewalks_rating_mean ?? 2.61, 2)}/5 aceras</span>
            </div>
            <div class="car-ext-row">
              <div>
                <strong>Radares señalizados en el concejo (DGT + OSM)</strong>
                <p>${fmtInt(rad.fijo ?? 23)} cabinas fijas · ${fmtInt(rad.tramo ?? 1)} radar de tramo (AS-19) · ${fmtInt(rad.foto_rojo ?? 2)} foto-rojo (+ ${fmtInt(rad.pedagogicos_informativos ?? 14)} paneles pedagógicos).</p>
              </div>
              <button type="button" class="btn-link mono" data-goto-tab="mapa" data-goto-param="seguridad">Ver ${fmtInt(rad.total_systems ?? 26)} en mapa →</button>
            </div>
          </div>
        `;
      }
    },

    renderOxmStudies() {
      const grid = document.getElementById("car-oxm-studies");
      if (!grid) return;
      const studies = Array.isArray(this.getPv().oxm_studies) ? this.getPv().oxm_studies : [];
      if (!studies.length) return;

      grid.innerHTML = studies
        .map((s) => {
          const u = safeUrl(s.url);
          return `
          <article class="car-study-card">
            <div class="car-study-card__top mono">
              <span>${esc(s.date || "")}</span>
              ${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">oxm.es ↗</a>` : ""}
            </div>
            <h3 class="car-study-card__title">${esc(s.title)}</h3>
            <p class="car-study-card__desc">${esc(s.key_evidence)}</p>
          </article>`;
        })
        .join("");
    },

    /* ----------------------------------------------------------------------
       Collapsed <details> live viewer for 14 DGT cameras (0 KB image until opened)
       ---------------------------------------------------------------------- */
    renderDgtCamerasViewer() {
      const details = document.getElementById("car-dgt-cameras-details");
      const wrap = document.getElementById("car-dgt-cameras-viewer");
      if (!details || !wrap) return;

      const mountWithItems = (items) => {
        if (!items || !items.length) {
          wrap.innerHTML = `<p class="card__note" style="margin:0">No se pudieron cargar las cámaras DGT en este momento. <a href="https://infocar.dgt.es/etraffic/" target="_blank" rel="noopener noreferrer">Abrir eTraffic DGT ↗</a></p>`;
          return;
        }

        wrap.innerHTML = `
          <div class="dgt-cam-controls">
            <select id="car-dgt-cam-select" class="select-input" aria-label="Seleccionar cámara DGT">
              ${items.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} (PK ${esc(c.pk)})</option>`).join("")}
            </select>
            <button type="button" class="btn btn--black btn--sm" id="car-dgt-cam-refresh">Actualizar ↻</button>
            <button type="button" class="btn btn--outline-black btn--sm" data-goto-tab="mapa" data-goto-param="seguridad">Ver 14 en mapa →</button>
          </div>
          <div class="dgt-cam-frame dgt-cam-frame--panel">
            <img id="car-dgt-cam-img" alt="Cámara de tráfico DGT en directo" referrerpolicy="no-referrer" hidden />
            <p id="car-dgt-cam-status" class="card__note" style="margin:6px 0">Pulsa Actualizar o selecciona una cámara para ver la imagen en directo.</p>
          </div>
          <p id="car-dgt-cam-meta" class="mono card__note" style="margin:8px 0 0"></p>
          <p class="card__note" style="margin:6px 0 0">Fuente: NAP DGT DATEX2 v3.7 (acceso directo bajo clic, 0 KB en reposo). El Ayuntamiento de Gijón publica 0 cámaras urbanas en su portal Open Data.</p>
        `;

        const sel = document.getElementById("car-dgt-cam-select");
        const btn = document.getElementById("car-dgt-cam-refresh");
        const img = document.getElementById("car-dgt-cam-img");
        const statusEl = document.getElementById("car-dgt-cam-status");
        const meta = document.getElementById("car-dgt-cam-meta");

        let imageLoadedOnce = false;
        const loadSelected = () => {
          if (!sel || !img) return;
          const item = items.find((c) => c.id === sel.value) || items[0];
          const base = safeUrl(item && item.image_url);
          if (!base) return;
          imageLoadedOnce = true;
          if (statusEl) {
            statusEl.textContent = "Cargando imagen en directo desde DGT…";
            statusEl.hidden = false;
          }
          img.hidden = false;
          img.alt = `Cámara DGT ${item.name || ""}`;
          img.src = `${base}?t=${Date.now()}`;
          const hhmm = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
          if (meta) {
            meta.textContent = `${item.road} · PK ${item.pk} · ${item.barrio_name || "Gijón"} · Solicitado ${hhmm}`;
          }
        };

        if (img) {
          img.addEventListener("load", () => {
            if (statusEl) statusEl.hidden = true;
            img.hidden = false;
          });
          img.addEventListener("error", () => {
            img.hidden = true;
            if (statusEl) {
              statusEl.textContent = "Imagen temporalmente no disponible desde DGT; prueba otra cámara o pulsa Actualizar.";
              statusEl.hidden = false;
            }
          });
        }
        if (sel) sel.addEventListener("change", loadSelected);
        if (btn) btn.addEventListener("click", loadSelected);

        const triggerIfOpen = () => {
          if (details.open && !imageLoadedOnce) loadSelected();
        };
        details.addEventListener("toggle", triggerIfOpen);
        const summary = details.querySelector("summary");
        if (summary) {
          summary.addEventListener("click", () => setTimeout(triggerIfOpen, 30));
        }
        if (details.open) loadSelected();
      };

      const camData = this.getPv().dgt_cameras || {};
      const items = Array.isArray(camData.items) ? camData.items : [];
      if (items.length) {
        mountWithItems(items);
        return;
      }

      // Fallback if dashboard_metrics.json came from an older cache: load dgt_cameras.geojson directly
      fetch("./data/dgt_cameras.geojson?v=20270101f")
        .then((r) => (r.ok ? r.json() : null))
        .then((fc) => {
          const list = (fc && Array.isArray(fc.features) ? fc.features : []).map((f) => {
            const p = f.properties || {};
            return {
              id: p.id,
              name: p.name,
              road: p.road,
              pk: p.pk,
              image_url: p.image_url,
              barrio_name: p.barrio_name
            };
          });
          mountWithItems(list);
        })
        .catch(() => mountWithItems([]));
    },

    /* ----------------------------------------------------------------------
       Collapsed <details> with technical open-data gaps
       ---------------------------------------------------------------------- */
    renderTransparencyGaps() {
      const wrap = document.getElementById("car-transparency-gaps");
      if (!wrap) return;
      const g = this.getPv().transparency_gaps || {};

      const rows = [
        {
          code: "aparcamientos.json (Ocupación TR)",
          badge: `✕ HTTP ${(g.realtime_parking_occupancy && g.realtime_parking_occupancy.http_status) || 502}`,
          cls: "status-pill--red",
          desc: (g.realtime_parking_occupancy && g.realtime_parking_occupancy.note) || "Feed histórico de plazas libres en parkings fuera de servicio (HTTP 502)."
        },
        {
          code: "trafico.json (Aforos IMD)",
          badge: `✕ HTTP ${(g.traffic_counts_imd && g.traffic_counts_imd.http_status) || 502}`,
          cls: "status-pill--red",
          desc: (g.traffic_counts_imd && g.traffic_counts_imd.note) || "Sin datos abiertos de Intensidad Media Diaria ni espiras de tráfico (HTTP 502)."
        },
        {
          code: `Multas de tráfico (id=${(g.traffic_fines && g.traffic_fines.dataset_id) || 661})`,
          badge: `◆ Congelado ${(g.traffic_fines && g.traffic_fines.last_year_published) || 2018}`,
          cls: "status-pill--amber",
          desc: (g.traffic_fines && g.traffic_fines.note) || "Último ejercicio publicado en Open Data Gijón: 2018."
        },
        {
          code: "ZBE en NAP DGT (DATEX2)",
          badge: "✕ Gijón 0 · Oviedo SÍ",
          cls: "status-pill--red",
          desc: (g.zbe_nap_dgt && g.zbe_nap_dgt.note) || "Gijón no figura entre las 46 ciudades españolas publicadas en el NAP de la DGT; Oviedo sí está publicada."
        },
        {
          code: "Radares fijos municipales",
          badge: "✕ 0 datasets",
          cls: "status-pill--red",
          desc: "Sin catálogo abierto municipal de cinemómetros ni foto-rojo; inventariados por OXM cruzando DGT DATEX2 y OpenStreetMap."
        },
        {
          code: "Recarga VE (id=795) y flota compartida",
          badge: "◆ 9 vs 70 VE · 0 flota",
          cls: "status-pill--amber",
          desc: (g.ev_charging_catalog_stale && g.ev_charging_catalog_stale.note) || "Catálogo de recarga congelado en 2019 (9 puntos frente a 70 en OSM) y 0 datasets de carsharing/VMP."
        }
      ];

      wrap.innerHTML = rows
        .map(
          (r) => `
        <div class="pt-api-row">
          <div class="pt-api-row__top">
            <code class="mono pt-api-code">${esc(r.code)}</code>
            <span class="status-pill ${r.cls}">${esc(r.badge)}</span>
          </div>
          <p class="pt-api-row__desc">${esc(r.desc)}</p>
        </div>`
        )
        .join("");
    }
  };

  window.OXM.CocheController = CocheController;
})();
