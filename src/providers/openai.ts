import type { z } from "zod";
import type { Env } from "../env";
import { CONFIG } from "../config";
import { AgentOutputError, parseAgentJson } from "../lib/json";

type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

const API = "https://api.openai.com/v1";

export class OpenAIClient {
  constructor(private apiKey: string) {}

  static from(env: Env): OpenAIClient {
    return new OpenAIClient(env.OPENAI_API_KEY);
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`openai ${path} ${res.status}: ${(await res.text()).slice(0, 500)}`);
    }
    return res.json() as Promise<T>;
  }

  async chatText(model: string, messages: ChatMessage[], maxTokens = 1200): Promise<string> {
    const data = await this.post<{ choices: Array<{ message: { content: string } }> }>(
      "/chat/completions",
      { model, messages, max_completion_tokens: maxTokens },
    );
    const content = data.choices[0]?.message?.content;
    if (!content) throw new Error("openai: empty completion");
    return content;
  }

  /**
   * Chat completion validated against a zod schema, with one automatic repair
   * pass on malformed output (docs/04). Throws after the repair fails —
   * the queue's retry policy owns further attempts.
   */
  async chatJson<S extends z.ZodTypeAny>(
    model: string,
    schema: S,
    messages: ChatMessage[],
    maxTokens = 1600,
  ): Promise<z.infer<S>> {
    const withJsonMode = async (msgs: ChatMessage[]) => {
      const data = await this.post<{ choices: Array<{ message: { content: string } }> }>(
        "/chat/completions",
        { model, messages: msgs, max_completion_tokens: maxTokens, response_format: { type: "json_object" } },
      );
      return data.choices[0]?.message?.content ?? "";
    };

    const first = await withJsonMode(messages);
    try {
      return parseAgentJson(schema, first);
    } catch (err) {
      if (!(err instanceof AgentOutputError)) throw err;
      const repaired = await withJsonMode([
        ...messages,
        { role: "assistant", content: first },
        {
          role: "user",
          content: `Your previous JSON was invalid: ${err.message}\nReply again with corrected JSON only, same schema.`,
        },
      ]);
      return parseAgentJson(schema, repaired);
    }
  }

  async embed(text: string): Promise<number[]> {
    const data = await this.post<{ data: Array<{ embedding: number[] }> }>("/embeddings", {
      model: CONFIG.models.embedding,
      input: text.slice(0, 8000),
    });
    const emb = data.data[0]?.embedding;
    if (!emb) throw new Error("openai: empty embedding");
    return emb;
  }

  async transcribe(audio: ArrayBuffer, filename: string): Promise<string> {
    const form = new FormData();
    form.append("model", CONFIG.models.transcription);
    form.append("file", new Blob([audio]), filename);
    const res = await fetch(`${API}/audio/transcriptions`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}` },
      body: form,
    });
    if (!res.ok) throw new Error(`openai transcribe ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const data = (await res.json()) as { text: string };
    return data.text;
  }

  async describeImage(imageUrl: string, instruction: string): Promise<string> {
    const data = await this.post<{ choices: Array<{ message: { content: string } }> }>(
      "/chat/completions",
      {
        model: CONFIG.models.vision,
        max_completion_tokens: 400,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: instruction },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
      },
    );
    return data.choices[0]?.message?.content ?? "";
  }

  /** Generate an image, returned as bytes (b64 response → ArrayBuffer). */
  async generateImage(prompt: string): Promise<ArrayBuffer> {
    const data = await this.post<{ data: Array<{ b64_json: string }> }>("/images/generations", {
      model: CONFIG.models.image,
      prompt,
      size: CONFIG.media.imageSize,
      quality: CONFIG.media.imageQuality,
      n: 1,
    });
    const b64 = data.data[0]?.b64_json;
    if (!b64) throw new Error("openai: empty image response");
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes.buffer;
  }
}
