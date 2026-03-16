import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiParam,
} from '@nestjs/swagger';
import { SchedulerService } from '../scheduler/scheduler.service';
import { OrderRegistryService } from '../order-registry/order-registry.service';

@ApiTags('debug')
@Controller('debug')
export class DebugController {
  constructor(
    private readonly schedulerService: SchedulerService,
    private readonly orderRegistry: OrderRegistryService,
  ) {}

  // ─── Trigger ────────────────────────────────────────────────────────────────

  @Post('trigger')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Disparar ciclo de revisión manualmente',
    description:
      'Ejecuta de inmediato el flujo completo: login en Intercorp Retail → ' +
      'scraping de órdenes pendientes → envío a Yuju. ' +
      'Útil para probar sin esperar el cron job de 5 minutos.',
  })
  @ApiResponse({
    status: 200,
    description: 'Ciclo ejecutado correctamente.',
    schema: {
      example: {
        message: 'Ciclo de revisión ejecutado.',
        timestamp: '2026-03-12T01:05:00.000Z',
        totalRegistered: 3,
      },
    },
  })
  async triggerManually() {
    await this.schedulerService.checkForNewSales();
    return {
      message: 'Ciclo de revisión ejecutado.',
      timestamp: new Date().toISOString(),
      totalRegistered: this.orderRegistry.totalProcessed,
    };
  }

  // ─── Registry ───────────────────────────────────────────────────────────────

  @Get('registry')
  @ApiOperation({
    summary: 'Ver todas las órdenes procesadas',
    description:
      'Retorna la lista completa de IDs de órdenes que ya fueron enviadas ' +
      'a Yuju. Estas no se volverán a procesar en futuros ciclos.',
  })
  @ApiResponse({
    status: 200,
    description: 'Lista de órdenes procesadas.',
    schema: {
      example: {
        total: 2,
        processedOrders: ['1616720381417-02', '1616720381418-01'],
      },
    },
  })
  getRegistry() {
    return {
      total: this.orderRegistry.totalProcessed,
      processedOrders: this.orderRegistry.getAllProcessedIds(),
    };
  }

  @Get('registry/count')
  @ApiOperation({
    summary: 'Contar órdenes procesadas',
    description: 'Retorna únicamente el número total de órdenes ya registradas.',
  })
  @ApiResponse({
    status: 200,
    schema: { example: { total: 3 } },
  })
  getCount() {
    return { total: this.orderRegistry.totalProcessed };
  }

  @Get('registry/:orderId')
  @ApiOperation({
    summary: 'Verificar si una orden fue procesada',
    description:
      'Indica si el ID de orden especificado ya fue enviado a Yuju en algún ciclo anterior.',
  })
  @ApiParam({
    name: 'orderId',
    description: 'ID de la orden en Intercorp Retail (ej: 1616720381417-02)',
    example: '1616720381417-02',
  })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        orderId: '1616720381417-02',
        processed: true,
        message: '✅ Esta orden ya fue enviada a Yuju.',
      },
    },
  })
  checkOrder(@Param('orderId') orderId: string) {
    const processed = this.orderRegistry.isAlreadyProcessed(orderId);
    return {
      orderId,
      processed,
      message: processed
        ? '✅ Esta orden ya fue enviada a Yuju.'
        : '⏳ Esta orden aún NO ha sido procesada.',
    };
  }

  @Delete('registry/:orderId')
  @ApiOperation({
    summary: 'Eliminar orden del registro (para re-probar)',
    description:
      'Quita el ID del registro persistente. La próxima vez que el scraper la ' +
      'detecte como pendiente, la procesará nuevamente. Solo para pruebas.',
  })
  @ApiParam({
    name: 'orderId',
    description: 'ID de la orden a eliminar del registro',
    example: '1616720381417-02',
  })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        orderId: '1616720381417-02',
        removed: true,
        message: '🗑️ Orden eliminada del registro. Será re-procesada en el próximo ciclo.',
      },
    },
  })
  removeFromRegistry(@Param('orderId') orderId: string) {
    const wasPresent = this.orderRegistry.removeProcessed(orderId);
    return {
      orderId,
      removed: wasPresent,
      message: wasPresent
        ? '🗑️ Orden eliminada del registro. Será re-procesada en el próximo ciclo.'
        : '⚠️ La orden no estaba en el registro.',
    };
  }
}
