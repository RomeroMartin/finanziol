# Finanziol – Roadmap de mejoras

Leyenda: 🔴 alta prioridad · 🟡 media · 🟢 baja · `[ ]` pendiente · `[x]` hecho

## 1. Seguridad
- [x] 🔴 **XSS almacenado**: `categoria` y `nota` se insertan con `innerHTML` sin escapar (`app.js`: `drawBreakdown`, `drawEntries`, `refreshCategories`). Escapar o usar `textContent`.
- [x] 🔴 **Hosting publica todo el repo** (`"public": "."`): se sirven `firestore.rules`, `README.md`, etc. Mover la app a `public/`.
- [x] 🔴 **Validación en `firestore.rules`**: hoy solo valida el UID. Validar tipos, `monto > 0`, formato de `fecha`, largo máximo de `categoria`/`nota`, y que no se acepten campos extra.
- [x] 🔴 **Librerías externas sin control**: `xlsx@0.18.5` tiene CVEs conocidos (fix en 0.19.3+) y ninguna CDN usa SRI. Actualizar, agregar `integrity` o servirlas desde el propio sitio.
- [x] 🟡 **Cabeceras de seguridad** en `firebase.json`: CSP, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors`.
- [ ] 🟡 **Firebase App Check** + restringir la API key por dominio en Google Cloud.
- [ ] 🟡 **Login**: "olvidé mi contraseña", bloqueo tras intentos fallidos, y MFA opcional.
- [ ] 🟢 Cierre de sesión automático por inactividad y opción de borrar el caché local al salir.

## 2. Bugs y robustez
- [x] 🔴 **Service worker cache-first con versión fija** (`ingresos-v1`): los usuarios nunca reciben actualizaciones. Pasar a stale-while-revalidate o versionar en cada deploy. (Parcial: cache v2 + `Cache-Control: no-cache` en `sw.js`.) ✅ Ahora red primero (siempre actualizado) con caché de respaldo; el registro es independiente de Firebase.
- [x] 🟡 **Offline incompleto**: Chart.js y XLSX (CDN) no se cachean, así que sin red falla el gráfico. Cachearlos o servirlos localmente. ✅ Se cachean Chart.js/xlsx (locales), el SDK de Firebase y las fuentes; verificado que la app arranca sin conexión.
- [x] 🟡 **Dinero en `float`**: guardar en centavos (entero) para evitar errores de redondeo en sumas. ✅ Parcial: las sumas se hacen en centavos enteros (no cambia el modelo de datos).
- [x] 🟡 **Categorías sensibles a mayúsculas** ("Changa" ≠ "changa"): normalizar al guardar. ✅ Se reutiliza la forma existente al guardar y se agrupa sin distinguir mayúsculas.
- [x] 🟡 `edit-save` y `edit-delete` sin `try/catch`; no se valida la fecha vacía al editar.
- [x] 🟡 `importar.html`: sin detección de duplicados; reimportar el mismo archivo duplica todo. ✅ Se omiten los que ya existen (fecha, monto, origen y nota).
- [x] 🟢 `persistentSingleTabManager`: abrir la app en dos pestañas rompe el caché. Evaluar el modo multi-pestaña. ✅ Ahora multi-pestaña.

## 3. Funcionalidad
- [x] 🔴 **Metas** (semanal/mensual) con barra de progreso. ✅ Semanal, mensual y anual, con barra de progreso, cuánto falta por día y probabilidad de llegar.
- [ ] 🔴 **Gastos** además de ingresos → balance neto. (Cambia el modelo de datos: conviene decidirlo temprano.)
- [ ] 🟡 **Ingresos recurrentes** (sueldo, alquiler, etc.).
- [ ] 🟡 **Etiquetas / categorías gestionables** (color, ícono, renombrar, fusionar).
- [ ] 🟡 **Búsqueda de texto** en movimientos (nota/origen) y ordenamiento.
- [ ] 🟡 **Multimoneda** (ARS/USD) con cotización.
- [ ] 🟡 **Deshacer** tras eliminar (toast con "Deshacer") en vez de `confirm()`.
- [ ] 🟢 **Backup/restauración** en JSON, además del Excel.
- [ ] 🟢 Exportar a CSV y a PDF (resumen mensual).

## 4. Predicciones e insights
- [x] 🔴 **Proyección mejorada**: hoy es `total / días transcurridos × días totales`, que ignora el día de la semana. Usar el patrón por día de la semana y el histórico de períodos anteriores. ✅ Perfil por día de la semana (últimas 12 semanas, más peso a lo reciente) con rango probable del 80 %.
- [x] 🔴 **Forecast** de las próximas semanas/meses (media móvil, regresión lineal o Holt-Winters) con rango de confianza. ✅ Próxima semana y próximas 4 semanas con rango. (Sin estacionalidad anual todavía.)
- [x] 🟡 **Insights automáticos**: mejor día de la semana, categoría que más crece, racha de días con ingresos. ✅ Parcial: mejor día de la semana y racha de días. Falta categoría que más crece.
- [ ] 🟡 **Detección de anomalías** (ingresos inusualmente altos o bajos).
- [x] 🟡 **"¿Llego a mi meta?"**: probabilidad estimada según el ritmo actual.
- [ ] 🟢 Estacionalidad anual cuando haya 12+ meses de datos.

## 5. UX / UI
- [ ] 🔴 **Modo oscuro** (el `theme-color` ya es oscuro, pero la UI es clara).
- [ ] 🟡 **Accesibilidad**: `user-scalable=no` impide hacer zoom (quitarlo), foco visible, contraste, `aria-live` en toasts, foco atrapado en el modal.
- [ ] 🟡 **Estados de carga** (skeletons) y estado vacío con guía para el primer uso.
- [ ] 🟡 **Gráficos extra**: dona por origen, línea de tendencia, comparación contra el período anterior.
- [ ] 🟡 **Carga rápida**: botones de montos/orígenes frecuentes y plantillas.
- [ ] 🟢 Animaciones suaves, haptics en móvil, gestos (deslizar para eliminar).
- [ ] 🟢 Pantalla de bienvenida / onboarding.

## 6. PWA
- [ ] 🟡 Botón "Instalar app" (`beforeinstallprompt`) y aviso de "Hay una nueva versión".
- [ ] 🟡 Ícono *maskable* propio (hoy reutiliza el de 512 sin zona segura).
- [ ] 🟢 Recordatorio diario para registrar ingresos (notificaciones).

## 7. Calidad de código y escalabilidad
- [ ] 🟡 Dividir `app.js` (~500 líneas) en módulos: `auth`, `store`, `stats`, `charts`, `ui`.
- [x] 🟡 Extraer la lógica de cálculo en funciones puras y agregarles **tests**. ✅ Predicciones en `public/stats.js` con tests (`npm test`). Falta mover rangos y buckets.
- [ ] 🟡 Eliminar el código duplicado entre `app.js` e `importar.js` (auth, helpers).
- [ ] 🟢 Linter/formatter (ESLint + Prettier) y CI con GitHub Actions (tests + deploy automático).
- [ ] 🟢 Agregar `.firebaserc`/scripts de deploy documentados en el README.
