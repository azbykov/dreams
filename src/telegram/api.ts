import type { Env } from "../env";

/** Minimal typed Telegram Bot API client — only the methods this product uses. */
export class TelegramApi {
  private base: string;

  constructor(token: string) {
    this.base = `https://api.telegram.org/bot${token}`;
  }

  static from(env: Env): TelegramApi {
    return new TelegramApi(env.TELEGRAM_BOT_TOKEN);
  }

  private async call<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.base}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as { ok: boolean; result: T; description?: string; parameters?: { retry_after?: number } };
    if (!data.ok) {
      // Honor rate limiting once, then give up to the caller (docs/09).
      const retryAfter = data.parameters?.retry_after;
      if (retryAfter && retryAfter <= 30) {
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
        const retry = await fetch(`${this.base}/${method}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(params),
        });
        const retryData = (await retry.json()) as { ok: boolean; result: T; description?: string };
        if (retryData.ok) return retryData.result;
      }
      throw new Error(`telegram ${method}: ${data.description ?? "unknown error"}`);
    }
    return data.result;
  }

  sendMessage(
    chatId: number,
    text: string,
    opts?: { replyMarkup?: unknown; disableNotification?: boolean },
  ): Promise<{ message_id: number }> {
    return this.call("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      disable_notification: opts?.disableNotification,
      reply_markup: opts?.replyMarkup,
    });
  }

  sendChatAction(chatId: number, action: "typing" | "upload_photo" | "upload_video"): Promise<boolean> {
    return this.call("sendChatAction", { chat_id: chatId, action });
  }

  sendPhoto(chatId: number, photoUrl: string, caption?: string): Promise<unknown> {
    return this.call("sendPhoto", { chat_id: chatId, photo: photoUrl, caption, parse_mode: "HTML" });
  }

  sendVideo(chatId: number, videoUrl: string, caption?: string): Promise<unknown> {
    return this.call("sendVideo", { chat_id: chatId, video: videoUrl, caption, parse_mode: "HTML" });
  }

  /** Upload a small text/JSON document (used by /export). */
  async sendDocument(chatId: number, filename: string, content: string): Promise<void> {
    const form = new FormData();
    form.append("chat_id", String(chatId));
    form.append("document", new Blob([content], { type: "application/json" }), filename);
    const res = await fetch(`${this.base}/sendDocument`, { method: "POST", body: form });
    const data = (await res.json()) as { ok: boolean; description?: string };
    if (!data.ok) throw new Error(`telegram sendDocument: ${data.description ?? "unknown error"}`);
  }

  answerCallbackQuery(id: string, text?: string): Promise<boolean> {
    return this.call("answerCallbackQuery", { callback_query_id: id, text });
  }

  editMessageReplyMarkup(chatId: number, messageId: number): Promise<unknown> {
    return this.call("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } });
  }

  async getFileUrl(fileId: string, token: string): Promise<string> {
    const file = await this.call<{ file_path: string }>("getFile", { file_id: fileId });
    return `https://api.telegram.org/file/bot${token}/${file.file_path}`;
  }
}
