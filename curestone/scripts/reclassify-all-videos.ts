// Re-runs classification for synced videos against the current taxonomy.
//
// Uses whichever classifier provider is configured (GROQ_API_KEY first,
// NVIDIA_API_KEY as an automatic fallback — see src/lib/youtubeSync.ts).
// Skips any video an editor has manually corrected in Studio (aiCategorized
// === false) — those are never touched by an automated pass.
//
// Run with:
//
//   npm run reclassify-all-videos                  # full library pass
//   npm run reclassify-all-videos -- --only-fallback # only stuck ["other"] + empty-tag videos

import { reclassifyAllVideos, reclassifyFallbackVideos } from "../src/lib/youtubeSync.ts";

async function main() {
  const onlyFallback = process.argv.includes("--only-fallback");
  console.log(
    onlyFallback
      ? 'Re-classifying only unclassified fallback videos (categories: ["other"], tags: [])...'
      : "Re-classifying every synced video against the current taxonomy..."
  );
  const summary = onlyFallback ? await reclassifyFallbackVideos() : await reclassifyAllVideos();
  console.log(`\n${summary.candidateCount} candidate video(s) considered.`);
  console.log(`${summary.changedCount} document(s) patched with a fresh classification.`);
  if (summary.skippedEditorReviewed > 0) {
    console.log(`${summary.skippedEditorReviewed} video(s) skipped — editor-reviewed (aiCategorized: false).`);
  }
  if (summary.skippedClassificationFailure > 0) {
    console.log(
      `${summary.skippedClassificationFailure} video(s) left untouched — classification failed even after a retry (their existing categories were NOT overwritten).`
    );
  }
}

main().catch((err) => {
  console.error("Reclassify failed:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
