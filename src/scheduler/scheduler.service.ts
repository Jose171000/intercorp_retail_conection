import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { ScraperService } from '../scraper/scraper.service';
import { YujuService } from '../yuju/yuju.service';
import { OrderRegistryService } from '../order-registry/order-registry.service';

@Injectable()
export class SchedulerService {
  private readonly logger = new Logger(SchedulerService.name);
  private isRunning = false;

  constructor(
    private readonly scraperService: ScraperService,
    private readonly yujuService: YujuService,
    private readonly configService: ConfigService,
    private readonly orderRegistry: OrderRegistryService,
  ) {}

  /**
   * Cron job principal. Se ejecuta según POLLING_INTERVAL_CRON (por defecto cada 5 min).
   *
   * Flujo:
   *  1. Scrappea las órdenes con estado "pendiente" en Intercorp Retail.
   *  2. Filtra las que YA fueron procesadas (usando OrderRegistryService).
   *  3. Envía las nuevas a Yuju para descontar stock en todos los canales.
   *  4. Marca cada orden enviada exitosamente en el registro persistente.
   */
  @Cron(process.env.POLLING_INTERVAL_CRON ?? '*/5 * * * *')
  async checkForNewSales(): Promise<void> {
    if (this.isRunning) {
      this.logger.warn('Ciclo anterior aún en ejecución. Saltando este ciclo.');
      return;
    }

    this.isRunning = true;
    this.logger.log('🔍 Iniciando revisión de ventas en Intercorp Retail...');

    try {
      // Paso 1: Obtener órdenes pendientes del marketplace
      const pendingOrders = await this.scraperService.fetchPendingOrders();

      if (pendingOrders.length === 0) {
        this.logger.log('✅ Sin órdenes pendientes.');
        return;
      }

      // Paso 2: Filtrar las que ya fueron enviadas a Yuju anteriormente
      const newOrders = pendingOrders.filter(
        (order) => !this.orderRegistry.isAlreadyProcessed(order.orderId),
      );

      if (newOrders.length === 0) {
        this.logger.log(
          `✅ Las ${pendingOrders.length} orden(es) pendiente(s) ya fueron procesadas anteriormente. Sin acción necesaria.`,
        );
        return;
      }

      this.logger.log(
        `🛒 ${newOrders.length} orden(es) nueva(s) detectada(s) ` +
        `(${pendingOrders.length - newOrders.length} ya estaban registradas). Enviando a Yuju...`,
      );

      // Paso 3: Procesar cada orden nueva individualmente
      // (una a una para registrar solo las exitosas)
      for (const order of newOrders) {
        try {
          await this.yujuService.createSale(order);

          // Paso 4: Solo marcar como procesada si Yuju confirmó sin error
          this.orderRegistry.markAsProcessed(order.orderId);
        } catch (err) {
          this.logger.error(
            `❌ Error enviando orden ${order.orderId} a Yuju: ${err?.message}. ` +
            `Se reintentará en el próximo ciclo.`,
          );
          // No marcamos como procesada → se reintentará automáticamente en el siguiente ciclo
        }
      }

      this.logger.log('✅ Ciclo completado. Stock sincronizado vía Yuju.');
    } catch (error) {
      this.logger.error('❌ Error durante la revisión de ventas:', error?.message ?? error);
    } finally {
      this.isRunning = false;
    }
  }
}
