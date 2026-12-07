import { escapeHtml } from "../lib/text";
import type { Interpretation, Story, WeeklyInsight } from "../types";

// All user-facing copy + keyboards in one place (docs/06). English source copy;
// conversational replies come from the LLM in the user's language — these
// templates cover system moments.

export const COPY = {
  welcome: (name?: string | null) =>
    `🌙 Hi${name ? `, ${escapeHtml(name)}` : ""}. I'm your dream companion.\n\n` +
    `Tell me a dream — this morning's, or one you've never forgotten — and we'll explore it together. ` +
    `I'll ask a few questions, then turn it into a reflection, a story, an image… and a short film of your dream.\n\n` +
    `You can type, send a voice message, or a photo of your dream journal.\n\n` +
    `<i>One honest note: I offer perspectives for reflection, not facts or medical advice. ` +
    `Your dreams stay yours — /privacy anytime.</i>`,

  stylePrompt: "How do you like your dream art?",

  readyToExplore: "That's a vivid one. Ready when you are.",

  processingStarted: "Let me sit with this dream for a moment… I'll bring you what I find, piece by piece. 🌙",

  filming: "🎬 <i>Your dream is being filmed — I'll bring it to you in a few minutes.</i>",

  videoReady: "Your dream-film is ready.",

  videoFailed: "The film studio hit a snag with this one — I'm sorry. Want me to try again?",

  pipelineFailed: "Something went wrong while I was working on this dream — I'm sorry. Want me to try again?",

  distress:
    "Thank you for trusting me with this — and I want to be honest with you: what you're describing sounds heavier than a dream, " +
    "and you deserve more support than I can give. I'm a companion for dreams, not a substitute for a professional.\n\n" +
    "If things feel overwhelming, please consider talking to someone today — a person you trust, or a professional. " +
    "You can find a helpline for your country at findahelpline.com. I'll be here whenever you want to talk about dreams. 💙",

  nothingToday: "Sleep well tomorrow, then. I'll be here. 🌙",

  morningCheckin: "🌙 Good morning. Did anything visit you in your sleep?",

  privacy:
    "<b>Your dreams stay yours.</b>\n\n" +
    "• Everything you share is stored only to serve you: your journal, your patterns, your artifacts.\n" +
    "• Nothing is used for training or shared with anyone.\n" +
    "• /export sends you your full archive. /delete erases everything, permanently.\n" +
    "• I offer perspectives for reflection — never facts, predictions or medical advice.",

  deleted: "Everything is gone — dreams, memories, images, films. It was an honor to keep them. Farewell. 🌙",

  confirmDelete: "This will permanently erase every dream, memory and film. There is no undo. Are you sure?",
} as const;

export const KB = {
  explore: (dreamId: string) => ({
    inline_keyboard: [
      [
        { text: "✨ Explore this dream", callback_data: `explore:${dreamId}` },
        { text: "➕ There's more", callback_data: `more:${dreamId}` },
      ],
    ],
  }),
  retry: (dreamId: string) => ({
    inline_keyboard: [[{ text: "🔁 Try again", callback_data: `retry:${dreamId}` }]],
  }),
  styles: {
    inline_keyboard: [
      [
        { text: "✨ Ethereal", callback_data: "style:ethereal" },
        { text: "🎞 Cinematic", callback_data: "style:cinematic" },
      ],
      [
        { text: "🖌 Painterly", callback_data: "style:painterly" },
        { text: "🌫 Surreal", callback_data: "style:surreal" },
      ],
    ],
  },
  morning: {
    inline_keyboard: [[{ text: "Nothing today", callback_data: "checkin:none" }]],
  },
  confirmDelete: {
    inline_keyboard: [
      [
        { text: "Yes, erase everything", callback_data: "delete:confirm" },
        { text: "Keep my dreams", callback_data: "delete:cancel" },
      ],
    ],
  },
} as const;

// ------------------------------------------------------- artifact rendering

export function renderInterpretation(i: Interpretation): string {
  const threads = i.threads
    .map((t) => `<b>${escapeHtml(t.title)}</b>\n${escapeHtml(t.body)}`)
    .join("\n\n");
  const questions = i.reflection_questions.map((q) => `— <i>${escapeHtml(q)}</i>`).join("\n");
  return `🔍 ${escapeHtml(i.opening)}\n\n${threads}\n\n${questions}\n\n${escapeHtml(i.closing)}`;
}

export function renderStory(s: Story): string {
  return `📖 <b>${escapeHtml(s.title)}</b>\n\n${escapeHtml(s.story)}`;
}

export function renderInsight(w: WeeklyInsight): string {
  const obs = w.observations.map((o) => `• ${escapeHtml(o)}`).join("\n");
  return `✨ <b>${escapeHtml(w.headline)}</b>\n\n${obs}\n\n<i>${escapeHtml(w.gentle_question)}</i>`;
}
