import { createRequestId } from '../../lib/requestId'
import "./trial-feedback.css";
import { useEffect, useRef, useState } from "react";
import { request } from "../../lib/api";

export function TrialFeedback({
  tokenKey = "zhihui_token",
}: {
  tokenKey?: string;
}) {
  const [open, setOpen] = useState(false),
    [type, setType] = useState("problem"),
    [description, setDescription] = useState(""),
    [rating, setRating] = useState(3),
    [taskCompleted, setTaskCompleted] = useState("yes"),
    [durationMinutes, setDurationMinutes] = useState(5),
    [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const key = useRef(createRequestId());
  const authHeaders = () => ({
    Authorization: "Bearer " + (localStorage.getItem(tokenKey) || ""),
  });
  useEffect(() => {
    request<{ enabled: boolean }>("/trial/status", {
      headers: authHeaders(),
    })
      .then((result) => setEnabled(result.enabled))
      .catch(() => setEnabled(false));
  }, [tokenKey]);
  if (!enabled) return null;
  return (
    <div className="trial-feedback">
      <p>试用测试系统，<span>非学校正式办理入口</span></p>
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        试用反馈
      </button>
      {open && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            setMessage("");
            void request("/trial/feedback", {
              method: "POST",
              headers: {
                Authorization:
                  "Bearer " + (localStorage.getItem(tokenKey) || ""),
              },
              body: JSON.stringify({
                type,
                description,
                rating,
                taskCompleted,
                durationMinutes,
                pagePath: window.location.pathname,
                requestId: key.current,
              }),
            })
              .then(() => {
                setMessage("反馈已提交");
                setDescription("");
                key.current = createRequestId();
              })
              .catch((e) => setMessage(e.message || "提交失败"))
              .finally(() => setBusy(false));
          }}
        >
          <label>
            反馈类型
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                key.current = createRequestId();
              }}
            >
              <option value="problem">问题</option>
              <option value="suggestion">建议</option>
              <option value="other">其他</option>
            </select>
          </label>
          <label>
            体验评分
            <select
              value={rating}
              onChange={(e) => {
                setRating(Number(e.target.value));
                key.current = createRequestId();
              }}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n} 分
                </option>
              ))}
            </select>
          </label>
          <label>
            任务是否完成
            <select
              value={taskCompleted}
              onChange={(e) => {
                setTaskCompleted(e.target.value);
                key.current = createRequestId();
              }}
            >
              <option value="yes">已完成</option>
              <option value="partial">部分完成</option>
              <option value="no">未完成</option>
            </select>
          </label>
          <label>
            完成耗时（分钟）
            <input
              type="number"
              min={1}
              max={240}
              required
              value={durationMinutes}
              onChange={(e) => {
                setDurationMinutes(Number(e.target.value));
                key.current = createRequestId();
              }}
            />
          </label>
          <label>
            描述
            <textarea
              required
              maxLength={2000}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                key.current = createRequestId();
              }}
            />
          </label>
          <button disabled={busy}>提交反馈</button>
          <p role="status">{message}</p>
        </form>
      )}
    </div>
  );
}
