import { getGroq } from "./groq.ts";
import { extractJsonObject, nvidiaChat } from "./nvidia.ts";
import { sanityMutate } from "./sanity.ts";
import {
  fetchAllVideosForReclassification,
  fetchFallbackVideosForReclassification,
  fetchKnownVideoIds,
} from "./youtubeVideos.ts";
import type { SizeSubcategory, VideoCategory } from "./youtubeVideos.ts";

const CHANNEL_HANDLE = "@cure_stone";
const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";

// Keep this list in sync with CATEGORY_OPTIONS in
// sanity-cms/schemaTypes/youtubeVideo.ts (separate repo/package, not shared
// — a taxonomy change means editing both).
const CATEGORY_VALUES: VideoCategory[] = [
  "size",
  "diet",
  "ot",
  "rirs",
  "pcnl",
  "ursl",
  "eswl",
  "prevention",
  "symptoms",
  "recovery",
  "patient_stories",
  "myths_facts",
  "urology_other",
  "other",
];
const SIZE_SUBCATEGORY_VALUES: SizeSubcategory[] = ["small_under_5mm", "medium_5_10mm", "large_over_10mm"];

interface RawVideoDetails {
  ytId: string;
  title: string;
  /** Classifier input only — never persisted to Sanity. */
  description: string;
  publishedAt: string;
  durationIso?: string;
  durationSeconds?: number;
  viewCount?: number;
}

interface Classification {
  categories: VideoCategory[];
  sizeSubcategory?: SizeSubcategory;
  tags: string[];
}

export interface SyncSummary {
  totalOnChannel: number;
  newCount: number;
  classifiedAsOther: number;
  skippedClassificationFailure: number;
  errors: string[];
}

function requireApiKey(): string {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new Error("YOUTUBE_API_KEY is not set");
  return key;
}

/** Parses an ISO 8601 duration ("PT6M29S") into total seconds. */
export function isoDurationToSeconds(iso?: string): number | undefined {
  if (!iso) return undefined;
  const match = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!match) return undefined;
  const [, h, m, s] = match;
  return (Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0);
}

export async function resolveUploadsPlaylistId(handle: string = CHANNEL_HANDLE): Promise<string> {
  const url = new URL(`${YOUTUBE_API_BASE}/channels`);
  url.searchParams.set("part", "contentDetails");
  url.searchParams.set("forHandle", handle.replace(/^@/, ""));
  url.searchParams.set("key", requireApiKey());

  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`channels.list failed with ${res.status}: ${await res.text()}`);

  const data = await res.json();
  const playlistId = data?.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!playlistId) throw new Error(`Could not resolve uploads playlist for channel "${handle}"`);
  return playlistId;
}

export async function fetchAllUploadedVideoIds(playlistId: string): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;

  do {
    const url = new URL(`${YOUTUBE_API_BASE}/playlistItems`);
    url.searchParams.set("part", "contentDetails");
    url.searchParams.set("playlistId", playlistId);
    url.searchParams.set("maxResults", "50");
    url.searchParams.set("key", requireApiKey());
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`playlistItems.list failed with ${res.status}: ${await res.text()}`);

    const data = await res.json();
    for (const item of data.items ?? []) {
      const id = item?.contentDetails?.videoId;
      if (id) ids.push(id);
    }
    pageToken = data.nextPageToken;
  } while (pageToken);

  return ids;
}

export async function fetchVideoDetails(ids: string[]): Promise<RawVideoDetails[]> {
  const results: RawVideoDetails[] = [];

  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const url = new URL(`${YOUTUBE_API_BASE}/videos`);
    url.searchParams.set("part", "snippet,contentDetails,statistics");
    url.searchParams.set("id", batch.join(","));
    url.searchParams.set("key", requireApiKey());

    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error(`videos.list failed with ${res.status}: ${await res.text()}`);

    const data = await res.json();
    for (const item of data.items ?? []) {
      const durationIso: string | undefined = item?.contentDetails?.duration;
      const viewCount = item?.statistics?.viewCount;
      results.push({
        ytId: item.id,
        title: item?.snippet?.title ?? "Untitled",
        description: (item?.snippet?.description ?? "").slice(0, 2000),
        publishedAt: item?.snippet?.publishedAt,
        durationIso,
        durationSeconds: isoDurationToSeconds(durationIso),
        viewCount: viewCount !== undefined ? Number(viewCount) : undefined,
      });
    }
  }

  return results;
}

// Batching multiple videos per call amortizes the fixed per-call overhead
// (keeping daily cron runs at ~1,500 tokens/day out of Groq's 200k/day
// budget) while keeping responses compact enough that both Groq and the
// NVIDIA fallback reliably emit complete JSON without truncation.
const CLASSIFY_BATCH_SIZE = 8;
const GROQ_TIMEOUT_MS = 30_000;

export interface ClassifiableVideo {
  ytId: string;
  title: string;
  /** Optional — only available for freshly-crawled videos, never persisted. */
  description?: string;
}

const BATCH_SYSTEM_PROMPT = `You classify a batch of kidney-stone hospital YouTube videos into a fixed taxonomy for thecurestone.com. Return strict JSON only, matching this shape, nothing else:
{ "results": [ { "ytId": "string", "categories": ["string"], "sizeSubcategory": "small_under_5mm|medium_5_10mm|large_over_10mm|null", "tags": ["string"] } ] }

You will receive a JSON array of videos (ytId + title, sometimes a short description). Return exactly one result object per input video, matched by "ytId" — never skip one.

"categories" is an ARRAY — a video is often in scope for more than one bucket (e.g. a video about diet right after surgery is BOTH "diet" and "recovery"; a video about preventing recurrence after a 7mm stone surgery is "prevention", "size" AND "ot"). Include every bucket that genuinely applies, but do not pad it — most videos still belong to just one or two categories. Pick from exactly these values:
- "size": primarily about a specific kidney stone size or a size-driven treatment choice (e.g. "5mm stone", "13mm stone removal"). Only when this is included, set "sizeSubcategory" to the closest bucket: under 5mm -> small_under_5mm, 5-10mm -> medium_5_10mm, over 10mm -> large_over_10mm. If "size" is not included, sizeSubcategory MUST be null.
- "diet": nutrition, food, hydration, foods to eat or avoid for kidney stones.
- "ot": surgery/procedure videos about kidney/ureter stones specifically (RIRS, PCNL, URSL, ESWL, DJ stent, operation theatre) — include "ot" alongside the specific procedure tag below, not instead of it.
- "rirs": specifically about RIRS (Retrograde Intra-Renal Surgery) — include both "ot" and "rirs" together.
- "pcnl": specifically about PCNL (Percutaneous Nephrolithotomy, incl. Mini-PCNL) — include both "ot" and "pcnl" together.
- "ursl": specifically about URSL/URS (Ureteroscopy / Ureterorenoscopy) — include both "ot" and "ursl" together.
- "eswl": specifically about ESWL (Extracorporeal Shock Wave Lithotripsy) — include both "ot" and "eswl" together.
- "prevention": advice on preventing stones forming or recurring (lifestyle, hydration habits, recurrence risk) — distinct from a one-off diet video.
- "symptoms": recognizing symptoms, pain, when to see a doctor, diagnosis (ultrasound/CT).
- "recovery": post-surgery care, recovery timeline, stent removal experience, aftercare tied to having just had a procedure.
- "patient_stories": patient testimonials or journeys told from the patient's perspective.
- "myths_facts": myth-busting or correcting common misconceptions.
- "urology_other": urology content NOT about kidney stones specifically — e.g. prostate (TURP, BPH), UTI, other urological conditions.
- "other": only when truly nothing else above applies.
- "tags": up to 4 short lowercase keywords drawn from the title/description (e.g. "rirs", "stent", "hydration") — freeform, but keep them short and relevant.
Never return a category outside the list above.`;

async function callClassifierModel(systemPrompt: string, userContent: string, maxTokens: number): Promise<string> {
  const providerErrors: string[] = [];

  // Primary: Groq — already powers production chat/diet-plan routes, supports
  // strict json_object output, and handles daily cron volume well within quota.
  const groq = getGroq();
  if (groq) {
    try {
      const completion = await groq.chat.completions.create(
        {
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
          model: "openai/gpt-oss-20b",
          reasoning_effort: "low",
          temperature: 0.1,
          max_tokens: maxTokens,
          response_format: { type: "json_object" },
          stream: false,
        },
        { timeout: GROQ_TIMEOUT_MS, maxRetries: 1 }
      );
      const content = completion.choices[0]?.message?.content;
      if (content) return content;
      providerErrors.push("Groq returned empty content");
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`[youtubeSync] Groq classifier failed, falling back to NVIDIA: ${msg}`);
      providerErrors.push(`Groq: ${msg}`);
    }
  }

  // Fallback: NVIDIA Build — actually reached on Groq errors/rate limits, not
  // only when GROQ_API_KEY is unset.
  try {
    const nvidiaResult = await nvidiaChat(systemPrompt, userContent, maxTokens);
    if (nvidiaResult) return nvidiaResult;
    if (process.env.NVIDIA_API_KEY) {
      providerErrors.push("NVIDIA returned empty content");
    }
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn(`[youtubeSync] NVIDIA classifier failed: ${msg}`);
    providerErrors.push(`NVIDIA: ${msg}`);
  }

  if (providerErrors.length > 0) {
    throw new Error(`All configured classifier providers failed (${providerErrors.join("; ")})`);
  }
  throw new Error("no classifier provider configured (set GROQ_API_KEY or NVIDIA_API_KEY)");
}

// IMPORTANT: this returns a *partial* map on failure — a video missing from
// the result means "couldn't classify it", not "classify it as other". Never
// fill in a fake `"other"` fallback here: both callers must skip failed videos
// (leaving existing docs untouched on reclassify, and deferring new docs to
// the next sync run instead of locking them in as `"other"` permanently).
async function classifyBatchOnce(videos: ClassifiableVideo[]): Promise<Map<string, Classification>> {
  const result = new Map<string, Classification>();

  const userContent = JSON.stringify(
    videos.map((v) => ({ ytId: v.ytId, title: v.title, description: v.description?.slice(0, 200) }))
  );
  const raw = await callClassifierModel(BATCH_SYSTEM_PROMPT, userContent, 350 * videos.length);

  const parsed = JSON.parse(extractJsonObject(raw)) as {
    results?: Array<{ ytId?: string; categories?: unknown; sizeSubcategory?: string | null; tags?: unknown }>;
  };

  for (const item of parsed.results ?? []) {
    if (!item.ytId) continue;

    const rawCategories = Array.isArray(item.categories) ? item.categories : [];
    const validCategories = Array.from(
      new Set(rawCategories.filter((c): c is VideoCategory => CATEGORY_VALUES.includes(c as VideoCategory)))
    );
    const nonOtherCategories = validCategories.filter((c) => c !== "other");
    const finalCategories: VideoCategory[] =
      nonOtherCategories.length > 0 ? nonOtherCategories : ["other"];

    const sizeSubcategory: SizeSubcategory | undefined =
      finalCategories.includes("size") && SIZE_SUBCATEGORY_VALUES.includes(item.sizeSubcategory as SizeSubcategory)
        ? (item.sizeSubcategory as SizeSubcategory)
        : undefined;

    const tags = Array.isArray(item.tags)
      ? Array.from(
          new Set(
            item.tags
              .filter((t): t is string => typeof t === "string")
              .map((t) => t.trim().toLowerCase())
              .filter(Boolean)
          )
        ).slice(0, 4)
      : [];

    result.set(item.ytId, { categories: finalCategories, sizeSubcategory, tags });
  }

  if (videos.length > 0 && result.size === 0) {
    throw new Error(`Classifier returned 0 valid results for batch of ${videos.length} video(s)`);
  }

  return result;
}

async function classifyBatch(videos: ClassifiableVideo[]): Promise<Map<string, Classification>> {
  // One retry before giving up on the whole batch — a transient malformed
  // response (truncation, a stray trailing comma) shouldn't cost a video
  // its classification when trying again usually just works.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await classifyBatchOnce(videos);
    } catch (error) {
      if (attempt === 2) {
        console.warn(
          `Batch classification failed for ${videos.length} video(s) after retry — leaving them unclassified (not touching existing data):`,
          error
        );
      }
    }
  }
  return new Map();
}

export async function classifyVideos(videos: ClassifiableVideo[]): Promise<Map<string, Classification>> {
  const combined = new Map<string, Classification>();
  const totalBatches = Math.ceil(videos.length / CLASSIFY_BATCH_SIZE);

  for (let i = 0; i < videos.length; i += CLASSIFY_BATCH_SIZE) {
    const batch = videos.slice(i, i + CLASSIFY_BATCH_SIZE);
    const batchResult = await classifyBatch(batch);
    for (const [ytId, classification] of batchResult) combined.set(ytId, classification);

    const batchNumber = i / CLASSIFY_BATCH_SIZE + 1;
    console.log(`Classified batch ${batchNumber}/${totalBatches} (${combined.size}/${videos.length} videos so far)`);
  }
  return combined;
}

export async function syncVideos(): Promise<SyncSummary> {
  const errors: string[] = [];

  const playlistId = await resolveUploadsPlaylistId();
  const [allIds, knownIds] = await Promise.all([fetchAllUploadedVideoIds(playlistId), fetchKnownVideoIds()]);

  const newIds = allIds.filter((id) => !knownIds.has(id));
  if (newIds.length === 0) {
    return {
      totalOnChannel: allIds.length,
      newCount: 0,
      classifiedAsOther: 0,
      skippedClassificationFailure: 0,
      errors,
    };
  }

  const details = await fetchVideoDetails(newIds);
  const classifications = await classifyVideos(details);
  let classifiedAsOther = 0;
  let skippedClassificationFailure = 0;

  const mutations = [];
  for (const video of details) {
    try {
      const classification = classifications.get(video.ytId);
      if (!classification) {
        // Don't write a fake `["other"]` document when classification failed:
        // leaving it out of Sanity means the next scheduled sync sees it as
        // new and automatically retries once the classifier recovers.
        skippedClassificationFailure += 1;
        errors.push(`"${video.title}" (${video.ytId}): classification failed — skipped for next sync retry`);
        continue;
      }

      if (classification.categories.length === 1 && classification.categories[0] === "other") classifiedAsOther += 1;

      mutations.push({
        createOrReplace: {
          _id: `youtubeVideo-${video.ytId}`,
          _type: "youtubeVideo",
          ytId: video.ytId,
          title: video.title,
          publishedAt: video.publishedAt,
          durationIso: video.durationIso,
          durationSeconds: video.durationSeconds,
          viewCount: video.viewCount,
          categories: classification.categories,
          sizeSubcategory: classification.sizeSubcategory,
          tags: classification.tags,
          aiCategorized: true,
          isActive: true,
          syncedAt: new Date().toISOString(),
        },
      });
    } catch (error) {
      errors.push(`"${video.title}" (${video.ytId}): ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (mutations.length > 0) {
    await sanityMutate(mutations);
  }

  return {
    totalOnChannel: allIds.length,
    newCount: mutations.length,
    classifiedAsOther,
    skippedClassificationFailure,
    errors,
  };
}

export interface ReclassifySummary {
  candidateCount: number;
  changedCount: number;
  skippedEditorReviewed: number;
  skippedClassificationFailure: number;
}

async function runReclassification(
  candidates: { _id: string; ytId: string; title: string; aiCategorized?: boolean }[],
  skippedEditorReviewed: number,
  includeDescriptions: boolean
): Promise<ReclassifySummary> {
  if (candidates.length === 0) {
    return { candidateCount: 0, changedCount: 0, skippedEditorReviewed, skippedClassificationFailure: 0 };
  }

  const descriptionByYtId = new Map<string, string>();
  if (includeDescriptions && process.env.YOUTUBE_API_KEY) {
    try {
      const details = await fetchVideoDetails(candidates.map((c) => c.ytId));
      for (const detail of details) {
        if (detail.description) descriptionByYtId.set(detail.ytId, detail.description);
      }
    } catch (error) {
      console.warn("[youtubeSync] Could not fetch YouTube descriptions for reclassification, continuing with titles only:", error);
    }
  }

  const classifications = await classifyVideos(
    candidates.map((c) => ({
      ytId: c.ytId,
      title: c.title,
      description: descriptionByYtId.get(c.ytId),
    }))
  );

  const mutations = [];
  let skippedClassificationFailure = 0;
  for (const candidate of candidates) {
    const classification = classifications.get(candidate.ytId);
    if (!classification) {
      skippedClassificationFailure += 1;
      continue;
    }

    // `set` silently omits an undefined key rather than clearing it, so a
    // video reclassified away from "size" needs an explicit `unset` or its
    // old sizeSubcategory value would linger as stale data.
    const set: Record<string, unknown> = {
      categories: classification.categories,
      tags: classification.tags,
      syncedAt: new Date().toISOString(),
    };
    const unset: string[] = [];
    if (classification.sizeSubcategory) {
      set.sizeSubcategory = classification.sizeSubcategory;
    } else {
      unset.push("sizeSubcategory");
    }

    mutations.push({
      patch: { id: candidate._id, set, ...(unset.length ? { unset } : {}) },
    });
  }

  // Chunked rather than one giant mutate call — keeps a single bad batch's
  // blast radius small and gives visible progress on a 1000+ video run.
  const MUTATE_BATCH_SIZE = 200;
  for (let i = 0; i < mutations.length; i += MUTATE_BATCH_SIZE) {
    await sanityMutate(mutations.slice(i, i + MUTATE_BATCH_SIZE));
  }

  return { candidateCount: candidates.length, changedCount: mutations.length, skippedEditorReviewed, skippedClassificationFailure };
}

/**
 * Full re-classification pass — used when the taxonomy itself changes (e.g.
 * going from one category per video to several, or adding new buckets),
 * since a video's *correct* categories can change even if its old single
 * category was already right. Skips any video an editor has manually
 * corrected (aiCategorized === false).
 */
export async function reclassifyAllVideos(): Promise<ReclassifySummary> {
  const all = await fetchAllVideosForReclassification();
  const candidates = all.filter((v) => v.aiCategorized !== false);
  const skippedEditorReviewed = all.length - candidates.length;
  return runReclassification(candidates, skippedEditorReviewed, false);
}

/**
 * Targeted repair pass — only reclassifies videos stuck in the legacy
 * failure-fallback state (`categories == ["other"]` and no tags, not manually
 * edited). Fetches YouTube descriptions when `YOUTUBE_API_KEY` is configured
 * for higher accuracy.
 */
export async function reclassifyFallbackVideos(): Promise<ReclassifySummary> {
  const candidates = await fetchFallbackVideosForReclassification();
  return runReclassification(candidates, 0, true);
}
