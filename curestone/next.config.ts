import type { NextConfig } from "next";

// Migration redirects from the pre-2026-07-13 URL structure (WordPress →
// this Next.js/Sanity site). Most old URLs already resolve correctly via
// built-in app logic (trailing-slash normalization + the category-mismatch
// fallback in src/app/[category]/[slug]/page.tsx and the legacy-flat-slug
// fallback in src/app/[category]/page.tsx) — these entries exist only for
// the URLs that logic can't already resolve in a single hop: two-hop
// redirect chains it would otherwise produce, slug renames, and a handful
// of genuinely mistyped/garbled links. See gsc-redirect-audit notes.
//
// 410 Gone (WordPress feeds/date archives/login/search artifacts, and
// retired condition pages with no current equivalent) is handled in
// src/proxy.ts instead, since redirects() only supports 3xx status codes.
const MIGRATION_REDIRECTS: Array<{ source: string; destination: string }> = [
  // --- Redirect-chain flattening: old category prefix no longer matches
  // the post's current category in Sanity, producing a 2-hop redirect
  // (trailing-slash strip, then the app's own category-correction redirect).
  {
    source: "/kidney-stones/kidney-stones-while-pregnant-can-you-wait-until-delivery",
    destination: "/kidney/kidney-stones-while-pregnant-can-you-wait-until-delivery",
  },
  { source: "/uncategorized/how-much-time-does-rirs-take", destination: "/treatment-option/how-much-time-does-rirs-take" },
  {
    source: "/kidney-stones/role-of-ultrasound-ct-scan-in-diagnosing-kidney-stones",
    destination: "/kidney/role-of-ultrasound-ct-scan-in-diagnosing-kidney-stones",
  },
  {
    source: "/kidney-stones/why-are-aftercare-follow-up-important-after-kidney-stone-surgery",
    destination: "/kidney/why-are-aftercare-follow-up-important-after-kidney-stone-surgery",
  },
  { source: "/kidney-stones/the-recovery-after-kidney-stone-surgery", destination: "/kidney/the-recovery-after-kidney-stone-surgery" },
  { source: "/uncategorized/does-pushing-help-pass-kidney-stones", destination: "/kidney-stones/does-pushing-help-pass-kidney-stones" },
  { source: "/uncategorized/are-there-any-disadvantages-of-rirs", destination: "/kidney/are-there-any-disadvantages-of-rirs" },
  {
    source: "/uncategorized/the-role-of-diet-in-kidney-stone-formation-prevention",
    destination: "/diet/right-diet-for-kidney-stones",
  },
  {
    source: "/uncategorized/in-which-kidney-stone-cases-is-the-eswl-method-helpful",
    destination: "/eswl",
  },

  // --- Garbled non-ASCII-dash encoding in the slug (both the "e28091"-style
  // and the literal U+2011 non-breaking-hyphen variants Google recorded).
  {
    source: "/blog/dj-stent-doublee28091j-explained-uses-benefits-faqs",
    destination: "/dj-stent/dj-stent-doublej-explained-uses-benefits-faqs",
  },
  {
    source: "/blog/poste28091surgical-care-after-urological-procedures-essential-tips-for-recovery",
    destination: "/kidney/post-surgical-care-after-urological-procedures-essential-tips-for-recovery",
  },
  {
    source: "/dj-stent/dj-stent-double%E2%80%91j-explained-uses-benefits-faqs",
    destination: "/dj-stent/dj-stent-doublej-explained-uses-benefits-faqs",
  },
  {
    source: "/kidney/post%E2%80%91surgical-care-after-urological-procedures-essential-tips-for-recovery",
    destination: "/kidney/post-surgical-care-after-urological-procedures-essential-tips-for-recovery",
  },

  // --- Slug rename / stray old variant.
  { source: "/blog/the-best-treatment-for-7mm-kidney-stones", destination: "/kidney-stones/can-a-7mm-kidney-stone-dissolve" },
  {
    source: "/kidney-stones/why-patients-from-all-over-india-come-to-curestone",
    destination: "/about",
  },

  // --- Real, published Hindi posts (truncated old slugs).
  {
    source: "/kidney/%E0%A4%8F%E0%A4%95-%E0%A4%95%E0%A4%BF%E0%A4%A1%E0%A4%A8%E0%A5%80-%E0%A4%B5%E0%A4%BE%E0%A4%B2%E0%A5%87-%E0%A4%AE%E0%A4%B0%E0%A5%80%E0%A4%9C-%E0%A4%95%E0%A5%87-%E0%A4%B2%E0%A4%BF%E0%A4%8F-%E0%A4%95",
    destination: "/kidney/एक-किडनी-वाले-मरीज-के-लिए-कौन-सी-सर्जरी-सुरक्षित-है",
  },
  {
    source: "/kidney-stones/%E0%A4%95%E0%A4%BF%E0%A4%A1%E0%A4%A8%E0%A5%80-%E0%A4%B8%E0%A5%8D%E0%A4%9F%E0%A5%8B%E0%A4%A8-%E0%A4%AC%E0%A4%BE%E0%A4%B0-%E0%A4%AC%E0%A4%BE%E0%A4%B0-%E0%A4%95%E0%A5%8D%E0%A4%AF%E0%A5%8B%E0%A4%82",
    destination: "/kidney-stones/किडनी-स्टोन-बार-बार-क्यों-बनते-हैं",
  },
  {
    source: "/kidney-stones/%E0%A4%95%E0%A4%BF%E0%A4%A1%E0%A4%A8%E0%A5%80-%E0%A4%B8%E0%A5%8D%E0%A4%9F%E0%A5%8B%E0%A4%A8-%E0%A4%95%E0%A5%87-%E0%A4%B2%E0%A4%BF%E0%A4%8F-%E0%A4%B2%E0%A5%87%E0%A4%9C%E0%A4%BC%E0%A4%B0-%E0%A4%B8",
    destination: "/kidney-stones/किडनी-स्टोन-लेज़र-सर्जरी-कितनी-सुरक्षित-है",
  },
  {
    source: "/treatment-option/%E0%A4%AA%E0%A5%8D%E0%A4%B0%E0%A5%8B%E0%A4%B8%E0%A5%8D%E0%A4%9F%E0%A5%87%E0%A4%9F-%E0%A4%AC%E0%A4%A2%E0%A4%BC%E0%A4%A8%E0%A5%87-%E0%A4%AA%E0%A4%B0-%E0%A4%B9%E0%A4%AE%E0%A5%87%E0%A4%B6%E0%A4%BE",
    destination: "/treatment-option/प्रोस्टेट-बढ़ने-पर-हमेशा-सर्जरी-ज़रूरी-है-क्या",
  },
  {
    source: "/kidney/%E0%A4%95%E0%A4%BF%E0%A4%A1%E0%A4%A8%E0%A5%80-%E0%A4%94%E0%A4%B0-%E0%A4%AC%E0%A5%8D%E0%A4%B2%E0%A5%88%E0%A4%A1%E0%A4%B0-%E0%A4%B9%E0%A5%87%E0%A4%B2%E0%A5%8D%E0%A4%A5-%E0%A4%95%E0%A5%87-%E0%A4%B2",
    destination: "/kidney/किडनी-और-ब्लैडर-हेल्थ-के-लिए-बेस्ट-डाइट",
  },

  // --- Old WordPress condition/utility pages with a direct current equivalent.
  { source: "/contact-us", destination: "/contact" },
  { source: "/kidney-stone-treatment", destination: "/specialties/kidney-stone-treatment" },
  { source: "/pelviureteric-junction-obstruction", destination: "/kidney-stones/pelvi-ureteric-junction-obstruction-pujo" },
  { source: "/blogs", destination: "/blog" },
  { source: "/kidney-stone", destination: "/kidney-stones" },
  { source: "/mini-percpcnl", destination: "/mini-pcnl" },
  { source: "/sector-52Location", destination: "/sector-52" },
  { source: "/blogBlogs", destination: "/blog" },
  { source: "/faqsFAQs", destination: "/faqs" },
  { source: "/urinary-tract-infections", destination: "/treatment-option/urinary-tract-infection-uti-diagnosis-treatment" },

  // --- Cannibalisation merges (Oct 2026): duplicate posts folded into the
  // stronger page. Old URLs 301 to the merged page.
  { source: "/kidney-stones/can-a-7mm-kidney-stone-dissolve-naturally", destination: "/kidney-stones/can-a-7mm-kidney-stone-dissolve" },
  { source: "/kidney-stones/best-treatment-for-7mm-kidney-stones", destination: "/kidney-stones/can-a-7mm-kidney-stone-dissolve" },
  { source: "/kidney-stones/can-a-13mm-kidney-stone-be-removed-without-cutting", destination: "/size/best-treatment-for-13mm-kidney-stones" },
  { source: "/kidney/what-is-the-most-painful-stage-of-kidney-stones-2", destination: "/kidney-stones/what-is-the-most-painful-stage-of-kidney-stones" },
  { source: "/kidney-stones/kidney-stones-in-pregnancy-symptoms-treatment", destination: "/kidney/kidney-stones-while-pregnant-can-you-wait-until-delivery" },
  { source: "/kidney-stones/kidney-stones-in-pregnant-women-what-to-do", destination: "/kidney/kidney-stones-while-pregnant-can-you-wait-until-delivery" },

  // --- Cost-page cannibalisation (Nov 2026): the new dedicated /rirs-cost
  // page competes with this old Sanity blog post for the same "RIRS cost"
  // intent, and the thin /cost category hub competes with the new
  // comprehensive cost guide. Old URLs 301 to the stronger current page.
  { source: "/cost/how-much-does-rirs-cost", destination: "/rirs-cost" },
  { source: "/cost", destination: "/kidney-stone-surgery-cost-guide" },
  // --- Content consolidation (Dec 2026): overlapping blog posts merged into
  // one stronger page per topic (pain location, passing stages, size/surgery,
  // dissolving, non-surgical, diet, recurrence, procedures). RIRS and ESWL
  // explainers merged into the /rirs and /eswl procedure pages; unpublished
  // RIRS Gurgaon/Delhi posts that were 404ing now point at /rirs-in-gurgaon.
  { source: "/kidney-stones/where-do-you-feel-kidney-stone-pain-2", destination: "/kidney-stones/where-do-you-feel-kidney-stone-pain" },
  { source: "/kidney/is-your-back-pain-actually-a-kidney-stone", destination: "/kidney-stones/where-do-you-feel-kidney-stone-pain" },
  { source: "/kidney-stones/kidney-stones-pain-location-when-to-seek-help", destination: "/kidney-stones/where-do-you-feel-kidney-stone-pain" },
  { source: "/kidney/what-is-the-first-symptom-of-a-kidney-stone", destination: "/kidney-stones/where-do-you-feel-kidney-stone-pain" },
  { source: "/kidney/5-signs-that-say-you-have-kidney-stones", destination: "/kidney-stones/where-do-you-feel-kidney-stone-pain" },
  { source: "/kidney-stones/what-is-the-final-stage-of-a-kidney-stone", destination: "/kidney/what-is-the-last-stage-of-passing-a-kidney-stone" },
  { source: "/kidney-stones/what-are-the-signs-that-a-kidney-stone-is-about-to-pass", destination: "/kidney/what-is-the-last-stage-of-passing-a-kidney-stone" },
  { source: "/kidney-stones/how-do-you-know-when-a-kidney-stone-is-close-to-passing", destination: "/kidney/what-is-the-last-stage-of-passing-a-kidney-stone" },
  { source: "/kidney-stones/how-long-does-it-take-to-pass-kidney-stones", destination: "/kidney-stones/how-can-i-speed-up-the-passing-of-kidney-stones" },
  { source: "/kidney-stones/when-do-kidney-stones-need-surgery", destination: "/kidney-stones/small-vs-large-kidney-stones-which-surgery-works-best" },
  { source: "/kidney-stones/what-is-the-best-way-to-remove-large-kidney-stones", destination: "/kidney-stones/small-vs-large-kidney-stones-which-surgery-works-best" },
  { source: "/kidney-stones/can-i-treat-kidney-stones-myself", destination: "/treatment-option/what-is-the-fastest-way-to-dissolve-a-kidney-stone" },
  { source: "/treatment-option/non-surgical-treatment-options-for-small-kidney-stones", destination: "/kidney-stones/can-kidney-stones-be-treated-without-surgery" },
  { source: "/diet/what-to-eat-if-youve-kidney-stones", destination: "/diet/right-diet-for-kidney-stones" },
  { source: "/kidney-stones/the-role-of-diet-in-kidney-stone-formation-prevention", destination: "/diet/right-diet-for-kidney-stones" },
  { source: "/kidney-stones/recurring-kidney-stones-heres-what-you-need-to-know", destination: "/kidney-stones/how-to-avoid-kidney-stones-recurrence" },
  { source: "/kidney-stones/4-methods-of-kidney-stone-removal-a-guide", destination: "/kidney-stones/what-is-the-safest-procedure-for-a-kidney-stone" },
  { source: "/kidney/what-is-the-number-1-treatment-for-kidney-stones", destination: "/kidney-stones/what-is-the-safest-procedure-for-a-kidney-stone" },
  { source: "/kidney/how-is-it-possible-to-remove-kidney-stones-painlessly", destination: "/kidney-stones/what-is-the-safest-procedure-for-a-kidney-stone" },
  { source: "/kidney/what-is-the-new-surgery-for-kidney-stones", destination: "/kidney-stones/what-is-the-safest-procedure-for-a-kidney-stone" },
  { source: "/kidney/laser-surgery-for-kidney-stones", destination: "/kidney-stones/what-is-the-safest-procedure-for-a-kidney-stone" },
  { source: "/kidney-stones/does-beer-help-with-kidney-stones", destination: "/diet/can-drinks-dissolve-kidney-stones" },
  { source: "/kidney-stones/why-is-rirs-best-for-kidney-stones", destination: "/rirs" },
  { source: "/treatment-option/why-rirs-best-for-kidney-stones", destination: "/rirs" },
  { source: "/treatment-option/how-is-rirs-performed-a-detailed-guide", destination: "/rirs" },
  { source: "/kidney/laser-rirs-for-stones-retrograde-intrarenal-surgery", destination: "/rirs" },
  { source: "/kidney-stones/lithotripsy-for-kidney-stones-how-is-it-done", destination: "/eswl" },
  { source: "/kidney-stones/in-which-kidney-stone-cases-is-the-eswl-method-helpful", destination: "/eswl" },
  { source: "/kidney-stones/best-rirs-in-gurgaon-kidney-stone-treatment", destination: "/rirs-in-gurgaon" },
  { source: "/kidney-stones/best-rirs-in-gurgaon-the-ultimate-kidney-stone-removal", destination: "/rirs-in-gurgaon" },
  { source: "/kidney/best-rirs-in-delhi-advanced-kidney-stone-treatment", destination: "/rirs-in-gurgaon" },
  { source: "/kidney-stones/why-patients-from-all-over-globe-come-to-cure-stone", destination: "/about" },
];

const nextConfig: NextConfig = {
  async redirects() {
    return [
      ...MIGRATION_REDIRECTS.map((r) => ({ ...r, permanent: true })),

      // Old WordPress category archive/pagination pages → the matching
      // current category listing (page number dropped: post counts differ
      // from the old site, so preserving it risks landing on an empty page).
      { source: "/category/:slug/page/:num", destination: "/:slug", permanent: true },
      { source: "/category/:slug", destination: "/:slug", permanent: true },
    ];
  },
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "img.youtube.com",
        port: "",
        pathname: "/vi/**",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "*.googleusercontent.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
        port: "",
        pathname: "/images/**",
      },
      {
        protocol: "https",
        hostname: "i.pinimg.com",
        port: "",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "upload.wikimedia.org",
        port: "",
        pathname: "/**",
      },
    ],
  },
};

export default nextConfig;
