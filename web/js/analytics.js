// Pega aquí tu ID de medición de Google Analytics 4 (ej. "G-XXXXXXXXXX") para activar GA4.
// Si se deja vacío (""), no se carga ningún script externo ni se muestra el banner de consentimiento.
window.OXM_GA4_ID = "G-MPB1J5WW40";

/* ============================================================================
   OXM — Google Analytics 4 (Consent Mode v2 · Carga diferida tras aceptación)
   ============================================================================ */

window.OXM = window.OXM || {};

(function () {
  const CONSENT_KEY = "oxm_ga4_consent_v1";

  const TAB_TITLES = {
    pulso: "Pulso de Xixón",
    "vision-cero": "Visión Cero",
    transporte: "Autobús, Bici pública, tren y flota compartida",
    coche: "Vehículo privado y aparcamiento",
    mapa: "Mapa multicapa",
    analisis: "Análisis y gráficas",
    barrios: "24 barrios urbanos",
    prensa: "Noticias en prensa",
    politicas: "Políticas y Datos"
  };

  function getMeasurementId() {
    const raw = typeof window.OXM_GA4_ID === "string" ? window.OXM_GA4_ID.trim() : "";
    return /^G-[A-Z0-9]+$/i.test(raw) ? raw : "";
  }

  function readConsent() {
    try {
      const val = window.localStorage.getItem(CONSENT_KEY);
      return val === "granted" || val === "denied" ? val : null;
    } catch (_) {
      return null;
    }
  }

  function writeConsent(value) {
    try {
      window.localStorage.setItem(CONSENT_KEY, value);
    } catch (_) {
      // Ignore private mode storage errors
    }
  }

  const Analytics = {
    gaId: "",
    loaded: false,
    consented: false,
    lastTrackedPath: "",
    pendingTrack: null,

    init() {
      this.gaId = getMeasurementId();
      if (!this.gaId) return;

      const saved = readConsent();
      if (saved === "granted") {
        this.consented = true;
        this.loadGtag();
      } else if (saved === "denied") {
        this.consented = false;
      } else {
        this.renderConsentBanner();
      }
    },

    loadGtag() {
      if (this.loaded || !this.gaId) return;
      this.loaded = true;

      window.dataLayer = window.dataLayer || [];
      window.gtag = function gtag() {
        window.dataLayer.push(arguments);
      };

      window.gtag("consent", "default", {
        analytics_storage: "granted",
        ad_storage: "denied",
        ad_user_data: "denied",
        ad_personalization: "denied"
      });

      window.gtag("js", new Date());
      window.gtag("config", this.gaId, {
        anonymize_ip: true,
        send_page_view: false
      });

      const script = document.createElement("script");
      script.async = true;
      script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(this.gaId)}`;
      document.head.appendChild(script);

      if (this.pendingTrack) {
        const { tab, param } = this.pendingTrack;
        this.pendingTrack = null;
        this.trackTab(tab, param);
      }
    },

    renderConsentBanner() {
      if (document.getElementById("oxm-consent-banner")) return;

      const banner = document.createElement("aside");
      banner.id = "oxm-consent-banner";
      banner.className = "oxm-consent-banner";
      banner.setAttribute("role", "dialog");
      banner.setAttribute("aria-label", "Preferencias de analítica");
      banner.innerHTML = `
        <div class="oxm-consent-banner__body">
          <span class="oxm-consent-banner__kicker mono">ANALÍTICA ANÓNIMA · OXM</span>
          <p class="oxm-consent-banner__text">
            ¿Nos permites medir visitas anónimas con Google Analytics 4 para mejorar este observatorio? Sin publicidad ni perfiles.
          </p>
        </div>
        <div class="oxm-consent-banner__actions">
          <button type="button" class="btn btn--black btn--xs" data-consent-action="accept">Aceptar</button>
          <button type="button" class="btn btn--outline-black btn--xs" data-consent-action="reject">Rechazar</button>
        </div>
      `;

      banner.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-consent-action]");
        if (!btn) return;
        const action = btn.dataset.consentAction;
        if (action === "accept") {
          writeConsent("granted");
          this.consented = true;
          banner.remove();
          this.loadGtag();
        } else {
          writeConsent("denied");
          this.consented = false;
          this.pendingTrack = null;
          banner.remove();
        }
      });

      document.body.appendChild(banner);
    },

    trackTab(tab, param) {
      if (!this.gaId) return;
      const cleanTab = String(tab || "pulso").replace(/^#/, "");
      const cleanParam = param ? String(param) : "";

      if (!this.consented || !this.loaded || typeof window.gtag !== "function") {
        if (readConsent() === null) {
          this.pendingTrack = { tab: cleanTab, param: cleanParam };
        }
        return;
      }

      const pagePath = cleanParam ? `/#${cleanTab}/${cleanParam}` : `/#${cleanTab}`;
      if (pagePath === this.lastTrackedPath) return;
      this.lastTrackedPath = pagePath;

      const label = TAB_TITLES[cleanTab] || cleanTab;
      window.gtag("event", "page_view", {
        page_title: `OXM · ${label}`,
        page_path: pagePath,
        page_location: window.location.origin + window.location.pathname + pagePath.slice(1)
      });
    }
  };

  window.OXM.Analytics = Analytics;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => Analytics.init());
  } else {
    Analytics.init();
  }
})();
