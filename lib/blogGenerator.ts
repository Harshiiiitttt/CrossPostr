import { BLOG_WORD_TARGET, type SeoBlog } from "./types";
import { fetchGeminiWithCascade, GEMINI_MODEL_CASCADE } from "./geminiCascade";

const PRIMARY_BLOG_MODEL = "gemini-3.8-flash";
const MIN_ARTICLE_SECTIONS = 5;
const FAQ_COUNT = 5;
const MAX_ARTICLE_WORDS = 1400;
const PREFERRED_ARTICLE_WORDS = 1300;
const BLOG_MODELS = [
  PRIMARY_BLOG_MODEL,
  ...GEMINI_MODEL_CASCADE.filter((model) => model !== PRIMARY_BLOG_MODEL),
];

const VET_CTA = "Get help from a CuddlyTails AI vet here.";

const SYSTEM_PROMPT = `You are an editorial writer for CuddlyTails, a pet-care brand.
Write for a first-time pet owner with no medical training. Use everyday English in every brand voice, including the veterinary voice. Make important actions easy to understand on a first read.
Return ONLY valid JSON matching the requested schema. No markdown fences, no preamble, no HTML tags.`;

const MINOR_WORDS = new Set([
  "a", "an", "the", "and", "but", "or", "nor", "for", "yet", "so",
  "in", "on", "at", "to", "from", "by", "with", "of", "into", "onto", "upon", "vs", "via"
]);

export function toTitleCase(input: string): string {
  const words = input.trim().replace(/\s+/g, " ").split(" ");
  return words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && idx < words.length - 1 && MINOR_WORDS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

export interface ParsedTopic {
  rawTopic: string;
  coreSubject: string;      // e.g. "Bone Infections in Dogs"
  conditionNoun: string;    // e.g. "Bone Infections"
  metaTopicPhrase: string;  // e.g. "whether dogs can develop bone infections" or "bone infections in dogs"
  isQuestion: boolean;
  isYesNoQuestion: boolean;
}

export function parseQuestionTopic(rawTopic: string): ParsedTopic {
  const trimmed = rawTopic.trim().replace(/\s+/g, " ");
  const withoutQ = trimmed.replace(/[?.!]+$/, "").trim();

  const isQuestion =
    /\?$/.test(trimmed) ||
    /^(what|why|how|when|where|which|who|can|could|should|would|is|are|does|do|will|may|might)\b/i.test(withoutQ);

  const isYesNoQuestion =
    /^(can|could|should|would|is|are|does|do|will|may|might)\b/i.test(withoutQ);

  // Pattern 1: "can/do/could [my/a] dog(s) develop/get/have/catch/contract/suffer from/experience <condition>"
  const developMatch = withoutQ.match(
    /^(?:can|could|do|does|may|might|will|should)\s+(?:a\s+|an\s+|my\s+|our\s+|your\s+|senior\s+|older\s+|young\s+)?(?:dogs?|pupp(?:y|ies)|canines?)\s+(?:develop|get|have|suffer\s+from|catch|contract|experience|recover\s+from|survive|die\s+from)\s+(.+)$/i
  );
  if (developMatch && developMatch[1]) {
    const rawCond = developMatch[1]
      .replace(/^(?:a|an|the)\b\s+/i, "")
      .replace(/\s+in\s+(?:dogs?|pupp(?:y|ies)|canines?)$/i, "")
      .trim();
    const conditionNoun = toTitleCase(rawCond);
    const mentionsDog = /\b(dogs?|pupp(?:y|ies)|canines?)\b/i.test(conditionNoun);
    const coreSubject = mentionsDog ? conditionNoun : `${conditionNoun} in Dogs`;
    return {
      rawTopic: trimmed,
      coreSubject,
      conditionNoun,
      metaTopicPhrase: `${conditionNoun.toLowerCase()} in dogs`,
      isQuestion: true,
      isYesNoQuestion: true,
    };
  }

  // Pattern 2: "can/should [my/a] dog(s) eat/drink/take/have <item>"
  const eatMatch = withoutQ.match(
    /^(?:can|could|should|may)\s+(?:a\s+|my\s+|our\s+|your\s+)?(?:dogs?|pupp(?:y|ies)|canines?)\s+(eat|drink|take|consume)\s+(.+)$/i
  );
  if (eatMatch && eatMatch[2]) {
    const verb = eatMatch[1].toLowerCase();
    const item = toTitleCase(eatMatch[2].trim());
    const gerund = verb === "eat" ? "Feeding" : verb === "drink" ? "Giving" : "Giving";
    const coreSubject = `${gerund} ${item} to Dogs`;
    return {
      rawTopic: trimmed,
      coreSubject,
      conditionNoun: item,
      metaTopicPhrase: `whether dogs can ${verb} ${item.toLowerCase()}`,
      isQuestion: true,
      isYesNoQuestion: true,
    };
  }

  // Pattern 3: "why is/does/do [my/a] dog(s) <symptom/action>"
  const whyDogMatch = withoutQ.match(
    /^why\s+(?:is|are|does|do)\s+(?:a\s+|my\s+|our\s+|your\s+)?(?:dogs?|pupp(?:y|ies)|canines?)\s+(.+)$/i
  );
  if (whyDogMatch && whyDogMatch[1]) {
    const actionRaw = whyDogMatch[1].trim();
    const conditionNoun = toTitleCase(actionRaw);
    const mentionsDog = /\b(dogs?|pupp(?:y|ies)|canines?)\b/i.test(conditionNoun);
    const coreSubject = mentionsDog ? conditionNoun : `${conditionNoun} in Dogs`;
    return {
      rawTopic: trimmed,
      coreSubject,
      conditionNoun,
      metaTopicPhrase: `why dogs experience ${actionRaw.toLowerCase()}`,
      isQuestion: true,
      isYesNoQuestion: false,
    };
  }

  // Pattern 4: Standard question prefixes ("what causes...", "how to treat...", "what is...", etc.)
  let core = withoutQ
    .replace(
      /^(?:what\s+causes|what\s+are\s+the\s+causes\s+of|what\s+is\s+causing|what\s+is\s+the\s+cause\s+of|what\s+are\s+the\s+signs\s+of|what\s+are\s+the\s+symptoms\s+of|what\s+to\s+do\s+if|what\s+to\s+do\s+when|what\s+happens\s+if|what\s+happens\s+when|what\s+does\s+it\s+mean\s+when|what\s+are|what\s+is)\b\s+/i,
      ""
    )
    .replace(
      /^(?:how\s+to\s+stop|how\s+to\s+prevent|how\s+to\s+treat|how\s+to\s+fix|how\s+to\s+manage|how\s+to\s+deal\s+with|how\s+to\s+help|how\s+to\s+cure|how\s+do\s+i\s+stop|how\s+do\s+i\s+treat|how\s+do\s+i\s+fix|how\s+do\s+you\s+treat|how\s+can\s+i|how\s+often\s+should\s+i|how\s+long\s+does|how\s+to|how\s+do|how\s+does|how\s+is|how\s+are)\b\s+/i,
      ""
    )
    .replace(
      /^(?:can\s+i\s+give\s+my\s+dog|can\s+i\s+give\s+my|can\s+my\s+dog|can\s+a\s+dog|can\s+dogs|should\s+i|should\s+my\s+dog|is\s+it\s+safe\s+for\s+dogs\s+to|is\s+it\s+safe\s+for|is\s+it\s+normal\s+for|is\s+my\s+dog|are\s+dogs|does\s+my\s+dog|do\s+dogs)\b\s+/i,
      ""
    )
    .replace(
      /^(?:managing|understanding|dealing\s+with|preventing|curing|fixing|caring\s+for|handling|recognizing)\b\s+/i,
      ""
    )
    .trim();

  if (!core || core.length < 3) {
    core = withoutQ;
  }

  const baseCondition = core
    .replace(/\s+(?:in|for|with|among)\s+(?:dogs?|pupp(?:y|ies)|canines?)$/i, "")
    .trim();

  const conditionNoun = toTitleCase(baseCondition || core);
  const mentionsDog = /\b(dogs?|pupp(?:y|ies)|canines?)\b/i.test(core);
  const coreSubject = mentionsDog ? toTitleCase(core) : `${conditionNoun} in Dogs`;

  return {
    rawTopic: trimmed,
    coreSubject,
    conditionNoun,
    metaTopicPhrase: coreSubject.toLowerCase(),
    isQuestion,
    isYesNoQuestion,
  };
}

export function buildSmartMetaDescription(rawTopic: string): string {
  const { conditionNoun, coreSubject, isYesNoQuestion, rawTopic: cleanRaw } = parseQuestionTopic(rawTopic);
  const condLower = conditionNoun.toLowerCase();
  const subjectLower = coreSubject.toLowerCase();

  const isSafetyOrGear = /\b(car|safety|harness|restraint|seatbelt|travel|crate|leash|collar|gear|carrier|seat)\b/i.test(cleanRaw);
  const isFoodQuestion = /^(?:can|could|should|may)\s+.*\b(eat|drink|consume|feed)\b/i.test(cleanRaw);

  const candidates = isSafetyOrGear
    ? [
        `Learn all about ${subjectLower}. Discover expert travel safety tips, proper harness fitting, crash-tested gear advice, and essential road trip care.`,
        `Discover essential facts about ${subjectLower}. Learn proper harness fitting, travel restraint benefits, crash-tested gear, and safety tips for dogs.`,
      ]
    : isFoodQuestion
    ? [
        `Can dogs eat ${condLower}? Learn whether ${condLower} is safe for dogs, key nutritional benefits or toxicity risks, safe portion sizes, and vet feeding tips.`,
        `Learn all about ${subjectLower}. Discover whether ${condLower} is safe for dogs, potential health benefits, serving guidelines, and precautions to take.`,
      ]
    : isYesNoQuestion
    ? [
        `Learn whether dogs are affected by ${condLower}, key warning signs to watch for at home, common causes, and effective veterinary treatment options.`,
        `Can dogs experience ${condLower}? Discover the real veterinary facts, early symptoms to spot at home, root causes, and proven treatment options.`,
        `Explore everything dog owners should know about ${subjectLower}, including early warning signs, primary causes, vet diagnosis, and safe recovery care.`,
      ]
    : [
        `Learn all about ${subjectLower}. Discover early warning signs to spot at home, underlying causes, effective veterinary treatments, and prevention tips.`,
        `Explore our complete veterinary guide to ${subjectLower}: key symptoms, primary risk factors, diagnosis, practical home care, and when to see a vet.`,
        `Understand ${subjectLower} with clear, vet-informed guidance on common symptoms, root causes, safe treatment options, and proactive daily prevention.`,
      ];

  for (const c of candidates) {
    if (c.length >= 140 && c.length <= 164) return c;
  }

  let fallback = candidates[0];
  if (fallback.length > 164) {
    fallback = fallback.slice(0, 161).replace(/\s+\S*$/, "") + ".";
  }
  while (fallback.length < 142) {
    fallback = fallback.replace(/\.$/, " for your dog.");
  }
  return fallback;
}

const PERSONA_DIRECTIVES: Record<string, string> = {
  playful:
    "Brand Voice: Playful & Caring Pet Parent — warm, reassuring, empathetic, and comforting while maintaining 100% veterinary accuracy.",
  vet:
    "Brand Voice: Authoritative Vet & Health Expert — clinically accurate, evidence-backed, and trustworthy, translating real veterinary science into clear everyday English.",
  eco:
    "Brand Voice: Clean-Label & Holistic Wellness — transparent, mindful, and preventative, emphasizing immune support, clean nutrition, and holistic recovery alongside essential veterinary care.",
  active:
    "Brand Voice: Energetic & Action-Focused — proactive, clear, and mobility-focused, emphasizing physical vitality, safe rehabilitation, and active dog wellness.",
};

function buildPrompt(topic: string, persona?: string): string {
  const personaLine = PERSONA_DIRECTIVES[persona || "vet"] || PERSONA_DIRECTIVES.vet;

  return `Write a CuddlyTails article about this user-provided topic: ${JSON.stringify(topic.trim())}
${personaLine}
Use the topic as subject matter. Preserve any species, situation, and audience it specifies.

Search intent and angle
- Identify what the reader is trying to decide, understand, or do. Answer that need in the opening paragraph, with any important qualification.
- Choose one concrete angle that fits: a checklist, a comparison, a common mix-up, or a short clearly hypothetical scenario. Use details specific to this situation. Never invent firsthand experiences, testimonials, studies, statistics, citations, or URLs.
- Organize the article with descriptive, unnumbered headings in the order the reader needs them. For a how-to, lead with the steps. For a comparison, lead with the differences that affect the decision. Include clinical details only where relevant. Put time-sensitive information early and distinguish what owners can observe or safely do from what needs veterinary assessment.
- For potentially urgent health topics, include a brief urgent safety note in the opening. Put the detailed section titled "When to Seek Emergency Veterinary Care Immediately" last in the sections array, just before the conclusion and FAQs. Include supported warning signs and tell the reader when to contact their vet. Keep the advice consistent across the article, distinguish clues from diagnosis, and leave out unsupported cutoffs or claims.

Writing and on-page SEO
- Use common words, short sentences, and short paragraphs. Describe what owners might see and what they can do. For example, write "your dog may seem confused after the seizure" instead of "postictal disorientation." Use a medical name only when it helps the reader recognize something a vet might say. Explain it in everyday words the first time, then use the plain wording afterward. Avoid unexplained abbreviations. Apply this to headings, FAQs, and the meta description too.
- Before returning the article, read it as a first-time pet owner. Replace words that need medical training, and check that the simple wording still preserves uncertainty, urgency, and the meaning of each instruction. Cut generic openings, filler transitions, and repeated advice.
- Write a distinct, accurate title using language the reader would search for. Use the main topic naturally in the opening and in a heading where it fits. Use related terms when they add meaning. Avoid keyword stuffing and clickbait.
- Write a concise, page-specific meta description that previews the actual answer or takeaway.
- Write ${BLOG_WORD_TARGET}–${MAX_ARTICLE_WORDS} words across the article and FAQs. Aim for ${PREFERRED_ARTICLE_WORDS} words. Before drafting, budget roughly 100 words for the opening, 950 for the main sections, 70 for the conclusion, and 180 for FAQs. With five main sections that is about 190 words per section. Use at least ${MIN_ARTICLE_SECTIONS} substantive sections. Develop distinct reader questions with concrete observations, practical next steps, and relevant examples. Every section needs an unnumbered heading, an opening paragraph, and one or two distinct nested subtopics. Each subtopic must have an unnumbered subheading and a paragraph with specific useful details. Choose descriptive subheadings that add meaning beyond the parent heading. End with exactly ${FAQ_COUNT} distinct follow-up questions and complete answers in the faqs array.
- Populate every required field. Use the conclusion for a short next step or takeaway. Set vetCta to "${VET_CTA}" and keep that CTA out of the body.`;
}

const UNIFIED_BLOG_SCHEMA = {
  type: "OBJECT",
  properties: {
    title: { type: "STRING" },
    metaDescription: { type: "STRING" },
    intro: {
      type: "ARRAY",
      minItems: 1,
      maxItems: 3,
      items: { type: "STRING" },
    },
    sections: {
      type: "ARRAY",
      minItems: MIN_ARTICLE_SECTIONS,
      maxItems: 7,
      items: {
        type: "OBJECT",
        properties: {
          heading: { type: "STRING" },
          paragraphs: {
            type: "ARRAY",
            minItems: 1,
            maxItems: 3,
            items: { type: "STRING" },
          },
          bullets: {
            type: "ARRAY",
            minItems: 1,
            maxItems: 6,
            items: { type: "STRING" },
          },
          subtopics: {
            type: "ARRAY",
            minItems: 1,
            maxItems: 2,
            items: {
              type: "OBJECT",
              properties: {
                subheading: { type: "STRING" },
                paragraphs: {
                  type: "ARRAY",
                  minItems: 1,
                  maxItems: 2,
                  items: { type: "STRING" },
                },
              },
              required: ["subheading", "paragraphs"],
            },
          },
        },
        required: ["heading", "paragraphs", "subtopics"],
      },
    },
    vetCta: { type: "STRING" },
    conclusion: {
      type: "ARRAY",
      minItems: 1,
      maxItems: 2,
      items: { type: "STRING" },
    },
    faqs: {
      type: "ARRAY",
      minItems: FAQ_COUNT,
      maxItems: FAQ_COUNT,
      items: {
        type: "OBJECT",
        properties: {
          question: { type: "STRING" },
          answer: { type: "STRING" },
        },
        required: ["question", "answer"],
      },
    },
  },
  required: ["title", "metaDescription", "intro", "sections", "vetCta", "conclusion", "faqs"],
};

async function callGemini<T>(prompt: string, schema: object, maxOutputTokens: number): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set - see init.md.");

  const { data } = await fetchGeminiWithCascade({
    apiKey,
    models: BLOG_MODELS,
    timeoutMs: 26000,
    body: {
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: schema,
        maxOutputTokens: Math.max(maxOutputTokens, 8192),
        temperature: 0.65,
      },
    },
  });

  const candidate = data.candidates?.[0];

  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new Error(
      "Gemini truncated the response before finishing the JSON. Try a narrower topic."
    );
  }

  let raw: string = candidate?.content?.parts?.[0]?.text ?? "{}";
  raw = raw.replace(/<b>(.*?)<\/b>/gi, "$1").replace(/<strong>(.*?)<\/strong>/gi, "$1");
  return JSON.parse(raw) as T;
}

export function countBlogWords(blog: Omit<SeoBlog, "approxWordCount">): number {
  const introText = (blog.intro ?? []).join(" ");
  const conclusionText = (blog.conclusion ?? []).join(" ");

  const sectionText = (blog.sections ?? [])
    .flatMap((s) => {
      const paragraphs = s.paragraphs ?? [];
      const bullets = s.bullets ?? [];
      const subtopics = (s.subtopics ?? []).flatMap((st) => [st.subheading, ...(st.paragraphs ?? [])]);
      return [s.heading, ...paragraphs, ...bullets, ...subtopics];
    })
    .join(" ");

  const faqText = (blog.faqs ?? [])
    .flatMap((f) => [f.question, f.answer])
    .join(" ");

  const full = `${blog.title} ${introText} ${sectionText} ${blog.vetCta} ${conclusionText} ${faqText}`;
  return full.trim().split(/\s+/).filter(Boolean).length;
}

function cleanGeneratedBlog(blog: Omit<SeoBlog, "approxWordCount">): Omit<SeoBlog, "approxWordCount"> {
  const isCtaLine = (line: string) => line.trim() === VET_CTA.trim();
  const unnumberHeading = (heading: string) => heading.replace(/^\s*(?:\(\d+\)|\d+[.)])\s+/, "");
  return {
    ...blog,
    sections: blog.sections.map((s) => ({
      ...s,
      heading: unnumberHeading(s.heading),
      paragraphs: s.paragraphs?.filter((p) => !isCtaLine(p)),
      bullets: s.bullets?.filter((b) => !isCtaLine(b)),
      subtopics: s.subtopics?.map((subtopic) => ({
        ...subtopic,
        subheading: unnumberHeading(subtopic.subheading),
      })),
    })),
  };
}

function placeEmergencySectionLast(sections: SeoBlog["sections"]): void {
  const emergencyIndex = sections.findIndex(({ heading }) =>
    /\bwhen\b.*\b(?:emergency|urgent)\b.*\b(?:vet|veterinary)\b/i.test(heading)
  );
  if (emergencyIndex >= 0 && emergencyIndex < sections.length - 1) {
    sections.push(...sections.splice(emergencyIndex, 1));
  }
}


type Article = Omit<SeoBlog, "approxWordCount">;

function structureIssues(article: Article): string[] {
  const issues: string[] = [];
  if (!article.title?.trim() || !article.intro?.some(p => p.trim()) ||
      !article.conclusion?.some(p => p.trim()) || !article.metaDescription?.trim()) {
    issues.push("Complete the title, introduction, conclusion and meta description.");
  }
  if (article.sections.length < MIN_ARTICLE_SECTIONS) {
    issues.push(`Include at least ${MIN_ARTICLE_SECTIONS} distinct main sections.`);
  }
  for (const section of article.sections) {
    if (!section.heading?.trim() || !section.paragraphs?.some(p => p.trim()) ||
        !section.subtopics?.length || section.subtopics.some(subtopic =>
          !subtopic.subheading?.trim() || !subtopic.paragraphs?.some(p => p.trim()))) {
      issues.push(`Give "${section.heading}" an opening paragraph and nested subheadings with their own paragraphs.`);
    }
  }
  const questions = new Set(article.faqs?.map(faq => faq.question?.trim().toLowerCase()));
  if (article.faqs?.length !== FAQ_COUNT || questions.size !== FAQ_COUNT ||
      article.faqs.some(faq => !faq.question?.trim() || !faq.answer?.trim())) {
    issues.push(`Include exactly ${FAQ_COUNT} different FAQs, each with a complete answer.`);
  }
  return issues;
}

// Expand existing subtopics without asking the model to rewrite (and shorten) the draft.
async function expandArticle(article: Article, words: number): Promise<void> {
  const subtopics = article.sections.flatMap(section => section.subtopics ?? []);
  const gap = PREFERRED_ARTICLE_WORDS - words;
  const count = Math.min(subtopics.length, Math.ceil(gap / 75));
  const targets = subtopics
    .sort((a, b) => a.paragraphs.join(" ").length - b.paragraphs.join(" ").length)
    .slice(0, count);
  const additions = await callGemini<{ paragraphs: string[] }>(
    `Write exactly ${count} standalone follow-up paragraphs, one for each of these subheadings in order:
${JSON.stringify(targets.map(target => target.subheading))}
Aim for ${Math.ceil(gap / count)} words per paragraph. Add a distinct useful example, explanation or practical detail missing from that subtopic. Follow the article's voice, use everyday words, and avoid repeating the article or adding unsupported medical claims. Each paragraph must stand on its own under the specified subheading. Return only the new paragraphs.
Article: ${JSON.stringify(article)}`,
    {
      type: "OBJECT",
      properties: {
        paragraphs: {
          type: "ARRAY", minItems: count, maxItems: count, items: { type: "STRING" },
        },
      },
      required: ["paragraphs"],
    },
    8192
  );

  for (const [index, target] of targets.entries()) {
    const paragraph = additions.paragraphs[index]?.trim();
    if (!paragraph || target.paragraphs.includes(paragraph)) continue;
    const extraWords = paragraph.split(/\s+/).length;
    if (words + extraWords > MAX_ARTICLE_WORDS) continue;
    target.paragraphs.push(paragraph);
    words += extraWords;
  }
}

export async function generateBlog(topic: string, persona?: string): Promise<SeoBlog> {
  if (!topic?.trim()) throw new Error("Please provide a blog topic.");

  const prompt = buildPrompt(topic, persona);
  let revision = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const generated = await callGemini<Article>(prompt + revision, UNIFIED_BLOG_SCHEMA, 8192);
    if (!Array.isArray(generated?.sections)) {
      revision = "\nReturn a complete article with a sections array.";
      continue;
    }
    const article = cleanGeneratedBlog(generated);
    article.vetCta = VET_CTA;
    placeEmergencySectionLast(article.sections);

    const issues = structureIssues(article);
    let words = countBlogWords(article);
    if (!issues.length && words < BLOG_WORD_TARGET) {
      await expandArticle(article, words);
      words = countBlogWords(article);
    }
    if (!issues.length && words >= BLOG_WORD_TARGET && words <= MAX_ARTICLE_WORDS) {
      return { ...article, approxWordCount: words };
    }

    if (words > MAX_ARTICLE_WORDS) {
      issues.push(`Cut about ${words - PREFERRED_ARTICLE_WORDS} words of repetition while preserving safety guidance.`);
    } else if (words < BLOG_WORD_TARGET) {
      issues.push(`Add about ${PREFERRED_ARTICLE_WORDS - words} words of new practical detail.`);
    }
    revision = `\nRevise this ${words}-word draft. ${issues.join(" ")} Return the entire corrected article.\n${JSON.stringify(article)}`;
  }
  throw new Error("Gemini could not complete the requested article after revisions. Please try again.");
}
