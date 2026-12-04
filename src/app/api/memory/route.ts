import { execFile } from "node:child_process";
import { NextRequest, NextResponse } from "next/server";
import {
  addMemoryFact,
  archiveCurrentConversation,
  getConversationsDir,
  getMemoryFilePath,
  listArchivedConversations,
  loadMemoryStore,
  readArchivedConversation,
  saveMemoryStore,
} from "@/lib/memory";

export async function GET(req: NextRequest) {
  const archiveParam = req.nextUrl.searchParams.get("archive");
  if (archiveParam) {
    const msgs = readArchivedConversation(archiveParam);
    if (!msgs) {
      return NextResponse.json({ error: "Archive not found." }, { status: 404 });
    }
    return NextResponse.json({ messages: msgs });
  }

  const store = loadMemoryStore();
  return NextResponse.json({
    storagePath: getMemoryFilePath(),
    archiveDir: getConversationsDir(),
    archives: listArchivedConversations(),
    latestInteractionId: store.latestInteractionId,
    factCount: store.profileFacts.length,
    facts: store.profileFacts.map(({ id, fact, category, createdAt }) => ({
      id,
      fact,
      category,
      createdAt,
    })),
    messages: store.messages,
  });
}

export async function POST(req: NextRequest) {
  let body: { action?: string; title?: string; fact?: string; category?: string };
  try {
    body = (await req.json()) as {
      action?: string;
      title?: string;
      fact?: string;
      category?: string;
    };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (body.action === "archive") {
    const archived = archiveCurrentConversation(body.title);
    return NextResponse.json({
      ok: true,
      archived,
      archiveDir: getConversationsDir(),
      archives: listArchivedConversations(),
    });
  }

  if (body.action === "open_archive") {
    const dir = getConversationsDir();
    execFile("explorer.exe", [dir], () => {});
    return NextResponse.json({ ok: true, archiveDir: dir });
  }

  if (!body.fact?.trim()) {
    return NextResponse.json({ error: "Fact is required." }, { status: 400 });
  }

  const saved = await addMemoryFact(body.fact, body.category || "personal");
  return NextResponse.json({ ok: true, fact: saved });
}

export async function DELETE(req: NextRequest) {
  const scope = req.nextUrl.searchParams.get("scope") || "messages";
  const store = loadMemoryStore();

  if (scope === "all") {
    saveMemoryStore({
      version: 1,
      latestInteractionId: null,
      profileFacts: [],
      messages: [],
    });
  } else {
    store.messages = [];
    store.latestInteractionId = null;
    saveMemoryStore(store);
  }

  return NextResponse.json({ ok: true });
}
