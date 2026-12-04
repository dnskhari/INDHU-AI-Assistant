import { NextRequest, NextResponse } from "next/server";
import { executePcTool, getSystemStatsSummary } from "@/lib/pc-control";

export async function GET() {
  const stats = await getSystemStatsSummary();
  return NextResponse.json({ ok: true, stats });
}

export async function POST(req: NextRequest) {
  let body: { action?: string; args?: Record<string, unknown> };
  try {
    body = (await req.json()) as { action?: string; args?: Record<string, unknown> };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body.action) {
    return NextResponse.json({ error: "Action is required." }, { status: 400 });
  }

  const result = await executePcTool(body.action, body.args || {});
  return NextResponse.json(result);
}
