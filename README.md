# Aegis

[![Licencia: GPL-3.0-only](https://img.shields.io/badge/licencia-GPL--3.0--only-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-2ea44f.svg)](manifest.json)
[![Chrome 116+](https://img.shields.io/badge/Chrome-116%2B-yellow.svg)](manifest.json)

Extensión de navegador (Manifest V3) que reúne bloqueo de anuncios y rastreadores, ocultado de banners de cookies, bypass de paywalls en medios compatibles, protección de huella digital, HTTPS automático y limpieza de parámetros de seguimiento.

La interfaz es propia: no usa el nombre ni el logo de Brave.

> **English summary:** Aegis is a Manifest V3 extension that blocks ads,
> trackers, cookie banners and paywalls, reduces browser fingerprinting,
> upgrades requests to HTTPS and strips tracking parameters. It runs fully
> offline: no telemetry and no backend. Licensed under GPL-3.0-only.

Repositorio: <https://github.com/holaasdgg43/Brave-Extension>

## Instalación

### Desde GitHub

```bash
git clone https://github.com/holaasdgg43/Brave-Extension.git
cd Brave-Extension
```

También puedes descargar el ZIP desde **Code → Download ZIP** y descomprimirlo.

### Cargar en el navegador

1. Abre `chrome://extensions` en Chrome/Chromium (o `edge://extensions` en Edge).
2. Activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta del repositorio.
4. Fija Aegis en la barra de herramientas. Al pulsar el icono se abre el panel de ajustes rápidos del sitio activo.

Funciona sin conexión: todas las listas de filtros están incluidas en la extensión. No hay telemetría ni servidores propios.

## Qué incluye

- **Bloqueo de red** con `declarativeNetRequest`: 27.500 reglas de anuncios/privacidad más 1.200 reglas de cookies de terceros, 1 regla de limpieza de URLs y 1 de HTTPS.
- **Filtrado cosmético** por categorías: anuncios, banners de cookies y overlays de paywall (31.500+ dominios).
- **Paywalls**: los 8 userscripts de Bypass Paywalls Clean (MIT) para medios en alemán, inglés, español/portugués, finés/sueco, francés, italiano, neerlandés y polaco, con un puente `GM.xmlHttpRequest` propio.
- **Anti-fingerprinting**: ruido estable por sesión en canvas/audio, normalización de WebGL y de propiedades de hardware.
- **HTTPS automático** y **limpieza de `utm_*`, `fbclid`, `gclid`, etc.**
- **YouTube**: oculta slots publicitarios y pulsa automáticamente los botones de saltar anuncio.
- **Panel por sitio**: escudo maestro y toggles de anuncios/rastreadores, cookies, paywall y huella digital.
- **Ajustes globales**, lista de excepciones y filtros personalizados en formato Adblock.

## Estructura

```
manifest.json
background/service-worker.js   Motor, reglas dinámicas, estadísticas, puente GM
content/                       Cosmético, scriptlets, anti-fp, YouTube
rules/                         Rulesets DNR generados
data/                          Selectores cosméticos y scriptlets
paywall/                       Userscripts y shim GM
popup/ · options/ · shared/    Interfaz
assets/                        Iconos + noop-1s.mp4 (silencio de 1 s para Spotify)
tools/                         Build, validación y generación de iconos
.github/                       Plantillas de issues/PR y CI de GitHub
LICENSE · NOTICE · THIRD_PARTY_NOTICES.md
```

## Desarrollo

Requiere Node.js 20 o superior. No hay dependencias externas.

```bash
npm run validate   # comprueba límites y formato de las reglas DNR
npm run build      # descarga/caché de listas y genera rules/ + data/
npm run icons      # vuelve a generar los PNG del icono (no toca assets/noop-1s.mp4)
```

`build.mjs` usa el catálogo público de listas de filtros por defecto y los
userscripts incluidos en `tools/source/`. Las descargas quedan cacheadas fuera
de la extensión, en `../.aegis-cache/`. Los archivos de `rules/`, `data/`,
`content/scriptlets-data.js` y `paywall/matches.json` son generados: no los
edites a mano.

## Límites conocidos

- Manifest V3 no permite portar el motor nativo en Rust de un navegador completo. Aegis reimplementa el comportamiento con DNR + content scripts.
- Chrome limita los rulesets estáticos a 30.000 reglas; el build se mantiene en 28.703. Los filtros que exceden el presupuesto se descartan por prioridad.
- Anuncios de audio de Spotify: el ruleset `spotify` redirige `scdn.co/mp3/` (servido solo a `open.spotify.com`, tipo `media`) a `assets/noop-1s.mp4`, el mismo truco que usa Brave/uBO: el reproductor recibe un clip válido de un segundo y pasa a la canción siguiente. Si Spotify cambia de host o ruta, la regla deja de aplicarse y hay que actualizar `tools/build.mjs`.
- El bloqueo de anuncios servidos en el mismo origen (por ejemplo, YouTube) se resuelve con limpieza del DOM, no a nivel de red.
- El bypass de paywalls depende de los sitios y puede dejar de funcionar cuando cambian. Revisa las condiciones de uso de cada medio.
- Las estadísticas del panel se basan en `declarativeNetRequest.getMatchedRules`; requieren la extensión cargada en modo desarrollador y se reinician al navegar.

## Contribuir

Las contribuciones son bienvenidas. Lee [CONTRIBUTING.md](CONTRIBUTING.md) y el
[Código de Conducta](CODE_OF_CONDUCT.md). Para vulnerabilidades, sigue
[SECURITY.md](SECURITY.md) y no abras un issue público con detalles explotables.

## Licencia

Aegis se distribuye bajo **GNU General Public License v3.0 only**
(`GPL-3.0-only`). Copyright (C) 2026 **holaasdgg43**.

- Texto completo de la licencia: [LICENSE](LICENSE)
- Aviso de copyright: [NOTICE](NOTICE)
- Componentes y listas de terceros: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

Puedes usar, estudiar, modificar y redistribuir el proyecto bajo los términos
de la GPLv3. Si distribuyes una versión modificada, debes mantener la licencia
y el aviso de copyright.

## Aviso legal

Aegis es un proyecto independiente y no está afiliado, patrocinado ni
respaldado por Brave Software ni por los proyectos cuyas listas utiliza. El
bloqueo de anuncios y el bypass de paywalls pueden entrar en conflicto con los
términos de uso de algunos sitios y con la legislación de tu país. Úsalo bajo
tu responsabilidad.

## Créditos

- Bypass Paywalls Clean, de magnolia1234 (MIT).
- Listas de uBlock Origin, EasyList/EasyPrivacy, Brave, Fanboy, AdGuard y
  URLhaus (ver [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)).
- La arquitectura se inspira en el enfoque de Brave y uBlock Origin para
  Manifest V3.
