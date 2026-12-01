import type { Express } from 'express';
import type { AppLogger } from './src/observability/logger.js';
import type { ProviderRegistry } from './src/outbox/notificationProvider.js';

export function createApp(env: NodeJS.ProcessEnv, deps?: {
  logger?: AppLogger;
  providers?: ProviderRegistry;
  nowProvider?: () => Date;
  knowledgeDirectory?: string;
}): Express;
export function prepareDatabase(env: NodeJS.ProcessEnv): Promise<void>;
