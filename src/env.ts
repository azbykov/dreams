import type { TaskMessage } from "./types";

export interface Env {
  // bindings
  KV: KVNamespace;
  MEDIA: R2Bucket;
  TASKS: Queue<TaskMessage>;

  // vars
  ENVIRONMENT: string;
  PUBLIC_BASE_URL: string;
  VIDEO_PROVIDER: "replicate" | "mock";
  REPLICATE_VIDEO_MODEL: string;

  // secrets
  TELEGRAM_BOT_TOKEN: string;
  TELEGRAM_WEBHOOK_SECRET: string;
  OPENAI_API_KEY: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  REPLICATE_API_TOKEN?: string;
}
