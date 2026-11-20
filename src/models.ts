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

/** A tool the model may call while it writes a reply. */
export interface Tool {
  name: string;
  description: string;
  /** JSON Schema for the input. */
  schema: Record<string, unknown>;
  /** Runs one call. The text goes back to the model; `error` marks a call it should correct. */
  run(input: unknown): Promise<{ text: string; error?: boolean }>;
}

export interface StreamOptions {
  tools?: Tool[];
  /** Called once with the tokens of every model call the reply took. */
  usage?: (used: Usage) => void;
}

/** A model that streams reply text. The chat route talks only to this, so tests need no network. */
export interface Llm {
  /** The model's name, as recorded with each saved reply. */
  readonly model: string;
  /**
   * Reply text as it is written. The model may call `tools` before or while it writes. Throws RefusalError when the
   * model declines. Stops when `signal` aborts.
   */
  stream(system: string, turns: Turn[], signal: AbortSignal, opts?: StreamOptions): AsyncIterable<string>;
}

/** Rounds of tool calls a reply may take before the model has to answer with what it has. */
export const TOOL_ROUNDS = 2;

/** What a reply cost, from its tokens. */
export function priced(tokens: Omit<Usage, 'cost'>, prices?: Prices): Usage {
  if (!prices) return { ...tokens, cost: null };
  const prompt = tokens.input + tokens.cacheRead + tokens.cacheWrite;
  const rate = prompt > prices.longFrom ? prices.long : prices.short;
  const cost = (tokens.input * rate.input + tokens.output * rate.output + tokens.cacheRead * rate.cacheRead + tokens.cacheWrite * rate.cacheWrite) / 1e6;
  return { ...tokens, cost };
}

/** Two usages added together. The cost is known only when both are. */
export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
  cost: a.cost === null || b.cost === null ? null : a.cost + b.cost,
});

const isPrice = (value: unknown): value is Price =>
  typeof value === 'object' && value !== null && ['input', 'output', 'cacheRead', 'cacheWrite'].every((k) => typeof (value as Record<string, unknown>)[k] === 'number');
const readPrices = (value: unknown): Prices | undefined => {
  if (typeof value !== 'object' || value === null) return undefined;
  const { short, long, longFrom } = value as Record<string, unknown>;
  return isPrice(short) && isPrice(long) && typeof longFrom === 'number' ? { short, long, longFrom } : undefined;
};

export class RefusalError extends Error {}

const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max'];
export const isEffort = (value: unknown): value is Effort => typeof value === 'string' && EFFORTS.includes(value);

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
    async *stream(system, turns, signal, opts = {}) {
      const tools = opts.tools ?? [];
      const messages: Anthropic.MessageParam[] = turns.map((t) => ({ role: t.role, content: t.content }));
      let used: Usage | null = null;
      let wrote = false;
      // Rounds already paid for are reported even when a later one fails or the person stops the reply.
      try {
        for (let round = 0; ; round += 1) {
          // The rules, notes and contacts, with the tools ahead of them, never change between requests, so they are
          // cached for an hour. On the last round the model has to answer with what it has found.
          const stream = client.messages.stream(
            {
              model,
              max_tokens: 8000,
              system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral', ttl: '1h' } }],
              messages,
              output_config: { effort },
              ...(tools.length && {
                tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema as Anthropic.Tool.InputSchema })),
                tool_choice: round < TOOL_ROUNDS ? { type: 'auto' as const } : { type: 'none' as const },
              }),
            },
            { signal },
          );
          // Text from a later round starts a new paragraph.
          let gap = wrote;
          for await (const event of stream) {
            if (event.type !== 'content_block_delta' || event.delta.type !== 'text_delta' || !event.delta.text) continue;
            if (gap) {
              yield '\n\n';
              gap = false;
            }
            wrote = true;
            yield event.delta.text;
          }
          const final = await stream.finalMessage();
          const u = final.usage;
          const step = priced(
            { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0 },
            prices,
          );
          used = used ? addUsage(used, step) : step;
          const calls = final.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
          if (final.stop_reason === 'refusal') throw new RefusalError('refused');
          // A reply cut off by the length limit is not a finished answer.
          if (final.stop_reason === 'max_tokens' || final.stop_reason === 'model_context_window_exceeded') {
            throw new Error(`reply cut off: ${final.stop_reason}`);
          }
          if (final.stop_reason !== 'tool_use' || !calls.length || signal.aborted) return;
          // Thinking and tool calls go back exactly as they came, followed by one result for each call. Calls run one
          // at a time, so each sees what the ones before it gave, and a failed call is an error result, not a failed reply.
          messages.push({ role: 'assistant', content: final.content });
          const results: Anthropic.ToolResultBlockParam[] = [];
          for (const call of calls) {
            const tool = tools.find((t) => t.name === call.name);
            let out: Awaited<ReturnType<Tool['run']>>;
            try {
              out = tool ? await tool.run(call.input) : { text: `There is no tool named ${call.name}.`, error: true };
            } catch (err) {
              console.error(`tool ${call.name} failed: ${err instanceof Error ? err.name : 'unknown'}`);
              out = { text: 'The tool failed. Try again, or answer without it.', error: true };
            }
            results.push({ type: 'tool_result', tool_use_id: call.id, content: out.text, ...(out.error && { is_error: true }) });
          }
          messages.push({ role: 'user', content: results });
        }
      } finally {
        if (used) opts.usage?.(used);
      }
    },
  };
}
