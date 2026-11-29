import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ApiError, request } from "../../lib/api";
import { operationId, write } from "./api";
import { useAction } from "./ui";

type Message = { id: string; text: string; at: string; senderName: string; own: boolean; readAt: string | null };
type Conversation = { items: Message[]; peerOnline: boolean; canSend: boolean; revision: string };
const viewing = () => document.visibilityState === "visible" && document.hasFocus();
const timeFormat = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function useAppointmentActivity(reload: () => void) {
  useEffect(() => {
    const controller = new AbortController();
    let lastPulse = 0;
    const heartbeat = () => {
      if (!viewing() || Date.now() - lastPulse < 1000) return;
      lastPulse = Date.now();
      void request("/appointments/presence", { method: "POST", signal: controller.signal }).catch(() => {});
    };
    const refresh = () => {
      if (document.visibilityState === "visible") reload();
    };
    const resume = () => { heartbeat(); refresh(); };
    heartbeat();
    const presenceTimer = window.setInterval(heartbeat, 25_000);
    const inboxTimer = window.setInterval(refresh, 6000);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      controller.abort();
      window.clearInterval(presenceTimer);
      window.clearInterval(inboxTimer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [reload]);
}

function useConversation(path: string, onChange: () => void) {
  const [snapshot, setSnapshot] = useState<Conversation | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let current: Conversation | null = null;
    let retry: number | undefined;
    async function connect() {
      try {
        while (!signal.aborted) {
          const latest = await request<Conversation>(path, { signal });
          if (signal.aborted) break;
          if (current?.revision !== latest.revision) {
            if (current) onChange();
            current = latest;
            setSnapshot(latest);
          }
          setError("");
          const updates = `${path}/updates?since=${encodeURIComponent(latest.revision)}`;
          let changed = false;
          while (!signal.aborted && !changed) {
            ({ changed } = await request<{ changed: boolean }>(updates, { signal }));
          }
        }
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof ApiError && [401, 403, 404].includes(cause.status)) {
          setSnapshot(null);
          setError("当前会话无法访问，请返回预约列表。");
          return;
        }
        setError("连接暂时中断，正在重连…");
        retry = window.setTimeout(() => void connect(), 2000);
      }
    }
    void connect();
    return () => { controller.abort(); window.clearTimeout(retry); };
  }, [path, onChange]);
  return { snapshot, error };
}

export function AppointmentChat({ id, peerName, onChange }: { id: string; peerName: string; onChange: () => void }) {
  const path = `/appointments/${id}/messages`;
  const { snapshot, error } = useConversation(path, onChange);
  const [draft, setDraft] = useState("");
  const send = useAction(onChange);
  const requestId = useRef(operationId());
  const thread = useRef<HTMLDivElement>(null);
  const stayAtBottom = useRef(true);
  const lastMessage = snapshot?.items.at(-1)?.id;

  useLayoutEffect(() => {
    if (thread.current && stayAtBottom.current) thread.current.scrollTop = thread.current.scrollHeight;
  }, [lastMessage]);

  useEffect(() => {
    const box = thread.current;
    if (!box || !snapshot || !snapshot.items.some(message => !message.own && !message.readAt)) return;
    const controller = new AbortController();
    const visible = new Set<string>();
    const sent = new Set<string>();
    let inFlight = false;
    let retry: number | undefined;
    function markVisible() {
      if (controller.signal.aborted || !viewing() || inFlight) return;
      const ids = [...visible].filter(id => !sent.has(id)).slice(0, 50);
      if (!ids.length) return;
      inFlight = true;
      void request(`${path}/read`, { method: "PATCH", body: JSON.stringify({ ids }), signal: controller.signal })
        .then(() => {
          ids.forEach(id => sent.add(id));
          inFlight = false;
          markVisible();
        })
        .catch(() => {
          inFlight = false;
          if (!controller.signal.aborted) {
            window.clearTimeout(retry);
            retry = window.setTimeout(markVisible, 2000);
          }
        });
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.unreadId;
        if (!id) continue;
        if (entry.isIntersecting && entry.intersectionRatio > 0) visible.add(id);
        else visible.delete(id);
      }
      markVisible();
    }, { threshold: [0, 0.01] });
    box.querySelectorAll("[data-unread-id]").forEach(element => observer.observe(element));
    window.addEventListener("focus", markVisible);
    document.addEventListener("visibilitychange", markVisible);
    return () => {
      controller.abort();
      observer.disconnect();
      window.clearTimeout(retry);
      window.removeEventListener("focus", markVisible);
      document.removeEventListener("visibilitychange", markVisible);
    };
  }, [path, snapshot]);

  return <section id={`appointment-chat-${id}`} className="c-appointment-chat" aria-label={`与${peerName}的预约对话`}>
    <header className="c-chat-header"><strong>{peerName}</strong>
      <span className={snapshot?.peerOnline && !error ? "c-chat-online" : ""}>
        {error ? "在线状态暂不可用" : !snapshot ? "正在连接…" : !snapshot.canSend ? "历史对话" : snapshot.peerOnline ? "工作台在线" : "可留言"}
      </span>
    </header>
    {error && <p role="status" className="c-chat-status">{error}</p>}
    <div className="c-chat-thread" ref={thread} role="log" aria-label="预约消息记录" tabIndex={0}
      onScroll={event => { const box = event.currentTarget; stayAtBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 40; }}>
      {snapshot?.items.length === 0 && <p className="c-chat-status">可以在这里沟通时间、材料或到访安排。</p>}
      {snapshot?.items.map(message => <div key={message.id}
        className={`c-chat-message${message.own ? " is-own" : ""}`}
        data-unread-id={!message.own && !message.readAt ? message.id : undefined}>
        <small>{message.own ? "我" : message.senderName} · {timeFormat.format(new Date(message.at))}</small>
        <p>{message.text}</p>
        {message.own && <small>{message.readAt ? "已读" : "已发送"}</small>}
      </div>)}
    </div>
    {snapshot?.canSend && <form className="c-chat-composer" onSubmit={event => {
      event.preventDefault();
      if (!draft.trim()) return;
      void send.run(() => write(path, { text: draft, requestId: requestId.current }), "消息已发送", () => {
        setDraft("");
        requestId.current = operationId();
        stayAtBottom.current = true;
      });
    }}>
      <label>消息<textarea className="c-input" value={draft} rows={2} maxLength={2000} disabled={send.busy}
        placeholder="输入预约相关消息" onChange={event => { setDraft(event.target.value); requestId.current = operationId(); }} /></label>
      <button type="submit" className="c-primary" disabled={!draft.trim() || send.busy}>发送</button>
      {send.feedback}
    </form>}
  </section>;
}
