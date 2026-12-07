import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Env } from "../env";
import { CONFIG } from "../config";
import { canonicalKey } from "../lib/text";
import type {
  DreamRow,
  DreamStructure,
  Interpretation,
  MemoryRecall,
  MemoryUpdate,
  Story,
  UserRow,
  WeeklyInsight,
} from "../types";

/**
 * All Postgres access goes through this repository. Agents never touch it —
 * only the webhook router and the queue pipeline do (docs/04).
 */
export class Repo {
  private db: SupabaseClient;

  constructor(env: Env) {
    this.db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY, {
      auth: { persistSession: false },
    });
  }

  // ------------------------------------------------------------------ users

  async getOrCreateUser(tg: {
    id: number;
    chatId: number;
    firstName?: string;
    username?: string;
    language?: string;
  }): Promise<{ user: UserRow; isNew: boolean }> {
    const { data: existing } = await this.db
      .from("users")
      .select("*")
      .eq("tg_user_id", tg.id)
      .maybeSingle();
    if (existing) {
      await this.db.from("users").update({ last_seen_at: new Date().toISOString() }).eq("id", existing.id);
      return { user: existing as UserRow, isNew: false };
    }
    const { data, error } = await this.db
      .from("users")
      .insert({
        tg_user_id: tg.id,
        tg_chat_id: tg.chatId,
        first_name: tg.firstName ?? null,
        username: tg.username ?? null,
        language: tg.language ?? "en",
      })
      .select()
      .single();
    if (error) throw new Error(`getOrCreateUser: ${error.message}`);
    return { user: data as UserRow, isNew: true };
  }

  async updatePrefs(userId: string, prefs: UserRow["prefs"]): Promise<void> {
    const { error } = await this.db.from("users").update({ prefs }).eq("id", userId);
    if (error) throw new Error(`updatePrefs: ${error.message}`);
  }

  async updateTimezone(userId: string, timezone: string): Promise<void> {
    const { error } = await this.db.from("users").update({ timezone }).eq("id", userId);
    if (error) throw new Error(`updateTimezone: ${error.message}`);
  }

  async getUser(userId: string): Promise<UserRow | null> {
    const { data } = await this.db.from("users").select("*").eq("id", userId).maybeSingle();
    return (data as UserRow) ?? null;
  }

  /** All users with morning check-in enabled; tz filtering happens in the cron handler. */
  async usersWithCheckin(): Promise<UserRow[]> {
    const { data } = await this.db
      .from("users")
      .select("*")
      .eq("prefs->morning_checkin->>enabled", "true");
    return (data as UserRow[]) ?? [];
  }

  /** Users who logged at least one dream in the period (weekly insight audience). */
  async usersActiveBetween(start: string, end: string): Promise<UserRow[]> {
    const { data } = await this.db
      .from("dreams")
      .select("user_id, users!inner(*)")
      .gte("dreamed_on", start)
      .lte("dreamed_on", end);
    const seen = new Map<string, UserRow>();
    for (const row of (data ?? []) as unknown as Array<{ user_id: string; users: UserRow }>) {
      seen.set(row.user_id, row.users);
    }
    return [...seen.values()];
  }

  async deleteUserData(userId: string): Promise<void> {
    const { error } = await this.db.from("users").delete().eq("id", userId);
    if (error) throw new Error(`deleteUserData: ${error.message}`);
  }

  // ----------------------------------------------------------------- dreams

  async createDream(userId: string): Promise<DreamRow> {
    const { data, error } = await this.db.from("dreams").insert({ user_id: userId }).select().single();
    if (error) throw new Error(`createDream: ${error.message}`);
    return data as DreamRow;
  }

  async getDream(dreamId: string): Promise<DreamRow | null> {
    const { data } = await this.db.from("dreams").select("*").eq("id", dreamId).maybeSingle();
    return (data as DreamRow) ?? null;
  }

  async appendRawText(dreamId: string, text: string): Promise<void> {
    const dream = await this.getDream(dreamId);
    if (!dream) return;
    const combined = (dream.raw_text ? dream.raw_text + "\n\n" : "") + text;
    const { error } = await this.db
      .from("dreams")
      .update({ raw_text: combined.slice(0, CONFIG.limits.maxRawTextChars) })
      .eq("id", dreamId);
    if (error) throw new Error(`appendRawText: ${error.message}`);
  }

  async setDreamStatus(dreamId: string, status: DreamRow["status"]): Promise<void> {
    const { error } = await this.db.from("dreams").update({ status }).eq("id", dreamId);
    if (error) throw new Error(`setDreamStatus: ${error.message}`);
  }

  async saveStructured(dreamId: string, structured: DreamStructure, embedding: number[]): Promise<void> {
    const { error } = await this.db
      .from("dreams")
      .update({ structured, embedding: JSON.stringify(embedding) })
      .eq("id", dreamId);
    if (error) throw new Error(`saveStructured: ${error.message}`);
  }

  async recentDreams(userId: string, limit = 10): Promise<DreamRow[]> {
    const { data } = await this.db
      .from("dreams")
      .select("*")
      .eq("user_id", userId)
      .neq("status", "capturing")
      .order("created_at", { ascending: false })
      .limit(limit);
    return (data as DreamRow[]) ?? [];
  }

  // --------------------------------------------------------------- messages

  async addMessage(
    dreamId: string,
    role: "user" | "companion" | "system",
    content: string,
    media?: { kind: "voice" | "photo"; r2Key: string },
  ): Promise<void> {
    const { error } = await this.db.from("conversation_messages").insert({
      dream_id: dreamId,
      role,
      content,
      media_kind: media?.kind ?? null,
      r2_key: media?.r2Key ?? null,
    });
    if (error) throw new Error(`addMessage: ${error.message}`);
  }

  async getTranscript(dreamId: string): Promise<Array<{ role: string; content: string }>> {
    const { data } = await this.db
      .from("conversation_messages")
      .select("role, content")
      .eq("dream_id", dreamId)
      .order("id");
    return (data as Array<{ role: string; content: string }>) ?? [];
  }

  // ----------------------------------------------------------------- recall

  async recallForUser(userId: string, opts?: { embedding?: number[]; excludeDreamId?: string }): Promise<MemoryRecall> {
    const [factsRes, recurringRes] = await Promise.all([
      this.db
        .from("user_facts")
        .select("kind, content")
        .eq("user_id", userId)
        .eq("status", "active")
        .order("updated_at", { ascending: false })
        .limit(CONFIG.memory.maxFactsInContext),
      this.db
        .from("entities")
        .select("display_name, type, times_seen, first_seen_at")
        .eq("user_id", userId)
        .gt("times_seen", 1)
        .order("times_seen", { ascending: false })
        .limit(CONFIG.memory.maxRecurringEntitiesInContext),
    ]);

    let similarDreams: MemoryRecall["similarDreams"] = [];
    if (opts?.embedding) {
      const { data } = await this.db.rpc("match_dreams", {
        p_user_id: userId,
        p_embedding: JSON.stringify(opts.embedding),
        p_limit: CONFIG.memory.maxSimilarDreams,
        p_exclude: opts.excludeDreamId ?? null,
      });
      similarDreams = ((data ?? []) as Array<{ structured: DreamStructure | null; dreamed_on: string; similarity: number }>)
        .filter((d) => d.structured)
        .map((d) => ({
          title: d.structured!.title,
          summary: d.structured!.summary,
          dreamed_on: d.dreamed_on,
          similarity: d.similarity,
        }));
    }

    return {
      facts: (factsRes.data as MemoryRecall["facts"]) ?? [],
      recurring: (((recurringRes.data ?? []) as Array<Omit<MemoryRecall["recurring"][number], "avg_sentiment_recent">>).map(
        (r) => ({ ...r, avg_sentiment_recent: null }),
      )) as MemoryRecall["recurring"],
      similarDreams,
    };
  }

  /** Recurrence stats scoped to entities present in one dream (for interpretation). */
  async entityStatsForDream(dreamId: string): Promise<MemoryRecall["recurring"]> {
    const { data } = await this.db.rpc("entity_stats_for_dream", { p_dream_id: dreamId });
    return (data as MemoryRecall["recurring"]) ?? [];
  }

  async entityIndex(userId: string): Promise<Array<{ canonical_key: string; type: string; display_name: string; aliases: string[] }>> {
    const { data } = await this.db
      .from("entities")
      .select("canonical_key, type, display_name, aliases")
      .eq("user_id", userId)
      .order("times_seen", { ascending: false })
      .limit(CONFIG.memory.entityIndexCap);
    return (data as Array<{ canonical_key: string; type: string; display_name: string; aliases: string[] }>) ?? [];
  }

  // ----------------------------------------------------------------- memory

  async applyMemoryUpdate(userId: string, dreamId: string, update: MemoryUpdate): Promise<void> {
    for (const op of update.entity_ops) {
      const key = canonicalKey(op.canonical_key);
      const { data: existing } = await this.db
        .from("entities")
        .select("id, aliases, times_seen")
        .eq("user_id", userId)
        .eq("type", op.type)
        .eq("canonical_key", key)
        .maybeSingle();

      let entityId: string;
      if (existing) {
        entityId = existing.id;
        const aliases = [...new Set([...(existing.aliases ?? []), ...op.aliases])].slice(0, 20);
        await this.db
          .from("entities")
          .update({ aliases, times_seen: (existing.times_seen ?? 0) + 1, last_seen_at: new Date().toISOString() })
          .eq("id", entityId);
      } else {
        const { data: created, error } = await this.db
          .from("entities")
          .insert({
            user_id: userId,
            type: op.type,
            canonical_key: key,
            display_name: op.display_name,
            aliases: op.aliases,
            times_seen: 1,
          })
          .select("id")
          .single();
        if (error) {
          console.warn(`entity insert conflict for ${key}: ${error.message}`);
          continue;
        }
        entityId = created.id;
      }

      await this.db.from("dream_entities").upsert(
        {
          dream_id: dreamId,
          entity_id: entityId,
          salience: op.salience,
          sentiment: op.sentiment,
          note: op.note ?? null,
        },
        { onConflict: "dream_id,entity_id" },
      );
    }

    for (const op of update.fact_ops) {
      if (op.op === "add") {
        await this.db.from("user_facts").insert({
          user_id: userId,
          kind: op.kind,
          content: op.content,
          confidence: op.confidence,
          source_dream_id: dreamId,
        });
      } else {
        // supersede / retract: mark matching active facts by hint, then add if superseding
        const hint = op.supersedes_hint ?? op.content;
        await this.db
          .from("user_facts")
          .update({ status: op.op === "retract" ? "retracted" : "superseded" })
          .eq("user_id", userId)
          .eq("status", "active")
          .ilike("content", `%${hint.slice(0, 60)}%`);
        if (op.op === "supersede") {
          await this.db.from("user_facts").insert({
            user_id: userId,
            kind: op.kind,
            content: op.content,
            confidence: op.confidence,
            source_dream_id: dreamId,
          });
        }
      }
    }
  }

  // -------------------------------------------------------------- artifacts

  async getInterpretation(dreamId: string): Promise<Interpretation | null> {
    const { data } = await this.db.from("interpretations").select("content").eq("dream_id", dreamId).maybeSingle();
    return (data?.content as Interpretation) ?? null;
  }

  async saveInterpretation(dreamId: string, content: Interpretation): Promise<void> {
    await this.db.from("interpretations").upsert({ dream_id: dreamId, content }, { onConflict: "dream_id" });
  }

  async getStory(dreamId: string): Promise<Story | null> {
    const { data } = await this.db.from("stories").select("title, content").eq("dream_id", dreamId).maybeSingle();
    return data ? { title: data.title, story: data.content } : null;
  }

  async saveStory(dreamId: string, story: Story): Promise<void> {
    await this.db
      .from("stories")
      .upsert({ dream_id: dreamId, title: story.title, content: story.story }, { onConflict: "dream_id" });
  }

  async getStoryboard(
    dreamId: string,
  ): Promise<{ art: unknown; spec: unknown; video_prompt: string | null; negative_prompt: string | null } | null> {
    const { data } = await this.db
      .from("storyboards")
      .select("art, spec, video_prompt, negative_prompt")
      .eq("dream_id", dreamId)
      .maybeSingle();
    return data ?? null;
  }

  async upsertStoryboard(
    dreamId: string,
    patch: Partial<{ art: unknown; spec: unknown; video_prompt: string; negative_prompt: string }>,
  ): Promise<void> {
    const existing = await this.getStoryboard(dreamId);
    await this.db
      .from("storyboards")
      .upsert({ dream_id: dreamId, ...(existing ?? {}), ...patch }, { onConflict: "dream_id" });
  }

  // ------------------------------------------------------------------ media

  async createAsset(input: {
    dreamId: string;
    userId: string;
    kind: "image" | "video" | "voice" | "upload";
    status?: string;
    provider?: string;
    providerJobId?: string;
    r2Key?: string;
    prompt?: string;
  }): Promise<string> {
    const { data, error } = await this.db
      .from("media_assets")
      .insert({
        dream_id: input.dreamId,
        user_id: input.userId,
        kind: input.kind,
        status: input.status ?? "pending",
        provider: input.provider ?? null,
        provider_job_id: input.providerJobId ?? null,
        r2_key: input.r2Key ?? null,
        prompt: input.prompt ?? null,
      })
      .select("id")
      .single();
    if (error) throw new Error(`createAsset: ${error.message}`);
    return data.id as string;
  }

  async updateAsset(
    assetId: string,
    patch: Partial<{ status: string; r2_key: string; provider_job_id: string; meta: unknown }>,
  ): Promise<void> {
    await this.db.from("media_assets").update(patch).eq("id", assetId);
  }

  async getAsset(assetId: string): Promise<{ id: string; status: string; r2_key: string | null } | null> {
    const { data } = await this.db.from("media_assets").select("id, status, r2_key").eq("id", assetId).maybeSingle();
    return data ?? null;
  }

  async findAsset(dreamId: string, kind: string): Promise<{ id: string; status: string; r2_key: string | null } | null> {
    const { data } = await this.db
      .from("media_assets")
      .select("id, status, r2_key")
      .eq("dream_id", dreamId)
      .eq("kind", kind)
      .neq("status", "failed")
      .maybeSingle();
    return data ?? null;
  }

  // --------------------------------------------------------------- insights

  async weeklyStats(userId: string, start: string, end: string): Promise<unknown> {
    const { data, error } = await this.db.rpc("weekly_stats", {
      p_user_id: userId,
      p_start: start,
      p_end: end,
    });
    if (error) throw new Error(`weeklyStats: ${error.message}`);
    return data;
  }

  async saveInsight(
    userId: string,
    kind: "weekly" | "monthly" | "pattern",
    periodStart: string,
    periodEnd: string,
    content: WeeklyInsight,
    stats: unknown,
  ): Promise<boolean> {
    const { error } = await this.db.from("insights").insert({
      user_id: userId,
      kind,
      period_start: periodStart,
      period_end: periodEnd,
      content,
      stats,
      delivered_at: new Date().toISOString(),
    });
    if (error) {
      if (error.code === "23505") return false; // already generated for this period (idempotency)
      throw new Error(`saveInsight: ${error.message}`);
    }
    return true;
  }
}
