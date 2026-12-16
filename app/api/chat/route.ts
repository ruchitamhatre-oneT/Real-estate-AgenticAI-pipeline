import { currentUser } from "@/lib/session";
import { answer, chatFailure, type Message, type Update } from "@/lib/ai/chat";
import { provider } from "@/lib/ai/provider";
import { quickAnswer } from "@/lib/ai/quick";

let windowEnd = 0;
let requests = 0;

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user || user.portfolio !== "demo") return new Response("Sign in required.", { status: 401 });
  if (req.headers.get("content-type") !== "application/json" || req.headers.get("origin")?.split("://")[1] !== req.headers.get("host"))
    return new Response("Invalid request.", { status: 403 });
  if (Number(req.headers.get("content-length")) > 64000) return new Response("Message too long.", { status: 413 });
  const body = await req.json().catch(() => null);
  const page = body?.page;
  const messages = body?.messages;
  if (typeof page !== "string" || !/^\/(overview|executive|pre-sales|post-sales|projects(\/[\w.-]{1,80})?)$/.test(page) ||
      !Array.isArray(messages) || messages.length > 9 || messages.at(-1)?.role !== "user" ||
      !messages.every(m => ["user","assistant"].includes(m?.role) && typeof m.content === "string" &&
        m.content.trim() && m.content.length <= (m.role === "user" ? 1500 : 5000)))
    return new Response("Check your message length or start a new chat.", { status: 400 });
  const quick = await quickAnswer(messages.at(-1).content, page);
  if (quick) {
    const events: Update[] = [{ direct: true, links: quick.links }, { text: quick.text },
      { source: quick.source, sample: quick.sample }, { done: true }];
    return new Response(events.map(e => JSON.stringify(e) + "\n").join(""), {
      headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
    });
  }
  const config = provider();
  if (!config) return new Response("Set AI_PROVIDER to gemini or openai.", { status: 503 });
  const apiKey = process.env[config.key]?.trim();
  if (!apiKey) return new Response("Set " + config.key + " on the server and restart Con-dash.", { status: 503 });
  if (Date.now() >= windowEnd) { windowEnd = Date.now() + 60000; requests = 0; }
  if (++requests > 12) return new Response("Please wait a minute before asking again.", { status: 429 });
  const history: Message[] = messages.map(({ role, content }) => ({ role, content }));
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (update: Update) => controller.enqueue(encoder.encode(JSON.stringify(update) + "\n"));
      try {
        for await (const update of answer(history, page, req.signal, config, apiKey)) send(update);
      } catch (error) {
        if (!req.signal.aborted) send({ error: chatFailure(error, config.name) });
      } finally {
        if (!req.signal.aborted) controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
}
