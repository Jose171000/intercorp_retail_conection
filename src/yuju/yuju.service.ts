import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { firstValueFrom } from 'rxjs';
import { SaleOrder } from '../scraper/scraper.service';

@Injectable()
export class YujuService {
  private readonly logger = new Logger(YujuService.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  /** Retorna true si aún no hay credenciales reales de Yuju configuradas */
  private get isMockMode(): boolean {
    const token = this.configService.get<string>('YUJU_API_TOKEN', '');
    return !token || token === 'PENDIENTE' || token === 'tu_token_de_yuju';
  }

  private get baseUrl(): string {
    return this.configService.get<string>('YUJU_API_URL', 'https://api.yuju.com/v1');
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.configService.get<string>('YUJU_API_TOKEN')}`,
      'Content-Type': 'application/json',
    };
  }

  /**
   * Crea una venta en el integrador Yuju para que descuente el stock
   * en todos los canales de venta sincronizados.
   * Si YUJU_API_TOKEN=PENDIENTE, opera en modo simulado (mock).
   */
  async createSale(order: SaleOrder): Promise<void> {
    if (this.isMockMode) {
      const itemsStr = order.items
        .map((i) => `SKU:${i.sku} x${i.quantity}`)
        .join(', ');
      this.logger.warn(
        `[MODO SIMULADO] Orden ${order.orderId} → ${itemsStr}. ` +
          `Configura YUJU_API_TOKEN en .env para activar la integración real.`,
      );
      return;
    }

    if (order.items.length === 0) {
      this.logger.warn(`Orden ${order.orderId} no tiene ítems con SKU, omitiendo.`);
      return;
    }

    this.logger.log(
      `Enviando orden ${order.orderId} a Yuju (${order.items.length} ítem(s))...`,
    );

    try {
      const payload = {
        // TODO: Ajustar el payload según la documentación real de la API de Yuju
        reference_id: order.orderId,
        channel: 'intercorp_retail',
        items: order.items.map((item) => ({
          sku: item.sku,
          quantity: item.quantity,
        })),
      };

      const response = await firstValueFrom(
        this.httpService.post(`${this.baseUrl}/sales`, payload, {
          headers: this.headers,
        }),
      );

      this.logger.log(
        `✅ Venta creada en Yuju. ID respuesta: ${response.data?.id ?? 'N/A'}`,
      );
    } catch (error) {
      this.logger.error(
        `❌ Error al crear venta en Yuju para orden ${order.orderId}:`,
        error?.response?.data ?? error.message,
      );
      throw error;
    }
  }

  /**
   * Procesa múltiples órdenes y las envía a Yuju para actualizar el stock.
   */
  async processSales(orders: SaleOrder[]): Promise<void> {
    for (const order of orders) {
      await this.createSale(order);
    }
    this.logger.log(`${orders.length} órdenes procesadas y enviadas a Yuju.`);
  }
}
