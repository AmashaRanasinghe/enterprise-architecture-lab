export const config = {
  serviceName: 'inventory-service',
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://lab:lab@localhost:5432/inventory',
  latencyMs: Number(process.env.INVENTORY_LATENCY_MS ?? 200),
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
};