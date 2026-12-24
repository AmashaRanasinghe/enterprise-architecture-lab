
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { DbService } from '../db/db.service.js';
import { KafkaService } from '../messaging/kafka.service.js';

const POLL_EVERY_MS = 500;
const BATCH_SIZE = 100;

@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(OutboxRelay.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  private failing = false;

  constructor(
    private readonly db: DbService,
    private readonly kafka: KafkaService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), POLL_EVERY_MS);
    this.logger.log(`Outbox relay polling every ${POLL_EVERY_MS} ms`);
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async tick() {
    if (this.busy) return;

    this.busy = true;

    try {
      const sent = await this.db.transaction(async (tx) => {
        const { rows } = await tx.query<{
          id: string;
          topic: string;
          msg_key: string;
          payload: unknown;
        }>(
          `SELECT id, topic, msg_key, payload FROM outbox
           WHERE published_at IS NULL
           ORDER BY created_at
           LIMIT $1
           FOR UPDATE SKIP LOCKED`,
          [BATCH_SIZE],
        );

        if (rows.length === 0) return 0;

        await this.kafka.publish(
          rows.map((r) => ({
            topic: r.topic,
            key: r.msg_key,
            value: r.payload,
          })),
        );

        await tx.query(
          'UPDATE outbox SET published_at = now() WHERE id = ANY($1::uuid[])',
          [rows.map((r) => r.id)],
        );

        return rows.length;
      });

      if (this.failing) {
        this.logger.log('Kafka is reachable again, draining the outbox');
      }

      this.failing = false;

      if (sent > 0) {
        this.logger.log(`Published ${sent} event(s)`);
      }
    } catch (err) {
      if (!this.failing) {
        this.logger.warn(
          `Cannot publish, will retry: ${(err as Error).message}`,
        );
      }

      this.failing = true;
    } finally {
      this.busy = false;
    }
  }

  async stats() {
    const { rows } = await this.db.query(
      `SELECT count(*) FILTER (WHERE published_at IS NULL)::int AS waiting,
              count(*) FILTER (WHERE published_at IS NOT NULL)::int AS published
       FROM outbox`,
    );

    return rows[0];
  }
}
