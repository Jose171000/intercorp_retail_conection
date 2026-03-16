import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as puppeteer from 'puppeteer';

export interface SaleOrder {
  orderId: string;
  status: string;
  createdAt: string;
  items: OrderItem[];
}

export interface OrderItem {
  sku: string;
  quantity: number;
  productName?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Selectores CSS confirmados visualmente en el marketplace Intercorp Retail
// (Material UI + estructura real observada en screenshot de orden real)
// ─────────────────────────────────────────────────────────────────────────────
const SELECTORS = {
  // LOGIN
  emailInput:   'input#username',
  passwordInput: 'input#password',
  submitButton: 'button.MuiButton-containedPrimary',

  // POPUP WhatsApp / anuncios (dos estrategias)
  popupClose:   'button[aria-label="close"]',
  skipAdsCheck: 'input[type="checkbox"]',   // checkbox "Omitir anuncios"

  // TABLA DE ÓRDENES (/order)
  // La tabla usa <tr class="MuiTableRow-root"> con <td> anidados
  orderRows:    'table tbody tr.MuiTableRow-root, table tbody tr',
  colOrderId:   'td:nth-child(3)',   // columna "Id"
  colStatus:    'td:nth-child(4)',   // columna "Estado"
  colDate:      'td:nth-child(5)',   // columna "F. Creado"

  // PAGINACIÓN
  nextPageBtn:  'button[aria-label="Go to next page"]:not([disabled])',

  // DETALLE DE ORDEN (/order/detail?={id})
  // Tabla "Lista de productos": columnas confirmadas en screenshot
  // | 1:Producto(img) | 2:SKU | 3:Nombre | 4:Comisión | 5:Precio | 6:Cantidad | 7:Total |
  itemRows:     'table tbody tr',
  colSku:       'td:nth-child(2)',   // columna "SKU"
  colName:      'td:nth-child(3)',   // columna "Nombre del producto"
  colQuantity:  'td:nth-child(6)',   // columna "Cantidad"
};

// Estados que deben ser procesados (orden nueva/pendiente de despacho)
const PENDING_STATUSES = ['pendiente', 'nuevo', 'new', 'pending', 'por despachar', 'pagada'];

@Injectable()
export class ScraperService implements OnModuleDestroy {
  private readonly logger = new Logger(ScraperService.name);
  private browser: puppeteer.Browser | null = null;
  private page: puppeteer.Page | null = null;
  private isLoggedIn = false;

  private readonly marketplaceUrl: string;
  private readonly baseOrigin: string;

  constructor(private readonly configService: ConfigService) {
    this.marketplaceUrl = this.configService.getOrThrow<string>('INTERCORP_URL');
    this.baseOrigin = new URL(this.marketplaceUrl).origin;
  }

  // ─── Browser lifecycle ────────────────────────────────────────────────────

  private async getBrowser(): Promise<puppeteer.Browser> {
    if (!this.browser) {
      this.logger.log('Iniciando navegador Puppeteer (headless)...');
      this.browser = await puppeteer.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
        ],
      });
    }
    return this.browser;
  }

  private async getPage(): Promise<puppeteer.Page> {
    if (!this.page) {
      const browser = await this.getBrowser();
      this.page = await browser.newPage();
      await this.page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
        '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      );
      await this.page.setViewport({ width: 1280, height: 800 });
    }
    return this.page;
  }

  async onModuleDestroy(): Promise<void> {
    await this.closeBrowser();
  }

  async closeBrowser(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.page = null;
      this.isLoggedIn = false;
      this.logger.log('Navegador cerrado.');
    }
  }

  // ─── Login ────────────────────────────────────────────────────────────────

  async login(): Promise<void> {
    const username = this.configService.getOrThrow<string>('INTERCORP_USERNAME');
    const password = this.configService.getOrThrow<string>('INTERCORP_PASSWORD');
    const page = await this.getPage();

    this.logger.log(`Navegando a ${this.marketplaceUrl}...`);
    await page.goto(this.marketplaceUrl, { waitUntil: 'load', timeout: 30_000 });

    await page.waitForSelector(SELECTORS.emailInput, { timeout: 15_000 });

    await page.click(SELECTORS.emailInput, { clickCount: 3 });
    await page.type(SELECTORS.emailInput, username);

    await page.click(SELECTORS.passwordInput, { clickCount: 3 });
    await page.type(SELECTORS.passwordInput, password);

    this.logger.log('Enviando formulario de login...');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle2', timeout: 30_000 }),
      page.click(SELECTORS.submitButton),
    ]);

    this.isLoggedIn = true;
    this.logger.log('✅ Login exitoso en Intercorp Retail.');
    await this.dismissPopup();
  }

  /**
   * Cierra el popup de "Canal de WhatsApp / Anuncios" que aparece al ingresar.
   * El popup tarda entre 3-5 segundos en aparecer después de que carga la página,
   * por lo que esperamos hasta 7 segundos para no saltárnoslo.
   */
  private async dismissPopup(): Promise<void> {
    const page = await this.getPage();
    try {
      // Esperar a que aparezca el popup (puede tardar hasta 5 s tras la carga)
      await page.waitForSelector(SELECTORS.popupClose, { timeout: 7_000 });

      // Marcar "No volver a mostrar" ANTES de cerrar para que no reaparezca
      const skipCheck = await page.$(SELECTORS.skipAdsCheck);
      if (skipCheck) {
        await skipCheck.click();
        // Pequeña pausa para que el checkbox registre el estado
        await new Promise((r) => setTimeout(r, 300));
      }

      await page.click(SELECTORS.popupClose);

      // Esperar a que el popup desaparezca del DOM antes de continuar
      await page
        .waitForSelector(SELECTORS.popupClose, { hidden: true, timeout: 5_000 })
        .catch(() => {});

      this.logger.log('✅ Popup de anuncios cerrado.');
    } catch {
      // El popup no apareció en el tiempo esperado → no hay popup, continuar
      this.logger.log('Sin popup de anuncios.');
    }
  }

  private async ensureLoggedIn(): Promise<void> {
    if (!this.isLoggedIn) await this.login();
  }

  // ─── Scraping de órdenes ──────────────────────────────────────────────────

  /**
   * Punto de entrada principal. Navega a /order y devuelve todas
   * las órdenes con estado pendiente/nuevo junto a sus SKUs y cantidades.
   */
  async fetchPendingOrders(): Promise<SaleOrder[]> {
    // Timeout global de 4 minutos para no bloquear el cron (que es cada 5 min)
    const GLOBAL_TIMEOUT_MS = 4 * 60 * 1_000;

    return Promise.race([
      this._doFetchPendingOrders(),
      new Promise<SaleOrder[]>((_, reject) =>
        setTimeout(
          () => reject(new Error('fetchPendingOrders: timeout global de 4 minutos alcanzado')),
          GLOBAL_TIMEOUT_MS,
        ),
      ),
    ]);
  }

  private async _doFetchPendingOrders(): Promise<SaleOrder[]> {
    await this.ensureLoggedIn();
    const page = await this.getPage();

    const ordersUrl = `${this.baseOrigin}/order`;
    this.logger.log(`Revisando órdenes en ${ordersUrl}...`);

    await page.goto(ordersUrl, { waitUntil: 'load', timeout: 30_000 });
    await this.dismissPopup();

    try {
      await page.waitForSelector(SELECTORS.orderRows, { timeout: 15_000 });
    } catch {
      this.logger.warn('Tabla de órdenes vacía o no cargó a tiempo.');
      return [];
    }

    const allOrders: SaleOrder[] = [];
    let hasMore = true;

    while (hasMore) {
      const pageOrders = await this.extractOrdersFromTable();
      allOrders.push(...pageOrders);
      hasMore = await this.navigateToNextPage();
    }

    this.logger.log(`Total: ${allOrders.length} orden(es) pendiente(s) encontrada(s).`);
    return allOrders;
  }

  /** Extrae las órdenes pendientes de la página actual de la tabla */
  private async extractOrdersFromTable(): Promise<SaleOrder[]> {
    const page = await this.getPage();
    const orders: SaleOrder[] = [];

    const rows = await page.$$(SELECTORS.orderRows);

    for (const row of rows) {
      try {
        const orderId = await row
          .$eval(SELECTORS.colOrderId, (el) => el.textContent?.trim() ?? '')
          .catch(() => '');
        const status = await row
          .$eval(SELECTORS.colStatus, (el) => el.textContent?.trim() ?? '')
          .catch(() => '');
        const createdAt = await row
          .$eval(SELECTORS.colDate, (el) => el.textContent?.trim() ?? '')
          .catch(() => '');

        if (!orderId || !this.isPendingStatus(status)) continue;

        this.logger.log(`Orden detectada: ${orderId} (${status}) — obteniendo detalle...`);
        const items = await this.fetchOrderItems(orderId);

        orders.push({ orderId, status, createdAt, items });
      } catch (err) {
        this.logger.warn(`Error procesando fila: ${err?.message}`);
      }
    }

    return orders;
  }

  /** Determina si el estado de la orden es "pendiente" de sincronizar */
  private isPendingStatus(status: string): boolean {
    const s = status.toLowerCase();
    return PENDING_STATUSES.some((p) => s.includes(p));
  }

  /**
   * Navega al detalle de la orden y extrae todos los ítems (SKU + cantidad).
   * URL del detalle: /order/detail?={orderId}
   * Tabla "Lista de productos": col2=SKU, col3=Nombre, col6=Cantidad
   */
  private async fetchOrderItems(orderId: string): Promise<OrderItem[]> {
    const page = await this.getPage();
    const detailUrl = `${this.baseOrigin}/order/detail?=${encodeURIComponent(orderId)}`;
    const items: OrderItem[] = [];

    try {
      await page.goto(detailUrl, { waitUntil: 'load', timeout: 20_000 });

      // Esperar que cargue la tabla de ítems
      await page.waitForSelector(SELECTORS.itemRows, { timeout: 10_000 });

      const itemRows = await page.$$(SELECTORS.itemRows);

      for (const row of itemRows) {
        const sku = await row
          .$eval(SELECTORS.colSku, (el) => el.textContent?.trim() ?? '')
          .catch(() => '');
        const productName = await row
          .$eval(SELECTORS.colName, (el) => el.textContent?.trim() ?? '')
          .catch(() => '');
        const qtyText = await row
          .$eval(SELECTORS.colQuantity, (el) => el.textContent?.trim() ?? '0')
          .catch(() => '0');

        const quantity = parseInt(qtyText, 10);

        // Filtrar filas vacías o de encabezado
        if (!sku || isNaN(quantity) || quantity <= 0) continue;

        items.push({ sku, quantity, productName });
      }

      this.logger.log(
        `  → Orden ${orderId}: ${items.length} ítem(s) — ` +
        items.map((i) => `SKU ${i.sku} x${i.quantity}`).join(', '),
      );
    } catch (err) {
      this.logger.warn(`No se pudo obtener detalle de orden ${orderId}: ${err?.message}`);
    }

    return items;
  }

  /** Intenta ir a la página siguiente. Retorna true si navegó, false si no había más.
   *  La tabla es una SPA (React) → no hay navegación real, se espera que el contenido
   *  de la primera fila cambie tras hacer clic en "siguiente página".
   */
  private async navigateToNextPage(): Promise<boolean> {
    const page = await this.getPage();
    try {
      const nextBtn = await page.$(SELECTORS.nextPageBtn);
      if (!nextBtn) return false;

      // Capturar texto de la primera fila actual para detectar el cambio
      const firstRowTextBefore = await page
        .$eval(`${SELECTORS.orderRows}:first-child`, (el) => el.textContent ?? '')
        .catch(() => '');

      await nextBtn.click();

      // Esperar hasta que la primera fila cambie su contenido (máx 8 s)
      await page
        .waitForFunction(
          (sel: string, before: string) => {
            const row = document.querySelector(sel);
            return row && row.textContent !== before;
          },
          { timeout: 8_000 },
          `${SELECTORS.orderRows}:first-child`,
          firstRowTextBefore,
        )
        .catch(() => {});

      return true;
    } catch {
      return false;
    }
  }
}
