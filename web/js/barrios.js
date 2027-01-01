/* ============================================================================
   OXM — Fichas de Barrio y Parroquia (46 zonas: 24 urbanas + 22 periurbanas/rurales)
   & Instant Barrio Finder
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const QUICK_CONTRAST_SLUGS = [
    "nuevo-roces",
    "la-calzada",
    "cimavilla",
    "el-llano",
    "el-natahoyo",
    "centro",
    "vega-la-camocha"
  ];

  // Periurban / rural zones that lead the optgroup (in this order)
  const PERIURBAN_FIRST = ["vega-la-camocha", "somio"];

  const REL_LABELS = {
    atraviesa: "atraviesa",
    bordea: "bordea",
    termina_en_nucleo_la_camocha: "termina en el núcleo de La Camocha"
  };

  function esc(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Lowercase + accent-free for instant search ("camocha" → "Vega – La Camocha")
  function norm(str) {
    return String(str === null || str === undefined ? "" : str)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[–—-]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function fmtInt(n) {
    const num = Number(n);
    if (n === null || n === undefined || !Number.isFinite(num)) return "—";
    return Math.round(num)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  }

  function fmtKm(n) {
    const num = Number(n);
    if (n === null || n === undefined || !Number.isFinite(num)) return "—";
    return num.toFixed(2).replace(".", ",");
  }

  function hasScore(b) {
    return !!b && typeof b.atlas_score === "number" && Number.isFinite(b.atlas_score);
  }

  function isUrban(b) {
    return !!b && (b.zone_type ? b.zone_type === "urbano" : hasScore(b));
  }

  function scopeLabel(b) {
    if (b.zone_type === "rural") return "Distrito Rural";
    if (b.zone_type === "periurbano") return "Periurbano";
    return "Casco urbano";
  }

  // Short tag for unscored zones in lists: "Rural" / "Periurbano"
  function shortScope(b) {
    return b.zone_type === "periurbano" ? "Periurbano" : "Rural";
  }

  function scoreTierClass(score) {
    if (score >= 11) return "barrio-score-pill--high";
    if (score >= 7) return "barrio-score-pill--mid";
    return "barrio-score-pill--low";
  }

  // "12/15" for scored zones, clean scope label otherwise (never null/15 or 0/15)
  function scoreText(b) {
    return hasScore(b) ? `${b.atlas_score}/${b.atlas_max || 15}` : shortScope(b);
  }

  const BarriosController = {
    datasets: null,
    barrios: [],
    themes: [],
    selectedId: null,
    searchQuery: "",
    scope: "all",
    sortMode: "score-desc",
    miniChart: null,

    init(datasets) {
      this.datasets = datasets;
      this.barrios = (datasets.barrios && datasets.barrios.barrios) || [];
      this.themes = (datasets.barrios && datasets.barrios.themes) || [];
      if (this.barrios.length) {
        const scored = this.barrios.filter(hasScore).sort((a, b) => b.atlas_score - a.atlas_score);
        this.selectedId = (scored[0] || this.barrios[0]).id;
      }

      this.populateHomeFinder();
      this.bindSidebarControls();
      this.renderSidebarList();
      if (this.selectedId) {
        this.renderSelectedBarrio(this.selectedId);
      }

      window.addEventListener("resize", () => this.resizeChart());
    },

    /* ------------------------------------------------------------------
       Home quick finder (46 zones, grouped)
       ------------------------------------------------------------------ */
    populateHomeFinder() {
      const sel = document.getElementById("home-barrio-select");
      const form = document.getElementById("home-barrio-form");
      const quickWrap = document.getElementById("home-quick-barrios");

      if (sel) {
        const byName = (a, b) => a.name.localeCompare(b.name, "es");
        const urban = this.barrios.filter(isUrban).sort(byName);
        const others = this.barrios.filter((b) => !isUrban(b));
        const lead = PERIURBAN_FIRST.map((id) => others.find((b) => b.id === id)).filter(Boolean);
        const rest = others.filter((b) => !PERIURBAN_FIRST.includes(b.id)).sort(byName);
        const periurban = [...lead, ...rest];

        const opt = (b) => {
          const tail = hasScore(b) ? ` (${b.atlas_score}/${b.atlas_max || 15})` : ` · ${shortScope(b)}`;
          return `<option value="${esc(b.id)}">${esc(b.name)}${tail}</option>`;
        };

        sel.innerHTML =
          '<option value="">Elige uno de los 46 barrios y parroquias…</option>' +
          `<optgroup label="Casco urbano (${urban.length})">${urban.map(opt).join("")}</optgroup>` +
          `<optgroup label="Periurbano y Distrito Rural (${periurban.length})">${periurban.map(opt).join("")}</optgroup>`;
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
          const hit = this.barrios.find((b) => b.id === slug);
          if (hit && !picks.includes(hit)) picks.push(hit);
        });
        const finalPicks = picks.length ? picks : this.barrios.slice(0, 6);

        quickWrap.innerHTML = finalPicks
          .map(
            (b) =>
              `<button type="button" class="pill" data-quick-barrio="${esc(b.id)}">${esc(b.name)} <span class="mono" style="opacity:0.75">${esc(scoreText(b))}</span></button>`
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

    /* ------------------------------------------------------------------
       Sidebar: scope filter + instant search + sort
       ------------------------------------------------------------------ */
    bindSidebarControls() {
      const searchEl = document.getElementById("barrio-search-input");
      const sortEl = document.getElementById("barrio-sort-select");
      const scopeEl = document.getElementById("barrio-scope-filter");

      if (searchEl) {
        searchEl.addEventListener("input", () => {
          this.searchQuery = norm(searchEl.value);
          this.renderSidebarList();
        });
      }

      if (sortEl) {
        sortEl.addEventListener("change", () => {
          this.sortMode = sortEl.value;
          this.renderSidebarList();
        });
      }

      if (scopeEl) {
        const urbanN = this.barrios.filter(isUrban).length;
        const otherN = this.barrios.length - urbanN;
        const labels = {
          all: `Todos (${this.barrios.length})`,
          urban: `Casco urbano (${urbanN})`,
          rural: `Periurbano y Rural (${otherN})`
        };
        scopeEl.querySelectorAll("[data-barrio-scope]").forEach((btn) => {
          const k = btn.dataset.barrioScope;
          if (labels[k]) btn.textContent = labels[k];
          btn.addEventListener("click", () => {
            this.scope = k;
            scopeEl.querySelectorAll("[data-barrio-scope]").forEach((x) => {
              x.classList.toggle("is-active", x === btn);
              x.setAttribute("aria-pressed", x === btn ? "true" : "false");
            });
            this.renderSidebarList();
          });
        });
      }
    },

    getFilteredSorted() {
      const q = this.searchQuery;
      const list = this.barrios.filter((b) => {
        if (this.scope === "urban" && !isUrban(b)) return false;
        if (this.scope === "rural" && isUrban(b)) return false;
        if (!q) return true;
        return norm(`${b.name} ${b.district || ""} ${scopeLabel(b)}`).includes(q);
      });

      const byName = (a, b) => a.name.localeCompare(b.name, "es");
      // Unscored zones always sink below scored ones in Atlas sorting
      const scoreCmp = (a, b, dir) => {
        const sa = hasScore(a);
        const sb = hasScore(b);
        if (sa && sb) return dir * (a.atlas_score - b.atlas_score) || byName(a, b);
        if (sa) return -1;
        if (sb) return 1;
        return byName(a, b);
      };

      list.sort((a, b) => {
        if (this.sortMode === "score-desc") return scoreCmp(a, b, -1);
        if (this.sortMode === "score-asc") return scoreCmp(a, b, 1);
        if (this.sortMode === "pop-desc") return (b.population || 0) - (a.population || 0) || byName(a, b);
        if (this.sortMode === "crashes-desc") return (b.crashes_total || 0) - (a.crashes_total || 0) || byName(a, b);
        if (this.sortMode === "abandoned-desc") return (b.abandoned_total || 0) - (a.abandoned_total || 0) || byName(a, b);
        return byName(a, b);
      });

      return list;
    },

    renderSidebarList() {
      const listEl = document.getElementById("barrios-list");
      if (!listEl) return;
      const items = this.getFilteredSorted();

      const countEl = document.getElementById("barrio-result-count");
      if (countEl) {
        countEl.textContent = `${items.length} de ${this.barrios.length} zonas`;
      }

      if (!items.length) {
        listEl.innerHTML = `<div style="padding:16px;font-size:0.84rem;color:#52525B">Sin resultados para "${esc(this.searchQuery)}".</div>`;
        return;
      }

      listEl.innerHTML = items
        .map((b) => {
          const pill = hasScore(b)
            ? `<span class="barrio-score-pill ${scoreTierClass(b.atlas_score)}">${esc(scoreText(b))}</span>`
            : `<span class="barrio-score-pill barrio-score-pill--scope">${esc(shortScope(b))}</span>`;
          return `
        <button type="button" class="barrio-item ${b.id === this.selectedId ? "is-active" : ""}" role="option" aria-selected="${b.id === this.selectedId}" data-select-barrio="${esc(b.id)}">
          <div>
            <span class="barrio-item__name">${esc(b.name)}</span>
            <span class="barrio-item__district mono">${esc(b.district || "Urbano")} · ${fmtInt(b.population)} hab. · ${b.crashes_total || 0} sin.</span>
          </div>
          ${pill}
        </button>`;
        })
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
      this.renderSelectedBarrio(barrioId);
      if (updateHash && window.location.hash !== `#barrios/${barrioId}`) {
        history.replaceState(null, "", `#barrios/${barrioId}`);
      }
    },

    computeCityAverages() {
      const all = this.barrios;
      const scored = all.filter(hasScore);
      const avgOf = (arr, fn) =>
        arr.length ? Number((arr.reduce((acc, b) => acc + (Number(fn(b)) || 0), 0) / arr.length).toFixed(1)) : 0;
      return {
        atlas: avgOf(scored, (b) => b.atlas_score),
        crashes: avgOf(all, (b) => b.crashes_total),
        vru: avgOf(all, (b) => b.crashes_vru),
        abandoned: avgOf(all, (b) => b.abandoned_total),
        gijonbici: avgOf(all, (b) => b.gijonbici_stations)
      };
    },

    // Backwards-compatible alias
    renderDossier(barrioId) {
      return this.renderSelectedBarrio(barrioId);
    },

    /* ------------------------------------------------------------------
       Ficha detallada
       ------------------------------------------------------------------ */
    renderConnectivityBlock(b) {
      const lines = Array.isArray(b.emtusa_lines) ? b.emtusa_lines : [];
      const rails = Array.isArray(b.rail_stations) ? b.rail_stations : [];
      const ways = Array.isArray(b.greenways) ? b.greenways : [];

      const emtusaHtml = lines.length
        ? `<ul class="rural-list">${lines
            .map((l) => {
              const viaj =
                l.viajeros_2025 !== null && l.viajeros_2025 !== undefined
                  ? ` · <strong>${fmtInt(l.viajeros_2025)} viaj./año</strong>`
                  : "";
              const stops =
                l.stops_in_zone !== null && l.stops_in_zone !== undefined
                  ? ` · ${l.stops_in_zone} paradas en la zona`
                  : "";
              return `<li><span class="rural-code mono">${esc(l.code)}</span> ${esc(l.nombre || "")}${viaj}<span class="rural-sub">${stops}</span></li>`;
            })
            .join("")}</ul>`
        : "";
      const ctaNote = b.cta_interurban_note
        ? `<p class="card__note rural-note">${esc(b.cta_interurban_note)}</p>`
        : !lines.length
          ? `<p class="card__note rural-note">Sin línea EMTUSA regular registrada en esta zona.</p>`
          : "";

      const railHtml = rails.length
        ? `<ul class="rural-list">${rails
            .map((s) => {
              const ln = Array.isArray(s.lines) && s.lines.length ? ` · ${esc(s.lines.join(", "))}` : "";
              const pax =
                s.viajeros_dia_laborable !== null && s.viajeros_dia_laborable !== undefined
                  ? ` · <strong>${fmtInt(s.viajeros_dia_laborable)} viaj./día laborable</strong>`
                  : "";
              const trains =
                s.trenes_dia !== null && s.trenes_dia !== undefined ? ` · ${fmtInt(s.trenes_dia)} trenes/día` : "";
              return `<li><strong>${esc(s.name)}</strong>${ln}${pax}${trains}</li>`;
            })
            .join("")}</ul>`
        : "";

      const waysHtml = ways.length
        ? `<ul class="rural-list">${ways
            .map((w) => {
              const rel = REL_LABELS[w.relation] || w.relation || "";
              const inZone =
                w.km_in_zone !== null && w.km_in_zone !== undefined ? ` · ${fmtKm(w.km_in_zone)} km en la zona` : "";
              return `<li><strong>${esc(w.name)}</strong> · ${fmtKm(w.length_km)} km totales${inZone} <span class="rural-rel mono">${esc(rel)}</span></li>`;
            })
            .join("")}</ul>`
        : "";

      const equip = [
        ["Aparcabicis", b.aparcabicis_count],
        ["Parkings", b.parkings_count],
        ["Puntos Guppy", b.guppy_points_count],
        ["Radares", b.radars_count],
        ["Est. GijónBici", b.gijonbici_stations]
      ];
      const equipHtml = `<div class="rural-equip">${equip
        .map(
          ([k, v]) =>
            `<div class="rural-equip__cell"><span class="rural-equip__v mono">${fmtInt(v ?? 0)}</span><span class="rural-equip__k">${esc(k)}</span></div>`
        )
        .join("")}</div>`;

      return `
        <div class="rural-block">
          <div class="card__head" style="margin-bottom:12px">
            <h3 class="card__title">Conectividad rural y periurbana</h3>
          </div>
          <div class="rural-grid">
            <div class="rural-card">
              <span class="rural-card__k mono">Líneas EMTUSA</span>
              ${emtusaHtml}${ctaNote}
            </div>
            ${
              rails.length
                ? `<div class="rural-card"><span class="rural-card__k mono">Ferrocarril</span>${railHtml}</div>`
                : ""
            }
            ${
              ways.length
                ? `<div class="rural-card"><span class="rural-card__k mono">Sendas verdes periurbanas</span>${waysHtml}</div>`
                : ""
            }
            <div class="rural-card">
              <span class="rural-card__k mono">Equipamientos y control</span>
              ${equipHtml}
            </div>
          </div>
        </div>`;
    },

    renderSelectedBarrio(barrioId) {
      const container = document.getElementById("barrio-dossier");
      const b = this.barrios.find((x) => x.id === barrioId);
      if (!container || !b) return;

      // Always release the previous ECharts instance (its DOM is about to be replaced)
      if (this.miniChart) {
        try {
          if (!this.miniChart.isDisposed()) this.miniChart.dispose();
        } catch (_) {
          /* noop */
        }
        this.miniChart = null;
      }

      const scored = hasScore(b) && !!b.theme_access;
      const avg = this.computeCityAverages();
      const vruPct = b.crashes_total ? Math.round(((b.crashes_vru || 0) / b.crashes_total) * 100) : 0;

      const themeAccess = b.theme_access || {};
      const presentThemes = this.themes.filter((t) => themeAccess[t.id]);
      const missingThemes = this.themes.filter((t) => !themeAccess[t.id]);

      const barrioCrashes = ((this.datasets.crashes && this.datasets.crashes.features) || [])
        .filter((f) => f.properties && f.properties.barrio_id === b.id)
        .sort((a, z) => String(z.properties.date || "").localeCompare(String(a.properties.date || "")))
        .slice(0, 4);

      // Population line (+ shared Roces note, + La Camocha sub-núcleo note)
      const popNotes = [];
      if (b.population_shared_with && b.population_note) {
        popNotes.push(`<span class="dossier-pop__note">${esc(b.population_note)}</span>`);
      }
      if (b.subnucleo_note) {
        popNotes.push(`<span class="dossier-pop__sub">${esc(b.subnucleo_note)}</span>`);
      }
      const popHtml = `
        <div class="dossier-pop">
          <span class="dossier-pop__main mono">Población oficial (Padrón): <strong>${fmtInt(b.population)} hab.</strong></span>
          ${popNotes.join("")}
        </div>`;

      const noteHtml = scored
        ? esc(b.atlas_note || "Ficha territorial de movilidad sostenible y proximidad cotidiana.")
        : esc(b.atlas_note || "Ficha territorial de movilidad periurbana y rural.");

      const headRight = scored
        ? `<div class="dossier-score-box">
              <div class="dossier-score-box__val mono">${b.atlas_score}<span style="font-size:1rem;opacity:0.55">/${b.atlas_max || 15}</span></div>
              <span class="dossier-score-box__lbl mono">ATLAS 15 MINUTOS<br/>Media Xixón: ${avg.atlas}</span>
            </div>`
        : `<div class="dossier-score-box">
              <div class="dossier-score-box__val mono">${fmtInt(b.population)}</div>
              <span class="dossier-score-box__lbl mono">HABITANTES<br/>Padrón oficial</span>
            </div>`;

      const ndBadge = scored
        ? ""
        : `<div class="atlas-nd-wrap">
             <span class="atlas-nd-badge mono">N/D · Fuera del ámbito urbano del Atlas OXM</span>
             <span class="atlas-nd-text">OXM puntuó únicamente los 24 barrios urbanos; esta zona se analiza con sus propios indicadores.</span>
           </div>`;

      // ---- KPIs ----
      const kpis = [];
      kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Población</span>
          <div class="mini-stat__v mono">${fmtInt(b.population)}</div>
          <span class="mini-stat__sub mono">hab. · Padrón oficial</span>
        </div>`);
      kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Siniestros OXM</span>
          <div class="mini-stat__v mono">${b.crashes_total ?? 0}</div>
          <span class="mini-stat__sub mono">En 2026: ${b.crashes_2026 ?? 0}${
            b.crashes_fatal > 0 ? ` · <strong class="kpi-fatal">${b.crashes_fatal} mortal${b.crashes_fatal === 1 ? "" : "es"}</strong>` : ""
          } · Media: ${avg.crashes}</span>
        </div>`);
      kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Peso vulnerables (VRU)</span>
          <div class="mini-stat__v mono">${vruPct} %</div>
          <span class="mini-stat__sub mono">${b.crashes_vru ?? 0} siniestros con VRU</span>
        </div>`);
      if (b.bus_stops_count !== undefined && b.bus_stops_count !== null) {
        const per1k =
          b.bus_stops_per_1k !== undefined && b.bus_stops_per_1k !== null
            ? `${String(b.bus_stops_per_1k).replace(".", ",")} / 1.000 hab.`
            : "—";
        kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Paradas bus</span>
          <div class="mini-stat__v mono">${b.bus_stops_count}</div>
          <span class="mini-stat__sub mono">${esc(per1k)}</span>
        </div>`);
      }
      if (scored || (b.abandoned_total || 0) > 0) {
        kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Vehículos abandonados</span>
          <div class="mini-stat__v mono">${b.abandoned_total ?? 0}</div>
          <span class="mini-stat__sub mono">Media zona: ${avg.abandoned}</span>
        </div>`);
      }
      if (scored || (b.gijonbici_stations || 0) > 0) {
        kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Estaciones GijónBici</span>
          <div class="mini-stat__v mono">${b.gijonbici_stations ?? 0}</div>
          <span class="mini-stat__sub mono">Media zona: ${avg.gijonbici}</span>
        </div>`);
      }
      if ((b.aparcabicis_count || 0) > 0) {
        kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Aparcabicis</span>
          <div class="mini-stat__v mono">${b.aparcabicis_count}</div>
          <span class="mini-stat__sub mono">puntos de aparcamiento</span>
        </div>`);
      }
      if ((b.radars_count || 0) > 0) {
        kpis.push(`
        <div class="mini-stat">
          <span class="mini-stat__k">Radares</span>
          <div class="mini-stat__v mono">${b.radars_count}</div>
          <span class="mini-stat__sub mono">señalizados en la zona</span>
        </div>`);
      }

      // ---- Atlas checklist (urban only) or rural connectivity block ----
      const middleHtml = scored
        ? `<div>
             <div class="card__head" style="margin-bottom:12px">
               <h3 class="card__title">15 servicios · ${presentThemes.length} cubiertos, ${missingThemes.length} pendientes</h3>
             </div>
             <div class="services-checklist-grid">
               ${this.themes
                 .map((t) => {
                   const has = !!themeAccess[t.id];
                   return `
                   <div class="service-chip ${has ? "service-chip--yes" : "service-chip--no"}">
                     <span>${esc(t.label)}</span>
                     <span class="service-chip__icon">${has ? "✓" : "✕"}</span>
                   </div>`;
                 })
                 .join("")}
             </div>
           </div>`
        : this.renderConnectivityBlock(b);

      const issuesTitle = scored ? "Claves y últimos siniestros" : "Claves y reivindicaciones OXM";

      container.innerHTML = `
        <article class="dossier-card">
          <div class="dossier-head">
            <div>
              <div class="drawer-tags" style="margin-bottom:8px">
                <span class="status-pill status-pill--${b.in_ora ? "gray" : "amber"}">${b.in_ora ? "Zona ORA regulada" : "Fuera de ORA"}</span>
                <span class="tag">${esc(b.district ? (scored ? `Distrito ${b.district}` : b.district) : "Urbano")}</span>
                <span class="tag">${esc(scopeLabel(b))}</span>
              </div>
              <h2 class="dossier-head__title">${esc(b.name)}</h2>
              ${ndBadge}
              <p class="dossier-head__note">${noteHtml}</p>
              ${popHtml}
              <div style="margin-top:14px">
                <button type="button" class="btn btn--black btn--sm" id="btn-barrio-goto-map">Ver en el mapa →</button>
              </div>
            </div>
            ${headRight}
          </div>

          <div class="dossier-body">
            <div class="dossier-kpi-strip">${kpis.join("")}</div>

            ${middleHtml}

            <div class="dossier-bottom-grid">
              <div class="card" style="padding:16px">
                <h3 class="card__title" style="margin-bottom:8px">${esc(b.name)} vs media de Gijón</h3>
                <div id="chart-barrio-compare" class="chart-box chart-box--sm"></div>
              </div>

              <div class="card" style="padding:16px;gap:12px">
                <h3 class="card__title">${esc(issuesTitle)}</h3>
                ${
                  b.key_issues && b.key_issues.length
                    ? `<ul class="issues-list">${b.key_issues.map((it) => `<li>${esc(it)}</li>`).join("")}</ul>`
                    : `<p class="card__note" style="margin:0">Sin alertas editoriales adicionales registradas.</p>`
                }
                ${
                  barrioCrashes.length
                    ? `<div class="dossier-crashes">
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
        try {
          if (!this.miniChart.isDisposed()) this.miniChart.dispose();
        } catch (_) {
          /* noop */
        }
        this.miniChart = null;
      }

      const scored = hasScore(barrio);
      const cats = ["GijónBici", "Abandonados", "VRU", "Siniestros"];
      const own = [
        barrio.gijonbici_stations || 0,
        barrio.abandoned_total || 0,
        barrio.crashes_vru || 0,
        barrio.crashes_total || 0
      ];
      const mean = [avg.gijonbici, avg.abandoned, avg.vru, avg.crashes];
      if (scored) {
        cats.push("Atlas 15m");
        own.push(barrio.atlas_score);
        mean.push(avg.atlas);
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
          data: cats,
          axisLine: { lineStyle: { color: "rgba(0, 0, 0, 0.14)" } },
          axisLabel: { fontFamily: '"DM Sans", sans-serif', fontSize: 11, color: "#000000" }
        },
        series: [
          {
            name: barrio.name,
            type: "bar",
            barMaxWidth: 12,
            data: own,
            itemStyle: { color: "#BEFF5E", borderColor: "#000000", borderWidth: 1, borderRadius: 0 }
          },
          {
            name: "Media Xixón",
            type: "bar",
            barMaxWidth: 12,
            data: mean,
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
