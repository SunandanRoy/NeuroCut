// Stage 3 LLM co-pilot. Gemini free tier -> Groq free tier (on 429/5xx) ->
// deterministic rules. Receives ONLY flagged events + 3-line context (<50 KB).
import { NextResponse } from "next/server";
import {
  MAX_BODY_BYTES,
  buildPrompt,
  parseCards,
  ruleBasedCards,
  validateRequest,
} from "@/lib/diagnose";
import type { DiagnoseRequest, DiagnoseResponse, FixCard } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 30;

class RetryableError extends Error {}

async function callGemini(prompt: string, key: string): Promise<string> {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 1500, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(20_000),
    },
  );
  if (res.status === 429 || res.status >= 500) throw new RetryableError(`gemini ${res.status}`);
  if (!res.ok) throw new Error(`gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = await res.json();
  const text = json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("");
  if (!text) throw new RetryableError("gemini empty response");
  return text;
}

async function callGroq(prompt: string, key: string): Promise<string> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.4,
      max_tokens: 1500,
      response_format: { type: "json_object" },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`groq ${res.status}`);
  const json = await res.json();
  return json?.choices?.[0]?.message?.content ?? "";
}

function merge(req: DiagnoseRequest, llm: FixCard[]): FixCard[] {
  // Any event the LLM skipped still gets a rule-based card.
  const got = new Map(llm.map((c) => [c.event_id, c]));
  return ruleBasedCards(req).map((r) => got.get(r.event_id) ?? r);
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Payload too large (limit 50 KB)." }, { status: 413 });
  }
  let req: DiagnoseRequest;
  try {
    req = validateRequest(JSON.parse(raw));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }

  const prompt = buildPrompt(req);
  const gemini = process.env.GEMINI_API_KEY;
  const groq = process.env.GROQ_API_KEY;
  const respond = (body: DiagnoseResponse) => NextResponse.json(body);

  if (gemini) {
    try {
      return respond({ provider: "gemini", cards: merge(req, parseCards(await callGemini(prompt, gemini), req)) });
    } catch (e) {
      console.warn("[diagnose] gemini failed:", (e as Error).message);
      if (!(e instanceof RetryableError) && !groq) {
        return respond({ provider: "rules", cards: ruleBasedCards(req) });
      }
    }
  }
  if (groq) {
    try {
      return respond({ provider: "groq", cards: merge(req, parseCards(await callGroq(prompt, groq), req)) });
    } catch (e) {
      console.warn("[diagnose] groq failed:", (e as Error).message);
    }
  }
  return respond({ provider: "rules", cards: ruleBasedCards(req) });
}
