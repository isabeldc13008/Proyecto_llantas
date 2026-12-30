# Plan de rediseño de Sistema Llantas

Las rutas citadas son relativas a `C:/Users/idelgado/Documents/Proyecto_llantas/frontend/sistema-llantas/src/app`. Sale de lectura de código, de un recorrido por la app desplegada con una cuenta Administrador (30-dic-2026) y de una revisión adversarial contra el código. La vista del técnico no se vio en la app. Contrastes, recortes en móvil y tamaños deben validarse en la tablet y el teléfono de taller. `[BE]` marca lo que necesita backend.

## 1. Principios y sistema visual común

### Principios
1. **Primero la tarea.** Orden fijo en cada pantalla: qué está pendiente, lista, detalle. Indicadores y explicaciones van al final o plegados.
2. **Una acción primaria por ítem y por pantalla**, con un verbo específico.
3. **Contadores que filtran.** Si un número no filtra ni lleva a algo, se quita.
4. **Patio primero.** Tarjetas bajo 900 px, objetivos táctiles de 44 px (48 px la acción primaria) y texto operativo de 14 px o más.
5. **Estados honestos.** Carga, error y vacío son distintos; nunca mostrar 0 mientras carga.
6. **Lenguaje de usuario.** Sin "SQL Server", "servidor", `EnEjecucion` ni `PENDIENTE_APROBACION`.

### Tokens propuestos (validar contraste)

| Grupo | Valores |
|---|---|
| Marca y neutros | `--brand #1b6e2e`, `--ink #101820`, `--ink-soft #48545d`, `--line #dce3e7`, `--canvas #f5f7f8`, `--surface #fff` |
| Estados (texto / fondo) | vencido `#a32d1f/#fde9e5`, en ejecución `#075e80/#e3f2f8`, cumplido `#256b30/#e6f4e8`, pendiente `--ink-soft/#eef2f4`, advertencia `#8a5300/#fff3d6` |
| Texto | 12, 14, 16, 20, 28 px (12 solo para metadatos) |
| Espaciado | 4, 8, 12, 16, 24, 32 px |
| Radios | 6, 10, 16 px |
| Cortes | 600, 900, 1200 px |

Hay que retirar `--ed-blue` y `--edinsa-blue` (son verdes), además de los cian del foco y del hover (`styles.scss:3,24-25`).

### Componentes a unificar (en orden de creación)

| Componente | Reemplaza |
|---|---|
| Botón primario, secundario y peligro | Variantes de `styles.scss`, `operational-workflow.scss`, toolbar y selectores |
| Encabezado compacto (título de 28 px, contexto, acciones) | `.module-hero`, `.hero`, `.workflow-header`, `.head` |
| Etiqueta de estado y prioridad, con un único mapa en español | Chips propios; ampliar `stateLabel` (`scheduling/work-types.ts:51`) |
| Estado de carga, vacío y error con "Reintentar" | Cajas genéricas |
| Diálogo o drawer (foco atrapado, Escape, error y "Guardando…" dentro) | Overlays propios, `confirm()`, `prompt()` |
| Aviso o toast | Mensajes arriba de la página |
| Tarjeta operativa (qué, vehículo, cuándo, estado, acción) | Tablas en móvil |
| Pestañas o chips con contador; barra de acción inferior | KPI decorativos, acciones al final |

## 2. Rediseño de "Actividades" (supervisor y administrador)

Lo observado en la app: 9 filas cumplidas del 13-nov encabezan la tabla; las 6 tarjetas de "Casos prioritarios" repiten filas (hay 7 vencidas); en celular la página mide unos 4.000 px; aparece `EnEjecucion`; los contadores se calculan sobre las filas filtradas.

```
+-----------------------------------------------------------------------------+
| Actividades                                      [ Lista ] [ Calendario ]   |
| [Vencidas 7] [En ejecución 12] [Pendientes 0] [Cumplidas]                   |
| Centro [Todos v]  Técnico [Todos v]  [Más filtros]                          |
+-----------------------------------------------------------------------------+
| VENCIDAS (7)  la más atrasada primero                                       |
| Atraso   Actividad            Vehículo          Técnico      Prio.     >    |
| EN EJECUCIÓN (12)                                                           |
+-----------------------------------------------------------------------------+
```

- Un solo listado agrupado, sin tarjetas duplicadas. Cumplidas y Canceladas ocultas por defecto.
- "Hoy", "Próximas", Estado, Prioridad, Tipo y Fecha pasan a "Más filtros".
- Los contadores no cambian al filtrar (hoy hay una prueba que espera filtrar en el servidor: `activities-page.spec.ts:62-79`).
- Agrupar por `grupoProgramacionId` solo afecta datos antiguos: hoy un cambio de tendido es una sola fila. Mostrar cuántas posiciones tiene requiere `[BE]`.
- El detalle conserva Técnico y observaciones, que el supervisor ya recibe.
- El enlace a Programación se muestra solo con permiso. `SUPERVISOR_ADMINISTRADOR` en el seeder tiene el módulo Actividades sin `programacion.consultar`: confirmar roles de producción.

## 3. Rediseño de "Mis actividades" (técnico)

### Lógica de la cola
Se calcula en el front con `fecha`, `fechaFin`, `estado`, `prioridad` y `pendienteAutorizacion`. El límite es `fechaFin ?? fecha`.

| Bloque | Contenido | Orden |
|---|---|---|
| **Ahora** | La actividad en ejecución; si no hay, la primera de Vencidas, Hoy o Próximas. Nunca una en espera de autorización | una |
| En ejecución | Otras actividades abiertas, si hay más de una | límite |
| Vencidas | Límite pasado y sin iniciar | prioridad, luego la más antigua |
| Hoy | `fecha` hasta hoy y sin vencer | prioridad, luego hora |
| Próximas | `fecha` posterior a hoy | límite, luego prioridad |
| En espera de autorización | `pendienteAutorizacion` | límite |
| Cumplidas (pestaña) | `Cumplida` | la más reciente primero |

- La tarjeta "Ahora" no se repite en la lista, pero los contadores sí la incluyen.
- Una actividad en ejecución con el límite pasado también dice "Venció hace…".
- Solo se destacan las prioridades Alta y Crítica.

### Escritorio
```
+-----------------------------------------------------------------------------+
| Mis actividades                                  [ Lista ] [ Calendario ]   |
| [Vencidas 2] [Hoy 1] [Próximas 4]                Cumplidas (hoy: 3) >       |
+-----------------------------------------------------------------------------+
| AHORA                                                        [EN EJECUCIÓN] |
| Interno 214 - ABC123                              [   Registrar trabajo   ] |
| Cambio individual: Desmontaje, Montaje            [   Ver detalle         ] |
| Vence hoy 14:00 · Prioridad ALTA · Centro Norte                             |
+-----------------------------------------------------------------------------+
| VENCIDAS (2)                                                                |
| Interno 108 - DEF456  Rotación     Venció hace 2 días  CRÍTICA  [Iniciar] > |
| Interno 077 - GHI789  Reparación   Venció ayer 16:00            [Iniciar] > |
+-----------------------------------------------------------------------------+
| HOY (1)                                                                     |
| Interno 301 - JKL012  Inspección   Vence hoy 17:00              [Iniciar] > |
+-----------------------------------------------------------------------------+
| PRÓXIMAS (4)                                                                |
| Interno 115 - MNO345  Cambio de tendido   Vence vie 2 ene       [Iniciar] > |
+-----------------------------------------------------------------------------+
```

### Móvil
```
+--------------------------------------+
| =  Mis actividades      [Calendario] |
| [Vencidas 2] [Hoy 1] [Próximas 4]    |
+--------------------------------------+
| AHORA                 [EN EJECUCIÓN] |
| Interno 214 - ABC123                 |
| Cambio individual                    |
| Desmontaje, Montaje                  |
| Vence hoy 14:00 · ALTA               |
| Centro Norte               Detalle > |
| [        REGISTRAR TRABAJO         ] |
+--------------------------------------+
| VENCIDAS (2)                         |
| Interno 108 - DEF456       [CRÍTICA] |
| Rotación                             |
| Venció hace 2 días         Detalle > |
| [             Iniciar              ] |
+--------------------------------------+
| Cumplidas (hoy: 3)                 > |
+--------------------------------------+
```

El vehículo se muestra con el texto `vehiculo` tal como llega, en 20 px. No conviene partirlo para sacar la placa.

### Detalle
Toda la tarjeta lo abre y el botón de acción queda aparte. Es un drawer de 440 px en escritorio y pantalla completa en móvil, con las acciones fijas abajo.

Muestra, en este orden: tipo y estado, vehículo, alcance, límite (fecha completa y relativa), prioridad y centro.

En la vista del técnico, las observaciones del supervisor requieren `[BE]`: `ActividadDto` no las trae (`activities-page.ts:28`). Origen, motivo y fecha real de inicio también requieren `[BE]`.

### Acción según el caso

| Caso | Botón primario | Secundario |
|---|---|---|
| Pendiente o vencida | Iniciar | Ver detalle |
| Montaje, cambio, rotación o reparación en ejecución | Registrar trabajo (abre `rutaInicio`) | Ver detalle |
| Inspección en ejecución (solo datos antiguos: ya no se programan) | Continuar inspección | Marcar cumplida |
| Sin vehículo (salvo montajes) u otro tipo manual, en ejecución | Marcar cumplida | Ver detalle |
| En espera de autorización | Abrir trabajo, sin iniciar nada (puede haber posiciones ya aprobadas) | Ver detalle |

- Se quita la pareja "Continuar" y "Marcar cumplida" en trabajos de llantas, porque ambos hacen lo mismo (`activities-page.ts:27`).
- **Defecto:** el botón "Ver" de una actividad con autorización pendiente llama a `act()`, que la inicia si no está en ejecución (`activities-page.ts:26`, `activities-page.html:6`).
- **Inspección:** no encontré que finalizarla cierre la actividad, así que hoy depende de "Marcar cumplida" (`OperacionService.cs:43-51`). El cierre automático requiere `[BE]` y que la pantalla de inspección use `actividadId`.
- "Marcar cumplida" usa un diálogo propio con tipo y vehículo.
- Iniciar sigue siendo un toque, porque la tarjeta ya muestra el alcance.

### Estados y textos

| Situación | Qué se ve |
|---|---|
| Carga | Esqueleto de la tarjeta "Ahora" y dos filas, sin contadores |
| Error de carga | "No pudimos cargar tus actividades." y [Reintentar]; nada más |
| Sin pendientes | "No tienes actividades pendientes." y [Ver cumplidas] |
| Sin centros | "Tu usuario no tiene centros asignados. Pide el acceso a tu administrador." |
| Error al iniciar | Aviso en la tarjeta o toast fijo, sin perder la posición |

El encabezado pierde "TRABAJO ASIGNADO" y el subtítulo.

### Calendario y accesibilidad
- Bajo 900 px, agenda que lista solo los días con actividades, con "Hoy" primero. En escritorio se mantiene la grilla.
- La semana se titula con su rango de fechas y los eventos usan 13 px o más.
- Flechas y cierre con `aria-label`, conmutadores con `aria-pressed` y estado siempre con texto, no solo color.

### Casos que faltan por cubrir
- Posiciones devueltas para corrección: el técnico no se entera `[BE]`.
- Cambio de tendido agrupado: con ejecución parcial podría verse Cumplido estando abierto (reproducir antes de corregir).
- Un rol sin Montajes puede iniciar y caer en "Sin permisos".

## 4. Pantallas restantes, por prioridad

### P1: flujo diario de patio y supervisión

| Pantalla | Cambios clave |
|---|---|
| Navegación general | El técnico aterriza en `/mis-actividades`; "Sin permisos" propio con salida; `lang="es-CO"`, quitar "Fuente de datos" de la barra y revisar "← Volver" en el inicio |
| Inspecciones | Profundidades con entrada numérica en vez de `select` (validar en patio); "Causa" obligatoria visible `[BE]` |
| Montajes | Enriquecer el paso "Revisar y enviar" (sale, entra, destino); abrir en un flujo permitido con lo programado cargado; bandeja "Por atender" arriba |
| Autorizaciones | Un "Aprobar" que diga el destino, conservando "Devolver para corrección"; confirmación antes de ejecutar; diálogo ordenado resumen, cambios, decisión |
| Resumen | Misma tarjeta y cola del técnico; los accesos con filtro deben filtrar; "Casos prioritarios" sube |

### P2: planeación y activos

| Pantalla | Cambios clave |
|---|---|
| Programación | Carga y error reales; un solo control de estado; un solo "Programar trabajo" y cancelación con contexto |
| Alertas | Carga y error reales; abrir en abiertas con contadores; diálogos en lugar de `select` inmediato y `prompt()` |
| Llantas | Ficha que empiece por vehículo, posición y profundidad; tarjetas en móvil; contadores que filtren |
| Vehículos | Tarjetas en móvil; filas accesibles por teclado; errores dentro del diálogo |
| Inventario | Paginación y total; diálogo para reservar y ubicar; "Historial" pasa a "Reservadas" |
| Reencauches | Accesos Por aprobar, Por enviar y Por recibir; envíos en pestaña; adjuntar evidencia accesible y con cámara |
| Reparaciones | Fusionar "Opcionadas" y "Por aprobar"; recepción con controles rotulados; buscador de llanta completo |
| Disposición final | Etapas con contador visibles; tarjetas bajo 900 px; lista de requisitos junto a "Aprobar" |
| Lotes y despachos | Acción fija con contador; "Recibir todas" y búsqueda; "Siguiente paso" arriba |

### P3: consulta y administración

| Pantalla | Cambios clave |
|---|---|
| Movimientos | Pendientes con contador; confirmación al aprobar; búsqueda en solicitudes |
| Analítica: mantenimiento | Corregir texto corrupto; cola primero; evidencia en drawer |
| Analítica: resumen y desgaste | Indicadores antes que filtros; salvedades plegadas; quitar la pestaña de costos deshabilitada |
| Administración | Errores dentro del panel; validación por campo; selector de catálogo en tablet |
| Carga masiva | Tres pasos; casilla de advertencias junto a "Confirmar"; resultado visible |
| Acceso y cambio de clave | Mismo estilo; progreso visible; no borrar los campos ante un error |

## 5. Fases de implementación

Cada fase es un PR pequeño.

| Fase | Alcance | Se verifica con |
|---|---|---|
| 0. Defectos | Lista de abajo | Una prueba por defecto |
| 1. Lógica de cola | Función pura de agrupación, orden y fecha relativa | Pruebas: vencida en ejecución, medianoche, sin `fechaFin`, autorización |
| 2. Base visual | Tokens nuevos conviviendo con los viejos; botones y etiquetas solo en Actividades | Las demás pantallas no cambian; contraste 4,5:1 |
| 3. Cola del técnico | Tarjeta, "Ahora", grupos, Cumplidas | Sin scroll horizontal a 390, 768 y 1280 px; acción visible |
| 4. Detalle y acciones | Drawer, diálogo, botón según el caso | Teclado y Escape; un caso por fila de la tabla de acciones |
| 5. Estados | Esqueleto, error, vacíos | API lenta, caída y lista vacía |
| 6. Calendario | Agenda móvil | Solo días con datos; título semanal correcto |
| 7. Supervisor | Barra compacta y "Atención" | Contadores y opciones estables al filtrar |
| 8. Reutilización | Tarjeta en Resumen; inicio por rol | Mismo orden y conteos en ambas pantallas |
| 9. `[BE]` | Observaciones, autorización en programación, cierre de inspección | Pruebas de integración |

### Fase 0: defectos que no deben esperar al rediseño
- Texto corrupto en `analytics/analytics-page.html` (confirmado).
- Secuencias `\u00e1` visibles en `disposition/disposition-lot-editor.html:2` (confirmado).
- "Ver" puede iniciar una actividad (`activities-page.ts:26` y `dashboard.ts:14`).
- Errores ocultos detrás de diálogos (`tires-page.ts:451-461`, usuarios y demás catálogos, `vehicles-page.ts:207`).
- "Atención" e "Inconsistencias" mal contadas en inspección (`inspection-page.ts:821-828`).
- `--edinsa-yellow` no existe (`app.scss:14`).
- Inventario quizá carga sin filtro la primera vez (`inventory-page.ts:20`); confirmar en ejecución.

Los defectos sin la marca "confirmado" vienen de la lectura de código y conviene reproducirlos antes de corregir.

### Pruebas a cuidar
- `activities-page.spec.ts:43-48` y `:62-79`, `dashboard.spec.ts:36-46`, `operational-layout.spec.ts` (toast y tablas en Inspecciones, Autorizaciones, Administración y Movimientos).
- Ninguna prueba cubre hoy el diseño de Actividades.

## Decisiones que debe tomar el equipo
1. ¿El técnico entra directo a "Mis actividades"?
2. ¿Quién usa más la pantalla: el técnico en celular o el supervisor en escritorio?
3. ¿"Hoy" incluye lo que ya se puede iniciar aunque venza después, como se propone aquí?