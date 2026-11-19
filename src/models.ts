import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
/** US dollars per million tokens. Long rates apply when the whole prompt is over `longFrom` tokens. */
export interface Price { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface Prices { short: Price; long: Price; longFrom: number }
export interface StageModel { provider: 'anthropic'; model: string; effort: Effort; prices?: Prices }
export interface Models { generate: StageModel }
export interface Turn { role: 'user' | 'assistant'; content: string }

/** Tokens one reply used. `cost` is in US dollars, when the model's prices are known. */
export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number | null }

/** A model that streams reply text. The chat route talks only to this, so tests need no network. */
export interface Llm {
  /** The model's name, as recorded with each saved reply. */
  readonly model: string;
  /**
   * Reply text as it is written. Throws RefusalError when the model declines. Stops when `signal` aborts. Calls
   * `usage` once the reply is finished.
   */
  stream(system: string, turns: Turn[], signal: AbortSignal, usage?: (used: Usage) => void): AsyncIterable<string>;
}

/** What a reply cost, from its tokens. */
export function priced(tokens: Omit<Usage, 'cost'>, prices?: Prices): Usage {
  if (!prices) return { ...tokens, cost: null };
  const prompt = tokens.input + tokens.cacheRead + tokens.cacheWrite;
  const rate = prompt > prices.longFrom ? prices.long : prices.short;
  const cost = (tokens.input * rate.input + tokens.output * rate.output + tokens.cacheRead * rate.cacheRead + tokens.cacheWrite * rate.cacheWrite) / 1e6;
  return { ...tokens, cost };
}

const isPrice = (value: unknown): value is Price =>
  typeof value === 'object' && value !== null && ['input', 'output', 'cacheRead', 'cacheWrite'].every((k) => typeof (value as Record<string, unknown>)[k] === 'number');
const readPrices = (value: unknown): Prices | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const { short, long, longFrom } = value as Record<string, unknown>;
  return isPrice(short) && isPrice(long) && typeof longFrom === 'number' ? { short, long, longFrom } : undefined;
};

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
  // Prices belong to the configured model, so an override to another model records no cost.
  const prices = chosen.model === model && 'prices' in stage ? readPrices(stage.prices) : undefined;
  return { generate: { provider: 'anthropic', model: chosen.model, effort, ...(prices && { prices }) } };
}

export function anthropicLlm(models: Models, client: Anthropic = new Anthropic({ maxRetries: 1, timeout: 60_000 })): Llm {
  const { model, effort, prices } = models.generate;
  return {
    model,
    async *stream(system, turns, signal, usage) {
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
      const final = await stream.finalMessage();
      const used = final.usage;
      usage?.(
        priced(
          { input: used.input_tokens, output: used.output_tokens, cacheRead: used.cache_read_input_tokens ?? 0, cacheWrite: used.cache_creation_input_tokens ?? 0 },
          prices,
        ),
      );
      if (final.stop_reason === 'refusal') throw new RefusalError('refused');
    },
  };
}
