"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Sparkles, Trash2, X, Square } from "lucide-react";
import type { Message, Update } from "@/lib/ai/chat";

type Turn = Message & { sources?: string[]; error?: string; links?: string[] };

export default function ChatPanel({ path, providerName }: { path: string; providerName: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const feed = useRef<HTMLDivElement>(null);
  const pending = useRef<AbortController | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const project = path.split("/")[2];
  const context = project ? "Project " + project : path.slice(1).replace("-", " ");
  const starter = project ? "Compare planned and actual progress for this project." :
    path === "/pre-sales" ? "Summarize inventory and booking trends." :
    path === "/post-sales" ? "How much is outstanding by ageing bucket?" :
    path === "/executive" ? "Summarize our latest cash position." : "Which projects are delayed?";

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { if (feed.current) feed.current.scrollTop = feed.current.scrollHeight; }, [turns]);

  async function ask(value: string) {
    if (!value.trim() || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const question: Turn = { role: "user", content: value.trim() };
    const history = [...turns, question];
    const reply: Turn = { role: "assistant", content: "", sources: [] };
    const render = () => setTurns([...history, { ...reply }]);
    setBusy(true);
    setDraft("");
    render();
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ page: path, messages: history.filter(t => !t.error && t.content).slice(-9)
          .map(t => ({ role: t.role, content: t.content.slice(0, 5000) })) }),
      });
      if (response.status === 401) { location.assign("/login"); return; }
      if (!response.ok || !response.body) {
        reply.error = response.status === 500 ? "Chat is temporarily unavailable." : (await response.text()).slice(0, 220);
        return;
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) { reply.error = "The connection ended early."; break; }
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const update: Update = JSON.parse(line);
          if ("done" in update) return;
          if ("error" in update) { reply.error = update.error; return; }
          if ("direct" in update) reply.links = update.links;
          if ("text" in update) reply.content += update.text;
          if ("source" in update) reply.sources = [...new Set([...reply.sources!, (update.sample ? "Sample data · " : "") + update.source])];
          render();
        }
      }
    } catch {
      reply.error = controller.signal.aborted ? "Response stopped." : "Connection failed. Please try again.";
    } finally {
      render();
      pending.current = null;
      setBusy(false);
      input.current?.focus();
    }
  }

  return <>
    <button className="ask-ai" onClick={() => { dialog.current?.showModal(); input.current?.focus(); }}><Sparkles size={16}/> Ask AI</button>
    <dialog className="assistant" ref={dialog} aria-label="Con-dash AI">
      <div className="chat-heading">
        <Sparkles size={20} color="#83b1ff"/><strong>AI Agent</strong>
        <span>{context}</span>
        <button className="chat-icon" disabled={busy || !turns.length} title="Clear conversation" aria-label="Clear conversation" onClick={() => setTurns([])}><Trash2 size={17}/></button>
        <button className="chat-icon" aria-label="Close chat" onClick={() => dialog.current?.close()}><X size={20}/></button>
      </div>
      <div className="chat-feed" ref={feed} role="log">
        {!turns.length && <div className="chat-empty">
          <Sparkles size={30} color="#83b1ff"/>
          <h2>What would you like to know?</h2>
          <p>Choose a quick answer from dashboard data or type a question for the AI agent.</p>
          {[starter, project === "P16" ? "Which tasks need attention?" : "Compare project costs against budgets.", project === "P16" ? "Why is this project at risk?" : "What is our collection rate?"].map(q =>
            <button key={q} onClick={() => ask(q)}>{q}</button>)}
        </div>}
        {turns.map((t, i) => <div key={i} className={t.role === "user" ? "chat-turn user" : "chat-turn"}>
          {t.role === "assistant" && <strong>{t.links ? "Dashboard answer" : "Con-dash AI"}</strong>}
          {t.content || (!t.error && "Checking dashboard data…")}
          {t.error && <div role="alert">{t.error}</div>}
          {!!t.links?.length && <div className="chat-projects">{t.links.map(id =>
            <a key={id} href={"/projects/" + encodeURIComponent(id)}>Open {id} ↗</a>)}</div>}
          {!!t.sources?.length && <small>Sources · {t.sources.join(" · ")}</small>}
        </div>)}
      </div>
      <form className="composer" onSubmit={e => { e.preventDefault(); void ask(draft); }}>
        <textarea ref={input} aria-label="Ask a question" rows={2} placeholder="Ask about your dashboard…" maxLength={1500}
          value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); }
          }}/>
        {busy ? <button type="button" aria-label="Stop response" onClick={() => pending.current?.abort()}><Square size={14}/></button> :
          <button disabled={!draft.trim()} aria-label="Send message"><ArrowUp size={19}/></button>}
      </form>
      <small className="chat-note">Quick answers use dashboard data. AI questions send recent chat and selected metrics to {providerName}. Use approved demo data only.</small>
    </dialog>
  </>;
}
