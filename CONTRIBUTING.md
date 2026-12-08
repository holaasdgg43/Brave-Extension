# Contribuir a Aegis

Gracias por querer contribuir. Este documento explica cómo reportar problemas,
proponer cambios y enviar pull requests.

Al participar aceptas el [Código de Conducta](CODE_OF_CONDUCT.md).

## Reportar un bug

1. Busca primero en los [issues existentes](https://github.com/holaasdgg43/Brave-Extension/issues)
   para no duplicar.
2. Abre un issue con la plantilla **Bug report**.
3. Incluye:
   - navegador y versión (Chrome, Brave, Edge, Chromium);
   - versión de Aegis (`manifest.json` → `version`);
   - sistema operativo;
   - pasos para reproducirlo;
   - comportamiento esperado y real;
   - errores de la consola de la extensión o de la página;
   - capturas si ayudan.

No incluyas claves, tokens, datos personales ni información sensible.

## Proponer una mejora

Abre un issue con la plantilla **Feature request** y explica:

- el problema que quieres resolver;
- la solución que propones;
- alternativas que has considerado;
- si afecta al rendimiento, a la privacidad o a las licencias de terceros.

## Enviar un pull request

1. Haz un fork del repositorio.
2. Crea una rama descriptiva:
   ```bash
   git checkout -b fix/nombre-del-bug
   # o
   git checkout -b feat/nombre-de-la-mejora
   ```
3. Haz cambios pequeños y enfocados. Evita mezclar refactors con correcciones.
4. Verifica antes de enviar:
   ```bash
   npm run validate
   ```
5. Carga la extensión descomprimida en Chrome/Brave/Edge y prueba el cambio.
6. Abre el PR con la plantilla y describe qué cambia y cómo lo probaste.

## Archivos generados

No edites a mano:

- `rules/*.json`
- `data/*.json`
- `content/scriptlets-data.js`
- `paywall/matches.json`
- `_metadata/`

Si tu cambio afecta a las listas de filtros o a los usuarios de paywall,
modifica `tools/build.mjs`, `tools/source/` o los usuarios correspondientes y
regenera:

```bash
npm run build
npm run validate
```

Incluye en el PR los archivos generados actualizados.

## Estilo de código

- JavaScript moderno, sin frameworks ni dependencias externas.
- Sigue el estilo y la estructura de los archivos existentes.
- Mantén los comentarios existentes y escribe comentarios solo cuando aporten
  contexto.
- No añadas telemetría, analítica ni llamadas a servidores propios.
- Respeta las licencias de terceros: si incorporas código o listas nuevas,
  actualiza [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Licencia de las contribuciones

Al enviar un pull request aceptas que tu contribución se distribuya bajo
**GPL-3.0-only**, la misma licencia del proyecto. No se requiere firmar un CLA.

## Seguridad

No abras issues públicos con vulnerabilidades explotables. Sigue
[SECURITY.md](SECURITY.md).
