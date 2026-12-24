export const config = {
  serviceName: 'order-service',
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://lab:lab@localhost:5432/orders',
  fxApiUrl: (process.env.FX_API_URL ?? 'http://localhost:4000').replace(/\/+$/, ''),
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  fxCacheTtlSeconds: Number(process.env.FX_CACHE_TTL_SECONDS ?? 30),
  kafkaBrokers: (process.env.KAFKA_BROKERS ?? 'localhost:9092').split(','),
};