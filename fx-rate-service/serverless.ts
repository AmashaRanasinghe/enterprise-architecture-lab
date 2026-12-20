import type { AWS } from 'osls';

/**
 * fx-rate-service: a small shared "information service" that returns
 * (simulated) currency exchange rates.
 *
 *   API Gateway (HTTP API)  ->  Lambda (Node.js 24, arm64)
 *
 * Deployed by GitHub Actions using OIDC (no AWS keys stored in GitHub).
 */
const config: AWS = {
  service: 'fx-rate-service',

  // Bundles each TypeScript handler into one small JS file with esbuild.
  plugins: ['serverless-esbuild'],

  provider: {
    name: 'aws',
    runtime: 'nodejs24.x',
    architecture: 'arm64',
    region: 'us-west-1',
    stage: "${opt:stage, 'dev'}",
    memorySize: 256,
    timeout: 10,
    logRetentionInDays: 7,

    environment: {
      SERVICE_VERSION: '1.0.0',
      SIMULATED_LATENCY_MS: '120',
    },

    httpApi: {
      cors: true,
    },

    stackTags: {
      project: 'krish-enterprise-architecture-lab',
      owner: 'deep-root-series',
    },
  },

  functions: {
  health: {
    handler: 'src/handlers/health.handler',
    events: [{ httpApi: { method: 'GET', path: '/health' } }],
  },
  listRates: {
    handler: 'src/handlers/list-rates.handler',
    events: [{ httpApi: { method: 'GET', path: '/rates' } }],
  },
  getRate: {
    handler: 'src/handlers/get-rate.handler',
    events: [{ httpApi: { method: 'GET', path: '/rates/{pair}' } }],
  },
},

  custom: {
    esbuild: {
      bundle: true,
      minify: false,
      sourcemap: true,
      target: 'node24',
      platform: 'node',
      exclude: ['@aws-sdk/*'],
    },
  },

  resources: {
    extensions: {
      HttpApiStage: {
        Properties: {
          DefaultRouteSettings: {
            ThrottlingRateLimit: 50,
            ThrottlingBurstLimit: 100,
          },
        },
      },
    },
  },
};

module.exports = config;