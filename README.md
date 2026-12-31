# OXM · Dashboard de Movilidad Sostenible de Gijón / Xixón

**Web en producción:** [https://datos.oxm.es/](https://datos.oxm.es/)  
**Asociación:** [Observatorio Xixonés de Movilidad (OXM — oxm.es)](https://oxm.es/) · *Porque cómo nos movemos es cultural*

Cuadro de mando cívico, mapa multicapa interactivo y repositorio reproducible de datos abiertos sobre seguridad vial (**Visión Cero**), movilidad peatonal (*Caminar Gijón/Xixón 2026*), **Atlas de los 15 minutos**, red ciclista y GijónBici, **Mapa Estratégico del Ruido (2022)**, vehículos abandonados (anonimizados RGPD), ZBE de La Calzada y seguimiento del PMUS 2023–2032.

---

## Estructura del repositorio

```text
datos/
├── .github/workflows/
│   ├── update-data.yml     # Robot diario (06:15 UTC) y botón 1 clic: sincroniza Sheets/OUM y despliega datos
│   └── deploy-web.yml      # Despliegue automático a datos.oxm.es al modificar web/
├── data/
│   ├── raw/                # Snapshots crudos versionados (CSVs siniestros, KML velocidad, OUM, OSM)
│   └── sources.json        # Registro maestro de fuentes (tiempo real, diario y periódico)
├── pipeline/
│   ├── sync_live.py        # Descarga fail-safe de Google Sheets + oxm.es/abandonados/ + aire
│   ├── build_data.py       # ETL limpio (stdlib Python 3.9+): genera GeoJSON/JSON + RGPD + QA
│   └── deploy_ftps.py      # Subida segura FTPS (TLS) a Dinahosting leyendo secretos de entorno
├── web/                    # Aplicación estática 100 % autónoma (HTML/CSS/JS + MapLibre + ECharts)
│   ├── index.html
│   ├── .htaccess           # Compresión gzip, tipos MIME (.geojson/.woff2) y caché Apache
│   ├── css/styles.css
│   ├── js/                 # app.js, map.js, charts.js, vision-cero.js, barrios.js
│   ├── data/               # Artefactos generados listos para consumo y descarga abierta
│   ├── vendor/             # MapLibre GL JS y Apache ECharts en local (cero tracking externo)
│   └── assets/             # Logotipo OXM y tipografías DM Sans + IBM Plex Mono
└── DATA_CONTRACT.md        # Contrato de esquema de los JSON/GeoJSON del dashboard
```

---

## Ejecutar en local (sin instalar nada)

Solo necesitas Python 3 (incluido en macOS y Linux):

```bash
# 1. (Opcional) Regenerar los datos desde data/raw/
python3 pipeline/build_data.py

# 2. (Opcional) Descargar datos frescos de Google Sheets y oxm.es/abandonados/
python3 pipeline/sync_live.py

# 3. Abrir el dashboard en tu navegador
python3 -m http.server 8765 --directory web
# -> http://127.0.0.1:8765/
```

---

## Activar la actualización automática a `https://datos.oxm.es/` (GitHub Actions)

Para que el dashboard se actualice solo cada mañana (leyendo vuestro Google Sheet de siniestros y `oxm.es/abandonados/`) y suba los cambios automáticamente a Dinahosting:

1. En este repositorio de GitHub, ve a **Settings → Secrets and variables → Actions → New repository secret**.
2. Crea estos secretos (nunca los pongas en el código):
   - `FTP_HOST`: `oxm-es.espacioseguro.com`
   - `FTP_USER`: `oxm` *(o una cuenta FTP secundaria restringida a `www/datos`)*
   - `FTP_PASS`: la contraseña FTP configurada en Dinahosting
   - `FTP_REMOTE_DIR`: `/www/datos`
3. Ve a la pestaña **Actions** → **Update OXM Mobility Data** → **Run workflow** para lanzar una actualización bajo demanda cuando quieras.

---

## Privacidad y licencias

- **Protección de datos (RGPD):** `pipeline/build_data.py` enmascara automáticamente las matrículas de vehículos abandonados antes de generar `web/data/abandoned.geojson` y actualiza las fotos a `https://`.
- **Código:** Licencia **MIT**.
- **Datos y textos elaborados por OXM:** [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.es).
- **Cartografía base y capas abiertas:** © Colaboradores de [OpenStreetMap](https://www.openstreetmap.org/copyright) (ODbL 1.0), DGT, Ayuntamiento de Gijón, SITPA-IDEAS, Sensor.Community (DbCL 1.0) y Open-Meteo.
