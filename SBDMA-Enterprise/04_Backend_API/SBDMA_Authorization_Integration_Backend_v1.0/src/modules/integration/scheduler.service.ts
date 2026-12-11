import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { OutboxPublisherService } from './outbox-publisher.service';

/**
 * Optional in-process scheduler for outbox publishing. Disabled unless
 * INTEGRATION_SCHEDULER_ENABLED=true (fail-safe default: manual publish via
 * API only). Errors inside a cycle are swallowed after logging so one bad
 * event batch cannot kill the timer.
 */
@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly publisher: OutboxPublisherService) {}

  isEnabled(): boolean {
    return process.env.INTEGRATION_SCHEDULER_ENABLED === 'true';
  }

  onModuleInit(): void {
    if (!this.isEnabled()) return;
    const intervalMs = Math.max(
      1000,
      Number(process.env.INTEGRATION_SCHEDULER_INTERVAL_MS ?? 30000),
    );
    this.timer = setInterval(() => {
      void this.publisher.processPending().catch((error: unknown) => {
        this.logger.error(
          `Outbox publish cycle failed: ${error instanceof Error ? error.message : 'unknown'}`,
        );
      });
    }, intervalMs);
    this.timer.unref?.();
    this.logger.log(`Outbox scheduler enabled (interval ${intervalMs}ms)`);
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async runOnce(
    limit = 50,
  ): Promise<{ processed: number; notificationsCreated: number }> {
    return this.publisher.processPending(limit);
  }
}
