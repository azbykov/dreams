// Central knobs: every cost/quality lever lives here (docs/12).

export const CONFIG = {
  models: {
    // mini tier: conversation, extraction, memory, art direction, prompt optimization
    mini: "gpt-4.1-mini",
    // full tier: interpretation, story, storyboard, weekly insights
    full: "gpt-4.1",
    embedding: "text-embedding-3-small",
    transcription: "whisper-1",
    vision: "gpt-4.1-mini",
    image: "gpt-image-1",
  },

  conversation: {
    maxFollowUpQuestions: 4,
    historyWindow: 12, // messages kept in session context
    sessionTtlSeconds: 6 * 60 * 60,
  },

  memory: {
    maxFactsInContext: 10,
    maxRecurringEntitiesInContext: 10,
    maxSimilarDreams: 3,
    entityIndexCap: 200, // existing entities shown to Memory Manager for merging
  },

  media: {
    imageSize: "1024x1024" as const,
    imageQuality: "medium" as const,
    videoPollDelaySeconds: 20,
    // Passed to the active video provider (docs/08).
    videoDurationSeconds: 10,
    videoResolution: "720p" as const,
    videoAspectRatio: "16:9" as const,
    videoFps: 24,
  },

  insights: {
    weeklyCronUtc: "0 17 * * SUN",
    minDreamsForWeekly: 2,
  },

  limits: {
    maxRawTextChars: 16_000, // per dream; guards token blowups from pasted novels
    maxVoiceSeconds: 300,
  },
} as const;
