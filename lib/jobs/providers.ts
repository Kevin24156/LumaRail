import 'server-only';
import { createOpenRouterProvider } from './openrouter';
import { mockProvider } from './mock';
import { ProviderError, type ProviderName } from './types';

export function providerFor(name: ProviderName) {
  if (name === 'mock') return mockProvider;
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key || name !== 'openrouter') throw new ProviderError('retry');
  return createOpenRouterProvider(key);
}
