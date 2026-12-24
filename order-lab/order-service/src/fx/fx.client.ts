
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Redis } from 'ioredis';
import { config } from '../config.js';

export interface FxQuote {
  rate: number;
  asOf: string;
  source: 'api' | 'cache' | 'none';
}

@Injectable()
export class FxClient implements OnModuleDestroy {
  private readonly logger = new Logger(FxClient.name);

  private readonly redis = new Redis(config.redisUrl, {
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 1000,
  });

  constructor() {
    this.redis.on('error', (err) =>
      this.logger.warn(`Redis: ${err.message}`),
    );
  }

  async onModuleDestroy() {
    this.redis.disconnect();
  }

  async getRate(base: string, quote: string): Promise<FxQuote> {
    if (base === quote) {
      return {
        rate: 1,
        asOf: new Date().toISOString(),
        source: 'none',
      };
    }

    const key = `fx:${base}-${quote}`;

    // 1. Check Redis first.
    try {
      const cached = await this.redis.get(key);

      if (cached) {
        return {
          ...(JSON.parse(cached) as Omit<FxQuote, 'source'>),
          source: 'cache',
        };
      }
    } catch {
      // Redis unavailable: continue to the FX API.
    }

    // 2. Cache miss: retrieve the rate from the FX API.
    const fresh = await this.fetchFromApi(base, quote);

    // 3. Save the rate in Redis for 30 seconds.
    try {
      await this.redis.set(
        key,
        JSON.stringify({
          rate: fresh.rate,
          asOf: fresh.asOf,
        }),
        'EX',
        config.fxCacheTtlSeconds,
      );
    } catch {
      // Do not fail an order if caching fails.
    }

    return fresh;
  }

  private async fetchFromApi(
    base: string,
    quote: string,
  ): Promise<FxQuote> {
    let res: Response;

    try {
      res = await fetch(
        `${config.fxApiUrl}/rates/${base}-${quote}`,
        {
          signal: AbortSignal.timeout(3000),
        },
      );
    } catch {
      throw new ServiceUnavailableException(
        'FX service unreachable',
      );
    }

    if (res.status === 404) {
      throw new ServiceUnavailableException(
        `Currency ${quote} not supported`,
      );
    }

    if (!res.ok) {
      throw new ServiceUnavailableException(
        `FX service returned ${res.status}`,
      );
    }

    const body = (await res.json()) as {
      rate: number;
      asOf: string;
    };

    return {
      rate: body.rate,
      asOf: body.asOf,
      source: 'api',
    };
  }
}
