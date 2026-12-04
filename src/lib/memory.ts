import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getGeminiClient, isGeminiConfigured } from "@/lib/gemini";

export interface StoredMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  tools?: string[];
  timestamp: string;
}

export interface MemoryFact {
  id: string;
  fact: string;
  category: string;
  createdAt: string;
  embedding?: number[];
}

export interface MemoryStore {
  version: number;
  latestInteractionId: string | null;
  profileFacts: MemoryFact[];
  messages: StoredMessage[];
}

const DEFAULT_STORE: MemoryStore = {
  version: 1,
  latestInteractionId: null,
  profileFacts: [],
  messages: [],
};

export function getMemoryFilePath(): string {
  const baseDir = process.env.APPDATA
    ? path.join(process.env.APPDATA, "indhu-ai-assistant")
    : path.join(os.homedir(), ".indhu-ai-assistant");
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
  return path.join(baseDir, "indhu-memory.json");
}

export interface ArchivedConversationMeta {
  id: string;
  filename: string;
  title: string;
  createdAt: string;
  messageCount: number;
  preview: string;
}

export function getConversationsDir(): string {
  const baseDir = path.dirname(getMemoryFilePath());
  const dir = path.join(baseDir, "conversations");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function slugifyTitle(text: string): string {
  const clean = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return clean || "conversation";
}

/**
 * Exports active chat messages into standalone .md and .json files inside the
 * conversations directory and clears active front-page messages while keeping facts.
 */
export function archiveCurrentConversation(
  titleHint?: string
): ArchivedConversationMeta | null {
  const store = loadMemoryStore();
  if (store.messages.length === 0) return null;

  const firstUser = store.messages.find((m) => m.role === "user");
  const title = (titleHint || firstUser?.content || "INDHU Session")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/T/, "_")
    .replace(/:/g, "-")
    .slice(0, 19);
  const id = `${stamp}_${slugifyTitle(title)}`;
  const dir = getConversationsDir();
  const mdFilename = `${id}.md`;
  const jsonFilename = `${id}.json`;

  const lines: string[] = [
    `# ${title}`,
    `Saved: ${now.toLocaleString()}`,
    `Messages: ${store.messages.length}`,
    "",
    "---",
    "",
  ];
  for (const m of store.messages) {
    const who = m.role === "user" ? "Boss" : m.role === "assistant" ? "INDHU" : "System";
    lines.push(`### ${who} (${m.timestamp})`);
    if (m.tools?.length) {
      lines.push(`_Tools: ${m.tools.join(", ")}_`);
    }
    lines.push(m.content, "");
  }

  fs.writeFileSync(path.join(dir, mdFilename), lines.join("\n"), "utf8");
  fs.writeFileSync(
    path.join(dir, jsonFilename),
    JSON.stringify(
      {
        id,
        title,
        createdAt: now.toISOString(),
        messages: store.messages,
      },
      null,
      2
    ),
    "utf8"
  );

  const preview =
    store.messages[store.messages.length - 1]?.content.slice(0, 90) || title;

  store.messages = [];
  store.latestInteractionId = null;
  saveMemoryStore(store);

  return {
    id,
    filename: mdFilename,
    title,
    createdAt: now.toISOString(),
    messageCount: lines.filter((l) => l.startsWith("### ")).length,
    preview,
  };
}

export function listArchivedConversations(): ArchivedConversationMeta[] {
  const dir = getConversationsDir();
  const jsonFiles = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .reverse();

  const items: ArchivedConversationMeta[] = [];
  for (const file of jsonFiles.slice(0, 40)) {
    try {
      const parsed = JSON.parse(
        fs.readFileSync(path.join(dir, file), "utf8")
      ) as {
        id?: string;
        title?: string;
        createdAt?: string;
        messages?: StoredMessage[];
      };
      const msgs = Array.isArray(parsed.messages) ? parsed.messages : [];
      items.push({
        id: parsed.id || file.replace(/\.json$/, ""),
        filename: file.replace(/\.json$/, ".md"),
        title: parsed.title || file,
        createdAt: parsed.createdAt || "",
        messageCount: msgs.length,
        preview: msgs[msgs.length - 1]?.content?.slice(0, 80) || "",
      });
    } catch {
      // Skip malformed archive files
    }
  }
  return items;
}

export function readArchivedConversation(
  idOrFilename: string
): StoredMessage[] | null {
  const cleanId = path
    .basename(idOrFilename)
    .replace(/\.(md|json)$/i, "");
  const jsonPath = path.join(getConversationsDir(), `${cleanId}.json`);
  if (!fs.existsSync(jsonPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8")) as {
      messages?: StoredMessage[];
    };
    return Array.isArray(parsed.messages) ? parsed.messages : null;
  } catch {
    return null;
  }
}

export function loadMemoryStore(): MemoryStore {
  const filePath = getMemoryFilePath();
  if (!fs.existsSync(filePath)) {
    return { ...DEFAULT_STORE, profileFacts: [], messages: [] };
  }
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<MemoryStore>;
    return {
      version: 1,
      latestInteractionId: parsed.latestInteractionId ?? null,
      profileFacts: Array.isArray(parsed.profileFacts) ? parsed.profileFacts : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch {
    return { ...DEFAULT_STORE, profileFacts: [], messages: [] };
  }
}

export function saveMemoryStore(store: MemoryStore): void {
  const filePath = getMemoryFilePath();
  const trimmed: MemoryStore = {
    version: 1,
    latestInteractionId: store.latestInteractionId,
    profileFacts: store.profileFacts.slice(-200),
    messages: store.messages.slice(-250),
  };
  fs.writeFileSync(filePath, JSON.stringify(trimmed, null, 2), "utf8");
}

async function computeEmbedding(text: string): Promise<number[] | undefined> {
  if (!isGeminiConfigured()) return undefined;
  try {
    const ai = getGeminiClient();
    const res = await ai.models.embedContent({
      model: "gemini-embedding-001",
      contents: text,
    });
    const values = res.embeddings?.[0]?.values;
    return Array.isArray(values) ? values : undefined;
  } catch {
    return undefined;
  }
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export async function addMemoryFact(
  fact: string,
  category = "personal"
): Promise<MemoryFact> {
  const clean = fact.trim();
  const store = loadMemoryStore();

  const existing = store.profileFacts.find(
    (f) => f.fact.toLowerCase() === clean.toLowerCase()
  );
  if (existing) return existing;

  const embedding = await computeEmbedding(clean);
  const entry: MemoryFact = {
    id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fact: clean,
    category: category.trim() || "personal",
    createdAt: new Date().toISOString(),
    ...(embedding ? { embedding } : {}),
  };

  store.profileFacts.push(entry);
  saveMemoryStore(store);
  return entry;
}

export async function searchMemories(
  query: string,
  limit = 8,
  useEmbedding = true
): Promise<MemoryFact[]> {
  const store = loadMemoryStore();
  if (store.profileFacts.length === 0) return [];

  const qLower = query.toLowerCase();
  const qWords = qLower.split(/\s+/).filter((w) => w.length > 2);
  const queryVec = useEmbedding ? await computeEmbedding(query) : undefined;

  const scored = store.profileFacts.map((item) => {
    let score = 0;
    if (queryVec && item.embedding) {
      score += cosineSimilarity(queryVec, item.embedding) * 2;
    }
    const fLower = item.fact.toLowerCase();
    for (const w of qWords) {
      if (fLower.includes(w)) score += 0.35;
    }
    return { item, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.item);
}

export function appendConversationTurn(
  userText: string,
  assistantText: string,
  interactionId: string | null,
  tools: string[] = []
): void {
  const store = loadMemoryStore();
  const now = new Date().toISOString();
  store.messages.push({
    id: `u-${Date.now()}`,
    role: "user",
    content: userText,
    timestamp: now,
  });
  store.messages.push({
    id: `a-${Date.now() + 1}`,
    role: "assistant",
    content: assistantText,
    ...(tools.length > 0 ? { tools } : {}),
    timestamp: now,
  });
  if (interactionId) {
    store.latestInteractionId = interactionId;
  }
  saveMemoryStore(store);
}

/**
 * Background extractor: automatically captures personal details, preferences,
 * routines, relationships, and goals Boss shares in conversation.
 */
export async function extractFactsFromTurn(
  userText: string,
  assistantText: string
): Promise<void> {
  if (!isGeminiConfigured() || userText.trim().length < 6) return;
  try {
    const ai = getGeminiClient();
    const res = await ai.interactions.create(
      {
        model: "gemini-3.5-flash-lite",
        input: [
          "Extract any new, durable personal facts, preferences, name/nickname, projects, schedule, likes/dislikes, or goals about the user ('Boss') from this turn.",
          "Return ONLY a JSON array of objects like [{\"fact\":\"...\",\"category\":\"preference|personal|project|routine\"}], or [] if nothing durable was shared.",
          `User: ${userText}`,
          `Assistant: ${assistantText}`,
        ].join("\n"),
      },
      { retries: { strategy: "none" } }
    );
    const raw = (res.output_text || "").trim();
    const match = raw.match(/\[[\s\S]*\]/);
    if (!match) return;
    const parsed = JSON.parse(match[0]) as Array<{ fact?: string; category?: string }>;
    if (!Array.isArray(parsed)) return;
    for (const item of parsed.slice(0, 4)) {
      if (item.fact && item.fact.trim().length > 4) {
        await addMemoryFact(item.fact, item.category || "personal");
      }
    }
  } catch {
    // Best-effort silent memory extraction
  }
}

export async function buildMemoryContext(currentQuery: string): Promise<string> {
  const store = loadMemoryStore();
  const sections: string[] = [];

  if (store.profileFacts.length > 0) {
    // Fast 0ms local keyword + recency lookup so live replies start immediately
    const topRelevant = await searchMemories(currentQuery, 10, false);
    const recentFacts = store.profileFacts.slice(-10);
    const merged = new Map<string, MemoryFact>();
    for (const f of [...topRelevant, ...recentFacts]) {
      merged.set(f.id, f);
    }
    const factLines = Array.from(merged.values())
      .slice(0, 18)
      .map((f) => `- [${f.category}] ${f.fact}`);
    sections.push(`Known facts & preferences about Boss:\n${factLines.join("\n")}`);
  }

  const recentMsgs = store.messages.slice(-10);
  if (recentMsgs.length > 0) {
    const lines = recentMsgs.map(
      (m) => `${m.role === "user" ? "Boss" : "INDHU"}: ${m.content.slice(0, 240)}`
    );
    sections.push(`Recent conversation history:\n${lines.join("\n")}`);
  }

  return sections.join("\n\n");
}
