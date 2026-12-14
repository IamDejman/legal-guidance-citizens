import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';

export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
/** US dollars per million tokens. Long rates apply when the whole prompt is over `longFrom` tokens. */
export interface Price { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface Prices { short: Price; long: Price; longFrom: number }
/** `openai` is any OpenAI-compatible chat completions endpoint, such as llama.cpp, vLLM or a hosted open-weight model. */
export type Provider = 'anthropic' | 'openai';
/** `effort` reaches Anthropic models only. */
export interface StageModel { provider: Provider; model: string; effort: Effort; prices?: Prices }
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
  const chosenProvider = chosen.provider;
  if (!isProvider(chosenProvider)) throw new Error(`unsupported model provider "${chosenProvider}" for generate`);
  if (!chosen.model) throw new Error('no model named for generate: MODEL_GENERATE takes provider:model');
  // Prices belong to the configured model, so an override to another model records no cost.
  const prices = chosenProvider === provider && chosen.model === model && 'prices' in stage ? readPrices(stage.prices) : undefined;
  return { generate: { provider: chosenProvider, model: chosen.model, effort, ...(prices && { prices }) } };
}

const isProvider = (value: string): value is Provider => value in NEEDS;

/** The environment variable each provider cannot answer without. */
export const NEEDS: Record<Provider, string> = { anthropic: 'ANTHROPIC_API_KEY', openai: 'OPENAI_BASE_URL' };

/** The client for the generate stage's model, or undefined when its provider is not set up in `env`. */
export function llmFor(models: Models, env: NodeJS.ProcessEnv = process.env): Llm | undefined {
  if (models.generate.provider === 'anthropic') return env.ANTHROPIC_API_KEY ? anthropicLlm(models) : undefined;
  const baseUrl = env.OPENAI_BASE_URL;
  return baseUrl ? openaiLlm(models, { baseUrl, apiKey: env.OPENAI_API_KEY }) : undefined;
}

/** Runs one tool call. A missing or failing tool is an error result the model can correct, not a failed reply. */
async function runTool(tools: Tool[], name: string, input: unknown): Promise<{ text: string; error?: boolean }> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { text: `There is no tool named ${name}.`, error: true };
  try {
    return await tool.run(input);
  } catch (err) {
    console.error(`tool ${name} failed: ${err instanceof Error ? err.name : 'unknown'}`);
    return { text: 'The tool failed. Try again, or answer without it.', error: true };
  }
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
            const out = await runTool(tools, call.name, call.input);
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

/** Where an OpenAI-compatible endpoint is, such as `http://localhost:8080/v1`, and its key, if it takes one. */
export interface Endpoint { baseUrl: string; apiKey?: string; fetch?: typeof fetch }

interface ToolCallPart { index?: number; id?: string; function?: { name?: string; arguments?: string } }
interface ChatChunk {
  choices?: { delta?: { content?: string | null; tool_calls?: ToolCallPart[] }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } | null } | null;
  error?: { message?: string };
}
type ChatMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[] }
  | { role: 'tool'; tool_call_id: string; content: string };

/** The data of each server-sent event, as it arrives. */
async function* events(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const decoder = new TextDecoder();
  let buffer = '';
  for await (const bytes of body) {
    buffer += decoder.decode(bytes, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim();
  }
  if (buffer.startsWith('data:')) yield buffer.slice(5).trim();
}

/** A model behind an OpenAI-compatible chat completions endpoint, with the same tool rounds as anthropicLlm. */
export function openaiLlm(models: Models, endpoint: Endpoint): Llm {
  const { model, prices } = models.generate;
  const url = `${endpoint.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const send = endpoint.fetch ?? fetch;
  const headers = { 'content-type': 'application/json', ...(endpoint.apiKey && { authorization: `Bearer ${endpoint.apiKey}` }) };
  return {
    model,
    async *stream(system, turns, signal, opts = {}) {
      const tools = opts.tools ?? [];
      const messages: ChatMessage[] = [{ role: 'system', content: system }, ...turns.map((t) => ({ role: t.role, content: t.content }))];
      let used: Usage | null = null;
      let wrote = false;
      try {
        for (let round = 0; ; round += 1) {
          const body = {
            model,
            max_tokens: 8000,
            stream: true,
            stream_options: { include_usage: true },
            messages,
            ...(tools.length && {
              tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })),
              tool_choice: round < TOOL_ROUNDS ? 'auto' : 'none',
            }),
          };
          // The endpoint has a minute to start answering; after that the caller's signal decides.
          const late = new AbortController();
          const timer = setTimeout(() => late.abort(new Error('the model endpoint did not answer within 60 seconds')), 60_000);
          let res: Response;
          try {
            res = await send(url, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.any([signal, late.signal]) });
          } finally {
            clearTimeout(timer);
          }
          if (!res.ok || !res.body) throw new Error(`the model endpoint answered ${res.status}: ${(await res.text()).slice(0, 200)}`);

          let text = '';
          let finish: string | null = null;
          let tokens: Omit<Usage, 'cost'> | null = null;
          const calls: { id: string; name: string; args: string }[] = [];
          // Text from a later round starts a new paragraph.
          let gap = wrote;
          for await (const data of events(res.body)) {
            if (data === '[DONE]') break;
            const chunk = JSON.parse(data) as ChatChunk;
            if (chunk.error) throw new Error(`the model endpoint failed: ${chunk.error.message ?? 'unknown error'}`);
            if (chunk.usage) {
              const cached = chunk.usage.prompt_tokens_details?.cached_tokens ?? 0;
              tokens = { input: (chunk.usage.prompt_tokens ?? 0) - cached, output: chunk.usage.completion_tokens ?? 0, cacheRead: cached, cacheWrite: 0 };
            }
            const choice = chunk.choices?.[0];
            if (!choice) continue;
            // A call's arguments arrive in pieces; its id and name come once.
            for (const part of choice.delta?.tool_calls ?? []) {
              const call = (calls[part.index ?? calls.length] ??= { id: '', name: '', args: '' });
              if (part.id) call.id = part.id;
              if (part.function?.name) call.name = part.function.name;
              call.args += part.function?.arguments ?? '';
            }
            const piece = choice.delta?.content;
            if (piece) {
              if (gap) {
                yield '\n\n';
                gap = false;
              }
              wrote = true;
              text += piece;
              yield piece;
            }
            if (choice.finish_reason) finish = choice.finish_reason;
          }
          if (tokens) {
            const step = priced(tokens, prices);
            used = used ? addUsage(used, step) : step;
          }
          if (finish === 'content_filter') throw new RefusalError('refused');
          if (finish === 'length') throw new Error('reply cut off: length');
          // Some servers end a round of tool calls with `stop`, so the calls decide. On the last round they are ignored.
          const made = calls.filter((c) => c.name).map((c, i) => ({ ...c, id: c.id || `call_${round}_${i}` }));
          if (!made.length || round >= TOOL_ROUNDS || signal.aborted) return;
          messages.push({
            role: 'assistant',
            content: text || null,
            tool_calls: made.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })),
          });
          for (const call of made) {
            let input: unknown;
            try {
              input = JSON.parse(call.args || '{}');
            } catch {
              messages.push({ role: 'tool', tool_call_id: call.id, content: 'The arguments were not valid JSON. Try again.' });
              continue;
            }
            messages.push({ role: 'tool', tool_call_id: call.id, content: (await runTool(tools, call.name, input)).text });
          }
        }
      } finally {
        if (used) opts.usage?.(used);
      }
    },
  };
}
