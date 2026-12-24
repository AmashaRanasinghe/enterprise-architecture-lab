import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Consumer, Kafka, logLevel, Partitioners, Producer } from 'kafkajs';
import { config } from '../config.js';
import { TOPICS } from './events.js';

export interface OutgoingMessage {
  topic: string;
  key: string;
  value: unknown;
}

@Injectable()
export class KafkaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(KafkaService.name);

  private readonly kafka = new Kafka({
    clientId: config.serviceName,
    brokers: config.kafkaBrokers,
    logLevel: logLevel.WARN,
    retry: { retries: 3, initialRetryTime: 200, maxRetryTime: 2000 },
  });

  private readonly producer: Producer = this.kafka.producer({
    createPartitioner: Partitioners.DefaultPartitioner,
    allowAutoTopicCreation: false,
  });

  private readonly consumers: Consumer[] = [];

  async onModuleInit() {
    const admin = this.kafka.admin();
    await admin.connect();

    const existing = new Set(await admin.listTopics());
    const missing = Object.values(TOPICS).filter((topic) => !existing.has(topic));

    if (missing.length) {
      await admin.createTopics({
        waitForLeaders: true,
        topics: missing.map((topic) => ({
          topic,
          numPartitions: 3,
          replicationFactor: 1,
        })),
      });
    }

    await admin.disconnect();
    await this.producer.connect();

    this.logger.log(`Connected to Kafka at ${config.kafkaBrokers.join(',')}`);
  }

  async onModuleDestroy() {
    await Promise.allSettled(this.consumers.map((c) => c.disconnect()));
    await this.producer.disconnect();
  }

  async publish(messages: OutgoingMessage[]) {
    await this.producer.sendBatch({
      acks: -1,
      topicMessages: messages.map(({ topic, key, value }) => ({
        topic,
        messages: [{ key, value: JSON.stringify(value) }],
      })),
    });
  }

  async subscribe<T>(
    groupId: string,
    topic: string,
    handler: (event: T) => Promise<void>,
  ) {
    const consumer = this.kafka.consumer({ groupId });
    this.consumers.push(consumer);

    await consumer.connect();
    await consumer.subscribe({ topic, fromBeginning: true });

    void consumer.run({
      eachMessage: async ({ message, partition }) => {
        const event = JSON.parse(message.value?.toString() ?? 'null') as T;

        try {
          await handler(event);
        } catch (err) {
          this.logger.error(
            `Handler failed on ${topic}[${partition}]@${message.offset}: ${(err as Error).message}`,
          );
          throw err;
        }
      },
    }).catch((err: Error) =>
      this.logger.error(`Consumer ${groupId} stopped: ${err.message}`),
    );

    this.logger.log(`Consuming ${topic} as group "${groupId}"`);
  }
}