# Avisos de terceros

Aegis se distribuye bajo GNU GPL v3 (GPL-3.0-only). Incluye código, datos y
listas de filtros de terceros. Este archivo conserva la atribución y las
licencias de esos componentes.

Las reglas de `rules/`, los datos de `data/`, `content/scriptlets-data.js` y
`paywall/matches.json` se generan a partir de las listas de filtros y los
userscripts enumerados abajo. Cada componente conserva su licencia original.

## Componentes incluidos

| Componente | Autor / proyecto | Licencia | Dónde |
| --- | --- | --- | --- |
| Bypass Paywalls Clean (userscripts y filtro) | magnolia1234 | MIT | `tools/source/`, `paywall/userscripts/`, `paywall/matches.json` |
| uBlock Origin filter lists (uAssets) | uBlock Origin contributors | GPL-3.0 | Reglas y scriptlets generados |
| EasyList / EasyPrivacy | The EasyList authors | GPL-3.0+ y CC BY-SA 3.0+ (dual) | Reglas generadas |
| Brave adblock lists | Brave Software | MPL-2.0 | Reglas generadas |
| Brave `adblock-resources` (catálogo de listas) | Brave Software | MPL-2.0 | `tools/build.mjs` |
| Fanboy's Cookie List | Fanboy | CC BY 3.0 | Reglas generadas |
| AdGuard TrackParam filter | AdGuard | LGPL-3.0 | Reglas generadas |
| URLhaus filter (malware-filter) | curbengh / malware-filter | CC0 1.0 y MIT | Reglas generadas |

## Licencias y enlaces

- **MIT** — Bypass Paywalls Clean: el texto completo está en
  [`tools/source/PAYWALL_LICENSE`](tools/source/PAYWALL_LICENSE). Proyecto
  original: <https://gitflic.ru/project/magnolia1234/bypass-paywalls-clean-filters>.
- **GPL-3.0** — uBlock Origin uAssets:
  <https://github.com/uBlockOrigin/uAssets/blob/master/LICENSE>.
- **GPL-3.0+ / CC BY-SA 3.0+** — EasyList:
  <https://easylist.to/pages/licence.html>. Atribución requerida: «The EasyList
  authors (<https://easylist.to/>)».
- **MPL-2.0** — Brave adblock-lists y adblock-resources:
  <https://github.com/brave/adblock-lists/blob/master/LICENSE> y
  <https://github.com/brave/adblock-resources/blob/master/LICENSE>.
- **CC BY 3.0** — Fanboy's Cookie List:
  <https://creativecommons.org/licenses/by/3.0/>.
- **LGPL-3.0** — AdGuard FiltersRegistry:
  <https://github.com/AdguardTeam/FiltersRegistry/blob/master/LICENSE>.
- **CC0 1.0 / MIT** — malware-filter:
  <https://gitlab.com/malware-filter/urlhaus-filter#license>.

## Notas

- Aegis no está afiliado, patrocinado ni respaldado por Brave Software,
  uBlock Origin, EasyList, AdGuard ni por los demás proyectos citados.
- Las marcas y nombres comerciales pertenecen a sus respectivos titulares.
- Si eres titular de derechos y consideras que falta una atribución o que un
  componente no debería estar aquí, abre un issue en el repositorio.
