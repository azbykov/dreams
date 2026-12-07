import type { z } from "zod";

/**
 * Parse LLM output as JSON, tolerating code fences and leading prose,
 * then validate against a zod schema.
 */
export function parseAgentJson<S extends z.ZodTypeAny>(schema: S, raw: string): z.infer<S> {
  const text = extractJson(raw);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new AgentOutputError(`invalid JSON: ${(e as Error).message}`, raw);
  }
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new AgentOutputError(`schema violation: ${result.error.message}`, raw);
  }
  return result.data;
}

export class AgentOutputError extends Error {
  constructor(
    message: string,
    public readonly raw: string,
  ) {
    super(message);
    this.name = "AgentOutputError";
  }
}

/** Strip markdown fences / surrounding prose and return the outermost JSON object. */
export function extractJson(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced?.[1] ?? raw).trim();
  if (candidate.startsWith("{") || candidate.startsWith("[")) return candidate;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start >= 0 && end > start) return candidate.slice(start, end + 1);
  return candidate;
}
