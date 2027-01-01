/* ============================================================================
   OXM — Noticias en Prensa Controller (#prensa)
   Carga 100 % LAZY de ./data/press_news.json solo al abrir la pestaña #prensa
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const CATEGORY_META = {
    seguridad: { label: "Seguridad vial", cls: "status-pill--red" },
    transporte: { label: "Transporte", cls: "status-pill--teal" },
    bici_peaton: { label: "Bici y peatón", cls: "status-pill--green" },
    coche_zbe: { label: "Vehículo y ZBE", cls: "status-pill--amber" },
    oxm: { label: "OXM", cls: "status-pill--olive" }
  };

  const MONTHS_ES = [
    "ene",
    "feb",
    "mar",
    "abr",
    "may",
    "jun",
    "jul",
    "ago",
    "sep",
    "oct",
    "nov",
    "dic"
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
    return /^https?:\/\//i.test(url.trim()) ? url.trim() : "";
  }

  function fmtInt(n) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    return Math.round(num)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function fmtDec(n, d) {
    const num = Number(n);
    if (!Number.isFinite(num)) return "—";
    return num.toFixed(d === undefined ? 1 : d).replace(".", ",");
  }

  function normalizeText(str) {
    return String(str || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  }

  function formatDateEs(iso) {
    if (!iso) return "—";
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return String(iso);
    const day = Number(m[3]);
    const mon = MONTHS_ES[Number(m[2]) - 1] || m[2];
    return `${day} ${mon} ${m[1]}`;
  }

  function formatGeneratedAt(iso) {
    if (!iso) return "—";
    const d = String(iso).slice(0, 10);
    const t = String(iso).match(/T(\d{2}:\d{2})/);
    return t ? `${formatDateEs(d)} · ${t[1]} UTC` : formatDateEs(d);
  }

  const PrensaController = {
    data: null,
    loading: false,
    failed: false,
    bound: false,
    activeCategory: "all",
    activeOutlet: "all",
    searchQuery: "",

    init() {
      // Strictly lazy: do NOT fetch press_news.json on initial page boot.
      this.bindEvents();
    },

    bindEvents() {
      if (this.bound) return;
      this.bound = true;

      const catGroup = document.getElementById("press-category-filters");
      if (catGroup) {
        catGroup.addEventListener("click", (e) => {
          const btn = e.target.closest("[data-press-cat]");
          if (!btn) return;
          this.activeCategory = btn.dataset.pressCat || "all";
          catGroup.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
          btn.classList.add("is-active");
          this.renderGrid();
        });
      }

      const outletSel = document.getElementById("press-outlet-select");
      if (outletSel) {
        outletSel.addEventListener("change", () => {
          this.activeOutlet = outletSel.value || "all";
          this.renderGrid();
        });
      }

      const searchInput = document.getElementById("press-search-input");
      if (searchInput) {
        searchInput.addEventListener("input", (e) => {
          this.searchQuery = e.target.value || "";
          this.renderGrid();
        });
      }
    },

    async ensureLoaded() {
      this.bindEvents();
      if (this.data) return;
      if (this.loading) return;
      this.loading = true;
      this.failed = false;

      const grid = document.getElementById("press-news-grid");
      if (grid) {
        grid.innerHTML = `<div class="press-state-box mono">Cargando hemeroteca diaria de prensa…</div>`;
      }

      try {
        const res = await fetch("./data/press_news.json?v=20270101d");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        this.data = json;
        this.hydrateHeader();
        this.hydrateCategoryCounts();
        this.hydrateOutletSelector();
        this.renderGrid();
        this.renderHemeroteca();
      } catch (err) {
        console.warn("No se pudo cargar press_news.json:", err);
        this.failed = true;
        if (grid) {
          grid.innerHTML = `<div class="press-state-box">No se pudo cargar el archivo <code>press_news.json</code>. Inténtalo de nuevo más tarde.</div>`;
        }
      } finally {
        this.loading = false;
      }
    },

    hydrateHeader() {
      const el = document.getElementById("press-schedule-meta");
      if (!el || !this.data) return;

      const itemsCount =
        (this.data.stats && this.data.stats.total_items) ||
        (Array.isArray(this.data.items) ? this.data.items.length : 0);
      const genText = formatGeneratedAt(this.data.generated_at || this.data.generated_date);

      el.innerHTML = `
        <span class="status-pill status-pill--green">● Actualización diaria automática · 06:15 UTC</span>
        <span class="press-meta-chip mono">Última carga: ${esc(genText)}</span>
        <span class="press-meta-chip mono"><strong>${fmtInt(itemsCount)}</strong> noticias</span>
      `;
    },

    hydrateCategoryCounts() {
      const catGroup = document.getElementById("press-category-filters");
      if (!catGroup || !this.data) return;

      const items = Array.isArray(this.data.items) ? this.data.items : [];
      const byCat = (this.data.stats && this.data.stats.by_category) || {};
      const counts = { all: items.length };

      if (Object.keys(byCat).length) {
        Object.assign(counts, byCat);
      } else {
        items.forEach((it) => {
          const c = it.category || "other";
          counts[c] = (counts[c] || 0) + 1;
        });
      }

      catGroup.querySelectorAll("[data-press-cat]").forEach((btn) => {
        const key = btn.dataset.pressCat;
        const base = btn.textContent.replace(/\s*\(\d+\)$/, "");
        btn.textContent = `${base} (${counts[key] || 0})`;
      });
    },

    hydrateOutletSelector() {
      const sel = document.getElementById("press-outlet-select");
      if (!sel || !this.data) return;

      const items = Array.isArray(this.data.items) ? this.data.items : [];
      const map = new Map();
      items.forEach((it) => {
        const o = (it.outlet || "Otro").trim();
        map.set(o, (map.get(o) || 0) + 1);
      });

      const sorted = Array.from(map.entries()).sort((a, b) => {
        if (b[1] !== a[1]) return b[1] - a[1];
        return a[0].localeCompare(b[0], "es");
      });

      sel.innerHTML =
        `<option value="all">Todos los medios (${items.length})</option>` +
        sorted
          .map(
            ([name, count]) =>
              `<option value="${esc(name)}">${esc(name)} (${count})</option>`
          )
          .join("");
    },

    renderGrid() {
      const grid = document.getElementById("press-news-grid");
      const countEl = document.getElementById("press-result-count");
      if (!grid || !this.data) return;

      const items = Array.isArray(this.data.items) ? this.data.items : [];
      const q = normalizeText(this.searchQuery.trim());

      const filtered = items.filter((it) => {
        if (this.activeCategory !== "all" && it.category !== this.activeCategory) {
          return false;
        }
        if (this.activeOutlet !== "all" && (it.outlet || "Otro").trim() !== this.activeOutlet) {
          return false;
        }
        if (q) {
          const hay = normalizeText(`${it.title || ""} ${it.summary || ""} ${it.outlet || ""}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (countEl) {
        countEl.textContent = `${filtered.length} de ${items.length} noticias`;
      }

      if (!filtered.length) {
        grid.innerHTML = `<div class="press-state-box">No hay noticias que coincidan con los filtros seleccionados.</div>`;
        return;
      }

      grid.innerHTML = filtered
        .map((it) => {
          const catInfo = CATEGORY_META[it.category] || {
            label: it.category || "Movilidad",
            cls: "status-pill--gray"
          };
          const url = safeUrl(it.url);
          const rawSummary = String(it.summary || "").trim();
          const summary =
            rawSummary.length > 185 ? `${rawSummary.slice(0, 182)}…` : rawSummary;
          const oxmCls = it.is_oxm ? " press-card--oxm" : "";

          return `
          <article class="press-card${oxmCls}">
            <div class="press-card__top">
              <span class="press-card__outlet mono">${esc(it.outlet || "Prensa")}</span>
              <span class="press-card__date mono">${esc(formatDateEs(it.date || it.published_at))}</span>
            </div>
            <div class="press-card__cat">
              <span class="status-pill ${catInfo.cls}">${esc(catInfo.label)}</span>
            </div>
            <h3 class="press-card__title">
              ${
                url
                  ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(it.title || "Noticia")} <span class="press-card__ext" aria-hidden="true">↗</span></a>`
                  : esc(it.title || "Noticia")
              }
            </h3>
            ${summary ? `<p class="press-card__summary">${esc(summary)}</p>` : ""}
          </article>`;
        })
        .join("");
    },

    renderHemeroteca() {
      const container = document.getElementById("press-hemeroteca-block");
      if (!container || !this.data) return;

      const hem = this.data.hemeroteca_siniestros;
      if (!hem || !hem.available) {
        container.hidden = true;
        return;
      }
      container.hidden = false;

      const outlets = Array.isArray(hem.by_outlet) ? hem.by_outlet.slice(0, 6) : [];
      const years = Array.isArray(hem.by_year) ? hem.by_year : [];
      const maxShare = outlets.reduce((m, o) => Math.max(m, Number(o.share_pct) || 0), 1);

      container.innerHTML = `
        <article class="card press-hem-card">
          <div class="card__head">
            <div class="card__title-group">
              <h2 class="card__title">Hemeroteca OXM de siniestros en prensa (${esc((hem.date_range && hem.date_range.oldest || "2023").slice(0, 4))}–${esc((hem.date_range && hem.date_range.newest || "2026").slice(0, 4))})</h2>
              <p class="card__subtitle">Base ciudadana recopilada a partir de noticias locales mientras no existe un registro abierto municipal en tiempo real.</p>
            </div>
            <div class="card__tools">
              <button type="button" class="btn btn--black btn--xs" data-goto-tab="vision-cero">Abrir Visión Cero →</button>
              <button type="button" class="btn btn--outline-black btn--xs" data-goto-tab="mapa" data-goto-param="seguridad">Ver en mapa →</button>
            </div>
          </div>

          <div class="press-hem-grid">
            <div class="press-hem-stats">
              <div class="press-hem-kpi">
                <span class="press-hem-kpi__k">Siniestros documentados</span>
                <strong class="mono press-hem-kpi__v">${fmtInt(hem.total_crashes ?? 343)}</strong>
                <span class="mono press-hem-kpi__sub">${fmtInt(hem.total_with_url ?? 341)} con enlace a noticia</span>
              </div>
              <div class="press-hem-kpi">
                <span class="press-hem-kpi__k">Con vulnerables (VRU)</span>
                <strong class="mono press-hem-kpi__v">${fmtInt(hem.vru_crashes ?? 179)}</strong>
                <span class="mono press-hem-kpi__sub">${fmtInt(hem.atropellos ?? 71)} atropellos · ${fmtInt(hem.fatal_crashes ?? 15)} mortales</span>
              </div>
              <div class="press-hem-years">
                <span class="mono press-hem-subhead">Evolución anual en hemeroteca</span>
                <div class="press-hem-year-chips">
                  ${years
                    .map(
                      (y) =>
                        `<span class="press-year-chip mono"><strong>${esc(y.year)}</strong>: ${fmtInt(y.count)} (${fmtInt(y.fatal)} mort.)</span>`
                    )
                    .join("")}
                </div>
              </div>
            </div>

            <div class="press-hem-outlets">
              <span class="mono press-hem-subhead">Desglose por medio de comunicación</span>
              <div class="press-hem-bars">
                ${outlets
                  .map((o) => {
                    const w = Math.max(4, Math.round(((Number(o.share_pct) || 0) / maxShare) * 100));
                    return `
                    <div class="press-hem-bar-row">
                      <span class="press-hem-bar-row__lbl">${esc(o.outlet)}</span>
                      <div class="press-hem-bar-track"><div class="press-hem-bar-fill" style="width:${w}%"></div></div>
                      <span class="mono press-hem-bar-row__val"><strong>${fmtInt(o.count)}</strong> (${fmtDec(o.share_pct, 1)} %)</span>
                    </div>`;
                  })
                  .join("")}
              </div>
            </div>
          </div>
        </article>
      `;
    }
  };

  window.OXM.PrensaController = PrensaController;
})();
