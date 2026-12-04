import { NextRequest } from "next/server";
import { ASSISTANT_CONFIG } from "@/config/assistant";
import { getGeminiClient, isGeminiConfigured } from "@/lib/gemini";
import {
  appendConversationTurn,
  buildMemoryContext,
  extractFactsFromTurn,
} from "@/lib/memory";
import { executePcTool, PC_TOOL_DECLARATIONS } from "@/lib/pc-control";

interface ChatAttachmentInput {
  name?: string;
  kind?: "image" | "document" | "video" | "audio" | "text";
  mimeType?: string;
  data?: string;
}

interface ChatRequestBody {
  message?: string;
  previousInteractionId?: string | null;
  attachments?: ChatAttachmentInput[];
}

export async function POST(req: NextRequest) {
  let body: ChatRequestBody;
  try {
    body = (await req.json()) as ChatRequestBody;
  } catch {
    return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  const rawMessage = body.message?.trim() || "";
  const message =
    rawMessage ||
    (attachments.length > 0
      ? "Please look at what I just shared and respond naturally, Boss."
      : "");
  if (!message) {
    return Response.json({ error: "Message is required." }, { status: 400 });
  }

  if (!isGeminiConfigured()) {
    return Response.json(
      {
        error:
          "GEMINI_API_KEY is not configured yet. Add it to .env.local to activate INDHU.",
      },
      { status: 503 }
    );
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
      };

      try {
        const ai = getGeminiClient();
        // Retry fast low-latency flash-lite primary once before falling back so Hydrogen's 20 RPD free quota isn't hit unnecessarily
        const candidateModels = [
          "gemini-3.5-flash-lite",
          "gemini-3.5-flash-lite",
          "gemini-4-hydrogen",
        ];

        const memoryContext = await buildMemoryContext(message);
        const systemInstruction = [
          ASSISTANT_CONFIG.systemInstruction,
          "You have local Windows PC control tools and persistent memory tools (save_memory, recall_memories). Use tools only when Boss asks to control the PC or save/recall memory.",
          memoryContext ? `\n\n--- PERSISTENT MEMORY ABOUT BOSS ---\n${memoryContext}` : "",
        ].join(" ");

        let activeModel = candidateModels[0];
        let latestInteractionId: string | undefined =
          body.previousInteractionId ?? undefined;
        let currentInput: string | Array<Record<string, unknown>> = message;
        if (attachments.length > 0) {
          const contentParts: Array<Record<string, unknown>> = [
            { type: "text", text: message },
          ];
          for (const att of attachments.slice(0, 6)) {
            if (!att.data) continue;
            if (att.kind === "text") {
              contentParts.push({
                type: "text",
                text: `\n[Attached file: ${att.name || "document"}]\n${att.data.slice(0, 32000)}`,
              });
            } else if (
              att.kind === "image" ||
              att.kind === "video" ||
              att.kind === "audio" ||
              att.kind === "document"
            ) {
              contentParts.push({
                type: att.kind,
                data: att.data,
                mime_type: att.mimeType || "application/octet-stream",
              });
            }
          }
          currentInput = contentParts;
        }
        let lastError: unknown = null;
        const usedTools: string[] = [];
        let accumulatedReply = "";

        for (let hop = 0; hop < 4; hop++) {
          let didToolCall = false;

          for (let idx = 0; idx < candidateModels.length; idx++) {
            const model = hop === 0 ? candidateModels[idx] : activeModel;
            let emittedDelta = false;
            const pendingCalls: Array<{
              index: number;
              id: string;
              name: string;
              argText: string;
              arguments: Record<string, unknown>;
            }> = [];

            const upsertCall = (
              index: number,
              id?: string,
              name?: string,
              args?: Record<string, unknown>
            ) => {
              if (!id || !name) return;
              const existing = pendingCalls.find((p) => p.id === id);
              if (existing) {
                if (args && Object.keys(args).length > 0) {
                  existing.arguments = { ...existing.arguments, ...args };
                }
              } else {
                pendingCalls.push({
                  index,
                  id,
                  name,
                  argText: "",
                  arguments: args ? { ...args } : {},
                });
              }
            };

            try {
              const eventStream = await ai.interactions.create(
                {
                  model,
                  input: currentInput as Parameters<typeof ai.interactions.create>[0]["input"],
                  system_instruction: systemInstruction,
                  tools: PC_TOOL_DECLARATIONS,
                  ...(latestInteractionId
                    ? { previous_interaction_id: latestInteractionId }
                    : {}),
                  stream: true,
                },
                { retries: { strategy: "none" } }
              );

              activeModel = model;

              for await (const event of eventStream) {
                if (event.event_type === "interaction.created") {
                  latestInteractionId = event.interaction.id;
                  send({
                    type: "meta",
                    interactionId: latestInteractionId,
                    model: activeModel,
                  });
                } else if (event.event_type === "step.delta") {
                  const evIdx = (event as { index?: number }).index ?? -1;
                  const delta = event.delta as
                    | { type?: string; text?: string; arguments?: string }
                    | undefined;
                  if (delta?.type === "text" && delta.text) {
                    emittedDelta = true;
                    accumulatedReply += delta.text;
                    send({ type: "delta", text: delta.text });
                  } else if (
                    delta?.type === "arguments_delta" &&
                    typeof delta.arguments === "string"
                  ) {
                    const target =
                      pendingCalls.find((p) => p.index === evIdx) ||
                      pendingCalls[pendingCalls.length - 1];
                    if (target) {
                      target.argText += delta.arguments;
                    }
                  }
                } else if (event.event_type === "step.start" && event.step) {
                  const evIdx = (event as { index?: number }).index ?? -1;
                  const s = event.step as unknown as {
                    type?: string;
                    id?: string;
                    name?: string;
                    arguments?: Record<string, unknown>;
                  };
                  if (s.type === "function_call") {
                    upsertCall(evIdx, s.id, s.name, s.arguments);
                  }
                } else if (event.event_type === "interaction.completed") {
                  latestInteractionId = event.interaction?.id ?? latestInteractionId;
                  const finalSteps =
                    (
                      event.interaction as unknown as {
                        steps?: Array<{
                          type?: string;
                          id?: string;
                          name?: string;
                          arguments?: Record<string, unknown>;
                        }>;
                      }
                    )?.steps || [];
                  for (const s of finalSteps) {
                    if (s.type === "function_call") {
                      upsertCall(-1, s.id, s.name, s.arguments);
                    }
                  }
                }
              }

              if (pendingCalls.length > 0) {
                const toolResults: Array<Record<string, unknown>> = [];
                for (const call of pendingCalls) {
                  let finalArgs = { ...call.arguments };
                  if (call.argText.trim()) {
                    try {
                      const parsed = JSON.parse(call.argText) as Record<string, unknown>;
                      finalArgs = { ...finalArgs, ...parsed };
                    } catch {
                      // Keep existing parsed arguments if partial JSON fails
                    }
                  }
                  usedTools.push(call.name);
                  send({ type: "tool", name: call.name, args: finalArgs });
                  const result = await executePcTool(call.name, finalArgs);
                  toolResults.push({
                    type: "function_result",
                    call_id: call.id,
                    name: call.name,
                    result: JSON.stringify(result),
                  });
                }
                currentInput = toolResults;
                didToolCall = true;
              }

              break;
            } catch (err) {
              lastError = err;
              const msg = err instanceof Error ? err.message : String(err);

              if (!emittedDelta && latestInteractionId && /not found|expired|404|400/i.test(msg)) {
                latestInteractionId = undefined;
                idx -= 1;
                continue;
              }

              const isRetryable =
                !emittedDelta &&
                (msg.includes("503") ||
                  msg.includes("429") ||
                  /fetch failed|hang up|ECONNRESET|ETIMEDOUT/i.test(msg));
              if (!isRetryable || hop > 0 || idx === candidateModels.length - 1) {
                throw err;
              }
              await new Promise((r) => setTimeout(r, 200));
            }
          }

          if (didToolCall) {
            continue;
          }

          const finalText = accumulatedReply.trim();
          const userLog =
            message ||
            (attachments.length > 0
              ? `[Media: ${attachments.map((a) => a.name || a.kind).join(", ")}]`
              : "");
          if (finalText) {
            appendConversationTurn(
              userLog,
              finalText,
              latestInteractionId ?? null,
              usedTools
            );
            void extractFactsFromTurn(userLog, finalText);
          }

          send({
            type: "done",
            interactionId: latestInteractionId,
            model: activeModel,
          });
          break;
        }

        if (!accumulatedReply && lastError) {
          throw lastError;
        }
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "Gemini request failed.";
        send({ type: "error", error: errorMessage });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
