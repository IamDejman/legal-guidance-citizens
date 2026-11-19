import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export interface StageModel { provider: 'anthropic'; model: string; effort: Effort }
export interface Models { generate: StageModel }
export interface Turn { role: 'user' | 'assistant'; content: string }

/** A model that streams reply text. The chat route talks only to this, so tests need no network. */
export interface Llm {
  /** Reply text as it is written. Throws RefusalError when the model declines. Stops when `signal` aborts. */
  stream(system: string, turns: Turn[], signal: AbortSignal): AsyncIterable<string>;
}

export class RefusalError extends Error {}

const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const isEffort = (value: unknown): value is Effort => typeof value === 'string' && EFFORTS.includes(value);

/** The model for each stage, from config/models.json. MODEL_GENERATE (`provider:model`) overrides the generate stage. */
export function resolveModels(env: NodeJS.ProcessEnv = process.env, file: URL = new URL('../config/models.json', import.meta.url)): Models {
  const raw: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const stage = typeof raw === 'object' && raw !== null && 'generate' in raw ? raw.generate : undefined;
  if (typeof stage !== 'object' || stage === null) throw new Error('config/models.json: missing "generate"');
  const provider = 'provider' in stage ? stage.provider : undefined;
  const model = 'model' in stage ? stage.model : undefined;
  const effort = 'effort' in stage ? stage.effort : undefined;
  if (typeof provider !== 'string' || typeof model !== 'string') throw new Error('config/models.json: "generate" needs a string provider and model');
  if (!isEffort(effort)) throw new Error(`config/models.json: "generate" effort must be one of ${EFFORTS.join(', ')}`);

  let chosen = { provider, model };
  const override = env.MODEL_GENERATE;
  if (override) {
    const at = override.indexOf(':');
    chosen = { provider: at < 0 ? override : override.slice(0, at), model: at < 0 ? '' : override.slice(at + 1) };
  }
  if (chosen.provider !== 'anthropic') throw new Error(`unsupported model provider "${chosen.provider}" for generate`);
  if (!chosen.model) throw new Error('no model named for generate: MODEL_GENERATE takes provider:model');
  return { generate: { provider: 'anthropic', model: chosen.model, effort } };
}

export function anthropicLlm(models: Models, client: Anthropic = new Anthropic({ maxRetries: 1, timeout: 60_000 })): Llm {
  return {
    async *stream(system, turns, signal) {
      const { model, effort } = models.generate;
      // The system prompt holds the whole corpus and never changes between requests, so it is cached for an hour.
      const stream = client.messages.stream(
        {
          model,
          max_tokens: 8000,
          system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral', ttl: '1h' } }],
          messages: turns,
          output_config: { effort },
        },
        { signal },
      );
      for await (const event of stream) {
        if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') yield event.delta.text;
      }
      if ((await stream.finalMessage()).stop_reason === 'refusal') throw new RefusalError('refused');
    },
  };
}
