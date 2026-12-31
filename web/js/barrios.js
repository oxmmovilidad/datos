/* ============================================================================
   OXM — Fichas de Barrio (24 barrios urbanos) & Instant Barrio Finder
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const QUICK_CONTRAST_SLUGS = [
    "nuevo-roces",
    "la-calzada",
    "cimavilla",
    "el-llano",
    "el-natahoyo",
    "centro"
  ];

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function scoreTierClass(score) {
    if (score >= 11) return "barrio-score-pill--high";
    if (score >= 7) return "barrio-score-pill--mid";
    return "barrio-score-pill--low";
  }

  const BarriosController = {
    datasets: null,
    barrios: [],
    themes: [],
    selectedId: null,
    searchQuery: "",
    sortMode: "score-desc",
    miniChart: null,

    init(datasets) {
      this.datasets = datasets;
      this.barrios = (datasets.barrios && datasets.barrios.barrios) || [];
      this.themes = (datasets.barrios && datasets.barrios.themes) || [];
      if (this.barrios.length) {
        const sorted = [...this.barrios].sort((a, b) => b.atlas_score - a.atlas_score);
        this.selectedId = sorted[0].id;
      }

      this.populateHomeFinder();
      this.bindSidebarControls();
      this.renderSidebarList();
      if (this.selectedId) {
        this.renderDossier(this.selectedId);
      }

      window.addEventListener("resize", () => this.resizeChart());
    },

    populateHomeFinder() {
      const sel = document.getElementById("home-barrio-select");
      const form = document.getElementById("home-barrio-form");
      const quickWrap = document.getElementById("home-quick-barrios");

      if (sel) {
        const alpha = [...this.barrios].sort((a, b) => a.name.localeCompare(b.name, "es"));
        sel.innerHTML =
          '<option value="">Elige uno de los 24 barrios urbanos…</option>' +
          alpha
            .map((b) => `<option value="${esc(b.id)}">${esc(b.name)} (${b.atlas_score}/${b.atlas_max || 15})</option>`)
            .join("");
      }

      if (form && sel) {
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          if (sel.value && window.OXM.navigateTo) {
            window.OXM.navigateTo("barrios", sel.value);
          }
        });
      }

      if (quickWrap) {
        const picks = [];
        QUICK_CONTRAST_SLUGS.forEach((slug) => {
          const hit = this.barrios.find(
            (b) =>
              b.id === slug ||
              b.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(slug.replace("-", " "))
          );
          if (hit && !picks.includes(hit)) picks.push(hit);
        });
        const finalPicks = picks.length ? picks : this.barrios.slice(0, 6);

        quickWrap.innerHTML = finalPicks
          .map(
            (b) =>
              `<button type="button" class="pill" data-quick-barrio="${esc(b.id)}">${esc(b.name)} <span class="mono" style="opacity:0.75">${b.atlas_score}/15</span></button>`
          )
          .join("");

        quickWrap.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-quick-barrio]");
          if (!btn) return;
          if (window.OXM.navigateTo) {
            window.OXM.navigateTo("barrios", btn.dataset.quickBarrio);
          }
        });
      }
    },

    bindSidebarControls() {
      const searchEl = document.getElementById("barrio-search-input");
      const sortEl = document.getElementById("barrio-sort-select");

      if (searchEl) {
        searchEl.addEventListener("input", () => {
          this.searchQuery = searchEl.value.trim().toLowerCase();
          this.renderSidebarList();
        });
      }

      if (sortEl) {
        sortEl.addEventListener("change", () => {
          this.sortMode = sortEl.value;
          this.renderSidebarList();
        });
      }
    },

    getFilteredSorted() {
      const q = this.searchQuery;
      let list = this.barrios.filter((b) => {
        if (!q) return true;
        return (
          b.name.toLowerCase().includes(q) ||
          (b.district && b.district.toLowerCase().includes(q))
        );
      });

      list.sort((a, b) => {
        if (this.sortMode === "score-desc") return b.atlas_score - a.atlas_score || a.name.localeCompare(b.name, "es");
        if (this.sortMode === "score-asc") return a.atlas_score - b.atlas_score || a.name.localeCompare(b.name, "es");
        if (this.sortMode === "crashes-desc") return (b.crashes_total || 0) - (a.crashes_total || 0);
        if (this.sortMode === "abandoned-desc") return (b.abandoned_total || 0) - (a.abandoned_total || 0);
        return a.name.localeCompare(b.name, "es");
      });

      return list;
    },

    renderSidebarList() {
      const listEl = document.getElementById("barrios-list");
      if (!listEl) return;
      const items = this.getFilteredSorted();

      if (!items.length) {
        listEl.innerHTML = `<div style="padding:16px;font-size:0.84rem;color:#52525B">Sin resultados para "${esc(this.searchQuery)}".</div>`;
        return;
      }

      listEl.innerHTML = items
        .map(
          (b) => `
        <button type="button" class="barrio-item ${b.id === this.selectedId ? "is-active" : ""}" role="option" aria-selected="${b.id === this.selectedId}" data-select-barrio="${esc(b.id)}">
          <div>
            <span class="barrio-item__name">${esc(b.name)}</span>
            <span class="barrio-item__district mono">${esc(b.district || "Urbano")} · ${b.crashes_total || 0} sin. · ${b.abandoned_total || 0} ab.</span>
          </div>
          <span class="barrio-score-pill ${scoreTierClass(b.atlas_score)}">${b.atlas_score}/${b.atlas_max || 15}</span>
        </button>`
        )
        .join("");

      listEl.querySelectorAll("[data-select-barrio]").forEach((btn) => {
        btn.addEventListener("click", () => {
          this.selectBarrio(btn.dataset.selectBarrio, true);
        });
      });
    },

    selectBarrio(barrioId, updateHash) {
      const exists = this.barrios.find((b) => b.id === barrioId);
      if (!exists) return;
      this.selectedId = barrioId;
      this.renderSidebarList();
      this.renderDossier(barrioId);
      if (updateHash && window.location.hash !== `#barrios/${barrioId}`) {
        history.replaceState(null, "", `#barrios/${barrioId}`);
      }
    },

    computeCityAverages() {
      const n = this.barrios.length || 1;
      const sum = (fn) => this.barrios.reduce((acc, b) => acc + (Number(fn(b)) || 0), 0);
      return {
        atlas: Number((sum((b) => b.atlas_score) / n).toFixed(1)),
        crashes: Number((sum((b) => b.crashes_total) / n).toFixed(1)),
        vru: Number((sum((b) => b.crashes_vru) / n).toFixed(1)),
        abandoned: Number((sum((b) => b.abandoned_total) / n).toFixed(1)),
        gijonbici: Number((sum((b) => b.gijonbici_stations) / n).toFixed(1))
      };
    },

    renderDossier(barrioId) {
      const container = document.getElementById("barrio-dossier");
      const b = this.barrios.find((x) => x.id === barrioId);
      if (!container || !b) return;

      const vruPct = b.crashes_total ? Math.round(((b.crashes_vru || 0) / b.crashes_total) * 100) : 0;
      const avg = this.computeCityAverages();

      const presentThemes = this.themes.filter((t) => b.theme_access && b.theme_access[t.id]);
      const missingThemes = this.themes.filter((t) => !(b.theme_access && b.theme_access[t.id]));

      // Latest crashes in this barrio from crashes.geojson
      const barrioCrashes = ((this.datasets.crashes && this.datasets.crashes.features) || [])
        .filter((f) => f.properties && f.properties.barrio_id === b.id)
        .sort((a, z) => String(z.properties.date || "").localeCompare(String(a.properties.date || "")))
        .slice(0, 4);

      container.innerHTML = `
        <article class="dossier-card">
          <div class="dossier-head">
            <div>
              <div class="drawer-tags" style="margin-bottom:8px">
                <span class="status-pill status-pill--${b.in_ora ? "gray" : "amber"}">${b.in_ora ? "Zona ORA regulada" : "Fuera de ORA"}</span>
                <span class="tag">Distrito ${esc(b.district || "Urbano")}</span>
              </div>
              <h2 class="dossier-head__title">${esc(b.name)}</h2>
              <p class="dossier-head__note">${esc(b.atlas_note || "Ficha territorial de movilidad sostenible y proximidad cotidiana.")}</p>
              <div style="margin-top:14px">
                <button type="button" class="btn btn--black btn--sm" id="btn-barrio-goto-map">Ver este barrio en el Mapa →</button>
              </div>
            </div>
            <div class="dossier-score-box">
              <div class="dossier-score-box__val mono">${b.atlas_score}<span style="font-size:1rem;opacity:0.55">/${b.atlas_max || 15}</span></div>
              <span class="dossier-score-box__lbl mono">ATLAS 15 MINUTOS<br/>Media Xixón: ${avg.atlas}</span>
            </div>
          </div>

          <div class="dossier-body">
            <!-- 4 KPIs -->
            <div class="dossier-kpi-strip">
              <div class="mini-stat">
                <span class="mini-stat__k">Siniestros OXM</span>
                <div class="mini-stat__v mono">${b.crashes_total ?? 0}</div>
                <span class="mini-stat__sub mono">En 2026: ${b.crashes_2026 ?? 0} · Media: ${avg.crashes}</span>
              </div>
              <div class="mini-stat">
                <span class="mini-stat__k">Peso vulnerables (VRU)</span>
                <div class="mini-stat__v mono">${vruPct} %</div>
                <span class="mini-stat__sub mono">${b.crashes_vru ?? 0} siniestros con VRU</span>
              </div>
              <div class="mini-stat">
                <span class="mini-stat__k">Vehículos abandonados</span>
                <div class="mini-stat__v mono">${b.abandoned_total ?? 0}</div>
                <span class="mini-stat__sub mono">Media barrio: ${avg.abandoned}</span>
              </div>
              <div class="mini-stat">
                <span class="mini-stat__k">Estaciones GijónBici</span>
                <div class="mini-stat__v mono">${b.gijonbici_stations ?? 0}</div>
                <span class="mini-stat__sub mono">Media barrio: ${avg.gijonbici}</span>
              </div>
            </div>

            <!-- 15 Services Checklist -->
            <div>
              <div class="card__head" style="margin-bottom:12px">
                <h3 class="card__title">15 servicios · ${presentThemes.length} cubiertos, ${missingThemes.length} pendientes</h3>
              </div>
              <div class="services-checklist-grid">
                ${this.themes
                  .map((t) => {
                    const has = !!(b.theme_access && b.theme_access[t.id]);
                    return `
                    <div class="service-chip ${has ? "service-chip--yes" : "service-chip--no"}">
                      <span>${esc(t.label)}</span>
                      <span class="service-chip__icon">${has ? "✓" : "✕"}</span>
                    </div>`;
                  })
                  .join("")}
              </div>
            </div>

            <!-- Comparative Mini-Chart + Key Issues -->
            <div class="dossier-bottom-grid">
              <div class="card" style="padding:16px">
                <h3 class="card__title" style="margin-bottom:8px">${esc(b.name)} vs media de Gijón</h3>
                <div id="chart-barrio-compare" class="chart-box chart-box--sm"></div>
              </div>

              <div class="card" style="padding:16px;gap:12px">
                <h3 class="card__title">Claves y últimos siniestros</h3>
                ${
                  b.key_issues && b.key_issues.length
                    ? `<ul class="issues-list">${b.key_issues.map((it) => `<li>${esc(it)}</li>`).join("")}</ul>`
                    : `<p class="card__note" style="margin:0">Sin alertas editoriales adicionales registradas.</p>`
                }
                ${
                  barrioCrashes.length
                    ? `<div style="border-top:1px solid rgba(0,0,0,0.06);padding-top:10px">
                        <ul class="issues-list" style="font-size:0.8rem">
                          ${barrioCrashes
                            .map((f) => {
                              const p = f.properties;
                              return `<li><span class="mono">${esc(p.date || p.year)}</span> — ${esc(p.headline || "Siniestro")}</li>`;
                            })
                            .join("")}
                        </ul>
                      </div>`
                    : ""
                }
              </div>
            </div>
          </div>
        </article>
      `;

      const mapBtn = document.getElementById("btn-barrio-goto-map");
      if (mapBtn) {
        mapBtn.addEventListener("click", () => {
          if (window.OXM.navigateTo) {
            window.OXM.navigateTo("mapa", `barrio:${b.id}`);
          }
        });
      }

      this.renderCompareChart(b, avg);
    },

    renderCompareChart(barrio, avg) {
      const el = document.getElementById("chart-barrio-compare");
      if (!el || typeof echarts === "undefined") return;
      if (this.miniChart) {
        this.miniChart.dispose();
      }
      const chart = echarts.init(el, null, { renderer: "canvas" });
      chart.setOption({
        animationDuration: 350,
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: "#FFFFFF",
          borderColor: "rgba(0, 0, 0, 0.08)",
          borderWidth: 1,
          textStyle: { color: "#000000", fontSize: 12 },
          extraCssText: "box-shadow:0 8px 24px rgba(0,0,0,0.08);border-radius:0;"
        },
        legend: {
          top: 0,
          right: 0,
          itemWidth: 10,
          itemHeight: 10,
          textStyle: { fontFamily: '"IBM Plex Mono", monospace', fontSize: 10 }
        },
        grid: { top: 28, left: 96, right: 20, bottom: 22 },
        xAxis: {
          type: "value",
          splitLine: { lineStyle: { color: "#E5E7EB", type: "dashed" } },
          axisLabel: { fontFamily: '"IBM Plex Mono", monospace', fontSize: 10 }
        },
        yAxis: {
          type: "category",
          data: ["GijónBici", "Abandonados", "VRU", "Siniestros", "Atlas 15m"],
          axisLine: { lineStyle: { color: "rgba(0, 0, 0, 0.14)" } },
          axisLabel: { fontFamily: '"DM Sans", sans-serif', fontSize: 11, color: "#000000" }
        },
        series: [
          {
            name: barrio.name,
            type: "bar",
            barMaxWidth: 12,
            data: [
              barrio.gijonbici_stations || 0,
              barrio.abandoned_total || 0,
              barrio.crashes_vru || 0,
              barrio.crashes_total || 0,
              barrio.atlas_score || 0
            ],
            itemStyle: { color: "#BEFF5E", borderColor: "#000000", borderWidth: 1, borderRadius: 0 }
          },
          {
            name: "Media Xixón",
            type: "bar",
            barMaxWidth: 12,
            data: [avg.gijonbici, avg.abandoned, avg.vru, avg.crashes, avg.atlas],
            itemStyle: { color: "#27272A", borderRadius: 0 }
          }
        ]
      });
      this.miniChart = chart;
    },

    resizeChart() {
      if (this.miniChart && !this.miniChart.isDisposed()) {
        this.miniChart.resize();
      }
    }
  };

  window.OXM.BarriosController = BarriosController;
})();
