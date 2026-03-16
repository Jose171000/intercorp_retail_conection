# Intercorp Retail Conection

Sistema de sincronización de stock entre el marketplace **Intercorp Retail Seller Center** y el integrador **Yuju**. Dado que Intercorp Retail no expone una API pública, el sistema utiliza **web scraping** (Puppeteer) para detectar ventas y notificarlas a Yuju, quien descuenta el stock en todos los canales de venta conectados (Falabella, Ripley, Linio, etc.).

---

## ¿Cómo funciona?

```
┌────────────────────────────────────────────────────────────────┐
│  Cada N minutos (cron job)                                     │
│                                                                │
│  SchedulerService                                              │
│       │                                                        │
│       ▼                                                        │
│  ScraperService ──── Puppeteer ────► Intercorp Retail          │
│       │                              (login + scraping)        │
│       │  [lista de órdenes pendientes con SKU y cantidad]      │
│       ▼                                                        │
│  YujuService ──── HTTP POST ────────► API Yuju                 │
│                                       (descuenta stock en      │
│                                        todos los canales)      │
└────────────────────────────────────────────────────────────────┘
```

### Flujo detallado

1. **`SchedulerService`** lanza un cron job cada 5 minutos (configurable).
2. Llama a **`ScraperService.fetchPendingOrders()`**, que:
   - Abre un navegador headless (Puppeteer).
   - Hace login en `https://sellercenter.intercorpretail.pe/login`.
   - Cierra el popup de "Canal de WhatsApp" que aparece al ingresar.
   - Navega a `/order` y lee la tabla de órdenes página a página.
   - Por cada orden con estado **pendiente/nuevo/por despachar**, navega a `/order/detail?={orderId}`.
   - Extrae de la tabla "Lista de productos": **SKU** (columna 2) y **Cantidad** (columna 6).
3. Si hay órdenes nuevas, llama a **`YujuService.processSales(orders)`**, que:
   - Por cada orden, hace un `POST /sales` a la API de Yuju con `{ reference_id, channel, items: [{ sku, quantity }] }`.
   - Yuju descuenta el stock en todos los canales sincronizados.
4. Si `YUJU_API_TOKEN=PENDIENTE`, el servicio opera en **modo simulado**: registra las ventas detectadas en los logs sin hacer peticiones reales.

---

## Estructura del proyecto

```
src/
├── scraper/
│   ├── scraper.module.ts       # Módulo del scraper
│   └── scraper.service.ts      # Lógica de Puppeteer: login, scraping de órdenes y detalle
│
├── yuju/
│   ├── yuju.module.ts          # Módulo del cliente HTTP Yuju
│   └── yuju.service.ts         # Cliente HTTP → API de Yuju (con modo mock)
│
├── scheduler/
│   ├── scheduler.module.ts     # Módulo del cron job
│   └── scheduler.service.ts    # Cron job: orquesta scraper + yuju
│
├── app.module.ts               # Módulo raíz: registra ConfigModule, ScheduleModule y módulos propios
└── main.ts                     # Bootstrap de NestJS
```

---

## Selectores CSS confirmados en el marketplace

Verificados visualmente visitando el Seller Center real.

| Elemento del marketplace | Selector CSS |
|---|---|
| Campo email (login) | `input#username` |
| Campo contraseña (login) | `input#password` |
| Botón "Ingresar" | `button.MuiButton-containedPrimary` |
| Popup WhatsApp — botón cerrar | `button[aria-label="close"]` |
| Filas de la tabla de órdenes | `table tbody tr.MuiTableRow-root` |
| Columna ID de orden | `td:nth-child(3)` |
| Columna Estado de orden | `td:nth-child(4)` |
| Columna Fecha de creación | `td:nth-child(5)` |
| Botón ir a página siguiente | `button[aria-label="Go to next page"]:not([disabled])` |
| **Tabla de ítems del detalle** | |
| SKU del producto | `td:nth-child(2)` |
| Nombre del producto | `td:nth-child(3)` |
| Cantidad vendida | `td:nth-child(6)` |

**URL del detalle de orden:** `https://sellercenter.intercorpretail.pe/order/detail?={orderId}`

---

## Variables de entorno (`.env`)

Copia `.env.example` → `.env` y rellena los valores:

```bash
cp .env.example .env
```

| Variable | Descripción | Ejemplo |
|---|---|---|
| `INTERCORP_URL` | URL de login del Seller Center | `https://sellercenter.intercorpretail.pe/login` |
| `INTERCORP_USERNAME` | Email de tu cuenta de vendedor | `tu@empresa.com` |
| `INTERCORP_PASSWORD` | Contraseña (si tiene `#`, ponla entre comillas dobles) | `"#MiPassword1"` |
| `YUJU_API_URL` | URL base de la API de Yuju | `https://api.yuju.com/v1` |
| `YUJU_API_TOKEN` | Token de autenticación de Yuju | `abc123...` (o `PENDIENTE`) |
| `POLLING_INTERVAL_CRON` | Frecuencia del cron job en formato cron | `*/5 * * * *` (cada 5 min) |
| `PORT` | Puerto del servidor NestJS | `3000` |

> **Nota de seguridad:** El archivo `.env` está en `.gitignore` y nunca se sube al repositorio.

### Modo simulado (sin API de Yuju)
Si `YUJU_API_TOKEN=PENDIENTE`, el sistema detecta ventas normalmente pero **no hace peticiones reales** a Yuju. En su lugar, registra en los logs:
```
[MODO SIMULADO] Orden 1616720381417-02 → SKU:1770767458233 x1. 
Configura YUJU_API_TOKEN en .env para activar la integración real.
```

---

## Instalación y uso

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno
cp .env.example .env
# Editar .env con tus credenciales

# 3. Iniciar en modo desarrollo (hot reload)
npm run start:dev

# 4. Build de producción
npm run build
npm run start:prod
```

### Logs esperados al iniciar

```
[NestApplication] Starting NestJS application...
[SchedulerService] 🔍 Iniciando revisión de ventas en Intercorp Retail...
[ScraperService]   Navegando a https://sellercenter.intercorpretail.pe/login...
[ScraperService]   ✅ Login exitoso en Intercorp Retail.
[ScraperService]   Revisando órdenes en https://sellercenter.intercorpretail.pe/order...
[ScraperService]   Orden detectada: 1616720381417-02 (Enviada) — obteniendo detalle...
[ScraperService]     → Orden 1616720381417-02: 1 ítem(s) — SKU 1770767458233 x1
[SchedulerService] ✅ Sin ventas nuevas detectadas.  (si no hay pendientes)
```

---

## Estados de orden considerados "pendientes"

El scraper procesa únicamente órdenes cuyos estados contienen alguna de estas palabras:

| Estado | Descripción |
|---|---|
| `pendiente` | Orden recibida, sin acción |
| `nuevo` / `new` | Recién ingresada |
| `por despachar` | Pagada y esperando despacho |
| `pagada` | Pago confirmado |

> Si el marketplace usa otros estados, agrégalos en el array `PENDING_STATUSES` de `scraper.service.ts`.

---

## Dependencias principales

| Paquete | Versión | Propósito |
|---|---|---|
| `@nestjs/core` | ^11 | Framework base |
| `@nestjs/schedule` | — | Decorador `@Cron` para el polling |
| `@nestjs/config` | — | Lectura del archivo `.env` |
| `@nestjs/axios` | — | Cliente HTTP para la API de Yuju |
| `puppeteer` | — | Navegador headless para web scraping |
| `axios` | — | HTTP client (peer dep de @nestjs/axios) |

---

## Roadmap / pendientes

- [ ] Configurar token real de Yuju y validar payload exacto de la API
- [ ] Agregar persistencia (base de datos) para no reprocesar órdenes ya enviadas
- [ ] Deploy en servidor Linux para ejecución 24/7
- [ ] Notificaciones por email/Slack en caso de error crítico
