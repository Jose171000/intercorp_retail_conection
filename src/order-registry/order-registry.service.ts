import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Registro persistente de órdenes ya procesadas.
 * Guarda los IDs en un archivo JSON en disco para que sobrevivan
 * reinicios del servidor y eviten duplicados entre ciclos del cron job.
 *
 * Archivo: processed-orders.json (ruta configurable via PROCESSED_ORDERS_FILE en .env)
 */
@Injectable()
export class OrderRegistryService implements OnModuleInit {
  private readonly logger = new Logger(OrderRegistryService.name);
  private processedIds: Set<string> = new Set();
  private readonly filePath: string;

  constructor(private readonly configService: ConfigService) {
    this.filePath = this.configService.get<string>(
      'PROCESSED_ORDERS_FILE',
      path.join(process.cwd(), 'processed-orders.json'),
    );
  }

  onModuleInit(): void {
    this.loadFromDisk();
  }

  /** Carga los IDs procesados desde el archivo JSON al iniciar la aplicación */
  private loadFromDisk(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const ids: string[] = JSON.parse(raw);
        this.processedIds = new Set(ids);
        this.logger.log(
          `Registro cargado: ${this.processedIds.size} orden(es) ya procesada(s) en historial.`,
        );
      } else {
        this.logger.log('Registro nuevo: sin órdenes previas en historial.');
      }
    } catch (err) {
      this.logger.error(`Error leyendo ${this.filePath}: ${err.message}. Iniciando registro vacío.`);
      this.processedIds = new Set();
    }
  }

  /** Persiste el estado actual del registro en disco */
  private saveToDisk(): void {
    try {
      const ids = Array.from(this.processedIds);
      fs.writeFileSync(this.filePath, JSON.stringify(ids, null, 2), 'utf-8');
    } catch (err) {
      this.logger.error(`Error guardando registro en disco: ${err.message}`);
    }
  }

  /** Retorna true si la orden ya fue procesada y enviada a Yuju previamente */
  isAlreadyProcessed(orderId: string): boolean {
    return this.processedIds.has(orderId);
  }

  /**
   * Marca una orden como procesada exitosamente y persiste el cambio en disco.
   * Llamar SOLO después de que Yuju confirme la recepción de la venta.
   */
  markAsProcessed(orderId: string): void {
    this.processedIds.add(orderId);
    this.saveToDisk();
    this.logger.log(`Orden ${orderId} registrada como procesada.`);
  }

  /** Retorna la cantidad total de órdenes registradas en el historial */
  get totalProcessed(): number {
    return this.processedIds.size;
  }

  /** Retorna todos los IDs de órdenes procesadas (útil para el endpoint de debug) */
  getAllProcessedIds(): string[] {
    return Array.from(this.processedIds).sort();
  }

  /**
   * Elimina una orden del registro para que pueda ser re-procesada.
   * Solo para uso en pruebas/debug.
   * Retorna true si el ID existía y fue eliminado.
   */
  removeProcessed(orderId: string): boolean {
    const existed = this.processedIds.has(orderId);
    if (existed) {
      this.processedIds.delete(orderId);
      this.saveToDisk();
      this.logger.warn(`Orden ${orderId} eliminada del registro (acción manual).`);
    }
    return existed;
  }
}
