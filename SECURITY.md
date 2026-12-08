# Política de seguridad

## Versiones soportadas

Solo se da soporte a la última versión publicada en la rama `main`.

## Cómo reportar una vulnerabilidad

No abras un issue público con detalles explotables. Usa el reporte privado de
GitHub:

1. Entra en <https://github.com/holaasdgg43/Brave-Extension/security/advisories/new>.
2. Describe la vulnerabilidad con el mayor detalle posible.

Si el formulario no está disponible, abre un issue indicando únicamente que
necesitas un canal privado, sin incluir detalles del fallo.

### Qué incluir

- Versión de Aegis y navegador afectado.
- Sistema operativo.
- Pasos para reproducir el problema.
- Impacto esperado (por ejemplo, ejecución de código, fuga de datos,
  suplantación de interfaz, bypass de permisos).
- Prueba de concepto o capturas, si las tienes.
- Cualquier mitigación que hayas identificado.

No incluyas claves, tokens ni datos personales de terceros.

## Alcance

Se aceptan reportes sobre:

- `background/service-worker.js` y los content scripts.
- Reglas `declarativeNetRequest` y su generación en `tools/`.
- Puente `GM.xmlHttpRequest` y ejecución de usuarios.
- Aislamiento entre la interfaz (popup/options) y las páginas.
- Cadena de build y archivos generados.
- Dependencias y licencias de terceros.

Quedan fuera de alcance:

- Que un sitio bloquee o detecte la extensión.
- La legalidad del bypass de paywalls en tu jurisdicción.
- Errores en listas de filtros de terceros que deban corregirse aguas arriba.
- Ataques que requieran control físico del dispositivo o un navegador ya
  comprometido.

## Divulgación coordinada

Pide que no se publiquen detalles hasta que exista un parche o hayan pasado
90 días desde el reporte, lo que ocurra primero. Se dará crédito en el aviso de
seguridad salvo que prefieras permanecer en el anonimato.

## Notas

Aegis no tiene servidores propios, telemetría ni analítica. Las listas de
filtros se incluyen en el paquete y el build las descarga desde sus fuentes
públicas.
