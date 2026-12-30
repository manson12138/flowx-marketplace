// client.modules/run-monitor.js
import { createElement as h, useState, useEffect, useRef } from "react";

// client.modules/http.js
async function request(path, body, signal) {
  const timeout = AbortSignal.timeout(path === "project/preview" ? 33e4 : ["docmost/connect", "docmost/restore"].includes(path) ? 13e4 : 6e4);
  const response = await fetch("/api/workshop/" + path, {
    method: body === void 0 ? "GET" : "POST",
    ...body === void 0 ? {} : { body, headers: { "content-type": "application/json" } },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw Error(data?.error?.message || "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u91CD\u8BD5 \xB7 " + response.status);
  }
  return response.json();
}
function api(path, values = {}) {
  return request(path + "?" + new URLSearchParams(values));
}
var digest = async (bytes) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (n) => n.toString(16).padStart(2, "0")).join("");
async function post(path, values, options = {}) {
  const text = JSON.stringify(values);
  const send2 = (route, data) => request(route, JSON.stringify(data), options.signal);
  if (text.length < 1024 * 1024 || !["capture/finish", "design/import", "design/patch"].includes(path)) return request(path, text, options.signal);
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > 66 * 1024 * 1024) throw Error("\u8D44\u6599\u5305\u8FC7\u5927\uFF0C\u8BF7\u6309\u6D41\u7A0B\u62C6\u5206");
  const hash = await digest(bytes);
  const { partSize, next } = await send2("upload/start", { path, digest: hash, size: bytes.length });
  for (let i = next; i * partSize < bytes.length; i++) {
    const part = bytes.subarray(i * partSize, (i + 1) * partSize);
    let data = "";
    for (let j = 0; j < part.length; j += 8192) data += String.fromCharCode(...part.subarray(j, j + 8192));
    await send2("upload/part", { digest: hash, index: i, data: btoa(data), checksum: await digest(part) });
    await options.onProgress?.(Math.min(100, Math.floor(100 * (i + 1) * partSize / bytes.length)));
  }
  return send2(path, { uploadDigest: hash });
}

// client.modules/run-monitor.js
var labels = {
  failed: "\u5931\u8D25",
  completed: "\u5B8C\u6210",
  running: "\u6267\u884C\u4E2D",
  waiting: "\u7B49\u5F85\u4E2D",
  retry_wait: "\u7B49\u5F85\u91CD\u8BD5",
  interrupted: "\u5DF2\u4E2D\u65AD",
  pending: "\u672A\u6267\u884C",
  cancelled: "\u5DF2\u53D6\u6D88",
  stopped: "\u5DF2\u505C\u6B62",
  handled: "\u5F02\u5E38\u5DF2\u5904\u7406"
};
var active = (status) => ["running", "waiting", "retry_wait", "interrupted"].includes(status);
var duration = (ms) => ms < 1e3 ? ms + " ms" : ms < 6e4 ? (ms / 1e3).toFixed(1) + " \u79D2" : Math.floor(ms / 6e4) + " \u5206 " + Math.floor(ms % 6e4 / 1e3) + " \u79D2";
var time = (v) => new Date(v).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
var button = (text, onClick, disabled = false) => h("button", { type: "button", onClick, disabled }, text);
var badge = (state) => h("span", { className: "rm-state", "data-state": state }, labels[state] || state);
var css = `
.rm-panel,.rm-toast{--rm-line:var(--fx-border,light-dark(#d8dfe3,#39414a));--rm-soft:light-dark(#eff9f7,#193432);--rm-tint:light-dark(#047361,#78dcc7);--rm-bad:light-dark(#a13821,#ffae97);--rm-muted:light-dark(#5b6876,#afb9c5);background:var(--fx-card,light-dark(white,#1c2026));color:var(--fx-ink,light-dark(#172333,#eff4f7));border:1px solid var(--rm-line);font:14px/1.55 system-ui,sans-serif;border-radius:16px;box-shadow:0 20px 60px #0003;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.rm-panel{width:min(1040px,96vw);height:min(770px,92dvh);max-width:96vw;max-height:94dvh;padding:0;overflow:hidden;box-sizing:border-box}
.rm-panel[open]{display:flex;flex-direction:column}.rm-panel::backdrop{background:#060d185e}
.rm-panel *,.rm-toast *{box-sizing:border-box}
.rm-panel .rm-bar,.rm-toast .rm-bar{display:flex;gap:9px;align-items:center;flex-wrap:wrap}
.rm-panel .rm-head{padding:14px 18px;border-bottom:1px solid var(--rm-line)}
.rm-panel .rm-main{display:grid;grid-template-columns:minmax(255px,33%) minmax(0,1fr);grid-template-rows:minmax(0,1fr);flex:1;min-height:0}
.rm-panel .rm-left{min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--rm-line)}
.rm-panel .rm-scroll{overflow:auto;min-height:0;overscroll-behavior:contain;scrollbar-gutter:stable;flex:1;padding:10px}
.rm-panel .rm-detail{padding:18px 22px}
.rm-panel .rm-cell{padding:12px 0;border-bottom:1px solid var(--rm-line)}
.rm-panel .rm-fill,.rm-toast .rm-fill{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rm-panel .rm-muted,.rm-toast .rm-muted{color:var(--rm-muted);font-size:12px}
.rm-panel .rm-state{font-size:12px;color:var(--rm-muted)}
.rm-panel [data-state=completed],.rm-panel [data-state=running]{color:var(--rm-tint)}
.rm-panel [data-state=failed],.rm-panel [data-state=interrupted],.rm-panel .rm-error,.rm-toast strong{color:var(--rm-bad)}
.rm-panel button,.rm-panel input,.rm-panel select,.rm-toast button{white-space:nowrap;border:1px solid var(--rm-line);border-radius:8px;padding:6px 10px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.rm-panel button:hover,.rm-toast button:hover,.rm-panel .rm-run[aria-pressed=true]{border-color:var(--rm-tint);color:var(--rm-tint);background:var(--rm-soft)}
.rm-panel button:disabled{opacity:.5;cursor:default}
.rm-panel .rm-run{display:block;width:100%;text-align:left;border-color:transparent;margin:0 0 5px;height:90px;overflow-anchor:none}
.rm-panel .rm-run>span{display:flex;gap:8px;align-items:center}
.rm-panel .rm-box{border-radius:10px;padding:12px 14px;background:var(--rm-soft);margin:14px 0}
.rm-panel .rm-problem{background:color-mix(in srgb,var(--rm-bad) 9%,transparent)}
.rm-panel .rm-pages{padding:10px;justify-content:space-between;border-top:1px solid var(--rm-line)}
.rm-panel .rm-box .rm-bar{margin-top:8px}
.rm-panel .rm-detail summary{cursor:pointer}
.rm-toast{position:fixed;left:18px;bottom:18px;width:min(380px,90vw);z-index:43;padding:14px;box-sizing:border-box}
@media(max-width:720px){.rm-panel .rm-main{grid-template-columns:minmax(0,1fr);grid-template-rows:32% minmax(0,1fr)}.rm-panel .rm-left{border-bottom:1px solid var(--rm-line);border-right:0}.rm-panel .rm-head,.rm-panel .rm-detail,.rm-panel .rm-pages{padding:8px 10px}.rm-panel .rm-subtitle{display:none}}
`;
function Reuse({ run }) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [copy, setCopy] = useState(null);
  const c = run.capture;
  if (!c) return null;
  if (c.error) return h("div", { className: "rm-box" }, "\u6682\u4E0D\u53EF\u590D\u7528 \xB7 " + c.error);
  async function create(development) {
    if (!window.confirm("\u4E3A\u300C" + c.name + "\u300Dr" + c.revision + " \u65B0\u5EFA\u624B\u52A8\u753B\u5E03\uFF1F" + (c.session ? "\u6CBF\u7528\u8BE5\u6B21 Codex \u4F1A\u8BDD\uFF08\u5C3E\u53F7 " + c.session + "\uFF09\u3002" : "\u4F7F\u7528\u7ED1\u5B9A\u7684 Flowx Agent\u3002") + (development ? "\u6267\u884C\u7814\u53D1\u4EFB\u52A1\u65F6\u9700\u8981\u786E\u8BA4\u8BA1\u5212\u3002" : "\u4EC5\u751F\u6210 UI Spec\u3002") + "\u521B\u5EFA\u540E\u4E0D\u4F1A\u542F\u52A8\u3002")) return;
    setBusy(true);
    fail("");
    try {
      setCopy(await post("monitor/reuse", { runId: run.runId, revision: run.revision, development }));
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return h(
    "div",
    { className: "rm-box" },
    h("strong", null, "\u5386\u53F2\u91C7\u96C6 \xB7 " + c.designs + " \u5F20\u8BBE\u8BA1\u7A3F \xB7 " + c.originals + " \u5F20\u539F\u56FE"),
    h("div", null, c.name + " \xB7 r" + c.revision + (c.session ? " \xB7 Codex \u2026" + c.session : " \xB7 Flowx Agent")),
    c.reviews.map((msg, i) => h("div", { key: i, className: "rm-muted" }, msg)),
    c.available && h(
      "div",
      null,
      h("div", { className: "rm-muted" }, "\u8DF3\u8FC7\u9700\u6C42\u5BFC\u5165\u548C Figma \u91C7\u96C6\uFF0C\u53E6\u5EFA\u624B\u52A8\u753B\u5E03\u3002\u539F\u753B\u5E03\u4FDD\u6301\u4E0D\u53D8\u3002"),
      h(
        "div",
        { className: "rm-bar" },
        button("\u590D\u7528\u5E76\u65B0\u5EFA\u89C4\u683C\u753B\u5E03", () => create(false), busy),
        c.session && button("\u590D\u7528\u5E76\u65B0\u5EFA\u7814\u53D1\u753B\u5E03", () => create(true), busy)
      ),
      copy && h("div", { role: "status" }, "\u8BF7\u5728 Flowx \u5DE5\u4F5C\u6D41\u5217\u8868\u6253\u5F00\u300C" + copy.title + "\u300D\u3002\u753B\u5E03\u672A\u542F\u52A8\u3002"),
      error && h("div", { role: "alert", className: "rm-error" }, error)
    )
  );
}
function Recovery({ run, jump }) {
  const [picker, pick] = useState(false);
  const [busy, working] = useState(false);
  const [query, search] = useState("");
  const [choices2, list] = useState([]);
  const [cursor, more] = useState("");
  const [session, choose] = useState("");
  const [error, fail] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const plan = run.recovery;
  async function load(after = "") {
    working(true);
    fail("");
    pick(true);
    try {
      const res = await fetch("/api/apps/workshop/options", {
        method: "POST",
        headers: { "content-type": "application/json", "x-flowx-apps": "1" },
        body: JSON.stringify({ field: "threadId", search: query, cursor: after }),
        signal: AbortSignal.timeout(3e4)
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error?.message || "\u672A\u80FD\u52A0\u8F7D\u4F1A\u8BDD");
      list((old) => after ? [...old, ...data.items] : data.items);
      more(data.nextCursor || "");
      if (!after) choose("");
      if (!data.items.length) fail(data.warning || "\u6CA1\u6709\u5339\u914D\u7684\u4F1A\u8BDD\u3002");
    } catch (e) {
      fail(e.message);
    } finally {
      working(false);
    }
  }
  async function resume(threadId) {
    working(true);
    fail("");
    const body = { runId: run.runId, token: plan.token, ...threadId ? { threadId } : {} };
    try {
      const info = await post("monitor/continue", body);
      const cp = info.preview;
      const question = [
        "\u4ECE\u300C" + plan.step + "\u300D\u7EE7\u7EED\uFF1F" + (run.status === "interrupted" ? "\u5C06\u7EE7\u7EED\u539F\u8FD0\u884C\u3002" : "\u5C06\u521B\u5EFA\u4E00\u6B21\u5173\u8054\u8FD0\u884C\u3002"),
        info.projectName,
        info.projectPath,
        plan.reuse.length ? "\u590D\u7528\u5DF2\u5B8C\u6210\u7684" + plan.reuse.join("\u3001") : "",
        info.thread ? "Codex \u4F1A\u8BDD \u2026" + info.thread + " \u5C06\u63A5\u6536\u7814\u53D1\u8D44\u6599\u3002\u82E5\u5DF2\u88AB\u5360\u7528\uFF0C\u5C06\u5C1D\u8BD5\u5728\u72EC\u7ACB\u5206\u652F\u4E2D\u7EE7\u7EED\u3002" : "",
        cp ? "\u7814\u53D1\u65AD\u70B9\u5DF2\u6838\u5BF9 " + cp.saved + "/" + cp.total + " \u9879\u3002" : "",
        cp?.pending ? "\u5F85\u6838\u5B9E\u7684\u64CD\u4F5C\u53EF\u80FD\u518D\u6B21\u6267\u884C \xB7 " + cp.pending : "",
        cp?.changed?.length ? "\u8BF7\u6838\u5BF9\u5DF2\u4FEE\u6539\u7684\u6587\u4EF6\n" + cp.changed.join("\n") : "",
        info.auto ? "\u81EA\u52A8\u5B9E\u65BD\u5DF2\u5F00\u542F\uFF0C\u540E\u7EED\u53EF\u80FD\u76F4\u63A5\u5199\u5165\u5DE5\u7A0B\u5E76\u6267\u884C\u6784\u5EFA\u548C\u6D4B\u8BD5\u3002" : ""
      ].filter(Boolean).join("\n");
      if (!mounted.current || !window.confirm(question)) return;
      const next = await post("monitor/continue", { ...body, proof: info.proof });
      if (mounted.current) jump(next.runId);
    } catch (e) {
      fail(e.message);
    } finally {
      working(false);
    }
  }
  return h(
    "div",
    null,
    (run.parent || run.child) && h(
      "div",
      { className: "rm-bar" },
      run.parent && button("\u67E5\u770B\u6765\u6E90\u8FD0\u884C", () => jump(run.parent)),
      run.child && button("\u67E5\u770B\u63A5\u7EED\u8FD0\u884C", () => jump(run.child))
    ),
    run.session && h("div", { className: "rm-muted" }, "\u63A5\u7EED\u4F1A\u8BDD \u2026" + run.session),
    run.recoveryError && h("div", { className: "rm-muted" }, run.recoveryError),
    plan && h(
      "div",
      { className: "rm-box" },
      h("strong", null, "\u7EE7\u7EED\u6267\u884C \xB7 " + plan.step),
      h("div", { className: "rm-muted" }, (plan.reuse.length ? "\u590D\u7528 " + plan.reuse.join("\u3001") + "\u3002" : "") + (plan.session ? "\u4F1A\u8BDD \u2026" + plan.session + "\uFF0C\u5360\u7528\u65F6\u81EA\u52A8\u521B\u5EFA\u5206\u652F\u3002" : "") + (plan.auto ? "\u540E\u7EED\u81EA\u52A8\u5B9E\u65BD\u3002" : "")),
      h(
        "div",
        { className: "rm-bar" },
        button(run.status === "interrupted" ? "\u4ECE\u65AD\u70B9\u7EE7\u7EED" : "\u4ECE\u5931\u8D25\u8282\u70B9\u7EE7\u7EED", () => resume(), busy),
        plan.canSwitch && button(picker ? "\u6536\u8D77\u4F1A\u8BDD" : "\u4FEE\u6539\u4F1A\u8BDD\u540E\u7EE7\u7EED", () => picker ? pick(false) : load(), busy)
      ),
      picker && h(
        "div",
        null,
        h(
          "div",
          { className: "rm-bar" },
          h("input", {
            type: "search",
            className: "rm-fill",
            "aria-label": "\u641C\u7D22\u684C\u9762\u4F1A\u8BDD",
            value: query,
            disabled: busy,
            placeholder: "\u6309\u4F1A\u8BDD\u6807\u9898\u641C\u7D22",
            onChange: (e) => {
              search(e.target.value);
              choose("");
              list([]);
              more("");
            },
            onKeyDown: (e) => {
              if (e.key === "Enter" && !busy) void load();
            }
          }),
          button("\u641C\u7D22", () => load(), busy)
        ),
        h(
          "div",
          { className: "rm-bar" },
          h(
            "select",
            { className: "rm-fill", "aria-label": "\u9009\u62E9 Codex \u4F1A\u8BDD", value: session, disabled: busy, onChange: (e) => choose(e.target.value) },
            h("option", { value: "" }, "\u8BF7\u9009\u62E9\u684C\u9762\u4F1A\u8BDD"),
            choices2.map((t) => h("option", { key: t.value, value: t.value }, t.label + " \xB7 \u2026" + t.value.slice(-8)))
          ),
          cursor && button("\u66F4\u591A", () => load(cursor), busy)
        ),
        h("div", { className: "rm-muted" }, choices2.find((t) => t.value === session)?.description || "\u4EC5\u4FEE\u6539\u672C\u6B21\u63A5\u7EED\u4F7F\u7528\u7684\u4F1A\u8BDD\uFF0C\u4FDD\u7559\u753B\u5E03\u914D\u7F6E\u3002"),
        button("\u4F7F\u7528\u6240\u9009\u4F1A\u8BDD\u7EE7\u7EED", () => resume(session), busy || !session)
      ),
      busy && h("div", { role: "status" }, "\u6B63\u5728\u6838\u5BF9\uFF0C\u8BF7\u7A0D\u5019\u2026"),
      error && h("div", { role: "alert", className: "rm-error" }, error)
    )
  );
}
function Detail({ run, jump }) {
  return h(
    "div",
    null,
    h("div", { className: "rm-bar" }, h("strong", { className: "rm-fill", title: run.title }, run.title), badge(run.status), duration(run.duration)),
    h("div", { className: "rm-muted" }, "\u8FD0\u884C " + run.runId),
    h("div", { className: "rm-muted" }, "\u753B\u5E03 " + run.definitionId + " \xB7 \u8FD0\u884C\u7248\u672C " + run.revision.slice(0, 10)),
    run.current && h("div", { className: "rm-box" }, run.current),
    (run.message || run.hint) && h(
      "div",
      { className: "rm-box rm-problem" },
      h("strong", { className: "rm-error" }, (labels[run.status] || run.status) + (run.focus ? " \xB7 " + run.focus + "\uFF08" + run.focusId + "\uFF09" : "")),
      h("div", null, run.message),
      h("div", null, run.hint)
    ),
    h(Recovery, { key: run.recovery?.token || run.runId, run, jump }),
    h("div", { className: "rm-cell" }, h("strong", null, "\u8282\u70B9\u8BB0\u5F55 \xB7 \u5DF2\u5B8C\u6210 " + run.completed + " \u6B65")),
    run.steps.map((s) => h(
      "div",
      { key: s.key, className: "rm-cell" },
      h(
        "div",
        { className: "rm-bar" },
        badge(s.state),
        h("b", { className: "rm-fill", title: s.title }, s.title),
        h("span", { className: "rm-muted" }, s.id),
        s.attempt > 1 && h("span", { className: "rm-muted" }, "\u7B2C " + s.attempt + " \u6B21"),
        s.start && h("span", null, duration(s.duration))
      ),
      s.note && h("div", { className: "rm-muted" }, s.note),
      s.message && h("div", { className: "rm-error" }, s.message),
      s.hint && s.id !== run.focusId && h("div", null, s.hint),
      s.raw && h("details", null, h("summary", null, "\u6280\u672F\u4FE1\u606F"), h("code", null, s.raw))
    )),
    h(Reuse, { run })
  );
}
function RunMonitor({ close, initial = "" }) {
  const dialog = useRef(null);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [selected, select] = useState(initial);
  const [refresh, reload] = useState(0);
  const [list, setList] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, fail] = useState("");
  const id = selected || list?.runs[0]?.runId;
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  useEffect(() => {
    let live = true, timer;
    async function update() {
      try {
        const data = await api("monitor/list", { page, filter });
        if (!live) return;
        if (!data.runs.length && page > 0) {
          setPage(page - 1);
          return;
        }
        setList(data);
        fail("");
      } catch (e) {
        if (live) fail(e.message);
      }
      if (live) timer = setTimeout(update, 3e3);
    }
    void update();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [page, filter, refresh]);
  useEffect(() => {
    if (!id) return;
    let live = true, timer;
    async function update() {
      try {
        const data = await api("monitor/detail", { runId: id });
        if (!live) return;
        setDetail(data);
        if (!active(data.status)) return;
      } catch (e) {
        if (live) setDetail((old) => ({ ...old?.runId === id ? old : {}, runId: id, error: e.message }));
      }
      if (live) timer = setTimeout(update, 1500);
    }
    void update();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, refresh]);
  function change(n, f) {
    setPage(n);
    setFilter(f);
    setList(null);
    select("");
    setDetail(null);
  }
  function jump(next) {
    setPage(0);
    setFilter("all");
    select(next);
    setDetail(null);
    reload((n) => n + 1);
  }
  const pages = Math.ceil((list?.total || 0) / 15);
  return h(
    "dialog",
    { ref: dialog, className: "rm-panel", "aria-label": "\u5DE5\u4F5C\u6D41\u8FD0\u884C\u76D1\u63A7", onCancel: close },
    h("style", null, css),
    h(
      "div",
      { className: "rm-head rm-bar" },
      h("b", null, "\u8FD0\u884C\u76D1\u63A7"),
      h("span", { className: "rm-fill rm-muted rm-subtitle" }, "\u542B workshop \u8282\u70B9\u7684\u753B\u5E03 \xB7 \u81EA\u52A8\u5237\u65B0"),
      h(
        "select",
        { "aria-label": "\u8FD0\u884C\u72B6\u6001", value: filter, onChange: (e) => change(0, e.target.value) },
        [["all", "\u5168\u90E8\u8FD0\u884C"], ["active", "\u8FDB\u884C\u4E2D"], ["failed", "\u4EC5\u5931\u8D25"]].map(([value, text]) => h("option", { key: value, value }, text))
      ),
      button("\u5237\u65B0", () => reload((n) => n + 1)),
      button("\u5173\u95ED", close)
    ),
    error && h("div", { role: "alert", className: "rm-error" }, error),
    h(
      "div",
      { className: "rm-main" },
      h(
        "div",
        { className: "rm-left" },
        h(
          "div",
          { className: "rm-scroll", key: filter + page },
          list?.runs.map((r) => h(
            "button",
            { key: r.runId, type: "button", className: "rm-run", "aria-pressed": r.runId === id, onClick: () => select(r.runId) },
            h("span", null, h("b", { className: "rm-fill", title: r.title }, r.title), badge(r.status)),
            h("span", { className: "rm-fill" }, r.focus || "\u7B49\u5F85\u6B65\u9AA4"),
            h("span", { className: "rm-muted" }, time(r.created), " \xB7 ", duration(r.duration))
          )),
          !list?.runs.length && h("div", null, error || (list ? "\u6682\u65E0\u5339\u914D\u7684\u8FD0\u884C" : "\u6B63\u5728\u52A0\u8F7D\u2026"))
        ),
        h(
          "div",
          { className: "rm-pages rm-bar" },
          button("\u4E0A\u4E00\u9875", () => change(page - 1, filter), !page),
          page + 1 + " / " + Math.max(1, pages),
          button("\u4E0B\u4E00\u9875", () => change(page + 1, filter), page + 1 >= pages)
        )
      ),
      h(
        "div",
        { className: "rm-scroll rm-detail", key: id },
        detail?.runId === id && detail?.error && h("div", { role: "alert" }, detail.error),
        id && detail?.runId === id && detail.steps ? h(Detail, { run: detail, jump }) : h("div", null, id ? "\u6B63\u5728\u8BFB\u53D6\u8282\u70B9\u8BB0\u5F55\u2026" : "\u9009\u62E9\u8FD0\u884C\u67E5\u770B\u8282\u70B9")
      )
    )
  );
}
function FailureNotice({ item, open, hide }) {
  return h(
    "div",
    { className: "rm-toast", role: "alert" },
    h("style", null, css),
    h("div", { className: "rm-bar" }, h("strong", { className: "rm-fill" }, "\u5931\u8D25 \xB7 " + (item.focus || item.title)), button("\u5173\u95ED", hide)),
    h("div", null, item.message),
    h("div", { className: "rm-muted" }, item.hint),
    button("\u67E5\u770B\u8282\u70B9\u8BB0\u5F55", open)
  );
}

// client.modules/ai-activity.js
import { createElement as h2, useState as useState2, useEffect as useEffect2 } from "react";
import { createRoot } from "react-dom/client";
var states = {
  running: "\u6267\u884C\u4E2D",
  confirm: "\u5F85\u786E\u8BA4",
  complete: "\u5DF2\u5B8C\u6210",
  completed: "\u5DF2\u5B8C\u6210",
  needs_review: "\u5F85\u9A8C\u6536",
  partial: "\u90E8\u5206\u5B8C\u6210",
  accepted: "\u5DF2\u4EBA\u5DE5\u9A8C\u6536",
  blocked: "\u53D7\u963B",
  failed: "\u5931\u8D25",
  cancelled: "\u5DF2\u505C\u6B62",
  interrupted: "\u5DF2\u4E2D\u65AD"
};
var kind = (job) => job.kind === "spec" ? "\u751F\u6210 UI Spec" : "\u6267\u884C\u7814\u53D1\u4EFB\u52A1";
var time2 = (ms) => {
  const s = Math.floor(Math.max(0, ms) / 1e3);
  return (s >= 60 ? Math.floor(s / 60) + " \u5206 " : "") + s % 60 + " \u79D2";
};
var active2 = (job) => ["running", "confirm"].includes(job.state);
var tone = (job) => ["running", "complete", "completed", "accepted"].includes(job.state) ? "var(--ai-green)" : "var(--ai-warn)";
var action = (text, onClick, disabled) => h2("button", { type: "button", onClick, disabled }, text);
function activityLabel(job, now, offline) {
  if (offline) return "\u8FDB\u5EA6\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u6B63\u5728\u91CD\u8FDE";
  if (!active2(job)) return job.message || states[job.state];
  if (job.pauseRequested) return "\u5DF2\u8BF7\u6C42\u6682\u505C\uFF0C\u7B49\u5F85\u672C\u8F6E\u7ED3\u675F\u540E\u4FDD\u5B58\u65AD\u70B9";
  if (job.state === "confirm") return "\u8BF7\u6838\u5BF9\u4E0B\u65B9\u8BA1\u5212\u540E\u786E\u8BA4\u5B9E\u65BD";
  if (!job.ai) return "\u672C\u5730\u5904\u7406 \xB7 " + job.phase;
  const gap = now - (job.lastEvent || job.requestAt);
  if (!job.threadId) return "\u7B49\u5F85 Flowx Agent \u56DE\u590D \xB7 \u65E0\u5B9E\u65F6\u4E8B\u4EF6";
  if (gap > 45e3) return time2(gap) + "\u6CA1\u6709\u65B0\u4E8B\u4EF6 \xB7 \u7B49\u5F85 Codex";
  return job.ai + (job.lastEvent ? " \xB7 " + time2(gap) + "\u524D" : "");
}
var css2 = ".ws-ai{--ai-green:var(--accent,#77e1c7);--ai-muted:var(--muted,#b4c1ca);--ai-warn:light-dark(#ac4a1d,#ffbe94);font:13px/1.55 system-ui,sans-serif;font-variant-numeric:tabular-nums;overflow-wrap:anywhere;overflow-anchor:none}.ws-ai *{box-sizing:border-box}.ws-ai .ai-row{display:flex;align-items:center;gap:9px;min-width:0}.ws-ai .ai-fill{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.ws-ai .ai-detail{max-height:235px;overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding:6px 0}.ws-ai .ai-detail>div{padding:4px 0;border-bottom:1px solid #85989c30}.ws-ai button{background:transparent;color:inherit;border:1px solid #8ba5b04d;cursor:pointer;border-radius:7px;padding:4px 9px;font:inherit;white-space:nowrap}.ws-ai button:disabled{opacity:.5}.ws-ai button:hover{color:var(--ai-green)}.ws-ai summary{cursor:pointer;color:var(--ai-green)}.ws-ai .ai-muted{color:var(--ai-muted);font-size:12px}.ws-ai progress{display:block;width:100%;accent-color:var(--ai-green);height:6px;margin:9px 0 5px}.ws-ai-float{color-scheme:dark;position:fixed;right:18px;top:66px;width:min(375px,calc(100vw - 36px));max-height:calc(100dvh - 86px);overflow:auto;overscroll-behavior:contain;z-index:41;background:#182127;color:#eef4f5;border:1px solid #37534f;box-shadow:0 10px 34px #0004;border-radius:14px;padding:14px 16px}.ws-ai .ai-badge{display:inline-block;padding:2px 7px;border:1px solid currentColor;border-radius:6px;white-space:nowrap;font-size:12px}.ws-ai .ai-metrics{display:flex;flex-wrap:wrap;gap:4px 12px;margin:6px 0;color:var(--ai-muted);font-size:12px}.ws-ai .ai-entry{border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:14px}.ws-ai .ai-report{max-height:360px;overflow:auto;white-space:pre-wrap;font:12px/1.6 monospace;overscroll-behavior:contain}";
function Patch({ taskId, diff, index }) {
  const [text, show] = useState2("");
  const [busy, setBusy] = useState2(false);
  const [error, fail] = useState2("");
  async function load() {
    if (text) return show("");
    fail("");
    setBusy(true);
    try {
      show((await post("ai/diff", { taskId, index, hash: diff.blob })).text);
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return h2(
    "div",
    null,
    h2(
      "div",
      { className: "ai-row" },
      h2("span", { className: "ai-fill", title: diff.file }, diff.file),
      action(text ? "\u6536\u8D77\u5DEE\u5F02" : busy ? "\u8BFB\u53D6\u4E2D" : "\u67E5\u770B\u5DEE\u5F02", load, busy)
    ),
    h2("div", { className: "ai-muted" }, diff.items.join("\u3001") + " \xB7 " + (diff.round ? "\u4FEE\u590D " + diff.round : "\u5B9E\u65BD") + " \xB7 " + diff.kind),
    error && h2("div", { role: "alert" }, error),
    text && h2("pre", { className: "ai-report", tabIndex: 0 }, text.length > 12e4 ? text : text.split("\n").map((line, i) => h2("span", { key: i, style: { color: line.startsWith("+") ? "var(--ai-green)" : line.startsWith("-") ? "var(--ai-warn)" : void 0 } }, line + "\n")))
  );
}
function itemProgress(job, id, now) {
  const work = job.work?.find((w) => w.id === id);
  const current = active2(job) && job.currentItem === id;
  const label = current ? "\u6267\u884C\u4E2D" : { done: "\u5DF2\u5B9E\u65BD", existing: "\u5DF2\u6709\u5B9E\u73B0", blocked: "\u53D7\u963B", checked: "\u5DF2\u6838\u5BF9", pending: "\u5F85\u6838\u5BF9" }[work?.status] || "\u5F85\u5B9E\u65BD";
  const start = current ? job.currentStarted : work?.started;
  return label + (start ? " \xB7 " + time2((current ? now : work?.finished || job.ended || now) - start) : "");
}
function Detail2({ job, report, now }) {
  const steps = job.steps || [];
  return h2(
    "div",
    null,
    h2(
      "div",
      { className: "ai-muted" },
      "\u8FD0\u884C " + job.runId,
      job.threadId && h2("div", null, "\u4F1A\u8BDD " + job.threadId),
      job.cwd && h2("div", null, "\u5DE5\u7A0B " + job.cwd),
      job.skills?.length > 0 && h2("div", null, "\u6280\u80FD " + job.skills.map((x) => x.name + (x.file ? "" : "\uFF08\u672A\u5B89\u88C5\uFF09")).join(" \xB7 "))
    ),
    steps.length > 0 && h2(
      "details",
      null,
      h2("summary", null, "\u9636\u6BB5\u8017\u65F6 \xB7 " + steps.length),
      h2("div", { className: "ai-detail" }, steps.map((step, i) => h2(
        "div",
        { key: i, className: "ai-row" },
        h2("span", { className: "ai-fill", title: step.phase }, step.phase),
        h2("span", null, time2((steps[i + 1]?.at || job.ended || now) - step.at))
      )))
    ),
    job.plan && h2(
      "details",
      { open: job.state === "confirm" || void 0 },
      h2("summary", null, "\u7814\u53D1\u8BA1\u5212 \xB7 " + job.plan.length),
      h2(
        "div",
        { className: "ai-detail" },
        job.plan.map((item) => h2(
          "div",
          { key: item.id },
          h2("strong", null, item.id + " \xB7 " + item.goal),
          h2("div", null, item.acceptance),
          h2("div", { className: "ai-muted" }, item.files.join(" \xB7 ")),
          h2("div", null, itemProgress(job, item.id, now)),
          h2("div", { className: "ai-muted" }, item.requirements?.join(" \xB7 "))
        )),
        job.planNotes?.map((msg, i) => h2("div", { key: i }, msg))
      )
    ),
    job.excluded?.length > 0 && !report && h2(
      "details",
      null,
      h2("summary", null, "\u6392\u9664\u7684\u6765\u6E90 \xB7 " + job.excluded.length),
      h2("div", { className: "ai-detail" }, job.excluded.map((r) => h2("div", { key: r.id }, r.id + " \xB7 " + r.label + " \xB7 " + r.evidence)))
    ),
    job.files?.length > 0 && h2(
      "details",
      null,
      h2("summary", null, "\u53D8\u52A8\u6587\u4EF6 \xB7 " + job.files.length),
      h2("div", { className: "ai-detail" }, job.files.map((file) => h2("div", { key: file }, file)))
    ),
    job.diffs?.length > 0 && h2(
      "details",
      null,
      h2("summary", null, "\u4EE3\u7801\u5DEE\u5F02 \xB7 " + job.diffs.length),
      h2("div", { className: "ai-detail" }, job.diffs.map((diff, index) => h2(Patch, { key: index + diff.blob, diff, index, taskId: job.taskId })))
    ),
    job.skillEvidence?.length > 0 && h2(
      "details",
      null,
      h2("summary", null, "\u6280\u80FD\u6267\u884C\u4F9D\u636E \xB7 " + job.skillEvidence.length),
      h2("div", { className: "ai-detail" }, job.skillEvidence.map((proof, i) => h2(
        "div",
        { key: i },
        h2("b", null, proof.phase + " \xB7 " + proof.name),
        h2("div", { className: "ai-muted" }, proof.rule),
        h2("div", null, proof.action)
      )))
    ),
    report?.sourceCoverage?.length > 0 && h2(
      "details",
      null,
      h2("summary", null, "\u9010\u6761\u9A8C\u6536 \xB7 " + report.sourceCoverage.length),
      h2("div", { className: "ai-detail" }, report.sourceCoverage.map((r) => h2(
        "div",
        { key: r.id },
        h2("b", null, r.id + " \xB7 " + r.kind + (r.line ? " \u7B2C " + r.line + " \u884C" : "") + " \xB7 " + { passed: "\u901A\u8FC7", pending: "\u672A\u9A8C\u6536", excluded: "\u6392\u9664", failed: "\u672A\u901A\u8FC7" }[r.status]),
        h2("div", null, r.label),
        h2("div", { className: "ai-muted" }, [r.source, r.section, r.nodeId].filter(Boolean).join(" \xB7 ")),
        h2("div", { className: "ai-muted" }, [...r.tasks, r.evidence].join(" \xB7 "))
      )))
    ),
    report && h2(
      "div",
      null,
      h2(
        "div",
        { className: "ai-metrics" },
        "\u9A8C\u6536\u901A\u8FC7 " + report.summary.completed + "/" + report.summary.total,
        "\u6784\u5EFA " + report.build,
        "\u6D4B\u8BD5 " + report.tests
      ),
      report.issues.map((issue, i) => h2("div", { key: i }, issue)),
      h2("details", null, h2("summary", null, "\u67E5\u770B\u5B8C\u6574\u7814\u53D1\u62A5\u544A"), h2("pre", { className: "ai-report" }, JSON.stringify(report, null, 2)))
    )
  );
}
function JobCard({ job, now, offline, floating = false }) {
  const [fold, setFold] = useState2(false);
  const [detail, setDetail] = useState2(null);
  const [busy, setBusy] = useState2(false);
  const [preview, showPreview] = useState2(null);
  const [error, setError] = useState2("");
  useEffect2(() => {
    showPreview(null);
    setDetail(null);
    setError("");
  }, [job.attempt, job.state]);
  const live = active2(job);
  const review = job.kind === "development" && job.state === "needs_review";
  const label = activityLabel(job, now, offline);
  async function perform(action2) {
    setBusy(true);
    setError("");
    try {
      if (action2 === "detail") {
        if (detail) setDetail(null);
        else setDetail(await api("ai/detail", { taskId: job.taskId }));
      } else {
        if (action2 === "cancel" && !window.confirm("\u7EC8\u6B62\u672C\u6B21\u5DE5\u4F5C\u6D41\uFF1F\u5DF2\u5199\u5165\u7684\u4EE3\u7801\u5C06\u4FDD\u7559\uFF0C\u7EC8\u6B62\u540E\u4E0D\u53EF\u7EED\u8DD1\u3002")) return;
        if (action2 === "accept" && !window.confirm("\u5DF2\u6838\u5BF9\u4EE3\u7801\u5DEE\u5F02\u548C\u672A\u9A8C\u8BC1\u9879\uFF0C\u786E\u8BA4\u4EBA\u5DE5\u9A8C\u6536\u5E76\u7EE7\u7EED\u5DE5\u4F5C\u6D41\uFF1F\u672A\u9A8C\u8BC1\u9879\u5C06\u4FDD\u7559\u3002")) return;
        if (action2 === "decline" && !window.confirm("\u4E0D\u901A\u8FC7\u5E76\u7EC8\u6B62\u5DE5\u4F5C\u6D41\uFF1F\u5DF2\u5199\u5165\u7684\u4EE3\u7801\u5C06\u4FDD\u7559\u3002")) return;
        const data = await post("ai/action", {
          taskId: job.taskId,
          runId: job.runId,
          attempt: job.attempt,
          action: action2,
          ...action2 === "resume" ? { token: preview.token } : review ? { token: job.reportId } : {}
        });
        if (action2 === "preview") showPreview(data);
        else showPreview(null);
      }
    } catch (e) {
      showPreview(null);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const compact = fold && !review && job.state !== "confirm" && job.state !== "interrupted";
  return h2(
    "section",
    { className: floating ? "ws-ai ws-ai-float" : "ai-entry", "aria-label": kind(job) + "\u8FDB\u5EA6" },
    h2(
      "div",
      { className: "ai-row" },
      h2("strong", { className: "ai-fill" }, kind(job)),
      h2("span", { className: "ai-badge", style: { color: tone(job) } }, states[job.state]),
      h2("span", null, time2((job.ended || now) - job.started)),
      floating && !review && job.state !== "confirm" && job.state !== "interrupted" && action(compact ? "\u5C55\u5F00" : "\u6536\u8D77", () => setFold(!fold))
    ),
    !compact && h2(
      "div",
      null,
      h2("div", { className: "ai-muted ai-fill", style: { marginTop: 5 } }, job.title + " \xB7 r" + job.revision + " \xB7 " + new Date(job.started).toLocaleString("zh-CN")),
      h2(
        "div",
        { className: "ai-row", style: { marginTop: 9 } },
        h2("b", { className: "ai-fill", title: job.phase }, job.phase),
        job.total > 0 && h2("span", null, job.finished + "/" + job.total)
      ),
      live && job.total > 0 && h2("progress", { value: job.finished, max: job.total, "aria-label": "\u672C\u9636\u6BB5\u8FDB\u5EA6" }),
      h2("div", { role: "status", style: { color: offline || label.includes("\u6CA1\u6709\u65B0\u4E8B\u4EF6") ? "var(--ai-warn)" : tone(job) } }, label),
      h2(
        "div",
        { className: "ai-metrics" },
        h2("span", null, "AI \u8C03\u7528 " + job.calls),
        h2("span", null, "\u4E8B\u4EF6 " + job.events),
        h2("span", null, "\u5DE5\u5177 " + job.tools),
        job.kind === "development" && h2("span", null, "\u4FEE\u590D " + job.repairs)
      ),
      live && job.currentItem && h2("div", { className: "ai-fill", title: job.currentFile || job.plan?.find((i) => i.id === job.currentItem)?.files.join(" \xB7 ") }, job.currentItem + " \xB7 " + itemProgress(job, job.currentItem, now) + (job.currentFile ? " \xB7 " + job.currentFile : "")),
      job.coverage && h2("div", { className: "ai-muted" }, "\u6765\u6E90 " + job.coverage.total + " \xB7 \u7EB3\u5165 " + job.coverage.included + " \xB7 \u6392\u9664 " + job.coverage.excluded + " \xB7 \u901A\u8FC7 " + (job.coverage.passed || 0)),
      (floating || detail || job.state === "confirm") && h2(Detail2, { job: job.steps ? job : { ...detail?.job, ...job }, report: detail?.report, now }),
      review && !detail && h2("div", null, "\u5DE5\u4F5C\u6D41\u6B63\u5728\u7B49\u5F85\uFF0C\u8BF7\u67E5\u770B\u8BE6\u60C5\u540E\u9A8C\u6536\u3002"),
      job.checkpoint && (live || job.state === "interrupted") && h2("div", { className: "ai-muted" }, "\u65AD\u70B9 \xB7 \u5DF2\u6838\u5BF9 " + job.checkpoint.saved + "/" + job.checkpoint.total + " \u9879 \xB7 " + new Date(job.checkpoint.at).toLocaleTimeString("zh-CN") + (job.attempt > 1 ? " \xB7 \u7EED\u8DD1 " + (job.attempt - 1) + " \u6B21" : "")),
      preview && job.state === "interrupted" && h2(
        "div",
        { className: "ai-detail" },
        h2("b", null, preview.pending ? "\u4E0A\u6B21\u5199\u5165\u672A\u6536\u5230\u5B8C\u6574\u56DE\u6267" : "\u5DF2\u6838\u5BF9 Git \u57FA\u7EBF"),
        h2("div", null, preview.pending ? "\u8BF7\u6838\u5BF9 " + preview.pending + " \u53CA\u4E0B\u5217\u6587\u4EF6\u3002\u786E\u8BA4\u540E\u7EE7\u7EED\u672A\u5B8C\u6210\u64CD\u4F5C\uFF0C\u53EF\u80FD\u518D\u6B21\u6267\u884C\u547D\u4EE4\u3002" : "\u590D\u7528\u672C\u6B21\u8FD0\u884C\u7684 UI Spec \u4E0E\u5DF2\u4FDD\u5B58\u7684\u6210\u679C\u3002"),
        preview.changed.map((file) => h2("div", { key: file }, file))
      ),
      h2(
        "div",
        { className: "ai-row", style: { marginTop: 8, flexWrap: "wrap" } },
        (!floating || !!job.reportId) && action(detail ? "\u6536\u8D77\u8BE6\u60C5" : "\u67E5\u770B\u8BE6\u60C5", () => perform("detail"), busy),
        review && detail?.report && action("\u4EBA\u5DE5\u9A8C\u6536\u901A\u8FC7", () => perform("accept"), busy || offline),
        review && detail?.report && action("\u4E0D\u901A\u8FC7\u5E76\u7EC8\u6B62", () => perform("decline"), busy || offline),
        job.state === "confirm" && action("\u786E\u8BA4\u5B9E\u65BD", () => perform("approve"), busy || offline),
        job.checkpoint && job.state === "running" && action(job.pauseRequested ? "\u6682\u505C\u4E2D" : "\u6682\u505C", () => perform("pause"), busy || offline || job.pauseRequested),
        job.checkpoint && job.state === "interrupted" && (preview ? action(preview.pending ? "\u5DF2\u6838\u5BF9\uFF0C\u7EE7\u7EED" : "\u786E\u8BA4\u7EE7\u7EED", () => perform("resume"), busy || offline) : action("\u4ECE\u65AD\u70B9\u7EE7\u7EED", () => perform("preview"), busy || offline)),
        live && action(job.kind === "development" ? "\u7EC8\u6B62\u5DE5\u4F5C\u6D41" : "\u505C\u6B62\u5DE5\u4F5C\u6D41", () => perform("cancel"), busy || offline)
      ),
      error && h2("div", { role: "alert" }, error)
    )
  );
}
function ActivityHistory({ doc }) {
  const [data, set] = useState2(null);
  const [offline, failed] = useState2(false);
  useEffect2(() => {
    let live = true, timer;
    async function poll() {
      try {
        const { project, id, revision } = doc;
        const value = await api("ai/history", { project, id, revision });
        if (live) {
          set(value);
          failed(false);
        }
      } catch {
        if (live) failed(true);
      }
      if (live) timer = setTimeout(poll, 1800);
    }
    void poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [doc.project, doc.id, doc.revision]);
  return h2(
    "div",
    { className: "ws-ai" },
    h2("style", null, css2),
    offline && h2("div", { role: "alert" }, "\u8FDB\u5EA6\u8FDE\u63A5\u4E2D\u65AD\uFF0C\u6B63\u5728\u91CD\u8FDE"),
    data?.jobs?.length ? data.jobs.map((job) => h2(JobCard, { key: job.taskId, job, now: data.now, offline })) : h2("div", { className: "ai-muted" }, data ? "\u5F53\u524D\u9700\u6C42\u7248\u672C\u6682\u65E0 AI \u4EFB\u52A1\u3002\u751F\u6210 UI Spec \u548C\u6267\u884C\u7814\u53D1\u4EFB\u52A1\u65F6\u4F1A\u5728\u8FD9\u91CC\u663E\u793A\u8FDB\u5EA6\u3002" : "\u6B63\u5728\u8BFB\u53D6\u8FDB\u5EA6\u2026")
  );
}
function monitorAI(read2 = () => api("ai/live")) {
  let alive = true, timer, root, node, last, hidden, selected, offline;
  function render() {
    if (!alive) return;
    const job = last?.jobs?.[0];
    const notice = last?.notice;
    const show = notice && notice.runId !== hidden;
    if (job || show || selected) {
      if (!root) {
        node = document.createElement("div");
        document.body.append(node);
        root = createRoot(node);
      }
      root.render(h2(
        "div",
        null,
        h2("style", null, css2),
        job && h2(JobCard, { key: job.taskId, job, now: last.now, offline, floating: true }),
        show && !selected && h2(FailureNotice, {
          item: notice,
          hide: () => {
            hidden = notice.runId;
            render();
          },
          open: () => {
            selected = hidden = notice.runId;
            render();
          }
        }),
        selected && h2(RunMonitor, { initial: selected, close: () => {
          selected = null;
          render();
        } })
      ));
    } else if (root) {
      root.render(null);
    }
  }
  async function poll() {
    let data;
    try {
      data = await read2();
    } catch {
    }
    if (!alive) return;
    if (data?.jobs) last = data;
    offline = !data;
    render();
    timer = setTimeout(poll, last?.jobs?.length ? 1e3 : 2200);
  }
  void poll();
  return () => {
    alive = false;
    clearTimeout(timer);
    root?.unmount();
    node?.remove();
  };
}

// client.modules/capture-progress.js
import { createElement as h3, useState as useState3 } from "react";
import { createRoot as createRoot2 } from "react-dom/client";

// chrome-extension/timing.mjs
var phases = {
  queue: "\u7B49\u5F85\u9886\u53D6",
  approval: "\u7B49\u5F85\u6388\u6743",
  loading: "\u52A0\u8F7D Figma",
  scope: "\u8BC6\u522B\u8303\u56F4",
  structure: "\u590D\u5236\u4E0E\u89E3\u6790 JSON",
  export: "\u5BFC\u51FA PNG",
  verify: "\u590D\u6838\u9009\u533A",
  transfer: "\u4F20\u8F93\u8D44\u6599",
  save: "\u6821\u9A8C\u4E0E\u4FDD\u5B58"
};

// client.modules/capture-progress.js
var time3 = (ms) => ms < 1e3 ? ms + " ms" : (ms / 1e3).toFixed(1) + " \u79D2";
var results = { completed: "\u5DF2\u5B8C\u6210", partial: "\u90E8\u5206\u5B8C\u6210", cancelled: "\u5DF2\u53D6\u6D88", failed: "\u5931\u8D25", expired: "\u5DF2\u8FC7\u671F" };
function PhaseTimes({ job }) {
  return h3(
    "div",
    { style: {
      display: "grid",
      gridTemplateColumns: "repeat(auto-fit,minmax(138px,1fr))",
      gap: "3px 14px",
      fontSize: 12,
      fontVariantNumeric: "tabular-nums",
      lineHeight: "20px"
    } },
    Object.entries(phases).filter(([key]) => job.durations[key] != null).map(([key, label]) => h3(
      "div",
      { key, style: { display: "flex", justifyContent: "space-between", gap: 4 } },
      h3("span", null, label),
      h3("span", null, time3(job.durations[key]))
    ))
  );
}
function TimingDetails({ job }) {
  return h3(
    "details",
    { style: { flexBasis: "100%", fontVariantNumeric: "tabular-nums" } },
    h3("summary", null, "\u76EE\u6807 " + job.index + "/" + job.total + " \xB7 " + job.phase + " \xB7 \u5171 " + time3(job.elapsedMs) + " \xB7 \u5206\u9636\u6BB5\u8017\u65F6"),
    h3(PhaseTimes, { job })
  );
}
function ProgressCard({ job }) {
  const [collapsed, toggle] = useState3(false);
  const [hidden, hide] = useState3(false);
  const { count, phase, state, message } = job;
  const done2 = results[state];
  if (hidden && done2) return null;
  const color = done2 && state !== "completed" ? "#ffb490" : "#6edbc8";
  const countText = count ? count.unit === "\u4E0A\u4F20" ? count.current + "%" : count.unit + " " + count.current + "/" + count.total : "";
  return h3(
    "aside",
    { "aria-label": "\u8BBE\u8BA1\u7A3F\u91C7\u96C6\u8FDB\u5EA6", style: {
      position: "fixed",
      bottom: 16,
      right: 16,
      width: "min(358px, calc(100vw - 32px))",
      maxHeight: "calc(100vh - 32px)",
      overflow: "auto",
      overscrollBehavior: "contain",
      zIndex: 40,
      boxSizing: "border-box",
      padding: "12px 16px",
      background: "#192127",
      color: "#edf3f6",
      border: "1px solid #37534f",
      boxShadow: "0 6px 24px #0004",
      borderRadius: 12,
      font: "13px/1.6 system-ui,sans-serif",
      fontVariantNumeric: "tabular-nums"
    } },
    h3(
      "div",
      { style: { display: "flex", alignItems: "center", gap: 8 } },
      h3("strong", { style: { color, flex: 1 } }, "Figma \xB7 " + job.index + "/" + job.total + " \xB7 " + (done2 || phase)),
      h3("span", null, time3(job.elapsedMs)),
      h3("button", {
        type: "button",
        style: { color, background: "transparent", border: 0, cursor: "pointer", font: "inherit" },
        onClick: () => done2 ? hide(true) : toggle(!collapsed)
      }, done2 ? "\u5173\u95ED" : collapsed ? "\u5C55\u5F00" : "\u6536\u8D77")
    ),
    (!collapsed || done2) && h3(
      "div",
      { style: { marginTop: 6 } },
      h3("div", { role: "status", style: { overflowWrap: "anywhere" } }, message),
      !done2 && count && h3(
        "div",
        { style: { display: "flex", alignItems: "center", gap: 10 } },
        h3("progress", { value: count.current, max: count.total, "aria-label": count.unit, style: { flex: 1, minWidth: 0, accentColor: color } }),
        countText
      ),
      h3("div", { style: { borderTop: "1px solid #ffffff24", marginTop: 9, paddingTop: 8, color: "#c1cdd2" } }, h3(PhaseTimes, { job }))
    )
  );
}
function monitorCaptures(read2 = () => api("capture/status")) {
  let alive = true, timer, root, node;
  function clear() {
    root?.unmount();
    node?.remove();
    root = node = void 0;
  }
  async function poll() {
    if (!alive) return;
    let data;
    try {
      data = await read2();
    } catch {
    }
    if (!alive) return;
    const job = data?.jobs?.[0];
    if (job) {
      if (!root) {
        node = document.createElement("div");
        document.body.append(node);
        root = createRoot2(node);
      }
      root.render(h3(ProgressCard, { key: job.requestId, job }));
    } else clear();
    timer = setTimeout(poll, job ? 900 : 2200);
  }
  void poll();
  return () => {
    alive = false;
    clearTimeout(timer);
    clear();
  };
}

// client.modules/environment.js
import { createElement as h6, useEffect as useEffect5, useRef as useRef3, useState as useState6, useSyncExternalStore as useSyncExternalStore2 } from "react";

// client.modules/views.js
import { createElement as h4, useEffect as useEffect3, useRef as useRef2, useState as useState4, useMemo } from "react";

// client.modules/diff.js
function compare(before, after) {
  const a = before.split("\n"), b = after.split("\n");
  let start = 0, i = a.length, j = b.length;
  while (start < i && start < j && a[start] === b[start]) start++;
  while (i > start && j > start && a[i - 1] === b[j - 1]) {
    i--;
    j--;
  }
  const edits = [];
  const add = (type, line, text) => edits.push({ type, line: line + 1, text });
  const width = j - start + 1, size = (i - start + 1) * width;
  if (size > 1e6) {
    for (let x2 = start; x2 < i; x2++) add("-", x2, a[x2]);
    for (let y2 = start; y2 < j; y2++) add("+", y2, b[y2]);
    return { edits, block: true };
  }
  const lengths = new Uint32Array(size);
  const index = (x2, y2) => (x2 - start) * width + y2 - start;
  for (let x2 = i - 1; x2 >= start; x2--)
    for (let y2 = j - 1; y2 >= start; y2--)
      lengths[index(x2, y2)] = a[x2] === b[y2] ? 1 + lengths[index(x2 + 1, y2 + 1)] : Math.max(lengths[index(x2 + 1, y2)], lengths[index(x2, y2 + 1)]);
  let x = start, y = start;
  while (x < i || y < j) {
    if (x < i && y < j && a[x] === b[y]) {
      x++;
      y++;
    } else if (y === j || x < i && lengths[index(x + 1, y)] >= lengths[index(x, y + 1)]) {
      add("-", x, a[x++]);
    } else add("+", y, b[y++]);
  }
  return { edits, block: false };
}

// client.modules/views.js
var button2 = (text, onClick, className = "", props = {}) => h4("button", { type: "button", className, onClick, ...props }, text);
var labels2 = { ready: "\u5DF2\u8BC6\u522B\u94FE\u63A5", invalid: "\u94FE\u63A5\u65E0\u6548", ambiguous: "\u5F85\u9009\u94FE\u63A5", missing: "\u6682\u65E0\u94FE\u63A5" };
var example = {
  title: "\u767B\u5F55\u9875 \xB7 \u9A8C\u8BC1\u7801\u91CD\u53D1",
  text: "# \u9A8C\u8BC1\u7801\u91CD\u53D1\n\n\u7528\u6237\u8F93\u5165\u624B\u673A\u53F7\u540E\u53EF\u83B7\u53D6\u77ED\u4FE1\u9A8C\u8BC1\u7801\u3002\n\n## \u4EA4\u4E92\u89C4\u5219\n\n- \u53D1\u9001\u6210\u529F\u540E\u5F00\u59CB 60 \u79D2\u5012\u8BA1\u65F6\u3002\n- \u5012\u8BA1\u65F6\u671F\u95F4\u7981\u7528\u91CD\u53D1\u6309\u94AE\u3002\n- \u53D1\u9001\u5931\u8D25\u65F6\u4FDD\u7559\u624B\u673A\u53F7\uFF0C\u5141\u8BB8\u91CD\u8BD5\u3002\n\n## \u9A8C\u6536\u6807\u51C6\n\n\u5207\u6362\u5230\u540E\u53F0\u518D\u8FD4\u56DE\u65F6\uFF0C\u5269\u4F59\u79D2\u6570\u51C6\u786E\u3002\n\n## \u8BBE\u8BA1\u7A3F\n\n[\u767B\u5F55\u6D41\u7A0B\uFF08\u6F14\u793A\u5730\u5740\uFF09](https://www.figma.com/design/workshopExample/Login?node-id=42-8)"
};
function mark() {
  return h4(
    "span",
    { className: "lb-logo", "aria-hidden": true },
    h4(
      "svg",
      { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinejoin: "round" },
      h4("path", { d: "M4 5h11v14H4zM9 9V3h11v14h-2M7 15l3-3 2 2" })
    )
  );
}
function Empty({ hasProject, open }) {
  return h4(
    "section",
    { className: "lb-empty lb-stack" },
    h4(
      "svg",
      { viewBox: "0 0 220 138", "aria-hidden": true, fill: "none", strokeWidth: 1.6, stroke: "var(--accent)" },
      h4("ellipse", { cx: 110, cy: 119, rx: 83, ry: 10, fill: "var(--soft)", stroke: "none" }),
      h4(
        "g",
        { transform: "rotate(-12 90 70)" },
        h4("rect", { x: 46, y: 22, width: 79, height: 95, rx: 9, fill: "var(--soft)" }),
        h4("path", { d: "M58 40h33M58 49h23M58 59h37M58 69h41M58 78h32" })
      ),
      h4(
        "g",
        { transform: "rotate(7 132 65)" },
        h4("rect", { x: 88, y: 14, width: 79, height: 102, rx: 9, fill: "var(--paper)" }),
        h4("rect", { x: 99, y: 26, width: 57, height: 41, rx: 5, fill: "var(--soft)" }),
        h4("circle", { cx: 140, cy: 38, r: 4, fill: "var(--accent)" }),
        h4("path", { d: "M100 59l17-17 14 13 8-7 16 14M100 80h53M100 90h38M100 100h23" })
      ),
      h4("path", { d: "M182 21v16m-8-8h16M33 72v12m-6-6h12", strokeLinecap: "round" }),
      h4("circle", { cx: 161, cy: 98, r: 16, fill: "var(--accent)" }),
      h4("path", { d: "M153 98l6 6 10-12", stroke: "var(--paper)", strokeWidth: 2.5 })
    ),
    h4("h1", null, hasProject ? "\u6DFB\u52A0\u7B2C\u4E00\u4EFD\u9700\u6C42" : "\u628A\u672C\u5730\u5DE5\u7A0B\u63A5\u5165 workshop"),
    h4("p", null, hasProject ? "\u7C98\u8D34\u9700\u6C42\u6B63\u6587\u6216\u5BFC\u5165 Markdown\uFF0Cworkshop \u4F1A\u8BC6\u522B\u8BBE\u8BA1\u94FE\u63A5\uFF0C\u5E76\u4E3A\u6BCF\u6B21\u4FEE\u6539\u4FDD\u7559\u72EC\u7ACB\u7248\u672C\u3002" : "\u4ECE\u672C\u5730\u76EE\u5F55\u3001Git \u4ED3\u5E93\u6216\u5DF2\u6709 Agent \u5DE5\u7A0B\u5BFC\u5165\uFF0C\u81EA\u52A8\u8BC6\u522B\u6280\u672F\u6808\u548C\u5F00\u53D1\u89C4\u8303\uFF0C\u7ED1\u5B9A\u5DE5\u7A0B\u540E\u5373\u53EF\u7BA1\u7406\u9700\u6C42\u3002"),
    h4(
      "div",
      { className: "lb-row lb-wrap" },
      button2(hasProject ? "\uFF0B \u65B0\u5EFA\u9700\u6C42" : "\u5BFC\u5165\u9879\u76EE", () => open(hasProject ? "import" : "bring"), "lb-primary"),
      !hasProject && button2("\u521B\u5EFA\u7A7A\u767D\u9879\u76EE", () => open("project")),
      button2("\u8BD5\u7528\u793A\u4F8B\u9700\u6C42", () => open("example"))
    ),
    h4("small", null, "\u8D44\u6599\u4FDD\u5B58\u5728\u5F53\u524D Flowx \u4E3B\u673A")
  );
}
function Modal({ mode, doc, close, submit, error, busy, project }) {
  const dialog = useRef2(null), file = useRef2(null);
  const update = mode === "update", demo = mode === "example";
  const [title, setTitle] = useState4(update ? doc.title : demo ? example.title : "");
  const [text, setText] = useState4(update ? doc.text : demo ? example.text : "");
  const [fileError, setFileError] = useState4("");
  const creating = mode === "project";
  const [name, setName] = useState4(demo ? "\u793A\u4F8B\u9879\u76EE" : "");
  useEffect3(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  const heading = creating ? "\u521B\u5EFA\u9879\u76EE" : update ? "\u6DFB\u52A0\u65B0\u7248\u672C" : demo ? "\u8BD5\u7528\u793A\u4F8B\u9700\u6C42" : "\u65B0\u5EFA\u9700\u6C42";
  async function read2(event) {
    const picked = event.target.files[0];
    if (!picked) return;
    event.target.value = "";
    setFileError("");
    try {
      if (picked.size > 524288) throw Error("\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 512 KiB");
      const value = new TextDecoder("utf-8", { fatal: true }).decode(await picked.arrayBuffer());
      setText(value);
      if (!title) setTitle(picked.name.replace(/\.(md|markdown|txt)$/i, "").slice(0, 120));
    } catch (e) {
      setFileError(e.message || "\u8BF7\u4F7F\u7528 UTF-8 \u6587\u4EF6");
    }
  }
  return h4(
    "dialog",
    { ref: dialog, "aria-label": heading, onCancel: (e) => {
      e.preventDefault();
      if (!busy) close();
    } },
    h4(
      "form",
      { className: "lb-stack", onSubmit: (e) => {
        e.preventDefault();
        if (!busy) submit({ name, title, text });
      } },
      h4(
        "div",
        { className: "lb-row" },
        h4("h2", { className: "lb-grow" }, heading),
        button2("\u5173\u95ED", close, "lb-quiet", { disabled: busy })
      ),
      (creating || !project) && h4("label", null, "\u9879\u76EE\u540D\u79F0", h4("input", {
        value: name,
        required: true,
        maxLength: 64,
        placeholder: "\u4F8B\u5982 \xB7 \u79FB\u52A8\u7AEF\u4EA7\u54C1",
        onChange: (e) => setName(e.target.value)
      })),
      !creating && h4("label", null, "\u9700\u6C42\u6807\u9898", h4("input", {
        value: title,
        required: true,
        disabled: update,
        maxLength: 120,
        placeholder: "\u4F8B\u5982 \xB7 \u4F1A\u8BDD\u5217\u8868\u6539\u7248",
        onChange: (e) => setTitle(e.target.value)
      })),
      !creating && h4(
        "div",
        null,
        h4(
          "div",
          { className: "lb-row" },
          h4("label", { htmlFor: "lb-text", className: "lb-grow" }, "\u9700\u6C42\u6B63\u6587"),
          h4("input", { ref: file, type: "file", hidden: true, accept: ".md,.markdown,.txt", onChange: read2 }),
          button2("\u5BFC\u5165 Markdown", () => file.current.click(), "lb-quiet lb-accent")
        ),
        h4("textarea", { id: "lb-text", value: text, required: true, rows: 10, placeholder: "\u7C98\u8D34\u6B63\u6587\uFF0C\u7528\u300C\u8BBE\u8BA1\u7A3F\u300D\u6807\u8BB0 Figma \u8282\u70B9\u94FE\u63A5\u3002", onChange: (e) => setText(e.target.value) }),
        h4("small", null, demo ? "\u6F14\u793A\u94FE\u63A5\u4E3A\u865A\u6784\u6570\u636E\uFF0C\u63D0\u4EA4\u540E\u4F1A\u4FDD\u5B58\u5230\u9879\u76EE\u3002" : "\u652F\u6301 Markdown \u548C\u7EAF\u6587\u672C\uFF0C\u6587\u4EF6\u4E0A\u9650 512 KiB\u3002")
      ),
      (fileError || error) && h4("p", { className: "lb-error", role: "alert" }, fileError || error),
      h4(
        "div",
        { className: "lb-row" },
        h4("span", { className: "lb-grow lb-muted" }, update ? "\u6B63\u6587\u76F8\u540C\u5C06\u6CBF\u7528\u5F53\u524D\u7248\u672C\u3002" : ""),
        h4("button", { className: "lb-primary", disabled: busy }, busy ? "\u4FDD\u5B58\u4E2D\u2026" : creating ? "\u521B\u5EFA\u9879\u76EE" : update ? "\u4FDD\u5B58\u7248\u672C" : "\u4FDD\u5B58\u9700\u6C42")
      )
    )
  );
}
function Design({ doc, select, busy }) {
  return h4(
    "section",
    { className: "lb-panel lb-stack" },
    h4("div", { className: "lb-row lb-wrap" }, h4("h3", { className: "lb-grow" }, "Figma"), h4("span", { className: "lb-chip" }, labels2[doc.status])),
    doc.links.invalid.length > 0 && h4("p", { className: "lb-error" }, "\u7B2C " + doc.links.invalid.slice(0, 10).join("\u3001") + " \u884C\u542B\u65E0\u6548\u94FE\u63A5\uFF0C\u8BF7\u590D\u5236\u6240\u9009\u8282\u70B9\u7684\u94FE\u63A5\u3002"),
    !doc.links.candidates.length && h4("p", null, "\u53EF\u4EE5\u5728\u65B0\u7248\u672C\u6B63\u6587\u4E2D\u6DFB\u52A0\u8BBE\u8BA1\u7A3F\u7684 Figma \u8282\u70B9\u94FE\u63A5\u3002"),
    doc.links.candidates.map((t) => h4(
      "div",
      { key: t.url, className: "lb-rule" },
      h4("small", null, "\u7B2C " + t.lines.slice(0, 5).join("\u3001") + " \u884C" + (t.explicit ? " \xB7 \u8BBE\u8BA1\u7A3F" : "")),
      h4("p", null, t.fileKey + " / " + t.nodeId),
      h4(
        "div",
        { className: "lb-row lb-wrap" },
        h4("a", { href: t.url, target: "_blank", rel: "noopener noreferrer" }, "\u6253\u5F00 Figma \u2197"),
        t.url === doc.target ? h4("small", { className: "lb-accent" }, "\u5F53\u524D\u76EE\u6807") : button2("\u9009\u4E3A\u76EE\u6807", () => select(t.url), "", { disabled: busy })
      )
    )),
    doc.links.candidates.length > 0 && h4("small", null, "\u5728\u300C\u8BBE\u8BA1\u8D44\u6599\u300D\u4E2D\u91C7\u96C6\u6216\u67E5\u770B\u8BBE\u8BA1\u6279\u6B21\u3002")
  );
}
function Difference({ doc }) {
  const result = useMemo(() => doc.previous && compare(doc.previous.text, doc.text), [doc]);
  if (!result) return h4("p", null, "\u8FD9\u662F\u9996\u4E2A\u7248\u672C\uFF0C\u6DFB\u52A0\u65B0\u7248\u672C\u540E\u53EF\u6BD4\u8F83\u53D8\u5316\u3002");
  return h4(
    "div",
    { className: "lb-stack" },
    h4("h3", null, "r" + (doc.revision - 1) + " \u2192 r" + doc.revision),
    h4("div", { className: "lb-panel" }, doc.previous.target === doc.target ? "\u8BBE\u8BA1\u76EE\u6807\u672A\u53D8" : "\u8BBE\u8BA1\u76EE\u6807\u5DF2\u53D8\u66F4\uFF1A" + (doc.previous.target || "\u672A\u6307\u5B9A") + " \u2192 " + (doc.target || "\u672A\u6307\u5B9A")),
    h4("small", null, result.block ? "\u5927\u6BB5\u53D8\u66F4\uFF0C\u6309\u6574\u6BB5\u5C55\u793A" : "\u4EC5\u5C55\u793A\u4FEE\u6539\u7684\u884C\uFF0C\u7EA2\u8272\u4E3A\u79FB\u9664\uFF0C\u7EFF\u8272\u4E3A\u65B0\u589E\u3002"),
    h4("div", null, result.edits.map(({ type, text, line }) => h4("div", {
      key: type + line,
      className: "lb-change " + (type === "+" ? "lb-plus" : "lb-minus")
    }, type + " " + line + "\u3000" + text)))
  );
}
function Content({ tab, doc, draft, setDraft, save, busy, select }) {
  if (tab === "\u7248\u672C\u5BF9\u6BD4") return h4(Difference, { doc });
  if (tab === "\u7814\u53D1\u8349\u7A3F") return h4(
    "section",
    { className: "lb-stack lb-writing" },
    h4("p", null, "\u8BB0\u5F55\u672C\u7248\u672C\u7684\u5F00\u53D1\u8303\u56F4\u3001\u5F85\u786E\u8BA4\u9879\u4E0E\u9A8C\u6536\u8981\u70B9\u3002"),
    h4("textarea", {
      "aria-label": "\u7814\u53D1\u8349\u7A3F",
      className: "lb-draft",
      maxLength: 5e4,
      value: draft,
      placeholder: "\u5199\u4E0B\u8FD9\u6B21\u51C6\u5907\u5B9E\u73B0\u7684\u5185\u5BB9\u2026",
      onChange: (e) => setDraft(e.target.value)
    }),
    h4(
      "div",
      { className: "lb-row" },
      button2("\u4FDD\u5B58\u8349\u7A3F", save, "lb-primary", { disabled: busy || draft === doc.draft }),
      h4("small", null, draft === doc.draft ? "\u4E0E\u4E3B\u673A\u4E00\u81F4" : "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539")
    )
  );
  if (tab === "\u5DE5\u4F5C\u6D41") return h4(
    "section",
    { className: "lb-stack" },
    h4("h2", null, "\u89E3\u6790 workshop \u9700\u6C42"),
    h4("p", null, "\u5728\u753B\u5E03\u4E2D\u6DFB\u52A0\u300C\u89E3\u6790 workshop \u9700\u6C42\u300D\u8282\u70B9\uFF0C\u586B\u5165\u4E0B\u5217\u53C2\u6570\u3002\u5355\u51FB\u53C2\u6570\u503C\u53EF\u9009\u4E2D\u590D\u5236\u3002"),
    ...[["\u9879\u76EE ID", doc.project], ["\u9700\u6C42 ID", doc.id], ["\u7248\u672C\u53F7", doc.revision]].map(([label, value]) => h4("div", { className: "lb-panel", key: label }, h4("small", null, label), h4("div", null, h4("code", null, value)))),
    h4("p", null, "\u5F53\u524D\u67E5\u8BE2\u7ED3\u679C \xB7 " + doc.status + " \xB7 " + doc.candidateCount + " \u4E2A\u5019\u9009"),
    h4("small", null, "\u8282\u70B9\u53EA\u8BFB\u53D6\u8FD9\u4E2A\u7248\u672C\uFF0C\u4E0D\u4F1A\u542F\u52A8 Chrome \u6216\u7814\u53D1\u64CD\u4F5C\u3002")
  );
  return h4("div", { className: "lb-reader" }, h4(Article, { text: doc.text }), h4(Design, { doc, select, busy }));
}
function Article({ text }) {
  const blocks = useMemo(() => {
    const result = [];
    let paragraph = [], fence = "";
    function flush() {
      if (paragraph.length) result.push(h4("p", { key: result.length }, paragraph.join("\n")));
      paragraph = [];
    }
    for (const line of text.split("\n")) {
      const marker = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
      if (marker) {
        if (!fence) fence = marker;
        else if (marker.startsWith(fence)) fence = "";
        paragraph.push(line);
        continue;
      }
      if (fence) {
        paragraph.push(line);
        continue;
      }
      const title = line.match(/^(#{1,6})\s+(.+)/);
      if (!line.trim() || title) flush();
      if (title) result.push(h4(title[1].length === 1 ? "h2" : "h3", { key: result.length }, title[2]));
      else if (line.trim()) paragraph.push(line.replace(/^[-*] /, "\u2022  "));
    }
    flush();
    return result;
  }, [text]);
  return h4("article", { className: "lb-article" }, blocks);
}

// client.modules/extension.js
import { createElement as h5, useEffect as useEffect4, useState as useState5, useSyncExternalStore } from "react";
function Connector({ bridge }) {
  const status = useSyncExternalStore(bridge.subscribe, bridge.snapshot);
  const [connection, show] = useState5(null);
  useEffect4(() => {
    let alive = true, timer;
    async function read2() {
      try {
        const data = await api("capture/status");
        if (alive) show(data.connection);
      } catch {
        if (alive) show({ message: "\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\u4E3B\u673A\u8FDE\u63A5\u72B6\u6001" });
      }
      if (alive) timer = setTimeout(read2, 3e3);
    }
    void read2();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [status.connected]);
  const health = connection && h5(
    "small",
    { className: connection.connected ? "lb-accent" : "", role: "status" },
    "\u4E3B\u673A\u68C0\u6D4B \xB7 " + connection.message + (connection.connected && !status.connected ? "\uFF08\u5176\u4ED6\u6807\u7B7E\u9875\uFF09" : "")
  );
  const [info, loaded] = useState5(null);
  const [retry, reload] = useState5(0);
  const [loadError, failed] = useState5(false);
  const [custom, setCustom] = useState5("");
  const [notice, tell] = useState5("");
  const [error, fail] = useState5("");
  const [busy, setBusy] = useState5(false);
  useEffect4(() => {
    let live = true;
    failed(false);
    api("extension").then((data) => {
      if (live) loaded(data);
    }).catch(() => {
      if (live) failed(true);
    });
    return () => {
      live = false;
    };
  }, [retry]);
  async function connect(id) {
    fail("");
    tell("");
    setBusy(true);
    try {
      await bridge.connect(id, info?.publicKey);
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value, success) {
    fail("");
    try {
      await navigator.clipboard.writeText(value);
      tell(success);
    } catch {
      tell("\u5F53\u524D\u6D4F\u89C8\u5668\u65E0\u6CD5\u590D\u5236\uFF0C\u8BF7\u624B\u52A8\u9009\u4E2D\u5E76\u590D\u5236\u4E0B\u65B9\u5185\u5BB9\u3002");
      fail(value);
    }
  }
  const flowx = globalThis.location?.origin + "/";
  const manage = "chrome://extensions/";
  const supported = typeof globalThis.chrome?.runtime?.sendMessage === "function";
  const row5 = (...items) => h5("div", { className: "lb-row lb-wrap" }, ...items);
  const secondary = (label, action2) => button2(label, action2, "", { disabled: busy });
  const message = h5("small", { className: error ? "lb-error" : "", role: "status" }, error || notice || status.message);
  if (status.connected) return h5(
    "div",
    { className: "ws-install" },
    row5(h5("strong", { className: "lb-grow" }, "workshop \xB7 Figma \u91C7\u96C6"), secondary("\u65AD\u5F00\u8FDE\u63A5", () => {
      tell("");
      fail("");
      bridge.stop();
    })),
    health,
    h5("small", null, status.paired ? "\u5DF2\u914D\u5BF9\u672C\u673A\u3002\u4FDD\u6301\u672C\u6807\u7B7E\u9875\u5F00\u542F\uFF0C\u9884\u6388\u6743\u6D41\u7A0B\u5C06\u81EA\u52A8\u91C7\u96C6\u3002" : "\u666E\u901A\u6269\u5C55\u9700\u8981\u9010\u6279\u786E\u8BA4\u3002\u81EA\u52A8\u8FD0\u884C\u8BF7\u5B89\u88C5\u672C\u673A\u914D\u5BF9\u7248\u3002"),
    !status.paired && info?.paired && h5("a", { href: info.paired, download: true }, "\u4E0B\u8F7D\u672C\u673A\u914D\u5BF9\u7248 ZIP"),
    message
  );
  return h5(
    "section",
    { className: "ws-install", "aria-label": "\u5B89\u88C5 Chrome \u6269\u5C55" },
    row5(
      h5("strong", { className: "lb-grow" }, "\u5B89\u88C5 Chrome \u6269\u5C55"),
      info?.download && h5("a", { href: info.download, download: true }, "\u4E0B\u8F7D\u6269\u5C55 ZIP \xB7 " + info.version)
    ),
    info?.paired && row5(h5("a", { href: info.paired, download: true }, "\u4E0B\u8F7D\u672C\u673A\u914D\u5BF9\u7248 ZIP"), h5("small", null, "\u81EA\u52A8\u8FD0\u884C\u8BF7\u52A0\u8F7D\u6B64 ZIP \u89E3\u538B\u76EE\u5F55\uFF0C\u53EA\u5728\u672C\u673A\u4F7F\u7528\u3002")),
    health,
    loadError ? row5(h5("span", null, "\u65E0\u6CD5\u8BFB\u53D6\u5B89\u88C5\u4FE1\u606F"), secondary("\u91CD\u8BD5", () => reload(retry + 1))) : !info ? h5("small", null, "\u6B63\u5728\u8BFB\u53D6\u968F\u9644\u6269\u5C55\u2026") : h5(
      "ol",
      null,
      h5("li", null, "\u5728 Chrome \u5730\u5740\u680F\u6253\u5F00 ", h5("code", null, manage), "\uFF0C\u5F00\u542F\u300C\u5F00\u53D1\u8005\u6A21\u5F0F\u300D\u3002"),
      h5("li", null, "\u70B9\u51FB\u300C\u52A0\u8F7D\u5DF2\u89E3\u538B\u7684\u6269\u5C55\u7A0B\u5E8F\u300D\uFF0C", info.directory ? "\u9009\u62E9\u4E0B\u65B9\u76EE\u5F55\u3002Mac \u53EF\u6309 \u21E7\u2318G \u7C98\u8D34\u8DEF\u5F84\u3002" : "\u89E3\u538B\u4E0B\u8F7D\u7684 ZIP \u5E76\u9009\u62E9\u542B manifest.json \u7684\u76EE\u5F55\u3002"),
      h5("li", null, "\u5728\u540C\u4E00 Chrome \u6253\u5F00\u672C\u673A Flowx\uFF0C\u5237\u65B0\u540E\u70B9\u300C\u68C0\u6D4B\u5E76\u8FDE\u63A5\u300D\u3002\u5DF2\u914D\u5BF9\u7684\u81EA\u52A8\u6D41\u7A0B\u53EF\u514D\u786E\u8BA4\u3002")
    ),
    info?.directory && row5(
      h5("input", {
        className: "lb-grow",
        readOnly: true,
        value: info.directory,
        "aria-label": "\u6269\u5C55\u76EE\u5F55",
        onFocus: (e) => e.target.select()
      }),
      secondary("\u590D\u5236\u6269\u5C55\u76EE\u5F55", () => copy(info.directory, "\u5DF2\u590D\u5236\u76EE\u5F55\uFF0C\u5728 Chrome \u9009\u62E9\u6587\u4EF6\u5939\u65F6\u7C98\u8D34\u5373\u53EF\u3002"))
    ),
    !supported && h5("small", null, "\u5F53\u524D\u9875\u9762\u65E0\u6CD5\u8C03\u7528\u6269\u5C55\u3002\u8BF7\u5728\u5DF2\u5B89\u88C5\u6269\u5C55\u7684 Chrome \u4E2D\u91CD\u65B0\u6253\u5F00 Flowx\u3002"),
    row5(
      button2(busy ? "\u8FDE\u63A5\u4E2D\u2026" : "\u68C0\u6D4B\u5E76\u8FDE\u63A5", () => connect(info.id), "lb-primary", { disabled: busy || !info?.id }),
      secondary("\u590D\u5236\u7BA1\u7406\u9875\u5730\u5740", () => copy(manage, "\u5DF2\u590D\u5236\uFF0C\u8BF7\u7C98\u8D34\u5230 Chrome \u5730\u5740\u680F\u3002")),
      secondary("\u590D\u5236 Flowx \u5730\u5740", () => copy(flowx, "\u5DF2\u590D\u5236\uFF0C\u8BF7\u7528 Chrome \u6253\u5F00 Flowx\u3002"))
    ),
    message,
    h5(
      "details",
      null,
      h5("summary", null, "\u624B\u52A8\u6307\u5B9A\u5176\u4ED6\u6269\u5C55 ID"),
      row5(
        h5("input", {
          "aria-label": "Chrome \u6269\u5C55 ID",
          placeholder: "32 \u4F4D\u6269\u5C55 ID",
          maxLength: 32,
          value: custom,
          className: "lb-grow",
          disabled: busy,
          onChange: (e) => setCustom(e.target.value)
        }),
        button2("\u8FDE\u63A5\u6269\u5C55", () => connect(custom.trim()), "", { disabled: busy || !custom.trim() })
      )
    )
  );
}

// client.modules/environment.js
var statuses = { connected: "\u5DF2\u8FDE\u63A5", disconnected: "\u5DF2\u65AD\u5F00", unverified: "\u5F85\u91CD\u65B0\u9A8C\u8BC1", expired: "\u6388\u6743\u8FC7\u671F", unavailable: "\u4E0D\u53EF\u7528", error: "\u68C0\u67E5\u5931\u8D25" };
var time4 = (ms) => new Date(ms).toLocaleString("zh-CN", { hour12: false });
var small = (text, cls = "") => h6("small", { className: cls }, text);
var row = (label, value, tone2 = "") => h6(
  "div",
  { className: "ws-fact", key: label },
  h6("span", null, label),
  h6("span", { className: tone2 }, value)
);
var tag = (ok) => ok ? "lb-accent" : "ws-warn";
var card = (...content) => h6("section", { className: "ws-probe" }, ...content);
var head = (name, action2) => h6("div", { className: "lb-row lb-wrap" }, h6("strong", { className: "lb-grow" }, name), action2);
async function read(path, signal) {
  const response = await fetch("/api/" + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(15e3)]), cache: "no-store" });
  if (!response.ok) throw Error();
  return response.json();
}
async function catalog(agent, signal) {
  if (!agent.loaded || !agent.ready && !agent.app) return { issue: agent.issue };
  const models = await read("agent/models/codex", signal).catch(() => null);
  const list = Array.isArray(models) ? models.filter((m) => m && typeof m.id === "string" && m.id) : [];
  const current = list.find((m) => m.default);
  const apps = agent.app ? await read("apps?local=1", signal).catch(() => null) : null;
  const app = Array.isArray(apps) ? apps.find((a) => a.id === agent.app) : null;
  const status = app?.status;
  const blocked = agent.app && status !== "connected";
  const issue = blocked ? "\u8BF7\u5230 Flowx \u7684 Apps \u68C0\u67E5 ChatGPT-Codex \u8FDE\u63A5\u540E\u91CD\u65B0\u68C0\u6D4B\u3002" : !list.length ? "\u65E0\u6CD5\u83B7\u53D6\u6A21\u578B\u76EE\u5F55\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A Codex \u767B\u5F55\u548C\u7F51\u7EDC\u3002" : "";
  return {
    name: app?.name || "Codex",
    connection: agent.app ? statuses[status] || "\u672A\u83B7\u53D6" : "\u65E0\u9700 Apps \u7ED1\u5B9A",
    method: app?.method === "local" ? "\u672C\u673A" : app?.method,
    connected: agent.app ? status === "connected" : void 0,
    count: list.length,
    model: current?.id || "",
    label: current?.name || current?.id,
    images: current?.images,
    issue
  };
}
function AgentPanel({ data, models, busy, onTest, error, checking }) {
  const { agent, last, binding: b } = data;
  const pending = !models;
  const issue = models?.issue;
  const ok = !!models?.count && !issue && agent.ready;
  return h6(
    "div",
    { className: "lb-stack" },
    card(
      head("Agent \u4E0E\u6A21\u578B", button2(busy ? "\u6B63\u5728\u6D4B\u8BD5\u2026" : "\u6D4B\u8BD5\u8FDE\u63A5", onTest, "lb-primary", { disabled: checking || !ok || busy || data.testing })),
      row("Flowx Agent", agent.loaded ? "\u670D\u52A1\u5DF2\u52A0\u8F7D" : "\u670D\u52A1\u672A\u52A0\u8F7D", tag(agent.loaded)),
      row("\u63D0\u4F9B\u65B9", models?.name || (!pending ? "\u4E0D\u53EF\u7528" : "\u6B63\u5728\u68C0\u6D4B\u2026")),
      models?.connection && row("\u5E94\u7528\u8FDE\u63A5", [models.connection, models.method].filter(Boolean).join(" \xB7 "), tag(models.connected !== false)),
      row("\u6A21\u578B\u76EE\u5F55", pending ? "\u6B63\u5728\u8BFB\u53D6\u2026" : models.count ? models.count + " \u4E2A\u6A21\u578B" : "\u4E0D\u53EF\u7528", pending ? "" : tag(models.count)),
      models?.count > 0 && row("\u76EE\u5F55\u9ED8\u8BA4\u6A21\u578B", models.label || "\u672A\u6307\u5B9A\uFF0C\u968F Codex \u914D\u7F6E"),
      typeof models?.images === "boolean" && row("\u56FE\u7247\u8F93\u5165", models.images ? "\u652F\u6301" : "\u4E0D\u652F\u6301", tag(models.images)),
      (issue || agent.issue) && small(issue || agent.issue, "ws-warn"),
      h6(
        "div",
        { role: "status", className: "ws-result" },
        busy || data.testing ? "\u7B49\u5F85\u6A21\u578B\u56DE\u590D\uFF0C\u6700\u957F 45 \u79D2\u2026" : error ? small(error, "lb-error") : last ? h6(
          "div",
          null,
          h6("strong", { className: tag(last.ok) }, "\u4E0A\u6B21\u6D4B\u8BD5 \xB7 " + last.message),
          h6("div", null, small([last.model || "Codex \u81EA\u52A8\u9009\u62E9", last.ms + " ms", time4(last.at)].join(" \xB7 ")))
        ) : "\u5C1A\u672A\u6D4B\u8BD5\u6A21\u578B\u56DE\u590D"
      ),
      small("\u6D4B\u8BD5\u4F1A\u5728 Flowx \u65B0\u5EFA\u4E00\u6B21\u53EA\u8BFB\u4F1A\u8BDD\uFF0C\u53D1\u9001\u56FA\u5B9A\u77ED\u53E5\uFF0C\u4E0D\u9644\u5E26\u9879\u76EE\u8D44\u6599\u3002\u53EF\u80FD\u6D88\u8017\u6A21\u578B\u989D\u5EA6\u3002")
    ),
    card(
      head("\u9879\u76EE\u4E0E\u670D\u52A1"),
      row("\u5F53\u524D\u9879\u76EE", b?.name || "\u6682\u65E0\u9879\u76EE"),
      b && row("\u5DE5\u7A0B\u7ED1\u5B9A", b.bound ? "\u5DF2\u7ED1\u5B9A \xB7 " + b.agent : b.issue, tag(b.bound)),
      b?.cwd && row("\u5DE5\u7A0B\u76EE\u5F55", b.cwd),
      row("\u9700\u6C42\u8D44\u6599\u5E93", data.blobs ? "Blob \u53EF\u7528" : "Blob \u4E0D\u53EF\u7528", tag(data.blobs)),
      row("\u5DE5\u4F5C\u6D41\u670D\u52A1", data.workflows ? "\u5DF2\u52A0\u8F7D" : "\u672A\u52A0\u8F7D", tag(data.workflows))
    )
  );
}
function Tools({ tools, settings }) {
  const [msg, setMsg] = useState6("");
  if (!tools) return small("\u6B63\u5728\u68C0\u67E5\u4E3B\u673A\u5DE5\u5177\u548C\u5DE5\u7A0B\u6587\u4EF6\u2026");
  if (tools.error) return small("\u5DE5\u5177\u68C0\u6D4B\u5931\u8D25\uFF0C\u8BF7\u91CD\u65B0\u68C0\u6D4B\u3002", "lb-error");
  const { binding: b, files, rows, devices, command } = tools;
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setMsg("\u5DF2\u590D\u5236\uFF0C\u8BF7\u5728\u9879\u76EE\u8BBE\u7F6E\u4E2D\u6838\u5BF9\u5E76\u4FDD\u5B58\u3002");
    } catch {
      setMsg("\u8BF7\u624B\u52A8\u590D\u5236\u4E0A\u65B9\u547D\u4EE4\u3002");
    }
  }
  return h6(
    "div",
    { className: "lb-stack" },
    card(
      head(b?.name || "\u5DE5\u7A0B\u914D\u7F6E", b && button2("\u9879\u76EE\u8BBE\u7F6E", settings)),
      b?.bound ? row("\u5DE5\u7A0B\u76EE\u5F55", b.cwd) : small(b?.issue || "\u5BFC\u5165\u5E76\u7ED1\u5B9A\u5DE5\u7A0B\u540E\uFF0C\u53EF\u68C0\u6D4B\u9879\u76EE\u6587\u4EF6\u3002", "ws-warn"),
      files.workspaces.length > 0 && row("Workspace", files.workspaces.join("\u3001")),
      files.projects.length > 0 && row("Xcode \u5DE5\u7A0B", files.projects.join("\u3001")),
      files.schemes.length > 0 && row("\u5171\u4EAB Scheme", files.schemes.join("\u3001")),
      b?.bound && /iOS|macOS/.test(b.platform) && !files.projects.length && !files.workspaces.length && small("\u5728\u5DE5\u7A0B\u6839\u76EE\u5F55\u3001ios \u548C macos \u4E2D\u5747\u672A\u53D1\u73B0 Xcode \u5DE5\u7A0B\u3002", "ws-warn"),
      b?.bound && row("\u6784\u5EFA\u6B65\u9AA4", b.build ? "\u5DF2\u586B\u5199\uFF0C\u5C1A\u672A\u6267\u884C" : "\u672A\u914D\u7F6E\uFF0C\u8BF7\u5728\u9879\u76EE\u8BBE\u7F6E\u4E2D\u586B\u5199", tag(b.build)),
      command && h6(
        "details",
        null,
        h6("summary", null, "\u6784\u5EFA\u547D\u4EE4\u5EFA\u8BAE \xB7 " + devices[0].name + " \xB7 iOS " + devices[0].os),
        h6("pre", null, command),
        button2("\u590D\u5236\u547D\u4EE4", copy),
        small(msg || "\u8BF7\u5148\u786E\u8BA4 Scheme \u548C\u8BBE\u5907\uFF0C\u68C0\u6D4B\u4E0D\u4F1A\u4FEE\u6539\u8BBE\u7F6E\u6216\u6267\u884C\u6784\u5EFA\u3002")
      )
    ),
    card(
      head("\u672C\u673A\u5DE5\u5177", small(time4(tools.at))),
      rows.map((r) => row(r.label, r.value, tag(r.ok))),
      devices?.length > 0 && h6(
        "details",
        null,
        h6("summary", null, "\u67E5\u770B\u53EF\u7528\u6A21\u62DF\u5668"),
        devices.map((d) => h6("div", { key: d.id }, d.name + " \xB7 iOS " + d.os + (d.booted ? " \xB7 \u5DF2\u542F\u52A8" : "")))
      ),
      small("\u5DE5\u5177\u8DEF\u5F84\u8868\u793A\u627E\u5230\u4E86\u53EF\u6267\u884C\u6587\u4EF6\uFF0C\u672A\u9A8C\u8BC1\u4F9D\u8D56\u548C\u7F16\u8BD1\u7ED3\u679C\u3002")
    )
  );
}
function DocmostPanel({ refresh }) {
  const [status, setStatus] = useState6(null);
  const [busy, setBusy] = useState6(false);
  const [error, fail] = useState6("");
  const form = useRef3(null), lock = useRef3(false);
  useEffect5(() => {
    let live = true;
    async function read2() {
      try {
        const data = await api("docmost");
        if (!live) return;
        setStatus(data);
        if (data.installed && data.remembered && !data.connected && !data.needsLogin) {
          setBusy(true);
          const result = await post("docmost/restore", {});
          if (live) setStatus(result);
        }
      } catch (err) {
        if (live) fail(err.message || "\u65E0\u6CD5\u68C0\u67E5 Docmost MCP\u3002");
      } finally {
        if (live) setBusy(false);
      }
    }
    fail("");
    void read2();
    return () => {
      live = false;
    };
  }, [refresh]);
  const signed = status?.remembered || status?.connected;
  async function change(action2) {
    if (!status || busy || lock.current) return;
    const input = {};
    if (action2 === "connect") {
      const fields2 = form.current.elements;
      Object.assign(input, {
        origin: status.origin,
        email: fields2.email.value.trim(),
        password: fields2.password.value,
        remember: !!fields2.remember?.checked
      });
      fields2.password.value = "";
    }
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      const result = await post("docmost/" + action2, input);
      setStatus(result);
    } catch (err) {
      fail(err.message);
      try {
        setStatus(await api("docmost"));
      } catch {
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  if (status && !status.origin) return card(
    head("Docmost MCP"),
    row("\u7AD9\u70B9", "\u5C1A\u672A\u914D\u7F6E", "ws-warn"),
    h6("p", null, "\u5728\u542F\u52A8 Flowx \u524D\uFF0C\u5C06\u4E3B\u673A\u73AF\u5883\u53D8\u91CF WORKSHOP_DOCMOST_URL \u8BBE\u4E3A\u81EA\u5DF1\u7684 Docmost HTTPS \u7AD9\u70B9\u6839\u5730\u5740\uFF0C\u4E0D\u542B\u672B\u5C3E\u659C\u6760\u3002\u91CD\u542F\u540E\u518D\u767B\u5F55\u3002"),
    small("\u4E5F\u53EF\u4EE5\u76F4\u63A5\u5BFC\u5165 Markdown \u6216\u7EAF\u6587\u672C\u9700\u6C42\uFF0C\u65E0\u9700\u8FDE\u63A5 Docmost\u3002")
  );
  const state = !status ? "\u68C0\u67E5\u4E2D\u2026" : status.connected ? "\u5DF2\u8FDE\u63A5" : !status.installed ? "\u672A\u5B89\u88C5" : status.needsLogin ? "\u9700\u91CD\u65B0\u767B\u5F55" : status.remembered ? busy ? "\u6B63\u5728\u6062\u590D\u767B\u5F55\u2026" : "\u767B\u5F55\u5DF2\u4FDD\u5B58 \xB7 \u672A\u8FDE\u63A5" : "\u672A\u8FDE\u63A5";
  return card(
    head("Docmost MCP"),
    row("\u7AD9\u70B9", status?.origin ?? "\u68C0\u67E5\u4E2D\u2026"),
    row("\u8FDE\u63A5\u72B6\u6001", state, tag(status?.connected)),
    status && !status.installed && h6("p", null, "\u5728\u672C\u673A\u5B89\u88C5\u540E\u91CD\u65B0\u68C0\u6D4B\u3002", h6("pre", null, "uv tool install docmost-mcp-oss==0.6.0")),
    (status?.installed || signed) && h6(
      "form",
      {
        className: "lb-stack",
        ref: form,
        onSubmit: (e) => {
          e.preventDefault();
          void change(signed ? "disconnect" : "connect");
        },
        autoComplete: "off"
      },
      !signed && h6("input", { type: "email", name: "email", placeholder: "Docmost \u767B\u5F55\u90AE\u7BB1", "aria-label": "Docmost \u767B\u5F55\u90AE\u7BB1", required: true, disabled: busy }),
      !signed && h6("input", { type: "password", name: "password", placeholder: "Docmost \u5BC6\u7801", "aria-label": "Docmost \u5BC6\u7801", autoComplete: "off", required: true, disabled: busy }),
      !signed && status.canRemember && h6(
        "label",
        { className: "lb-row", style: { flexDirection: "row", cursor: "pointer" } },
        h6("input", { type: "checkbox", name: "remember", disabled: busy, style: { width: 16, height: 16, padding: 0 } }),
        "\u5728\u8FD9\u53F0 Mac \u4E0A\u8BB0\u4F4F\u767B\u5F55"
      ),
      status.needsLogin ? small("\u8BF7\u5148\u5FD8\u8BB0\u5DF2\u5931\u6548\u7684\u767B\u5F55\uFF0C\u518D\u4F7F\u7528\u65B0\u5BC6\u7801\u8FDE\u63A5\u3002") : status.remembered ? small("\u5DF2\u4FDD\u5B58\u5230 macOS \u94A5\u5319\u4E32\u3002\u4E3B\u673A\u91CD\u542F\u540E\uFF0C\u6253\u5F00\u6B64\u9762\u677F\u6216\u6267\u884C\u300C\u521B\u5EFA\u9700\u6C42\u300D\u4F1A\u81EA\u52A8\u8FDE\u63A5\u3002") : !signed && status.canRemember ? small("\u52FE\u9009\u540E\u5C06\u90AE\u7BB1\u548C\u5BC6\u7801\u4FDD\u5B58\u5230 macOS \u94A5\u5319\u4E32\uFF0C\u91CD\u542F\u540E\u53EF\u81EA\u52A8\u8FDE\u63A5\u3002\u672A\u52FE\u9009\u65F6\u53EA\u5728\u672C\u6B21\u4E3B\u673A\u8FD0\u884C\u671F\u95F4\u6709\u6548\u3002") : small("\u672C\u6B21\u8FDE\u63A5\u53EF\u8DE8\u9875\u9762\u5237\u65B0\u4F7F\u7528\uFF0C\u4E3B\u673A\u91CD\u542F\u540E\u9700\u91CD\u65B0\u767B\u5F55\u3002"),
      small("\u672C\u673A Flowx \u5171\u7528\u6B64\u53EA\u8BFB\u8FDE\u63A5\u3002\u8BF7\u4EC5\u8FD0\u884C\u53EF\u4FE1\u5DE5\u4F5C\u6D41\uFF0C\u6B63\u6587\u4F1A\u4FDD\u5B58\u5728\u9700\u6C42\u5E93\u548C\u8FD0\u884C\u8BB0\u5F55\u4E2D\u3002"),
      status.remembered && !status.connected && !status.needsLogin && status.installed && h6("button", {
        type: "button",
        disabled: busy,
        className: "lb-primary",
        onClick: () => change("restore")
      }, busy ? "\u6B63\u5728\u6062\u590D\u767B\u5F55\u2026" : "\u91CD\u65B0\u8FDE\u63A5"),
      h6(
        "button",
        { type: "submit", disabled: busy, className: signed ? "" : "lb-primary" },
        status.remembered ? "\u65AD\u5F00\u5E76\u5FD8\u8BB0\u767B\u5F55" : busy ? "\u5904\u7406\u4E2D\u2026" : status.connected ? "\u65AD\u5F00 Docmost" : "\u8FDE\u63A5 Docmost"
      )
    ),
    h6("div", { role: "status", className: "lb-error" }, error),
    small("\u5728 Flowx \u753B\u5E03\u6DFB\u52A0\u300C\u521B\u5EFA\u9700\u6C42\u300D\uFF0C\u7C98\u8D34 Docmost \u9875\u9762\u94FE\u63A5\u5E76\u9009\u62E9\u9879\u76EE\u3002")
  );
}
function Check({ bridge, project, close, settings }) {
  const { connected } = useSyncExternalStore2(bridge.subscribe, bridge.snapshot);
  const dialog = useRef3(null), lock = useRef3(false);
  const [tab, choose] = useState6(0);
  const [refresh, bump] = useState6(0);
  const [checking, pending] = useState6(true);
  const [data, setData] = useState6(null);
  const [models, setModels] = useState6(null);
  const [tools, setTools] = useState6(null);
  const [busy, setBusy] = useState6(false);
  const [error, fail] = useState6("");
  useEffect5(() => {
    dialog.current.showModal();
  }, []);
  useEffect5(() => {
    const ctrl = new AbortController();
    const { signal } = ctrl;
    const query = project ? { project } : {};
    pending(true);
    fail("");
    const toolsRequest = api("environment/tools", query).then((v) => {
      if (!signal.aborted) setTools(v);
    }).catch(() => {
      if (!signal.aborted) setTools({ error: true });
    });
    const modelRequest = api("environment", query).then(async (v) => {
      if (signal.aborted) return;
      setData(v);
      const info = await catalog(v.agent, signal);
      if (!signal.aborted) setModels(info);
    }).catch(() => {
      if (!signal.aborted) {
        setData(null);
        fail("\u65E0\u6CD5\u8BFB\u53D6\u73AF\u5883\u4FE1\u606F\uFF0C\u8BF7\u91CD\u65B0\u68C0\u6D4B\u3002");
      }
    });
    Promise.allSettled([toolsRequest, modelRequest]).then(() => {
      if (!signal.aborted) pending(false);
    });
    return () => ctrl.abort();
  }, [project, refresh]);
  useEffect5(() => {
    if (!data?.testing) return;
    let live = true, timer;
    async function sync() {
      try {
        const state = await api("environment", project ? { project } : {});
        if (!live) return;
        setData(state);
        if (state.testing) timer = setTimeout(sync, 1800);
      } catch {
        if (live) {
          setData((old) => old && { ...old, testing: false });
          fail("\u65E0\u6CD5\u8BFB\u53D6\u6D4B\u8BD5\u8FDB\u5EA6\uFF0C\u8BF7\u91CD\u65B0\u68C0\u6D4B\u3002");
        }
      }
    }
    timer = setTimeout(sync, 1800);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [data?.testing, project, refresh]);
  async function test() {
    if (lock.current || !models?.count || models.issue) return;
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      const last = await post("environment/test", { confirm: true, model: models.model });
      setData((prev) => ({ ...prev, last }));
    } catch (e) {
      fail(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return h6(
    "dialog",
    { ref: dialog, className: "ws-check", onCancel: close, "aria-label": "\u73AF\u5883\u68C0\u67E5" },
    h6(
      "div",
      { className: "lb-row" },
      h6("h2", { className: "lb-grow" }, "\u73AF\u5883\u68C0\u67E5"),
      button2(checking ? "\u68C0\u6D4B\u4E2D\u2026" : "\u91CD\u65B0\u68C0\u6D4B", () => bump((v) => v + 1), "", { disabled: busy || checking }),
      button2("\u5173\u95ED", close, "lb-quiet")
    ),
    h6("div", { className: "ws-check-tabs" }, ["Agent \u4E0E\u6A21\u578B", "\u5DE5\u7A0B\u5DE5\u5177\u94FE", "Chrome \u91C7\u96C6", "Docmost"].map((name, i) => button2(name + (i === 2 ? connected ? " \xB7 \u5DF2\u8FDE\u63A5" : " \xB7 \u672A\u8FDE\u63A5" : ""), () => choose(i), "", { key: name, "aria-pressed": tab === i }))),
    h6(
      "div",
      { className: "ws-check-body lb-stack", key: tab },
      tab === 3 ? h6(DocmostPanel, { refresh }) : tab === 2 ? h6(Connector, { bridge }) : tab === 1 ? h6(Tools, { tools, settings }) : data ? h6(AgentPanel, { data, models, busy, onTest: test, error, checking }) : small(error || "\u6B63\u5728\u68C0\u6D4B Flowx \u670D\u52A1\u2026")
    )
  );
}

// client.modules/import-project.js
import { createElement as h8, useEffect as useEffect7, useRef as useRef5, useState as useState8 } from "react";

// client.modules/projects.js
import { createElement as h7, useEffect as useEffect6, useState as useState7, useRef as useRef4 } from "react";
var fields = [
  ["platform", "\u9879\u76EE\u7C7B\u578B", "\u4F8B\u5982 iOS\u3001Android\u3001Web", 80],
  ["stack", "\u8BED\u8A00\u4E0E\u6846\u67B6", "Swift \xB7 UIKit", 160],
  ["repository", "Git \u4ED3\u5E93", "\u4E0D\u542B\u8BBF\u95EE\u51ED\u636E\u7684\u4ED3\u5E93\u5730\u5740", 512],
  ["components", "\u7EC4\u4EF6\u5E93\u76EE\u5F55", "Sources/Components", 512],
  ["assets", "\u8D44\u6E90\u76EE\u5F55", "Assets.xcassets", 512],
  ["conventions", "\u5F00\u53D1\u89C4\u8303", "\u5DE5\u7A0B\u5185\u7684\u89C4\u8303\u8DEF\u5F84\u6216\u7EA6\u675F\uFF0C\u968F\u4EFB\u52A1\u5FEB\u7167\u53D1\u9001\u7ED9 Agent", 4e3],
  ["build", "\u6784\u5EFA\u548C\u6D4B\u8BD5\u6B65\u9AA4", "\u4F9B\u6784\u5EFA Agent \u6267\u884C\uFF0C\u4EC5\u586B\u5199\u5141\u8BB8\u5728\u672C\u673A\u5DE5\u7A0B\u4E2D\u8FD0\u884C\u7684\u547D\u4EE4\u548C\u76EE\u6807", 1500]
];
function ProfileFields({ profile, change, disabled = false }) {
  return h7("div", { className: "ws-fields" }, fields.map(([key, title, placeholder, maxLength]) => h7("label", { key, className: maxLength > 500 ? "ws-wide" : "" }, title, h7(maxLength > 1e3 ? "textarea" : "input", {
    placeholder,
    maxLength,
    disabled,
    value: profile[key],
    onChange: (e) => change({ ...profile, [key]: e.target.value })
  }))));
}
var option = (v, label) => h7("option", { key: v, value: v }, label);
function ProjectSettings({ project, api: api2, post: post2, close, saved, jump }) {
  const dialog = useRef4();
  const [data, setData] = useState7(null);
  const [form, setForm] = useState7(null);
  const [tab, change] = useState7("\u57FA\u672C\u4FE1\u606F");
  const [error, setError] = useState7("");
  const [busy, setBusy] = useState7(false);
  const [dirty, setDirty] = useState7(false);
  useEffect6(() => {
    dialog.current.showModal();
    let live = true;
    api2("project/settings", { project }).then((result) => {
      if (!live) return;
      const { cwd, ...config } = result.config;
      setForm(config);
      setData(result);
    }).catch((e) => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [project]);
  const canLeave = () => !busy && (!dirty || window.confirm("\u653E\u5F03\u5C1A\u672A\u4FDD\u5B58\u7684\u9879\u76EE\u8BBE\u7F6E\uFF1F"));
  const cancel = () => {
    if (canLeave()) close();
  };
  const update = (patch) => {
    setDirty(true);
    setForm((old) => ({ ...old, ...patch }));
  };
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      saved(await post2("project/settings", form));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  function bind(kind2, id) {
    const bindings = { ...form.bindings };
    const flow = data.flows.find((item) => item.id === id);
    if (flow) bindings[kind2] = { id, revision: flow.revision };
    else delete bindings[kind2];
    update({ bindings });
  }
  function panel() {
    const agent = data.agents.find((a) => a.id === form.agentProject);
    if (tab === "\u6700\u8FD1\u6267\u884C") return h7(
      "div",
      { className: "lb-stack" },
      data.recent.length === 0 && h7("small", null, "\u9879\u76EE\u8FD8\u6CA1\u6709\u5DE5\u4F5C\u6D41\u6267\u884C\u8BB0\u5F55\u3002"),
      data.recent.map((r) => h7(
        "div",
        { key: r.runId, className: "lb-row lb-wrap lb-rule" },
        h7("div", { className: "lb-grow" }, h7("strong", null, r.title + " \xB7 r" + r.revision), h7(
          "p",
          null,
          h7("small", null, (r.kind === "chain" ? "\u9700\u6C42\u5230 UI \u5B9E\u65BD" : data.actions[r.kind]) + " \xB7 " + new Date(r.created).toLocaleString())
        )),
        button2("\u67E5\u770B\u8BB0\u5F55", () => {
          if (canLeave()) jump(r);
        })
      ))
    );
    if (tab === "\u9ED8\u8BA4\u5DE5\u4F5C\u6D41") return h7(
      "div",
      { className: "lb-stack" },
      h7("small", null, "\u9ED8\u8BA4\u753B\u5E03\u9996\u6B21\u8FD0\u884C\u65F6\u521B\u5EFA\u3002\u53EF\u6539\u7528 Flowx \u4E2D\u652F\u6301\u624B\u52A8\u89E6\u53D1\u7684\u753B\u5E03\u3002\u81EA\u5B9A\u4E49\u753B\u5E03\u6309\u539F\u914D\u7F6E\u6267\u884C\uFF0C\u8BF7\u6838\u5B9E\u5B83\u4F7F\u7528\u7684\u662F\u5F53\u524D\u9700\u6C42\u53C2\u6570\u3002"),
      Object.entries(data.actions).map(([kind2, name]) => {
        const binding = form.bindings[kind2];
        const valid = !binding || data.flows.some((f) => f.id === binding.id && f.revision === binding.revision);
        const flow = data.flows.find((f) => f.id === binding?.id);
        return h7(
          "label",
          { key: kind2 },
          name,
          h7(
            "select",
            { value: valid ? binding?.id ?? "" : "?", onChange: (e) => bind(kind2, e.target.value) },
            !valid && h7("option", { disabled: true, value: "?" }, "\u753B\u5E03\u5DF2\u66F4\u65B0\u6216\u79FB\u9664\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9"),
            option("", "workshop \u9ED8\u8BA4\u6D41\u7A0B"),
            data.flows.map((f) => option(f.id, f.title + " \xB7 " + f.revision.slice(0, 7)))
          ),
          flow && h7("small", null, flow.nodes.join(" \u2192 "))
        );
      }),
      h7(
        "details",
        null,
        h7("summary", null, "\u67E5\u770B\u5DE5\u4F5C\u6D41\u8F93\u5165\u7EA6\u5B9A"),
        h7("p", null, "\u53EF\u4F7F\u7528 {{input.project}}\u3001{{input.id}}\u3001{{input.revision}}\u3001{{input.runId}}\u3001{{input.kind}}\u3001{{input.agentProject}} \u548C {{input.cwd}}\u3002"),
        h7("small", null, "\u91C7\u96C6\u63D0\u4F9B target \u548C mode\uFF0C\u8BBE\u8BA1\u63D0\u4F9B batchId\uFF0C\u89C4\u5212\u4E0E\u5B9E\u65BD\u63D0\u4F9B taskId \u548C snapshotId\u3002\u5B9E\u65BD\u8FD8\u5305\u542B\u9650\u65F6 grant\uFF0C\u8BF7\u52FF\u4F20\u7ED9\u5176\u4ED6\u670D\u52A1\u3002")
      )
    );
    return h7(
      "div",
      { className: "lb-stack" },
      h7("label", null, "\u9879\u76EE\u540D\u79F0", h7("input", { value: form.name, maxLength: 64, onChange: (e) => update({ name: e.target.value }) })),
      h7("label", null, "\u9ED8\u8BA4 Agent \u5DE5\u7A0B", h7(
        "select",
        { value: form.agentProject, onChange: (e) => update({ agentProject: e.target.value }) },
        option("", "\u6682\u4E0D\u7ED1\u5B9A"),
        form.agentProject && !agent && option(form.agentProject, "\u5DE5\u7A0B\u5DF2\u5931\u6548\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9"),
        data.agents.map((a) => option(a.id, a.name + " \xB7 " + a.cwd))
      )),
      h7("small", null, agent ? "\u672C\u9879\u76EE\u65B0\u5EFA\u7684\u7814\u53D1\u4EFB\u52A1\u5C06\u4F7F\u7528 " + agent.cwd : "\u5728 Flowx \u7684 Agent \u9875\u6DFB\u52A0\u672C\u5730\u5DE5\u7A0B\u540E\u53EF\u7ED1\u5B9A\u3002\u5BBF\u4E3B\u5DE5\u7A0B\u4E0D\u53EF\u9009\u62E9\u3002"),
      h7(ProfileFields, { profile: form.profile, change: (profile) => update({ profile }) })
    );
  }
  return h7(
    "dialog",
    { ref: dialog, "aria-label": "\u9879\u76EE\u8BBE\u7F6E", className: "ws-settings", onCancel: (e) => {
      e.preventDefault();
      cancel();
    } },
    h7(
      "div",
      { className: "lb-stack" },
      h7("div", { className: "lb-row" }, h7("h2", { className: "lb-grow" }, "\u9879\u76EE\u8BBE\u7F6E"), button2("\u5173\u95ED", cancel, "lb-quiet", { disabled: busy })),
      data && h7("div", { className: "ws-stats" }, ["\u9700\u6C42", "\u5DF2\u9009\u94FE\u63A5", "\u7814\u53D1\u4EFB\u52A1", "\u6267\u884C\u6B21\u6570"].map((k, i) => h7("div", { key: k }, h7("strong", null, [data.summary.documents, data.summary.ready, data.summary.tasks, data.summary.runs][i]), h7("small", null, k)))),
      data && h7("div", { className: "lb-row lb-wrap" }, ["\u57FA\u672C\u4FE1\u606F", "\u9ED8\u8BA4\u5DE5\u4F5C\u6D41", "\u6700\u8FD1\u6267\u884C"].map((k) => button2(k, () => change(k), tab === k ? "lb-primary" : "", { key: k, "aria-pressed": tab === k }))),
      data ? h7("div", { className: "ws-panel-body", key: tab }, panel()) : !error && h7("small", null, "\u6B63\u5728\u8BFB\u53D6\u9879\u76EE\u2026"),
      error && h7("p", { role: "alert", className: "lb-error" }, error),
      data && h7("div", { className: "lb-row" }, h7("small", { className: "lb-grow" }, dirty ? "\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539" : "\u8BBE\u7F6E\u4EC5\u5F71\u54CD\u672C\u9879\u76EE"), button2("\u4FDD\u5B58\u8BBE\u7F6E", save, "lb-primary", { disabled: busy || !dirty || !form.name.trim() }))
    )
  );
}

// client.modules/import-project.js
var methods = [["local", "\u672C\u5730\u76EE\u5F55"], ["git", "Git \u4ED3\u5E93"], ["agent", "\u5DF2\u6709 Agent \u5DE5\u7A0B"]];
function suggestedFolder(url) {
  return url.trim().replace(/\/+$/, "").split(/[/:]/).pop().replace(/\.git$/i, "").slice(0, 120);
}
async function bindProject(post2, preview) {
  const { cwd, identity: identity2, name, profile } = preview;
  let agentProject = preview.agentId;
  if (!agentProject) {
    const response = await fetch("/api/agent/projects", {
      method: "POST",
      headers: { "content-type": "application/json", "x-flowx-agent": "1" },
      body: JSON.stringify({ cwd }),
      signal: AbortSignal.timeout(3e4)
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.id) throw Error(data?.error?.message || "\u65E0\u6CD5\u6CE8\u518C Agent \u5DE5\u7A0B\uFF0C\u8BF7\u68C0\u67E5\u670D\u52A1\u4E0E\u76EE\u5F55\u6743\u9650");
    agentProject = data.id;
  }
  return post2("project/bind", { cwd, identity: identity2, name: name.trim(), profile, agentProject, confirm: true });
}
function ImportProject({ api: api2, post: post2, FilePicker, empty, close, complete }) {
  const dialog = useRef5(), lock = useRef5(false);
  const [source, select] = useState8("local");
  const [data, setData] = useState8(null);
  const [path, setPath] = useState8("");
  const [url, setUrl] = useState8("");
  const [parent, setParent] = useState8("");
  const [custom, setCustom] = useState8(null);
  const [agent, setAgent] = useState8("");
  const [picker, browse] = useState8(false);
  const [preview, show] = useState8(null);
  const [busy, setBusy] = useState8(false);
  const [error, fail] = useState8("");
  const folder = custom ?? suggestedFolder(url);
  const local = source === "local", git = source === "git";
  const cwd = local ? path : parent;
  const setDirectory = local ? setPath : setParent;
  useEffect7(() => {
    let live = true;
    dialog.current.showModal();
    api2("project/sources").then((v) => {
      if (live) {
        setData(v);
        setAgent(v.agents[0]?.id ?? "");
      }
    }).catch((e) => {
      if (live) fail(e.message);
    });
    return () => {
      live = false;
    };
  }, []);
  const dismiss = () => {
    if (!lock.current && !picker) close();
  };
  function change(id) {
    select(id);
    fail("");
  }
  const disabled = busy || !data?.available || (local ? !path.trim() : git ? !url.trim() || !parent.trim() || !folder.trim() : !agent);
  const agentInfo = data?.agents.find((a) => a.id === agent);
  async function submit() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      if (preview) {
        const result2 = await bindProject(post2, preview);
        await complete(result2);
        return;
      }
      const input = local ? { source, cwd: path.trim() } : git ? { source, url: url.trim(), parent: parent.trim(), folder: folder.trim(), confirm: true } : { source, agentProject: agent };
      const result = await post2("project/preview", input);
      if (git) setPath(result.cwd);
      show(result);
    } catch (e) {
      fail(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function directoryField() {
    return h8(
      "div",
      null,
      h8("label", { htmlFor: "ws-path" }, local ? "\u672C\u5730\u5DE5\u7A0B\u76EE\u5F55" : "\u514B\u9686\u5230\u54EA\u4E2A\u76EE\u5F55"),
      h8(
        "div",
        { className: "lb-row" },
        h8("input", {
          className: "lb-grow",
          id: "ws-path",
          placeholder: local ? "\u5DE5\u7A0B\u76EE\u5F55\u7EDD\u5BF9\u8DEF\u5F84" : "\u5DF2\u5B58\u5728\u7684\u7236\u76EE\u5F55\u7EDD\u5BF9\u8DEF\u5F84",
          disabled: busy,
          value: cwd,
          maxLength: 4096,
          onChange: (e) => setDirectory(e.target.value)
        }),
        FilePicker && button2("\u6D4F\u89C8\u2026", () => browse(true), "", { disabled: busy, "aria-label": "\u9009\u62E9\u6587\u4EF6\u5939" })
      )
    );
  }
  function sourcePanel() {
    return h8(
      "div",
      { className: "lb-stack" },
      h8("div", { className: "ws-methods" }, methods.map(([id, label]) => button2(label, () => change(id), "", { key: id, disabled: busy, "aria-pressed": source === id }))),
      !data ? h8("small", null, "\u6B63\u5728\u8BFB\u53D6\u4E3B\u673A\u4FE1\u606F\u2026") : !data.available ? h8("p", null, "\u8BF7\u5728 Flowx \u4E2D\u542F\u7528 Agent \u670D\u52A1\u540E\u518D\u5BFC\u5165\uFF0C\u6216\u5148\u521B\u5EFA\u7A7A\u767D\u9879\u76EE\u3002") : local ? h8(
        "div",
        { className: "lb-stack" },
        directoryField(),
        h8("small", null, "\u9009\u62E9 Flowx \u4E3B\u673A\u4E0A\u7684\u9879\u76EE\u6839\u76EE\u5F55\u3002\u53EA\u8BFB\u53D6\u5DE5\u7A0B\u6807\u8BB0\uFF0C\u4E0D\u590D\u5236\u6E90\u7801\u6216\u8FD0\u884C\u811A\u672C\u3002")
      ) : git ? h8(
        "div",
        { className: "lb-stack" },
        h8("label", null, "Git \u4ED3\u5E93\u5730\u5740", h8("input", {
          placeholder: "https://\u2026 \u6216 git@\u2026",
          autoComplete: "off",
          disabled: busy,
          maxLength: 512,
          value: url,
          onChange: (e) => setUrl(e.target.value)
        })),
        directoryField(),
        h8("label", null, "\u65B0\u6587\u4EF6\u5939\u540D\u79F0", h8("input", { disabled: busy, maxLength: 120, value: folder, onChange: (e) => setCustom(e.target.value) })),
        h8("small", null, "\u4F7F\u7528\u4E3B\u673A\u5DF2\u6709\u7684 Git \u51ED\u636E\u514B\u9686\u5230\u65B0\u6587\u4EF6\u5939\uFF0C\u4E0D\u4F1A\u8986\u76D6\u539F\u76EE\u5F55\u3002\u8BF7\u52FF\u8F93\u5165\u4EE4\u724C\u3002\u53D6\u6D88\u540E\u4ECD\u4FDD\u7559\u5DF2\u514B\u9686\u7684\u6587\u4EF6\u3002")
      ) : data.agents.length ? h8(
        "div",
        { className: "lb-stack" },
        h8("label", null, "\u9009\u62E9 Agent \u5DE5\u7A0B", h8(
          "select",
          { value: agent, disabled: busy, onChange: (e) => setAgent(e.target.value) },
          data.agents.map((item) => h8("option", { key: item.id, value: item.id }, item.name + " \xB7 " + item.cwd))
        )),
        h8("small", null, agentInfo?.cwd)
      ) : h8("p", null, "\u8FD8\u6CA1\u6709\u53EF\u5BFC\u5165\u7684 Agent \u5DE5\u7A0B\u3002\u9009\u62E9\u672C\u5730\u76EE\u5F55\u5373\u53EF\u81EA\u52A8\u6CE8\u518C\u5E76\u7ED1\u5B9A\u3002Flowx \u81EA\u8EAB\u4E0D\u5728\u5217\u8868\u5185\u3002")
    );
  }
  function resultPanel() {
    return h8(
      "div",
      { className: "lb-stack" },
      h8(
        "div",
        { className: "ws-source" },
        h8("strong", null, preview.existing ? "\u5DF2\u5173\u8054\u9879\u76EE \xB7 " + preview.existing.name : preview.agentId ? "\u5C06\u590D\u7528\u5DF2\u6709 Agent \u5DE5\u7A0B" : "\u5C06\u81EA\u52A8\u6CE8\u518C\u5E76\u7ED1\u5B9A Agent \u5DE5\u7A0B"),
        h8("div", null, preview.cwd),
        git && h8("small", null, "\u4ED3\u5E93\u5DF2\u514B\u9686\u5230\u4E0A\u9762\u7684\u76EE\u5F55\u3002")
      ),
      preview.existing ? h8("p", null, "\u6B64\u76EE\u5F55\u5DF2\u7ECF\u5BFC\u5165\uFF0C\u73B0\u6709\u9879\u76EE\u8BBE\u7F6E\u3001\u5DE5\u4F5C\u6D41\u548C\u9700\u6C42\u90FD\u4F1A\u4FDD\u7559\u3002") : h8(
        "div",
        { className: "lb-stack" },
        h8("label", null, "\u9879\u76EE\u540D\u79F0", h8("input", { maxLength: 64, disabled: busy, value: preview.name, onChange: (e) => show({ ...preview, name: e.target.value }) })),
        preview.evidence.length > 0 && h8("small", null, "\u8BC6\u522B\u4F9D\u636E \xB7 " + preview.evidence.join("\u3001")),
        preview.warnings.map((msg, i) => h8("small", { key: i }, msg)),
        h8(ProfileFields, { profile: preview.profile, disabled: busy, change: (profile) => show({ ...preview, profile }) }),
        h8("small", null, "\u4F7F\u7528 workshop \u9ED8\u8BA4\u5DE5\u4F5C\u6D41\u3002\u6784\u5EFA\u6B65\u9AA4\u4EC5\u4F5C\u5EFA\u8BAE\uFF0C\u4E0D\u4F1A\u5728\u5BFC\u5165\u65F6\u6267\u884C\u3002")
      )
    );
  }
  const title = preview ? "\u786E\u8BA4\u5DE5\u7A0B\u4FE1\u606F" : "\u5BFC\u5165\u9879\u76EE";
  return h8(
    "dialog",
    { className: "ws-import", ref: dialog, "aria-label": title, onCancel: (e) => {
      e.preventDefault();
      dismiss();
    } },
    h8(
      "div",
      { className: "ws-import-inner" },
      h8("div", { className: "lb-row" }, h8("h2", { className: "lb-grow" }, title), button2("\u5173\u95ED", dismiss, "lb-quiet", { disabled: busy })),
      h8("div", { className: "ws-import-body", key: preview ? "result" : "source" }, preview ? resultPanel() : sourcePanel()),
      h8(
        "div",
        { className: "ws-import-message " + (error ? "lb-error" : "lb-muted"), role: error ? "alert" : "status" },
        error || (busy ? preview ? "\u6B63\u5728\u6838\u5BF9\u76EE\u5F55\u5E76\u7ED1\u5B9A\u5DE5\u7A0B\u2026" : git ? "\u6B63\u5728\u514B\u9686\u4ED3\u5E93\u5E76\u8BC6\u522B\u5DE5\u7A0B\uFF0C\u8BF7\u4FDD\u6301\u9875\u9762\u6253\u5F00\u2026" : "\u6B63\u5728\u8BC6\u522B\u5DE5\u7A0B\u2026" : preview ? "\u786E\u8BA4\u540E\u4F1A\u5207\u6362\u5230\u5BF9\u5E94\u9879\u76EE\u3002" : "\u9884\u89C8\u5E76\u6838\u5BF9\u540E\uFF0C\u518D\u5C06\u5DE5\u7A0B\u7ED1\u5B9A\u5230 workshop\u3002")
      ),
      h8(
        "div",
        { className: "lb-row" },
        preview ? button2("\u4E0A\u4E00\u6B65", () => {
          if (git) select("local");
          show(null);
          fail("");
        }, "lb-quiet", { disabled: busy }) : button2("\u521B\u5EFA\u7A7A\u767D\u9879\u76EE", empty, "lb-quiet", { disabled: busy }),
        h8("div", { className: "lb-grow" }),
        button2(
          preview ? preview.existing ? "\u6253\u5F00\u5DF2\u6709\u9879\u76EE" : "\u786E\u8BA4\u5BFC\u5165\u5E76\u7ED1\u5B9A" : git ? "\u514B\u9686\u5E76\u8BC6\u522B" : "\u8BC6\u522B\u5DE5\u7A0B",
          submit,
          "lb-primary",
          { disabled: preview ? busy || !preview.name.trim() : disabled }
        )
      )
    ),
    picker && h8(FilePicker, { mode: "directory", initial: cwd.trim() || void 0, onClose: (selected) => {
      browse(false);
      if (selected) {
        setDirectory(selected);
        fail("");
      }
    } })
  );
}

// client.js
import { createElement as h14, useEffect as useEffect12, useRef as useRef10, useState as useState14 } from "react";
import { createPortal } from "react-dom";
import { createRoot as createRoot3 } from "react-dom/client";

// client.modules/automation.js
import { createElement as h11, useEffect as useEffect9, useState as useState11, useRef as useRef7, useSyncExternalStore as useSyncExternalStore4 } from "react";

// client.modules/autopilot.js
import { createElement as h9, useState as useState9 } from "react";
var choices = [["off", "\u9010\u6B21\u786E\u8BA4"], ["review", "\u81EA\u52A8\u91C7\u96C6\uFF0C\u624B\u52A8\u6838\u5BF9\u8303\u56F4"], ["all", "\u81EA\u52A8\u91C7\u96C6\u5E76\u5206\u6790\u6574\u6279"], ["fixed", "\u53EA\u5206\u6790\u9009\u5B9A\u7684\u753B\u677F"]];
function AutoSettings({ policy, batch, doc, cwd, busy, paired, save, close }) {
  const [scope, change] = useState9(policy?.scope ?? "review");
  const [apply2, enable] = useState9(!!policy?.apply);
  const [ids, choose] = useState9(policy?.nodes ?? []);
  const automatic = ["all", "fixed"].includes(scope);
  const fixed = scope === "fixed";
  const items = batch?.source === "chrome" ? batch.items.filter((i) => i.purpose !== "asset") : [];
  const valid = ids.length <= 60 && ids.every((id) => items.some((i) => i.nodeId === id)) && items.some((i) => i.purpose === "design" && ids.includes(i.nodeId));
  const invalid = scope !== "off" && (!paired || fixed && !valid);
  const box = (checked, onChange) => h9("input", { type: "checkbox", style: { width: "auto" }, checked, disabled: busy, onChange: (e) => onChange(e.target.checked) });
  const row5 = (...children) => h9("div", { className: "lb-row lb-wrap" }, ...children);
  return h9(
    "section",
    { className: "lb-stack lb-panel", "aria-label": "\u81EA\u52A8\u8FD0\u884C\u8BBE\u7F6E" },
    row5(h9("strong", null, "\u81EA\u52A8\u8FD0\u884C\u8BBE\u7F6E"), h9("small", null, doc.title + " \xB7 r" + doc.revision)),
    h9("small", { style: { overflowWrap: "anywhere" } }, location.origin + " \xB7 " + doc.target),
    h9(
      "select",
      { "aria-label": "\u81EA\u52A8\u8FD0\u884C\u8303\u56F4", value: scope, disabled: busy, onChange: (e) => {
        change(e.target.value);
        enable(false);
      } },
      choices.map(([value, label]) => h9("option", { key: value, value }, label))
    ),
    scope !== "off" && h9("small", null, "\u6388\u6743\u6B64\u5DE5\u4F5C\u6D41\u901A\u8FC7 Chrome \u8BFB\u53D6\u76EE\u6807\u7684 JSON \u548C PNG\u3002\u590D\u5236\u53EF\u80FD\u6539\u53D8\u526A\u8D34\u677F\u3002\u4FDD\u6301\u672C\u673A Flowx \u6807\u7B7E\u9875\u6253\u5F00\u3002"),
    scope !== "off" && !paired && row5(
      h9("a", { href: "/api/workshop/extension/paired", download: true }, "\u4E0B\u8F7D\u672C\u673A\u914D\u5BF9\u7248 ZIP"),
      h9("small", null, "\u52A0\u8F7D\u89E3\u538B\u76EE\u5F55\u540E\u91CD\u65B0\u8FDE\u63A5\u6269\u5C55\u3002")
    ),
    fixed && h9(
      "div",
      { className: "lb-stack" },
      h9("small", null, items.length ? "\u6279\u6B21 v" + batch.version + " \xB7 \u5DF2\u9009 " + ids.length + " \u9879\u3002\u81F3\u5C11\u4E00\u5F20\u8BBE\u8BA1\u7A3F\uFF0C\u542B\u53C2\u8003\u6700\u591A 60 \u9879\u3002\u6309\u8282\u70B9 ID \u5339\u914D\uFF0C\u7F3A\u5931\u65F6\u505C\u6B62\u3002" : "\u8BF7\u5148\u91C7\u96C6\u5E76\u9009\u62E9 Chrome \u8BBE\u8BA1\u6279\u6B21\u3002"),
      h9("div", { style: { maxHeight: 230, overflow: "auto", scrollbarGutter: "stable" } }, items.map((i) => h9(
        "label",
        { className: "lb-row lb-rule", key: i.nodeId },
        box(ids.includes(i.nodeId), (on) => choose(on ? [...ids, i.nodeId] : ids.filter((id) => id !== i.nodeId))),
        (i.purpose === "reference" ? "\u53C2\u8003 \xB7 " : "") + i.name,
        h9("small", null, i.nodeId + " \xB7 " + i.width + " \xD7 " + i.height)
      ))),
      row5(button2("\u5168\u9009", () => choose(items.map((i) => i.nodeId)), "", { disabled: busy || items.length > 60 }), button2("\u6E05\u7A7A", () => choose([]), "", { disabled: busy }))
    ),
    automatic && h9("small", null, (fixed ? "\u4EC5\u9009\u4E2D\u7684\u8D44\u6599" : "\u6574\u6279\u8D44\u6599\uFF0C\u542B\u540E\u7EED\u65B0\u589E\u753B\u677F") + "\u548C\u9700\u6C42\u4F1A\u53D1\u7ED9 Flowx Agent \u751F\u6210 UI Spec \u4E0E\u53EA\u8BFB\u8BA1\u5212\u3002"),
    automatic && h9("label", { className: "lb-row" }, box(apply2, enable), "\u9884\u6388\u6743\u6309\u8BA1\u5212\u81EA\u52A8\u4FEE\u6539 UI\u3001\u6784\u5EFA\u548C\u6D4B\u8BD5"),
    automatic && h9("small", null, apply2 ? "\u5141\u8BB8\u5199\u5165 " + cwd + "\u3002\u4F7F\u7528 Codex \u81EA\u52A8\u5BA1\u6838\u6743\u9650\uFF0C\u8DF3\u8FC7\u4EBA\u5DE5\u5BA1\u6279\u3002\u7981\u6B62\u63D0\u4EA4\u6216\u63A8\u9001\u3002" : "\u751F\u6210\u8BA1\u5212\u540E\u7B49\u5F85\u4EBA\u5DE5\u6279\u51C6\uFF0C\u624D\u4F1A\u4FEE\u6539\u5DE5\u7A0B\u3002"),
    row5(
      button2(scope === "off" ? "\u5173\u95ED\u81EA\u52A8\u8FD0\u884C" : "\u4FDD\u5B58\u5E76\u6388\u6743", () => save(scope === "off" ? null : {
        scope,
        apply: automatic && apply2,
        nodes: fixed ? ids : [],
        ...fixed ? { batchId: batch.batchId } : {}
      }), "lb-primary", { disabled: busy || invalid }),
      button2("\u53D6\u6D88", close, "", { disabled: busy })
    )
  );
}

// client.modules/capture.js
import { createElement as h10, useEffect as useEffect8, useRef as useRef6, useState as useState10, useSyncExternalStore as useSyncExternalStore3 } from "react";
var ref = ({ project, id, revision }) => ({ project, id, revision });
var active3 = (row5) => row5.state === "queued" || row5.state === "running";
var labels3 = { queued: "\u7B49\u5F85\u8FDE\u63A5", running: "\u91C7\u96C6\u4E2D", completed: "\u5DF2\u8FD4\u56DE", partial: "\u9700\u8981\u6838\u5BF9", cancelled: "\u5DF2\u53D6\u6D88", expired: "\u5DF2\u8D85\u65F6", failed: "\u91C7\u96C6\u5931\u8D25" };
function captureTemplate(doc, mode = "auto") {
  const config = ref(doc);
  const node = (id, type, x, config2 = {}) => ({ id, type, position: { x, y: 160 }, config: config2 });
  const edge = (from, to, fromPort) => ({ id: from + "-" + to, from, to, ...fromPort ? { fromPort } : {} });
  return {
    id: "workshop-capture-" + doc.id + "-r" + doc.revision,
    title: "\u91C7\u96C6\u9700\u6C42\u8BBE\u8BA1\u7A3F \xB7 r" + doc.revision,
    description: "\u6309\u6307\u5B9A\u7248\u672C\u8BFB\u53D6\u8BBE\u8BA1\u76EE\u6807\u3002\u72EC\u7ACB\u91C7\u96C6\u5728\u6269\u5C55\u786E\u8BA4\u540E\u5F00\u59CB\uFF0C\u82E5\u6CA1\u6709\u6709\u6548\u94FE\u63A5\u6216\u56DE\u4F20\u6279\u6B21\u5219\u5728\u5206\u652F\u5904\u7ED3\u675F\u3002",
    graph: {
      nodes: [
        node("manual", "trigger.manual", 50),
        node("target", "workshop.requirement.resolve", 360, config),
        node("linked", "flow.if", 670, { left: "{{target.target}}", operator: "truthy" }),
        node("request", "workshop.capture.request", 980, { ...config, mode }),
        node("receive", "workshop.capture.wait", 1290, { requestId: "{{request.requestId}}" }),
        node("saved", "workshop.capture.check", 1600, { requestId: "{{request.requestId}}", review: false }),
        node("verify", "workshop.capture.verify", 1910, { ...config, batchId: "{{receive.batchId}}" })
      ],
      edges: [
        edge("manual", "target"),
        edge("target", "linked"),
        edge("linked", "request", "true"),
        edge("request", "receive"),
        edge("receive", "saved"),
        edge("saved", "verify")
      ]
    }
  };
}
function download(data) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = data.id + ".flowx.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
}
function sample() {
  const frame = (id, title, x, label) => ({
    nodeId: id,
    purpose: "design",
    path: ["42:8"],
    document: {
      id,
      type: "FRAME",
      name: title,
      absoluteBoundingBox: { x, y: 0, width: 390, height: 844 },
      children: [
        {
          id: id + "1",
          name: "\u624B\u673A\u53F7",
          type: "TEXT",
          characters: "\u8F93\u5165\u624B\u673A\u53F7",
          absoluteBoundingBox: { x: x + 24, y: 128, width: 300, height: 24 },
          style: { fontSize: 16, fontFamily: "System" }
        },
        {
          id: id + "2",
          name: "\u83B7\u53D6\u9A8C\u8BC1\u7801\u6309\u94AE",
          type: "INSTANCE",
          componentId: "20:7",
          absoluteBoundingBox: { x: x + 24, y: 200, width: 342, height: 48 },
          fills: [{ type: "SOLID", color: { r: 0.1, g: 0.46, b: 0.4 } }],
          children: [{ id: id + "3", type: "TEXT", name: "\u64CD\u4F5C", characters: label, absoluteBoundingBox: { x: x + 100, y: 212, width: 180, height: 24 } }]
        },
        { id: id + "4", name: "\u5E2E\u52A9", type: "VECTOR", absoluteBoundingBox: { x: x + 340, y: 48, width: 24, height: 24 } }
      ]
    }
  });
  return {
    schema: "workshop.design/1",
    fileKey: "workshopExample",
    rootId: "42:8",
    expectedIds: ["42:9", "42:10"],
    items: [frame("42:9", "\u9A8C\u8BC1\u7801\u767B\u5F55 \xB7 \u9ED8\u8BA4", 0, "\u83B7\u53D6\u9A8C\u8BC1\u7801"), frame("42:10", "\u9A8C\u8BC1\u7801\u767B\u5F55 \xB7 \u5012\u8BA1\u65F6", 470, "60 \u79D2\u540E\u91CD\u53D1")],
    evidence: { kind: "example" }
  };
}
function Capture({ doc, bridge, selectBatch, notify }) {
  const [mode, setMode] = useState10("auto");
  const [jobs, setJobs] = useState10([]);
  const [tick, setTick] = useState10(0);
  const [error, setError] = useState10("");
  const [busy, setBusy] = useState10(false);
  const [note2, setNote] = useState10("");
  const { connected } = useSyncExternalStore3(bridge.subscribe, bridge.snapshot);
  const demo = doc.target === "https://www.figma.com/design/workshopExample/Design?node-id=42-8";
  const pending = jobs.some(active3);
  const watched = useRef6(/* @__PURE__ */ new Set());
  useEffect8(() => {
    let alive = true, timer;
    const read2 = async () => {
      try {
        const rows = await api("capture/list", ref(doc));
        if (!alive) return;
        setJobs(rows);
        const completed = rows.find((row5) => row5.batchId && watched.current.has(row5.requestId));
        watched.current = new Set(rows.filter(active3).map((row5) => row5.requestId));
        if (completed) {
          selectBatch(completed.batchId);
          notify();
        }
        timer = setTimeout(read2, rows.some(active3) ? 1800 : 8e3);
      } catch (e) {
        if (alive) {
          setError(e.message);
          timer = setTimeout(read2, 8e3);
        }
      }
    };
    void read2();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [tick, doc.id, doc.revision, pending]);
  async function action2(type, job) {
    if (busy) return;
    setError("");
    setNote("");
    setBusy(true);
    try {
      if (type === "demo") {
        const result = await post("design/import", { ...ref(doc), pack: sample() });
        selectBatch(result.batchId);
        notify();
        setNote(result.reused ? "\u793A\u4F8B\u5DF2\u5B58\u5728" : "\u5DF2\u5BFC\u5165\u4E24\u5F20\u793A\u4F8B\u7A3F\u7684\u7ED3\u6784");
      } else if (type === "request") {
        const result = await post("capture/request", { ...ref(doc), target: doc.target, mode, operation: crypto.randomUUID() });
        watched.current.add(result.requestId);
        setJobs((previous) => [result, ...previous]);
        void bridge.poll();
      } else await post("capture/cancel", { ...ref(doc), requestId: job.requestId });
      setTick((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return h10(
    "section",
    { className: "lb-panel lb-stack" },
    h10(
      "div",
      { className: "lb-row lb-wrap" },
      h10("h3", { className: "lb-grow" }, demo ? "\u793A\u4F8B\u8BBE\u8BA1\u8D44\u6599" : "Figma \u91C7\u96C6"),
      demo ? button2("\u8F7D\u5165\u4E24\u5F20\u793A\u4F8B\u7A3F", () => action2("demo"), "lb-primary", { disabled: busy }) : h10(
        "select",
        { value: mode, "aria-label": "\u91C7\u96C6\u8303\u56F4", onChange: (e) => setMode(e.target.value), disabled: busy || pending },
        h10("option", { value: "auto" }, "\u81EA\u52A8\u8BC6\u522B"),
        h10("option", { value: "container" }, "\u5C55\u5F00\u5BB9\u5668"),
        h10("option", { value: "single" }, "\u4FDD\u7559\u6574\u7A3F")
      ),
      !demo && button2(connected ? "\u91C7\u96C6\u8BBE\u8BA1\u7A3F" : "\u521B\u5EFA\u91C7\u96C6\u8BF7\u6C42", () => action2("request"), "lb-primary", { disabled: !doc.target || pending || busy })
    ),
    demo ? h10("small", null, "\u6F14\u793A\u6570\u636E\u53EA\u542B\u4E24\u5F20\u7A3F\u7684\u6A21\u62DF\u7ED3\u6784\uFF0C\u6CA1\u6709 Figma \u539F\u56FE\uFF0C\u4E0D\u4F1A\u6253\u5F00\u5916\u90E8\u94FE\u63A5\u3002") : h10(
      "div",
      null,
      doc.target ? h10("a", { href: doc.target, target: "_blank", rel: "noreferrer" }, "\u5F53\u524D\u76EE\u6807 \xB7 " + new URL(doc.target).searchParams.get("node-id") + " \u2197") : h10("p", null, "\u8BF7\u5148\u5728\u9700\u6C42\u6B63\u6587\u4E2D\u786E\u5B9A\u4E00\u4E2A Figma \u94FE\u63A5\uFF0C\u6216\u76F4\u63A5\u5BFC\u5165\u79BB\u7EBF\u8D44\u6599\u3002"),
      h10("details", { open: connected || void 0 }, h10("summary", null, connected ? "Chrome \u5DF2\u8FDE\u63A5" : "\u8FDE\u63A5 Chrome \u6269\u5C55 \xB7 \u79BB\u7EBF\u5BFC\u5165\u53EF\u8DF3\u8FC7"), h10(Connector, { bridge })),
      h10("small", null, "\u624B\u52A8\u8BF7\u6C42\u53EF\u7B49\u5F85\u8FDE\u63A5 30 \u5206\u949F\u3002\u300C\u91C7\u96C6\u8BBE\u8BA1\u7A3F\u300D\u5DE5\u4F5C\u6D41\u8282\u70B9\u9700\u63D0\u524D\u8FDE\u63A5\u3002")
    ),
    (error || note2) && h10("p", { className: error ? "lb-error" : "lb-accent", role: "status" }, error || note2),
    jobs.filter((job, i) => i < 3 || active3(job)).map((job) => h10(
      "div",
      { className: "lb-row lb-wrap lb-rule", key: job.requestId },
      h10("span", { className: "lb-chip" }, labels3[job.state]),
      h10("small", { className: "lb-grow" }, new Date(job.created).toLocaleTimeString() + " \xB7 " + job.message),
      active3(job) && button2("\u53D6\u6D88\u91C7\u96C6", () => action2("cancel", job), "", { disabled: busy }),
      job.batchId && button2("\u67E5\u770B\u6279\u6B21", () => selectBatch(job.batchId)),
      job.figma && job.batchId && job.runId && button2("\u590D\u5236\u91C7\u96C6\u8FD0\u884C ID", async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify(job.runId));
          setNote("\u5DF2\u590D\u5236\uFF0C\u53EF\u7C98\u8D34\u5230\u300C\u751F\u6210 UI Spec\u300D\u8282\u70B9\u7684\u8BBE\u8BA1\u8D44\u6599\u6765\u6E90\u3002");
        } catch {
          setNote("\u91C7\u96C6\u8FD0\u884C ID \xB7 " + JSON.stringify(job.runId));
        }
      }),
      job.timing && h10(TimingDetails, { job: job.timing })
    ))
  );
}
function CaptureFlow({ doc }) {
  return h10(
    "div",
    { className: "lb-panel lb-stack" },
    h10("h3", null, "\u4ECE\u9700\u6C42\u7248\u672C\u5230\u8BBE\u8BA1\u6279\u6B21"),
    h10("p", null, "\u4E0B\u8F7D\u540E\u4ECE Flowx \u7684\u300C\u5DE5\u4F5C\u6D41\u300D\u5BFC\u5165\u3002\u6A21\u677F\u53EA\u5728\u624B\u52A8\u8FD0\u884C\u540E\u8BF7\u6C42\u91C7\u96C6\u3002\u4FDD\u6301\u5DF2\u914D\u5BF9\u7684 Chrome \u6807\u7B7E\u9875\u6253\u5F00\uFF0C\u5E76\u5728\u6269\u5C55\u4E2D\u786E\u8BA4\u672C\u6B21\u8303\u56F4\u3002"),
    h10("div", null, button2("\u4E0B\u8F7D\u91C7\u96C6\u5DE5\u4F5C\u6D41", () => download(captureTemplate(doc)), "lb-primary"))
  );
}

// client.modules/automation.js
var ref2 = ({ project, id, revision }) => ({ project, id, revision });
var time5 = (t) => new Date(t).toLocaleString("zh-CN");
var labels4 = { waiting: "\u7B49\u5F85\u4E2D", running: "\u8FD0\u884C\u4E2D", retry_wait: "\u7B49\u5F85\u91CD\u8BD5", interrupted: "\u5DF2\u4E2D\u65AD", cancelled: "\u5DF2\u53D6\u6D88", failed: "\u5931\u8D25", completed: "\u5DF2\u7ED3\u675F" };
var outcomes = { partial: "\u6750\u6599\u5F85\u6838\u5BF9", completed: "\u91C7\u96C6\u5B8C\u6210", reported: "\u56DE\u6267\u5F85\u6838\u5B9E", rejected: "\u8BA1\u5212\u5DF2\u62D2\u7EDD", review: "\u5F85\u5BA1\u6838\u8BA1\u5212", unverified: "\u7ED3\u679C\u5F85\u6838\u5B9E", failed: "\u4EFB\u52A1\u5931\u8D25", interrupted: "\u4EFB\u52A1\u4E2D\u65AD", expired: "\u5DF2\u8FC7\u671F", cancelled: "\u91C7\u96C6\u53D6\u6D88" };
var done = (r) => ["completed", "failed", "cancelled"].includes(r.status);
var row2 = (...args) => h11("div", { className: "lb-row" }, ...args);
var small2 = (...args) => h11("small", null, ...args);
var option2 = (v, s) => h11("option", { value: v, key: v }, s);
function download2(data, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
async function launch(doc, kind2, args, meta, notice) {
  const item = meta.choices.find((c) => c.kind === kind2);
  if (!item || item.blocked) throw Error("\u8BF7\u5728\u9879\u76EE\u8BBE\u7F6E\u4E2D\u91CD\u65B0\u786E\u8BA4\u5DE5\u4F5C\u6D41");
  const warning = item.custom ? "\u81EA\u5B9A\u4E49\u753B\u5E03\u53EF\u80FD\u8C03\u7528\u5916\u90E8\u5DE5\u5177\u6216\u5199\u5165\u5DE5\u7A0B\u3002\u8BF7\u6838\u5BF9\u753B\u5E03\u3001\u8F93\u5165\u53CA\u6743\u9650\u3002" : "\u9996\u6B21\u4F7F\u7528\u5C06\u521B\u5EFA\u53EF\u590D\u7528\u7684 Flowx \u753B\u5E03\u3002";
  if (!window.confirm([item.name + " \xB7 " + item.title, doc.title + " \xB7 r" + doc.revision, notice, warning, "\u786E\u8BA4\u542F\u52A8\u672C\u6B21\u5DE5\u4F5C\u6D41\uFF1F"].join("\n"))) return;
  return post("run/start", { ...ref2(doc), kind: kind2, edit: meta.edit, confirm: true, operation: crypto.randomUUID(), ...args });
}
function Result({ doc, record, onAction, busy }) {
  const [data, set] = useState11(null);
  const [error, fail] = useState11("");
  const [note2, write] = useState11("");
  useEffect9(() => {
    let live = true;
    api("run/detail", { ...ref2(doc), runId: record.runId }).then((v) => {
      if (live) set(v);
    }).catch((e) => {
      if (live) fail(e.message);
    });
    return () => {
      live = false;
    };
  }, [record.runId, record.status, record.steps]);
  if (error) return h11("p", { className: "lb-error" }, error);
  if (!data) return small2("\u6B63\u5728\u8BFB\u53D6\u6267\u884C\u8BE6\u60C5\u2026");
  const { report, timeline } = data;
  const audit = ["build", "review", "implement", "chain"].includes(record.kind) && record.status === "completed" && !["rejected", "failed", "unverified", "interrupted", "expired"].includes(record.outcome);
  const decide = (verdict) => onAction("decision", record, { note: note2, verdict });
  return h11(
    "div",
    { className: "lb-stack" },
    small2("\u8FD0\u884C ID \xB7 " + record.runId + " \uFF5C \u753B\u5E03 " + record.definitionId + " \xB7 " + record.flowRevision.slice(0, 10)),
    h11("details", null, h11("summary", null, "\u8282\u70B9\u65E5\u5FD7 \xB7 " + timeline.length), h11("pre", null, timeline.map((s) => time5(s.time) + "  " + s.node + "  " + s.type + " " + s.message).join("\n"))),
    report && row2(
      h11("strong", { className: "lb-grow" }, report.pipeline ? "UI Spec \xB7 " + (report.specs?.length ? report.specs.length + " \u4EFD \xB7 " : "") + report.frames.length + " \u5F20" : report.specs ? "UI Spec \xB7 \u7ED3\u6784\u7248" : "\u6267\u884C\u62A5\u544A"),
      button2("\u4E0B\u8F7D\u62A5\u544A", () => download2(report, "workshop-" + record.runId))
    ),
    report?.pipeline && (report.reviews.length ? h11("details", null, h11("summary", null, "\u5F85\u6838\u5BF9\u9879 \xB7 " + report.reviews.length), small2(report.reviews.join("\u3001"))) : small2("\u5DF2\u901A\u8FC7\u7BA1\u7EBF\u6821\u9A8C\uFF0C\u8BF7\u590D\u6838\u5DE5\u7A0B\u6620\u5C04\u548C\u5B9E\u65BD\u7ED3\u679C\u3002")),
    report?.pipeline && report.specs?.map((spec, i) => h11(
      "details",
      { key: i },
      h11("summary", null, spec.title + " \xB7 " + spec.pages.length + " \u4E2A\u9875\u9762"),
      h11("p", null, spec.shared),
      spec.pages.map((page, j) => h11(
        "div",
        { key: j },
        h11("strong", null, page.title),
        h11("p", null, page.layout),
        Object.entries(page.states).map(([id, text]) => h11("p", { key: id }, id + " \xB7 " + text))
      ))
    )),
    !report?.pipeline && report?.specs?.map((p) => h11(
      "details",
      { key: p.nodeId },
      h11("summary", null, p.name + " \xB7 " + p.width + " \xD7 " + p.height + " \xB7 " + p.summary.nodes + " \u5C42" + (p.truncated ? " \xB7 \u5DF2\u8282\u9009" : "")),
      h11("pre", null, JSON.stringify(p, null, 2))
    )),
    report?.findings?.map((p) => h11(
      "div",
      { key: p.nodeId },
      h11("strong", null, p.name),
      h11("p", null, p.summary),
      ...[["\u7EC4\u4EF6\u6620\u5C04", p.mappings], ["\u95EE\u9898", p.issues], ["\u6539\u8FDB\u5EFA\u8BAE", p.recommendations]].map(([name, list]) => list.length ? h11(
        "div",
        { key: name },
        small2(name),
        h11("ul", null, list.map((v, i) => h11("li", { key: i }, v)))
      ) : null)
    )),
    report?.commands && h11("pre", null, JSON.stringify(report, null, 2)),
    !report && data.output !== "null" && h11("pre", null, data.output + (data.truncated ? "\u2026\u5B8C\u6574\u8F93\u51FA\u8BF7\u5230 Flowx \u67E5\u770B" : "")),
    audit && !record.decision && h11(
      "div",
      { className: "lb-stack" },
      small2("\u4EBA\u5DE5\u590D\u6838\u4EC5\u9488\u5BF9\u672C\u6B21\u7ED3\u679C\u3002\u8BF7\u6838\u5BF9\u5DE5\u7A0B\u7248\u672C\u3001\u622A\u56FE\u548C\u6D4B\u8BD5\u8BB0\u5F55\uFF0C\u6A21\u578B\u81EA\u8FF0\u4E0D\u80FD\u4EE3\u66FF\u9A8C\u6536\u3002"),
      h11("input", { placeholder: "\u586B\u5199\u590D\u6838\u8BF4\u660E\u6216\u6240\u9700\u4FEE\u590D", value: note2, maxLength: 2e3, onChange: (e) => write(e.target.value) }),
      row2(
        button2("\u8BB0\u5F55\u9700\u4FEE\u590D", () => decide("repair"), "", { disabled: busy || !note2.trim() }),
        button2("\u786E\u8BA4\u672C\u6B21\u7ED3\u679C", () => decide("approved"), "lb-primary", { disabled: busy || !note2.trim() })
      )
    ),
    record.decision && h11("p", null, (record.decision.verdict === "approved" ? "\u4EBA\u5DE5\u786E\u8BA4 \xB7 " : "\u9700\u4FEE\u590D \xB7 ") + record.decision.note)
  );
}
function PageSelection({ doc, record, busy, onConfirm }) {
  const [items, setItems] = useState11([]);
  const [error, fail] = useState11("");
  const [ids, select] = useState11([]);
  useEffect9(() => {
    let live = true;
    api("design/read", { ...ref2(doc), batchId: record.batchId }).then((batch) => {
      if (!live) return;
      const pages = batch.items.filter((i) => i.purpose !== "asset");
      setItems(pages);
      select(pages.length <= 60 ? pages.map((i) => i.nodeId) : []);
    }).catch((e) => {
      if (live) fail(e.message);
    });
    return () => {
      live = false;
    };
  }, [doc.id, record.batchId]);
  const count = items.filter((i) => i.purpose === "design" && ids.includes(i.nodeId)).length;
  return h11(
    "section",
    { className: "lb-panel lb-stack" },
    h11("strong", null, "\u6838\u5BF9 Page \u8303\u56F4 \xB7 \u5DF2\u9009 " + ids.length + "/" + items.length + " \u5F20"),
    small2(error || "\u8BF7\u6392\u9664\u5386\u53F2\u7A3F\u548C\u65E0\u5173\u9875\u9762\u3002\u4EC5\u52FE\u9009\u7684\u8D44\u6599\u4F1A\u4EA4\u7ED9 Agent\uFF0C\u53C2\u8003\u8D44\u6599\u53EA\u7528\u4E8E\u7406\u89E3\u8BBE\u8BA1\uFF0C\u4E0D\u5355\u72EC\u5B9E\u65BD\u3002\u6700\u591A 60 \u9879\uFF0C\u81F3\u5C11\u4E00\u5F20\u8BBE\u8BA1\u7A3F\u3002"),
    row2(
      button2("\u5168\u9009", () => select(items.map((i) => i.nodeId)), "", { disabled: busy || items.length > 60 }),
      button2("\u6E05\u7A7A", () => select([]), "", { disabled: busy })
    ),
    h11("div", { style: { maxHeight: 280, overflow: "auto", scrollbarGutter: "stable" } }, items.map((i) => h11(
      "label",
      { key: i.nodeId, className: "lb-row lb-rule" },
      h11("input", {
        type: "checkbox",
        checked: ids.includes(i.nodeId),
        disabled: busy,
        style: { width: "auto" },
        onChange: (e) => select(e.target.checked ? [...ids, i.nodeId] : ids.filter((n) => n !== i.nodeId))
      }),
      i.purpose === "reference" ? "\u53C2\u8003 \xB7 " + i.name : i.name,
      small2(i.nodeId + " \xB7 " + i.width + " \xD7 " + i.height + " \xB7 " + (i.scale >= 2 ? i.scale + "\xD7" : "\u7F3A\u539F\u56FE"))
    ))),
    button2("\u786E\u8BA4\u8303\u56F4\u5E76\u751F\u6210 UI Spec", () => onConfirm(ids), "lb-primary", { disabled: busy || !count || ids.length > 60 })
  );
}
function Automation({ doc, dirty, batchId, selectBatch, bridge, notify, refresh, tab, settings, showTask, focusRun }) {
  const [editing, configure] = useState11(false);
  const { connected, paired } = useSyncExternalStore4(bridge.subscribe, bridge.snapshot);
  const [meta, setMeta] = useState11(null);
  const [batches, setBatches] = useState11([]);
  const [batch, setBatch] = useState11(null);
  const [node, choose] = useState11("");
  const [mode, setMode] = useState11("auto");
  const [buildId, identify] = useState11("");
  const [file, attach] = useState11(null);
  const [busy, setBusy] = useState11(false);
  const [error, setError] = useState11("");
  const [open, expand] = useState11(focusRun || "");
  const [limit, more] = useState11(focusRun ? 200 : 30);
  const [tick, poll] = useState11(0);
  const previous = useRef7(null);
  const historyRef = useRef7(null);
  const controlsRef = useRef7(null);
  const [pending, last] = useState11("");
  const [lastKind, mark2] = useState11("");
  const lock = useRef7(false);
  const reference2 = ref2(doc);
  useEffect9(() => {
    let live = true, timer;
    async function update() {
      try {
        const data = await api("run/list", { ...reference2, limit });
        if (!live) return;
        const ended = data.rows.filter((r) => done(r) && previous.current?.has(r.runId));
        previous.current = new Set(data.rows.filter((r) => !done(r)).map((r) => r.runId));
        setMeta(data);
        if (pending && data.rows.some((r) => r.runId === pending)) last("");
        if (ended.length) notify();
        timer = setTimeout(update, previous.current.size ? 1600 : 9e3);
      } catch (e) {
        if (live) {
          setError(e.message);
          timer = setTimeout(update, 9e3);
        }
      }
    }
    void update();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [refresh, tick, limit]);
  useEffect9(() => {
    let live = true;
    async function load() {
      const choices2 = await api("design/list", reference2);
      const active5 = choices2.find((b) => b.batchId === batchId) ?? choices2[0];
      const details = active5 && await api("design/read", { ...reference2, batchId: active5.batchId });
      if (live) {
        setBatches(choices2);
        setBatch(details);
      }
    }
    void load().catch((e) => {
      if (live) setError(e.message);
    });
    return () => {
      live = false;
    };
  }, [batchId, refresh, tick]);
  const pages = batch?.items.filter((i) => i.purpose === "design") ?? [];
  const page = pages.find((i) => i.nodeId === node);
  const changePage = (id) => {
    choose(id);
    attach(null);
  };
  useEffect9(() => {
    changePage("");
  }, [batch?.batchId]);
  useEffect9(() => {
    expand(focusRun || "");
  }, [focusRun]);
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (await fn()) {
        poll((n) => n + 1);
        notify();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  const onAction = (path, record, input) => run(async () => {
    const warning2 = { cancel: "\u53D6\u6D88\u8FD0\u884C\u4E0D\u4F1A\u56DE\u6EDA\u5DF2\u7ECF\u4EA7\u751F\u7684\u66F4\u6539\u3002\u7EE7\u7EED\u5417\uFF1F", accept: "\u786E\u8BA4\u6279\u51C6\u5F53\u524D\u7B49\u5F85\u6B65\u9AA4\uFF1F\u540E\u7EED\u6B65\u9AA4\u53EF\u80FD\u4FEE\u6539\u5DE5\u7A0B\u3002", reject: "\u786E\u8BA4\u62D2\u7EDD\u672C\u6B21\u5BA1\u6279\uFF1F" }[input.action];
    if (!window.confirm(warning2 || "\u8BB0\u5F55\u6B64\u7ED3\u8BBA\u540E\u65E0\u6CD5\u8986\u76D6\u3002\u786E\u8BA4\u63D0\u4EA4\uFF1F")) return;
    await post("run/" + path, { ...reference2, runId: record.runId, ...input });
    return true;
  });
  function start(kind2) {
    run(async () => {
      const args = {};
      let notice = "";
      if (kind2 === "capture") {
        Object.assign(args, { target: doc.target, mode });
        notice = "\u901A\u8FC7\u5DF2\u8FDE\u63A5\u7684 Chrome \u91C7\u96C6 " + doc.target + "\u3002\u8BF7\u5728\u6269\u5C55\u7A97\u53E3\u786E\u8BA4\u3002";
      } else if (kind2 === "build") {
        notice = "\u5C06\u5728 " + meta.cwd + " \u8FD0\u884C\u6784\u5EFA\u4E0E\u6D4B\u8BD5\u3002\u9ED8\u8BA4\u6D41\u7A0B\u4F1A\u4EA4\u7ED9 Codex \u5904\u7406\uFF0C\u5DE5\u5177\u6743\u9650\u5728 Agent \u9875\u5BA1\u6279\u3002\n" + meta.build;
      } else {
        args.batchId = batch.batchId;
        notice = "\u6279\u6B21 v" + batch.version + " \xB7 " + pages.length + " \u5F20\u7A3F\u3002";
        if (kind2 === "spec" || kind2 === "review") {
          if (page) args.nodeId = page.nodeId;
          notice += "\u5411 Flowx Codex \u53D1\u9001\u9879\u76EE\u914D\u7F6E\u3001\u6240\u9009\u8BBE\u8BA1\u6458\u8981\u548C\u53EF\u7528\u539F\u56FE\u3002\u5DE5\u7A0B " + (meta.cwd || "\u72EC\u7ACB\u53EA\u8BFB\u76EE\u5F55") + "\u3002";
          if (kind2 === "spec") notice += page ? "\u8BC4\u5BA1 " + page.name : "\u6574\u6279\u9010\u7A3F\u8C03\u7528\uFF0C\u5171 " + pages.length + " \u6B21\u3002";
          if (kind2 === "review") {
            notice += "\u5BF9\u7167 " + page.name + " \u548C\u6784\u5EFA " + buildId + "\uFF0C\u540C\u65F6\u53D1\u9001\u5B9E\u6D4B\u622A\u56FE\u3002";
            args.buildId = buildId;
            if (file) {
              if (file.size > 12 * 1024 * 1024) throw Error("\u622A\u56FE\u4E0A\u9650 12 MiB");
              args.screen = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result).split(",")[1]);
                reader.onerror = () => reject(Error("\u8BFB\u53D6\u622A\u56FE\u5931\u8D25"));
                reader.readAsDataURL(file);
              });
            }
          }
        }
      }
      const result = await launch(doc, kind2, args, meta, notice);
      if (!result) return;
      previous.current?.add(result.runId);
      if (kind2 === "capture") void bridge.poll();
      expand(result.runId);
      last(result.runId);
      mark2(kind2);
      return true;
    });
  }
  const goToHistory = (id) => {
    if (id) expand(id);
    historyRef.current?.scrollIntoView({ block: "start" });
  };
  const choice = (kind2) => kind2 === "chain" ? { name: "\u9700\u6C42\u5230 UI \u5B9E\u65BD" } : meta.choices.find((c) => c.kind === kind2);
  const active4 = (kind2) => meta.rows.some((r) => r.kind === kind2 && !done(r));
  const card2 = (number, kind2, description, content, block) => {
    const selected = choice(kind2);
    const latest = meta.rows.find((r) => r.kind === kind2);
    const reason = selected.blocked ? "\u8BF7\u91CD\u65B0\u7ED1\u5B9A\u5DE5\u4F5C\u6D41" : block;
    return h11(
      "section",
      { className: "lb-panel lb-stack ws-card" },
      h11("div", { className: "ws-step" }, h11("b", null, number), h11("h3", null, selected.name)),
      small2(description),
      content,
      row2(
        button2(active4(kind2) ? "\u6267\u884C\u4E2D\u2026" : "\u8FD0\u884C\u5DE5\u4F5C\u6D41", () => start(kind2), "lb-primary", { disabled: busy || !!reason || active4(kind2), "aria-label": "\u8FD0\u884C" + selected.name }),
        small2(reason || selected.title)
      ),
      h11(
        "div",
        { className: "ws-latest", "aria-live": "polite" },
        pending && kind2 === lastKind ? "\u6B63\u5728\u83B7\u53D6\u6267\u884C\u8BB0\u5F55\u2026" : latest && button2((latest.status === "completed" ? outcomes[latest.outcome] || "\u5DF2\u7ED3\u675F" : labels4[latest.status]) + " \xB7 \u67E5\u770B\u8BB0\u5F55", () => goToHistory(latest.runId), "lb-quiet")
      )
    );
  };
  function history(r) {
    const selected = open === r.runId;
    const control = (action2) => onAction("control", r, { action: action2, waitId: r.waitId });
    const text = r.status === "completed" ? outcomes[r.outcome] || "\u5DF2\u7ED3\u675F" : labels4[r.status];
    return h11(
      "article",
      { key: r.runId, className: "lb-stack lb-rule ws-history" },
      row2(
        h11("span", { className: "ws-state", "data-state": r.status }, text),
        h11("strong", { className: "lb-grow" }, choice(r.kind).name),
        small2(time5(r.created)),
        button2(selected ? "\u6536\u8D77" : "\u8BE6\u60C5", () => expand(selected ? "" : r.runId), "", { "aria-expanded": selected })
      ),
      small2(r.flow + " \xB7 " + r.steps + " \u6B65\u5B8C\u6210" + (r.node ? " \xB7 " + r.node : "") + (r.progress ? " \xB7 " + r.progress.finished + "/" + r.progress.total + " \u7A3F" + (r.progress.phase ? " \xB7 " + r.progress.phase : "") : "") + (r.issues != null ? " \xB7 " + r.issues + " \u5904\u63D0\u793A" : "") + (r.decision ? " \xB7 \u5DF2\u4EBA\u5DE5\u590D\u6838" : "")),
      r.message && h11("p", null, r.message),
      r.scopeWait && h11(PageSelection, { doc, record: r, busy, onConfirm: (nodeIds) => run(async () => {
        await post("capture/scope", { ...reference2, runId: r.runId, waitId: r.scopeWait, nodeIds });
        return true;
      }) }),
      r.status === "interrupted" && small2("\u5916\u90E8\u64CD\u4F5C\u5DF2\u4E2D\u65AD\u3002\u8BF7\u5728 Flowx \u6838\u5B9E\u5386\u53F2\u540E\u5904\u7406\uFF0C\u907F\u514D\u91CD\u590D\u6267\u884C\u3002"),
      row2(
        r.waitId && button2("\u6279\u51C6", () => control("accept"), "lb-primary", { disabled: busy }),
        r.waitId && button2("\u62D2\u7EDD", () => control("reject"), "", { disabled: busy }),
        !done(r) && button2("\u53D6\u6D88\u8FD0\u884C", () => control("cancel"), "", { disabled: busy }),
        r.batchId && button2("\u67E5\u770B\u8BBE\u8BA1", () => {
          selectBatch(r.batchId);
          tab("\u8BBE\u8BA1\u8D44\u6599");
        }),
        r.taskId && button2("\u67E5\u770B\u4EFB\u52A1", () => showTask(r.taskId)),
        r.buildId && button2("\u7528\u4E8E\u8D70\u67E5", () => identify(r.buildId), "lb-quiet")
      ),
      selected && h11(Result, { doc, record: r, onAction, busy })
    );
  }
  const selectedBatch = batch?.batchId ?? "";
  const hasPages = pages.length && (!batchId || batchId === selectedBatch);
  const warning = error && h11("p", { role: "alert", className: "lb-error ws-error" }, error);
  if (!meta) return warning || small2("\u6B63\u5728\u8BFB\u53D6\u5DE5\u4F5C\u6D41\u2026");
  const running = meta.rows.find((r) => r.kind === "chain" && !done(r));
  const policy = meta.chain?.policy;
  const save = (next) => run(async () => {
    const chain = await post("run/configure", { ...reference2, edit: meta.edit, docEdit: doc.edit, confirm: true, policy: next, expected: meta.chain?.revision ?? "" });
    setMeta({ ...meta, chain });
    configure(false);
    return true;
  });
  const blocked = policy && policy.origin !== location.origin ? "\u8BF7\u6253\u5F00 " + policy.origin + " \u6216\u91CD\u65B0\u6388\u6743" : policy && connected && !paired ? "\u8BF7\u5728\u73AF\u5883\u68C0\u67E5\u5B89\u88C5\u5E76\u8FDE\u63A5\u672C\u673A\u914D\u5BF9\u7248\u6269\u5C55" : dirty ? "\u8BF7\u5148\u4FDD\u5B58\u7814\u53D1\u8349\u7A3F" : !meta.cwd ? "\u8BF7\u5148\u7ED1\u5B9A\u5DE5\u7A0B" : doc.latest !== doc.revision ? "\u8BF7\u9009\u62E9\u6700\u65B0\u9700\u6C42\u7248\u672C" : !doc.target || doc.target.includes("/workshopExample/") ? "\u8BF7\u786E\u5B9A Figma \u6839\u8282\u70B9" : !connected ? "\u8BF7\u5148\u7528 Chrome \u8FDE\u63A5\u91C7\u96C6\u6269\u5C55" : "";
  const startChain = (reuse = false) => run(async () => {
    if (!policy && !window.confirm((reuse ? "\u4F7F\u7528\u5DF2\u4FDD\u5B58\u6279\u6B21 v" + batch.version + "\uFF0C\u4E0D\u4F1A\u91CD\u65B0\u8BFB\u53D6 Figma\u3002" : "\u91CD\u65B0\u91C7\u96C6 Figma\u3002") + "Page \u9700\u786E\u8BA4\u8303\u56F4\u3002\u5141\u8BB8\u5C06\u9700\u6C42\u3001\u8BBE\u8BA1\u7ED3\u6784\u548C\u539F\u56FE\u4EA4\u7ED9 Flowx Agent \u751F\u6210 UI Spec \u548C\u53EA\u8BFB\u8BA1\u5212\uFF1F\u6279\u51C6\u8BA1\u5212\u540E\u624D\u53EF\u4FEE\u6539 " + meta.cwd + " \u7684 UI\u3002")) return;
    const result = await post("run/chain", { ...reference2, ...policy ? { expected: meta.chain.revision } : {}, edit: meta.edit, docEdit: doc.edit, ...reuse ? { batchId: batch.batchId } : {}, confirm: true, operation: crypto.randomUUID() });
    previous.current?.add(result.runId);
    void bridge.poll();
    expand(result.runId);
    last(result.runId);
    mark2("chain");
    return true;
  });
  const historyPanel = h11(
    "section",
    { className: "lb-panel lb-stack", ref: historyRef },
    row2(h11("h3", { className: "lb-grow" }, "\u6267\u884C\u8BB0\u5F55 \xB7 " + meta.total), button2("\u5DE5\u4F5C\u6D41\u64CD\u4F5C", () => controlsRef.current?.scrollIntoView({ block: "start" }), "lb-quiet"), button2("\u5237\u65B0\u8BB0\u5F55", () => poll((n) => n + 1))),
    !meta.total && small2("\u672C\u7248\u672C\u8FD8\u6CA1\u6709\u4ECE workshop \u53D1\u8D77\u7684\u8FD0\u884C\u3002"),
    meta.rows.map(history),
    limit < meta.total && limit < 200 && button2("\u67E5\u770B\u66F4\u591A", () => more((n) => Math.min(200, n + 30)))
  );
  const focus = focusRun && meta.rows.some((r) => r.runId === focusRun);
  return h11(
    "div",
    { className: "lb-stack ws-flow" },
    row2(h11("h2", { className: "lb-grow" }, "\u5DE5\u4F5C\u6D41"), button2("\u6267\u884C\u8BB0\u5F55 \xB7 " + meta.total, () => goToHistory()), button2("\u914D\u7F6E\u6D41\u7A0B", settings, "lb-quiet")),
    warning,
    h11(
      "section",
      { className: "lb-panel lb-stack" },
      row2(
        h11("h3", { className: "lb-grow" }, "\u9700\u6C42\u5230 UI \u5B9E\u65BD"),
        running ? button2(running.scopeWait ? "\u6838\u5BF9\u8303\u56F4" : running.waitId ? "\u5BA1\u6838\u8BA1\u5212" : "\u67E5\u770B\u8FDB\u5EA6", () => goToHistory(running.runId), "lb-primary") : button2("\u542F\u52A8\u5B8C\u6574\u6D41\u7A0B", () => startChain(), "lb-primary", { disabled: busy || editing || !!blocked || pending && lastKind === "chain" })
      ),
      !running && batch?.source === "chrome" && batch.coverage.scopeVerified && !batch.coverage.missingIds.length && row2(
        button2("\u590D\u7528\u6279\u6B21 v" + batch.version + " \u542F\u52A8", () => startChain(true), "", { disabled: busy || editing || dirty || !meta.cwd || doc.latest !== doc.revision }),
        small2("\u4F7F\u7528\u4E0B\u65B9\u9009\u5B9A\u7684\u5DF2\u4FDD\u5B58\u8BBE\u8BA1\u8D44\u6599\uFF0C\u4E0D\u91CD\u65B0\u8BBF\u95EE Figma\u3002")
      ),
      row2(
        h11("strong", null, policy ? "\u81EA\u52A8\u91C7\u96C6\u5DF2\u5F00\u542F" : "\u9010\u6B21\u786E\u8BA4"),
        small2(policy?.scope === "fixed" ? "\u5DF2\u56FA\u5B9A " + policy.nodes.length + " \u9879" : policy?.scope === "all" ? "\u5206\u6790\u6574\u6279" : "\u624B\u52A8\u6838\u5BF9 Page"),
        small2(policy?.apply ? "\u81EA\u52A8\u5B9E\u65BD UI" : "\u4EBA\u5DE5\u5BA1\u6279\u5B9E\u65BD"),
        !running && button2("\u81EA\u52A8\u8FD0\u884C\u8BBE\u7F6E", () => configure(!editing), "", { disabled: busy || dirty || !meta.cwd || !doc.target || doc.latest !== doc.revision })
      ),
      !running && editing && h11(AutoSettings, { key: meta.chain?.revision || doc.id, policy, batch, doc, cwd: meta.cwd, busy, paired: connected && paired, save, close: () => configure(false) }),
      small2("\u91C7\u96C6 Figma \u2192 " + (policy && policy.scope !== "review" ? "\u5E94\u7528\u9884\u8BBE\u8303\u56F4" : "\u6838\u5BF9 Page \u8303\u56F4") + " \u2192 \u751F\u6210 UI Spec \u2192 \u53EA\u8BFB\u89C4\u5212 \u2192 " + (policy?.apply ? "\u81EA\u52A8\u5B9E\u65BD" : "\u4EBA\u5DE5\u6279\u51C6") + " \u2192 \u4FEE\u6539 UI\u3001\u6784\u5EFA\u4E0E\u6D4B\u8BD5 \u2192 \u6838\u5BF9\u56DE\u6267"),
      small2(meta.chain?.title || "\u542F\u52A8\u65F6\u81EA\u52A8\u914D\u7F6E\u5F53\u524D\u9700\u6C42\u7684\u4E13\u5C5E\u753B\u5E03\u3002\u4E0B\u65B9\u5355\u9879\u5DE5\u4F5C\u6D41\u53EF\u72EC\u7ACB\u8FD0\u884C\u3002"),
      running ? small2(running.scopeWait ? "\u6574\u9875\u91C7\u96C6\u5DF2\u4FDD\u5B58\uFF0C\u8BF7\u70B9\u300C\u6838\u5BF9\u8303\u56F4\u300D\u9009\u62E9\u672C\u6B21\u9700\u8981\u5B9E\u65BD\u7684\u8BBE\u8BA1\u3002" : running.waitId ? "\u8BF7\u5728\u6267\u884C\u8BB0\u5F55\u4E2D\u67E5\u770B\u4EFB\u52A1\u5E76\u6279\u51C6\u6216\u62D2\u7EDD\u8BA1\u5212\u3002" : running.message || running.node || "\u6B63\u5728\u542F\u52A8\u2026") : blocked && small2(blocked),
      !connected && meta.cwd && doc.target && h11("details", null, h11("summary", null, "\u8FDE\u63A5\u91C7\u96C6\u6269\u5C55"), h11(Connector, { bridge }))
    ),
    focus && historyPanel,
    h11(
      "div",
      { className: "ws-toolbar lb-stack", ref: controlsRef },
      row2(
        h11("strong", null, "\u8BBE\u8BA1\u6279\u6B21"),
        h11(
          "select",
          {
            "aria-label": "\u5DE5\u4F5C\u6D41\u8BBE\u8BA1\u6279\u6B21",
            value: selectedBatch,
            disabled: busy || !batches.length,
            onChange: (e) => {
              selectBatch(e.target.value);
              changePage("");
            }
          },
          batches.length ? batches.map((b) => option2(b.batchId, "v" + b.version + " \xB7 " + b.coverage.designs + " \u5F20\u7A3F")) : option2("", "\u6682\u65E0\u8D44\u6599")
        ),
        h11(
          "select",
          { "aria-label": "\u8BC4\u5BA1\u76EE\u6807", value: page?.nodeId ?? "", onChange: (e) => changePage(e.target.value) },
          option2("", "\u6574\u6279\u8BC4\u5BA1"),
          pages.map((i) => option2(i.nodeId, i.name + " \xB7 " + i.nodeId))
        )
      ),
      small2("\u9879\u76EE\u914D\u7F6E \xB7 " + (meta.cwd || "\u672A\u7ED1\u5B9A\u5DE5\u7A0B") + " \uFF5C \u6BCF\u6B21\u8FD0\u884C\u56FA\u5B9A\u5F53\u524D\u9700\u6C42 r" + doc.revision)
    ),
    h11(
      "div",
      { className: "ws-grid" },
      card2(
        "01",
        "capture",
        "\u4F7F\u7528\u771F\u5B9E Figma \u6839\u8282\u70B9\u94FE\u63A5\uFF0C\u9010\u7A3F\u56DE\u4F20\u7ED3\u6784\u4E0E\u539F\u56FE\u3002",
        h11(
          "div",
          null,
          h11(
            "select",
            { "aria-label": "\u5DE5\u4F5C\u6D41\u91C7\u96C6\u8303\u56F4", value: mode, onChange: (e) => setMode(e.target.value) },
            option2("auto", "\u81EA\u52A8\u8BC6\u522B"),
            option2("container", "\u5C55\u5F00\u5BB9\u5668"),
            option2("single", "\u4FDD\u7559\u6574\u7A3F")
          ),
          h11("details", null, h11("summary", null, "\u8FDE\u63A5 Chrome \u6269\u5C55"), h11(Connector, { bridge }))
        ),
        !doc.target || doc.target.includes("/workshopExample/") ? "\u9700\u8981\u771F\u5B9E\u8BBE\u8BA1\u94FE\u63A5" : ""
      ),
      card2("02", "analyze", "\u6309\u987A\u5E8F\u5206\u6790\u6BCF\u5F20\u7A3F\uFF0C\u751F\u6210\u7ED3\u6784\u7248 UI Spec\u3001\u7EC4\u4EF6\u548C\u8D44\u6E90\u6E05\u5355\u3002", null, !hasPages ? "\u8BF7\u5148\u5BFC\u5165\u8BBE\u8BA1\u7A3F" : ""),
      card2("03", "spec", "Agent \u53EA\u8BFB\u5206\u6790\u9875\u9762\u4E0E\u7EC4\u4EF6\u6620\u5C04\u3002\u6709\u539F\u56FE\u65F6\u968F\u6458\u8981\u53D1\u9001\u3002", null, !hasPages ? "\u8BF7\u5148\u5BFC\u5165\u8BBE\u8BA1\u7A3F" : ""),
      h11(
        "section",
        { className: "lb-stack lb-panel ws-card" },
        h11("div", { className: "ws-step" }, h11("b", null, "04"), h11("h3", null, "\u89C4\u5212\u4E0E\u5B9E\u65BD")),
        small2("\u9009\u62E9\u8303\u56F4\u5E76\u51BB\u7ED3\u4EFB\u52A1\u3002\u8BA1\u5212\u5BA1\u6838\u540E\u53EF\u5728\u672C\u9875\u6279\u51C6\u5B9E\u65BD\u3002"),
        row2(button2("\u8FDB\u5165\u7814\u53D1\u4EFB\u52A1", () => tab("\u7814\u53D1\u4EFB\u52A1")), small2(choice("plan").title))
      ),
      card2(
        "05",
        "build",
        "\u6309\u9879\u76EE\u914D\u7F6E\u6267\u884C\u6784\u5EFA\u548C\u6D4B\u8BD5\u3002\u8BF7\u6838\u5B9E\u5B9E\u9645\u4EA7\u7269\u548C\u65E5\u5FD7\u3002",
        meta.build && h11("details", null, h11("summary", null, "\u67E5\u770B\u9879\u76EE\u6784\u5EFA\u6B65\u9AA4"), h11("pre", null, meta.build)),
        !meta.cwd ? "\u8BF7\u5148\u7ED1\u5B9A\u5DE5\u7A0B" : !choice("build").custom && !meta.build ? "\u8BF7\u5148\u586B\u5199\u6784\u5EFA\u6B65\u9AA4" : ""
      ),
      card2(
        "06",
        "review",
        "\u9009\u62E9\u5355\u5F20\u8BBE\u8BA1\u7A3F\uFF0C\u63D0\u4F9B\u6784\u5EFA\u622A\u56FE\u8FDB\u884C AI \u5BF9\u7167\u3002",
        h11(
          "div",
          { className: "lb-stack" },
          h11("input", { placeholder: "\u6784\u5EFA\u7248\u672C\u6216\u63D0\u4EA4\u53F7", value: buildId, maxLength: 256, onChange: (e) => identify(e.target.value) }),
          h11("input", { type: "file", key: selectedBatch + node, accept: "image/png", "aria-label": "\u6784\u5EFA\u622A\u56FE PNG", onChange: (e) => attach(e.target.files[0]) })
        ),
        !page ? "\u8BF7\u5728\u4E0A\u65B9\u9009\u62E9\u5355\u7A3F" : page.scale < 2 ? "\u8BF7\u8865\u9F50\u8BBE\u8BA1\u539F\u56FE" : !buildId.trim() || !file && !choice("review").custom ? "\u8BF7\u8865\u9F50\u6784\u5EFA\u8D44\u6599" : ""
      )
    ),
    !focus && historyPanel
  );
}

// client.modules/style.js
var style = `
.lb {
  --paper:var(--fx-card, light-dark(white,#1c1d20));
  --muted:var(--fx-muted, #717580);
  --line:var(--fx-border, #e2e5ea);
  --accent:light-dark(#137465,#63d6be);
  --soft:color-mix(in srgb,var(--accent) 9%,var(--paper));
  --surface:color-mix(in srgb,var(--fx-ink) 3%,var(--paper));
  color:var(--fx-ink);background:var(--paper);
  flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;
  overflow:auto;container-type:inline-size;
  font-size:14px;line-height:1.6;
}
.lb *{box-sizing:border-box}
.lb :is(h1,h2,h3,p,pre){margin:0}
.lb :is(input,button,select,textarea){font:inherit;color:inherit;background:var(--paper);border:1px solid var(--line);padding:7px 12px;border-radius:8px;min-width:0}
.lb :is(input,select,textarea):focus{outline:2px solid var(--accent);outline-offset:-1px}
.lb :is(button,select){cursor:pointer;white-space:nowrap;font-weight:500;font-size:13px}
.lb button:hover{background:var(--soft);color:var(--accent)}
.lb button:disabled{opacity:.52;cursor:default}
.lb button.lb-primary{background:var(--accent);color:light-dark(white,#122722);border-color:transparent}
.lb button.lb-primary:hover{filter:brightness(1.07)}
.lb .lb-quiet,.lb .lb-tab{border-color:transparent;background:transparent}
.lb .lb-row,.lb header,.lb nav{display:flex;align-items:center;gap:10px;min-width:0}
.lb .lb-wrap{flex-wrap:wrap}
.lb .lb-grow{flex:1;min-width:0}
.lb .lb-truncate{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lb .lb-stack{display:flex;flex-direction:column;gap:16px;min-width:0}
.lb header{padding:14px 24px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.lb header strong{font-size:17px;letter-spacing:.03em}
.lb header select{max-width:min(240px,50cqw)}
.lb .lb-logo{display:grid;place-items:center;width:32px;height:32px;background:var(--accent);border-radius:9px;color:var(--paper)}
.lb .lb-logo svg{width:23px}
.lb .lb-muted,.lb small{font-size:12px;color:var(--muted)}
.lb summary{cursor:pointer;font-size:13px;color:var(--accent);padding-block:6px}
.lb details[open] summary{margin-bottom:5px}
.lb input[type=checkbox]{accent-color:var(--accent)}
.lb .lb-panel{min-width:0}
.lb .lb-stack>*{min-width:0}
.lb .lb-title nav{flex-wrap:wrap;row-gap:0}
.lb .lb-title nav button{padding-block:9px}
.lb a,.lb .lb-accent{color:var(--accent)}
.lb .lb-status{font-size:12px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:33cqw}
.lb .lb-grid{display:grid;grid-template-columns:minmax(0,1fr);min-height:0;flex:1}
.lb.lb-side{height:100%;background:transparent;padding:18px 12px 12px;gap:14px}
.lb .lb-list{overflow:auto;min-height:0;flex:1}
.lb .lb-doc{display:block;text-align:left;width:100%;padding:13px;margin-bottom:5px;background:transparent;border:1px solid transparent}
.lb .lb-doc[aria-current=true]{color:var(--accent);background:var(--soft);border-color:color-mix(in srgb,var(--accent) 18%,transparent)}
.lb .lb-doc b{display:block;margin-bottom:6px;font-size:14px}
.lb .lb-doc small{display:flex;justify-content:space-between}
.lb .lb-desk{display:flex;flex-direction:column;min-height:0;min-width:0}
.lb .lb-title{padding:26px clamp(18px,3cqw,44px) 0}
.lb h1{font-size:23px;font-weight:650;letter-spacing:-.02em;line-height:1.4;overflow-wrap:anywhere}
.lb h2{font-size:18px}
.lb h3{font-size:14px}
.lb nav{border-bottom:1px solid var(--line);margin-top:12px;gap:22px;overflow-x:auto}
.lb .lb-tab{border-radius:0;color:var(--muted);padding:12px 0;border-bottom:2px solid transparent}
.lb .lb-tab[aria-pressed=true]{border-bottom-color:var(--accent);color:var(--accent);font-weight:600}
.lb .lb-body{flex:1;min-height:0;overflow:auto;padding:24px clamp(18px,3cqw,44px)}
.lb .lb-reader{display:grid;grid-template-columns:minmax(0,1fr) minmax(230px,29%);gap:30px;align-items:start}
.lb pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;line-height:1.95;user-select:text}
.lb code{font-size:12px;overflow-wrap:anywhere;white-space:pre-wrap;user-select:all}
.lb .lb-panel{padding:18px;border:1px solid var(--line);border-radius:12px;overflow-wrap:anywhere}
.lb .lb-panel p{font-size:13px}
.lb .lb-rule{border-top:1px solid var(--line);padding-top:14px}
.lb .lb-chip{border-radius:5px;color:var(--accent);background:var(--soft);padding:3px 8px;font-size:12px}
.lb .lb-empty{margin:auto;max-width:580px;padding:36px 24px;text-align:center;align-items:center;gap:18px}
.lb .lb-empty p{max-width:405px;color:var(--muted);line-height:1.85}
.lb .lb-empty h1{font-size:26px}
.lb .lb-empty svg{width:207px;max-width:100%}
.lb .lb-empty button{padding:9px 19px}
.lb .lb-empty .lb-row{justify-content:center}
.lb textarea{width:100%;resize:vertical;min-height:200px;line-height:1.85;user-select:text}
.lb .lb-writing{height:100%;min-height:180px}
.lb .lb-draft{flex:1;min-height:80px;resize:none}
.lb .lb-article{min-width:0;line-height:1.85;overflow-wrap:anywhere;user-select:text}
.lb .lb-article p{white-space:pre-wrap;margin-bottom:12px}
.lb .lb-article h2,.lb .lb-article h3{margin:18px 0 6px}
.lb .lb-article>:first-child{margin-top:0}
.lb .lb-error{color:light-dark(#ae3c24,#ffab94);overflow-wrap:anywhere}
.lb dialog{width:min(600px,92%);max-height:88vh;overflow:auto;background:var(--paper);color:inherit;border:1px solid var(--line);border-radius:16px;box-shadow:0 18px 70px #0002;padding:24px}
.lb dialog.ws-check[open]{display:flex;flex-direction:column;width:min(680px,94%);height:min(760px,90vh);max-height:90vh;overflow:hidden;padding:18px 22px;gap:12px}
.lb .ws-check-body{min-height:0;overflow:auto;scrollbar-gutter:stable;gap:8px;padding:2px 6px 6px 2px}
.lb .ws-check-tabs{display:flex;gap:4px;background:var(--surface);border-radius:10px;padding:4px;flex-wrap:wrap}
.lb .ws-check-tabs button{flex:1;border:0;background:transparent;color:var(--muted);padding:7px}
.lb .ws-check-tabs button[aria-pressed=true]{background:var(--paper);color:var(--accent);box-shadow:0 1px 4px #0001}
.lb .ws-check-body .lb-stack{gap:12px}
.lb .ws-probe{border:1px solid var(--line);border-radius:12px;padding:13px 16px;overflow-wrap:anywhere;font-size:13px}
.lb .ws-probe>.lb-row{margin-bottom:6px}
.lb .ws-fact{display:grid;grid-template-columns:minmax(85px,25%) 1fr;align-items:baseline;gap:8px;padding-block:5px}
.lb .ws-fact span:first-child{color:var(--muted)}
.lb .ws-fact span:last-child{text-align:right}
.lb .ws-result{background:var(--soft);padding:9px 12px;border-radius:8px;margin:7px 0}
.lb .ws-probe pre{font-size:12px;white-space:pre-wrap;padding:8px;background:var(--surface);user-select:all}
.lb .ws-check .ws-warn{color:light-dark(#95500c,#ffc785)}
@container(max-width:480px){.lb dialog.ws-check[open]{padding:12px}.lb .ws-check-tabs button{font-size:12px}.lb .ws-probe{padding:10px}}
.lb .ws-install{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:12px;background:var(--soft);font-size:13px;overflow-wrap:anywhere}
.lb .ws-install ol{margin:0;padding-left:1.5em}
.lb .ws-install li+li{margin-top:4px}
.lb .ws-install input{font-size:12px;flex-basis:160px}
.lb .ws-install code{user-select:all}
.lb .ws-install summary{padding:0}
.lb dialog::backdrop{background:#11182055}
.lb dialog label{display:flex;flex-direction:column;gap:6px;font-weight:500}
.lb dialog label input{font-weight:400}
.lb .lb-change{padding:4px 10px;white-space:pre-wrap;overflow-wrap:anywhere}
.lb .lb-plus{background:var(--soft);color:var(--accent)}
.lb .lb-minus{background:light-dark(#fff1ef,#472522);color:light-dark(#a43c2f,#ffbcb5)}
.lb .lb-state{padding:9px 16px;min-height:42px;background:var(--surface);border-top:1px solid var(--line);font-size:12px;overflow-anchor:none}
.lb .lb-state button{padding:0 8px}
@container(max-width:780px){.lb .lb-reader{display:flex;flex-direction:column-reverse}.lb .lb-reader>*{width:100%}}
@container(max-width:680px){
 .lb header{padding:12px;gap:6px}
 .lb header strong{font-size:15px}
 .lb .lb-title{padding-top:14px}
 .lb .lb-title .lb-row{flex-wrap:wrap}
 .lb nav{gap:12px}
 .lb .lb-empty{padding:20px 14px}
 .lb .lb-empty h1{font-size:21px}
}
`;
var automationStyle = `
.lb .ws-settings{width:min(680px,94%);padding:22px}
.lb .ws-stats,.lb .ws-fields,.lb .ws-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.lb .ws-stats{grid-template-columns:repeat(4,minmax(0,1fr));background:var(--soft);border-radius:12px;padding:12px 14px}
.lb .ws-stats strong,.lb .ws-stats small{display:block}
.lb .ws-stats strong{font-size:20px;font-weight:600}
.lb .ws-panel-body{height:clamp(140px,calc(88vh - 295px),490px);overflow:auto;scrollbar-gutter:stable;padding:4px 8px 8px 4px;overflow-wrap:anywhere}
.lb .ws-panel-body textarea{min-height:108px;font-weight:400}
.lb .ws-wide{grid-column:1/-1}
.lb .ws-card{gap:10px;padding-bottom:10px}
.lb .ws-card>.lb-row{margin-top:auto}
.lb .ws-latest{height:24px;font-size:12px;color:var(--accent)}
.lb .ws-latest button{font-size:12px;padding:1px 0;color:var(--accent)}
.lb .ws-error{position:sticky;top:0;padding:8px;background:var(--paper);border:1px solid var(--line);border-radius:8px;z-index:1}
.lb .ws-flow .ws-history>.lb-row:empty{display:none}
.lb .ws-card small{display:block;overflow-wrap:anywhere}
.lb .ws-flow :is(select,input){max-width:100%}
.lb .ws-flow .lb-rule{padding:12px 0}
.lb .ws-flow .lb-row{flex-wrap:wrap}
.lb .ws-flow .lb-grow{min-width:min(180px,100%)}
.lb .ws-flow pre{font:12px/1.65 ui-monospace,monospace;max-height:320px;overflow:auto;padding:12px;background:var(--surface);border-radius:8px}
.lb .ws-flow h3{font-size:15px}
.lb .ws-flow .ws-state{font-size:12px;border-radius:6px;padding:2px 8px;color:var(--accent);background:var(--soft)}
.lb .ws-flow .ws-state[data-state="failed"]{color:light-dark(#ae3c24,#ffab94);background:light-dark(#fff2ef,#482723)}
.lb .ws-flow .ws-history{overflow-wrap:anywhere}
.lb .ws-flow .ws-step{display:flex;align-items:center;gap:10px}
.lb .ws-flow .ws-step b{font:600 12px/24px system-ui;width:24px;text-align:center;color:var(--accent);background:var(--soft);border-radius:7px}
.lb .ws-flow .ws-toolbar{background:var(--soft);border-radius:10px;padding:12px 14px}
.lb header select{max-width:min(40%,280px)}
@container(max-width:650px){
 .lb .ws-grid,.lb .ws-fields{grid-template-columns:minmax(0,1fr)}
 .lb .ws-stats{gap:4px;padding:8px}
 .lb .ws-settings{padding:14px}
}
`;
var importStyle = `
.lb dialog.ws-import{width:min(660px,94%);max-height:90vh;padding:22px;overflow:hidden}
.lb .ws-import-inner{display:flex;flex-direction:column;gap:16px;max-height:calc(90vh - 46px);min-height:0}
.lb .ws-import-body{min-height:0;overflow:auto;overscroll-behavior:contain;padding:3px 7px 5px 3px;scrollbar-gutter:stable}
.lb .ws-import-body :is(select,input,textarea){max-width:100%}
.lb .ws-import-body label,.lb .ws-import-body small,.lb .ws-import-message,.lb .ws-source{overflow-wrap:anywhere}
.lb .ws-import-body textarea{min-height:90px;font-weight:400}
.lb .ws-methods{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;background:var(--surface);border:1px solid var(--line);border-radius:11px;padding:4px}
.lb .ws-methods button{white-space:normal;padding:7px 3px;border-color:transparent;background:transparent}
.lb .ws-methods [aria-pressed=true]{background:var(--paper);border-color:var(--line);color:var(--accent);font-weight:600}
.lb .ws-import-message{min-height:39px;max-height:90px;overflow:auto;font-size:12px;overflow-anchor:none}
.lb .ws-source{padding:12px 16px;border-radius:10px;background:var(--soft);font-size:13px}
.lb .ws-source strong{color:var(--accent);display:block;margin-bottom:4px}
@container(max-width:550px){.lb dialog.ws-import{padding:14px}.lb .ws-methods button{font-size:12px}}
`;

// chrome-extension/manifest.json
var manifest_default = {
  manifest_version: 3,
  name: "workshop \xB7 Figma \u91C7\u96C6",
  version: "0.7.1",
  key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEArF4NPyPuOUAhp2UnXeCQzC/q2hWitlGEu2iTrNNZDJt3KNDpC6gByGPxHUaiJ9dhkCsVnlAzMyJ4tJ3kulYMzf2XsOWYFXmgdZevhNrJxNWUuaU9P3UNB/Ry6kwnc8xR6CRI4R9W6w8ZyjQ9UM6M7CtSnUK4GjUGk59WRMCp7Mhl2XYHaVq+rCklW9ujmADi15Y+v6QDyBL26nar3/qhHbV2vV/+U+5U9c9Fjq2XvuUK/YNWfSqsAwoUZRVDvEKUoQmZx2oQH4KTM1KBBxRXrihEtPPH3c2/BOLQkTjgfn9h3pyulHdDXRvwPqVeU1PR5vexum7PV2sDo6po+KYU5QIDAQAB",
  minimum_chrome_version: "118",
  description: "\u7ECF\u672C\u6B21\u6388\u6743\uFF0C\u6838\u5B9E Figma \u771F\u5B9E\u9009\u533A\u5E76\u5BFC\u51FA\u7ED3\u6784\u4E0E\u539F\u751F PNG\uFF0C\u4EA4\u7ED9\u672C\u673A workshop \u6216\u4FDD\u5B58\u4E3A\u79BB\u7EBF\u8D44\u6599\u5305\u3002",
  permissions: ["debugger", "contextMenus"],
  host_permissions: ["https://www.figma.com/*", "https://figma.com/*"],
  background: { service_worker: "background.mjs", type: "module" },
  action: { default_title: "workshop \xB7 Figma \u91C7\u96C6", default_popup: "panel.html" },
  content_scripts: [{
    matches: [
      "https://www.figma.com/design/*",
      "https://www.figma.com/file/*",
      "https://figma.com/design/*",
      "https://figma.com/file/*"
    ],
    run_at: "document_start",
    js: ["context.js"]
  }],
  externally_connectable: { matches: ["http://127.0.0.1/*", "http://localhost/*"] },
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  }
};

// client.modules/bridge.js
var pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var ID = /^[a-p]{32}$/;
var disconnected = "\u672A\u68C0\u6D4B\u5230 Chrome \u6269\u5C55\u63A5\u53E3\u3002\u8BF7\u5728 Chrome \u4E2D\u52A0\u8F7D workshop \u91C7\u96C6\u6269\u5C55\uFF0C\u7136\u540E\u5237\u65B0 Flowx \u9875\u9762\u3002";
function send(id, payload) {
  if (!globalThis.chrome?.runtime?.sendMessage) return Promise.reject(Error(disconnected));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("Chrome \u6269\u5C55\u54CD\u5E94\u8D85\u65F6")), 12e3);
    try {
      chrome.runtime.sendMessage(id, { ...payload, channel: "workshop/1" }, (result) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError) reject(Error("\u672A\u6536\u5230\u6269\u5C55\u54CD\u5E94\uFF0C\u8BF7\u786E\u8BA4\u5DF2\u5728\u5F53\u524D Chrome \u4E2D\u542F\u7528 workshop \xB7 Figma \u91C7\u96C6\uFF0C\u5E76\u5237\u65B0\u9875\u9762\u3002"));
        else if (!result?.ok) reject(Error(result?.error || "\u6269\u5C55\u62D2\u7EDD\u4E86\u8BF7\u6C42"));
        else resolve(result);
      });
    } catch (error) {
      clearTimeout(timer);
      reject(error);
    }
  });
}
function createBridge({ message = send, submit = post, delay = pause } = {}) {
  const listeners = /* @__PURE__ */ new Set();
  const client = crypto.randomUUID();
  const heartbeat = (state, version) => submit("capture/connection", { client, state, version });
  async function ping(id) {
    let status;
    try {
      status = await message(id, { type: "ping" });
    } catch (e) {
      await heartbeat("missing").catch(() => {
      });
      throw e;
    }
    if (status.version !== manifest_default.version) {
      const version = /^\d+(?:\.\d+){1,3}$/.test(status.version) ? status.version : void 0;
      await heartbeat("offline", version).catch(() => {
      });
      throw Error("\u5F53\u524D\u6269\u5C55\u7248\u672C " + (version || "\u672A\u77E5") + "\uFF0C\u8BF7\u5728 chrome://extensions \u91CD\u65B0\u52A0\u8F7D workshop \u81F3 " + manifest_default.version + "\uFF0C\u7136\u540E\u5237\u65B0 Flowx\u3002");
    }
    return status;
  }
  let value = { connected: false, extension: "", message: "\u5C1A\u672A\u8FDE\u63A5" }, active4 = null, timer, generation = 0;
  function publish(change) {
    value = { ...value, ...change };
    for (const listener of listeners) listener();
  }
  function schedule(ms) {
    clearTimeout(timer);
    if (value.connected && !active4) timer = setTimeout(tick, ms);
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    active4?.abort();
    if (value.connected) void heartbeat("offline").catch(() => {
    });
    publish({ connected: false, message: "\u5DF2\u65AD\u5F00\u8FDE\u63A5" });
  }
  async function connect(id, key = "", automatic = false) {
    if (!ID.test(id)) throw Error("\u8BF7\u8F93\u5165 Chrome \u6269\u5C55\u8BE6\u60C5\u4E2D 32 \u4F4D\u7684\u6269\u5C55 ID");
    if (active4) throw Error("\u8BF7\u7B49\u5F85\u6B63\u5728\u5904\u7406\u7684\u91C7\u96C6\u7ED3\u675F");
    const seq = ++generation;
    const status = await ping(id).catch((e) => {
      if (seq === generation) publish({ connected: false, message: e.message });
      throw e;
    });
    if (seq !== generation) return;
    const paired = !!key && status.publicKey === key;
    if (automatic && !paired) {
      await heartbeat("offline", status.version);
      return;
    }
    await heartbeat(status.busy ? "busy" : "ready", status.version);
    if (seq !== generation) return;
    publish({ connected: true, version: status.version, paired, key: paired ? key : "", extension: id, message: paired ? "\u5DF2\u8FDE\u63A5 \xB7 \u5DF2\u914D\u5BF9\u672C\u673A\u5DE5\u4F5C\u6D41" : "\u5DF2\u8FDE\u63A5 \xB7 \u7B49\u5F85\u8BF7\u6C42" });
    schedule(0);
  }
  async function process(job, id, signal) {
    const { requestId, lease } = job;
    const ref4 = { requestId, lease };
    const call = (type, data = {}) => message(id, { type, requestId, ...data });
    let last = "", lastAt = 0, completed = false;
    const progress = async (text, report) => {
      signal.throwIfAborted();
      const mark2 = report?.stage + ":" + report?.count?.current + ":" + text;
      if (mark2 === last && Date.now() - lastAt < 3e3) return;
      last = mark2;
      lastAt = Date.now();
      await submit("capture/progress", { ...ref4, message: text.slice(0, 240), report }, { signal });
      publish({ message: text });
    };
    try {
      signal.throwIfAborted();
      let status = await call("start", { url: job.url, mode: job.mode, reuse: job.reuse, ticket: job.ticket, scale: job.scale });
      while (status.state === "running") {
        await progress(status.message || "\u7B49\u5F85\u6269\u5C55\u786E\u8BA4", status.report);
        await delay(900);
        signal.throwIfAborted();
        status = await call("status");
      }
      if (status.state !== "ready") {
        if (status.report) await progress(status.message || "\u91C7\u96C6\u4E2D\u6B62", status.report);
        throw Error(status.message || "\u6269\u5C55\u672A\u8FD4\u56DE\u6709\u6548\u6570\u636E");
      }
      if (!Number.isInteger(status.chunks) || status.chunks < 1 || status.chunks > 1024) throw Error("\u5206\u5757\u6570\u91CF\u5F02\u5E38");
      const transfer = (unit, current, total2) => ({ stage: "transfer", count: { unit, current, total: total2 }, durations: status.report?.durations || {} });
      const parts = [];
      let total = 0;
      for (let i = 0; i < status.chunks; i++) {
        signal.throwIfAborted();
        if (i === 0 || Date.now() - lastAt > 800) await progress("\u63A5\u6536\u8BBE\u8BA1\u8D44\u6599 \xB7 " + (i + 1) + " / " + status.chunks, transfer("\u5206\u5757", i + 1, status.chunks));
        const { text } = await call("chunk", { index: i });
        if (typeof text !== "string" || !text.length || text.length > 12e4 || (total += text.length) > 64 * 1024 * 1024)
          throw Error("\u6269\u5C55\u8FD4\u56DE\u7684\u5206\u5757\u65E0\u6548\u6216\u8D85\u9650");
        parts.push(text);
      }
      await progress("\u5411\u672C\u673A\u4F20\u8F93\u8BBE\u8BA1\u8D44\u6599", transfer("\u4E0A\u4F20", 0, 100));
      const pack = JSON.parse(parts.join(""));
      const result = await submit("capture/finish", { ...ref4, pack }, {
        signal,
        onProgress: (percent) => {
          if (percent === 100 || Date.now() - lastAt > 800) return progress("\u4E0A\u4F20\u8D44\u6599 \xB7 " + percent + "%", transfer("\u4E0A\u4F20", percent, 100));
        }
      });
      completed = true;
      publish({ message: result.message });
    } catch (error) {
      const reason = signal.aborted ? "\u8FDE\u63A5\u5DF2\u65AD\u5F00" : String(error.message).slice(0, 240);
      await call("cancel").catch(() => {
      });
      await submit("capture/fail", { ...ref4, message: reason }).catch(() => {
      });
      if (!signal.aborted) publish({ message: reason });
    } finally {
      if (completed || !signal.aborted) await call("release").catch(() => {
      });
    }
  }
  async function tick() {
    if (!value.connected || active4) return;
    const id = value.extension;
    active4 = new AbortController();
    const { signal } = active4;
    try {
      const status = await ping(id);
      signal.throwIfAborted();
      if (value.paired && status.publicKey !== value.key) {
        await heartbeat("offline");
        throw Error("\u6269\u5C55\u914D\u5BF9\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u8FDE\u63A5");
      }
      if (status.busy) {
        await heartbeat("busy", status.version);
        return;
      }
      const job = await submit("capture/claim", { client, version: status.version, ...value.paired ? { challenge: status.challenge } : {} }, { signal });
      if (job.pending) await process(job, id, signal);
    } catch (e) {
      if (!signal.aborted) publish({ connected: false, message: e.message });
    } finally {
      active4 = null;
      schedule(3200);
    }
  }
  return {
    stop,
    connect,
    poll: tick,
    snapshot: () => value,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
}

// client.modules/designs.js
import { createElement as h12, useEffect as useEffect10, useRef as useRef8, useState as useState12 } from "react";
var purposeNames = { design: "\u8BBE\u8BA1\u7A3F", reference: "\u53C2\u8003", asset: "\u5207\u56FE" };
var tabs = ["\u7ED3\u6784", "\u7EC4\u4EF6", "\u8D44\u6E90", "\u95EE\u9898", "JSON"];
var css3 = `
.lb .wd-panel{display:grid;gap:15px;min-width:0;overflow-wrap:anywhere}
.lb .wd-grid{display:grid;grid-template-columns:minmax(190px,29%) minmax(0,1fr);gap:15px;align-items:start}
.lb .wd-grid[aria-busy=true]>section{visibility:hidden}
.lb .wd-list{max-height:58vh;overflow:auto}
.lb .wd-item{max-width:100%;width:100%;text-align:left;margin:0 0 6px;display:grid;gap:4px}
.lb .wd-item[aria-pressed=true]{border-color:var(--accent);background:var(--soft)}
.lb .wd-item span,.lb .wd-item small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.lb .wd-canvas{height:clamp(180px,35vh,420px);overflow:auto;background:var(--surface);border-radius:10px;display:flex}
.lb .wd-canvas>*{margin:auto}
.lb .wd-canvas img{display:block;object-fit:contain;max-height:100%;max-width:100%}
.lb .wd-canvas img.wd-full{max-height:none;max-width:none}
.lb .wd-result{overflow:auto;max-height:340px}
.lb .wd-result pre{font:12px/1.5 monospace;white-space:pre-wrap}
.lb .wd-line{padding:6px 0;border-bottom:1px solid var(--line);display:flex;gap:10px;align-items:baseline;justify-content:space-between}
.lb .wd-line:last-child{border-bottom:0}
.lb .wd-line small{text-align:right}
.lb .wd-tabs{gap:4px;flex-wrap:wrap}
.lb .wd-tabs button{padding:4px 10px}
.lb .wd-tabs button[aria-pressed=true]{color:var(--accent);background:var(--soft);border-color:var(--accent)}
.lb .wd-alert{min-height:20px;font-size:12px;overflow-anchor:none}
.lb .wd-tags{display:flex;gap:6px;flex-wrap:wrap}
.lb .wd-tags span{font-size:12px;padding:3px 7px;border-radius:5px;background:var(--surface)}
.lb .wd-tags i{display:inline-block;vertical-align:middle;width:12px;height:12px;border-radius:3px;border:1px solid var(--line);margin-right:5px}
.lb .wd-id{font:12px monospace;user-select:all;color:var(--muted)}
@container(max-width:820px) {
 .lb .wd-grid{grid-template-columns:1fr}
 .lb .wd-list{max-height:180px}
}
`;
var row3 = (...children) => h12("div", { className: "lb-row lb-wrap" }, ...children);
var note = (value) => h12("small", null, value);
var option3 = (key, label) => h12("option", { key, value: key }, label);
var imageLabel = (item) => !item.scale ? item.purpose === "reference" ? "\u65E0\u9644\u56FE" : "\u7F3A\u56FE" : (item.scale === 1 ? "\u9884\u89C8\u56FE" : item.purpose === "asset" ? "\u5207\u56FE" : "\u539F\u56FE") + " " + item.scale + "\xD7";
function saveFile(name, data, png = false) {
  const link = document.createElement("a");
  link.download = name.replace(/[^\w.\-]/g, "_");
  link.href = png ? data : URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
  link.click();
  if (!png) setTimeout(() => URL.revokeObjectURL(link.href), 1e3);
}
function pickImage(file) {
  return new Promise((resolve, reject) => {
    if (file.size > 12 * 1024 * 1024) return reject(Error("\u5355\u5F20 PNG \u4E0D\u80FD\u8D85\u8FC7 12 MiB"));
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(Error("\u65E0\u6CD5\u8BFB\u53D6 PNG"));
    reader.readAsDataURL(file);
  });
}
function Summary({ batch }) {
  const { coverage: c, diff } = batch;
  return h12(
    "section",
    { className: "lb-panel wd-panel" },
    row3(
      h12("b", null, "\u7ED3\u6784 " + c.received + "/" + c.expected),
      h12("b", null, "\u8BBE\u8BA1\u539F\u56FE " + c.originals + "/" + c.designs),
      batch.evidence.page && h12("span", null, "Page \u539F\u56FE\u5171 " + batch.items.filter((i) => i.pngId && i.scale >= 2).length + " \u5F20"),
      h12("span", null, "\u53C2\u8003 " + c.references + " \xB7 \u5207\u56FE " + c.assets),
      h12("span", { className: "lb-chip" }, !c.scopeVerified ? batch.source === "chrome" ? "\u8303\u56F4\u5F85\u786E\u8BA4" : "\u624B\u52A8\u5BFC\u5165 \xB7 \u8303\u56F4\u5F85\u786E\u8BA4" : c.complete ? "\u5DF2\u6838\u5BF9\u6750\u6599" : "\u5F85\u8865\u5145\u6750\u6599")
    ),
    note("\u6587\u4EF6 " + batch.fileKey + " \xB7 \u6839\u8282\u70B9 " + (batch.rootId || "\u591A\u9009") + " \xB7 " + c.gaps + " \u6761\u6765\u6E90\u7F3A\u53E3"),
    batch.evidence.page?.parts.filter((p) => p.error).map((p) => h12("p", { key: p.id, className: "lb-error" }, p.id + " \xB7 " + p.error)),
    c.missingIds.length > 0 && h12("p", { className: "lb-error" }, "\u672A\u6536\u5230\u7ED3\u6784 \xB7 " + c.missingIds.join("\u3001")),
    c.missingImages.length > 0 && h12("p", { className: "lb-error" }, "\u7F3A\u5C11 2\xD7 \u6216 3\xD7 \u539F\u56FE \xB7 " + c.missingImages.join("\u3001")),
    batch.evidence.scopeWarnings?.map((text, index) => h12("p", { key: index, className: "lb-error" }, text)),
    h12(
      "details",
      null,
      h12("summary", null, "\u6279\u6B21 ID" + (batch.version > 1 ? " \u4E0E\u4E0A\u7248\u5DEE\u5F02" : "")),
      h12("span", { className: "wd-id" }, batch.batchId),
      batch.version > 1 && Object.entries({ added: "\u65B0\u589E", removed: "\u79FB\u9664", changed: "\u53D8\u5316", moved: "\u91CD\u6392" }).map(([key, label]) => h12("p", { key }, label + " " + diff[key].length + " \u9879\u3000" + diff[key].join("\u3001")))
    )
  );
}
function Report({ item }) {
  const [tab, setTab] = useState12(tabs[0]);
  const [limit, setLimit] = useState12(80);
  const { analysis: a, gaps } = item;
  const s = a.summary;
  const line = (key, label, desc) => h12("div", { className: "wd-line", key }, h12("span", null, label), note(desc));
  const data = tab === "\u7EC4\u4EF6" ? a.components : tab === "\u8D44\u6E90" ? a.assets : tab === "\u95EE\u9898" ? [...a.issues, ...gaps] : a.layers;
  let section;
  if (tab === "JSON") section = h12("pre", null, JSON.stringify(item.document, null, 2).slice(0, 6e4));
  else if (!data.length) section = note("\u5F53\u524D\u6CA1\u6709" + tab + "\u8BB0\u5F55");
  else section = data.slice(0, limit).map((n, i) => {
    if (tab === "\u7EC4\u4EF6") return line(i, n.name + " \xB7 " + n.type, n.nodeId + " \u2192 " + (n.definition || n.componentId || "\u5F85\u6620\u5C04"));
    if (tab === "\u8D44\u6E90") return line(i, n.name + " \xB7 " + n.type, n.nodeId + " \xB7 " + (n.imageRef || "\u5F85\u6838\u5BF9\u5BFC\u51FA"));
    if (tab === "\u95EE\u9898") return line(i, n.reason || n.field, (n.nodeId || item.nodeId) + " " + (n.field || ""));
    return line(
      i,
      (n.depth ? "\u3000".repeat(Math.min(4, n.depth)) + "\u21B3 " : "") + n.name,
      n.nodeId + " \xB7 " + n.type + (n.visible ? "" : " \xB7 \u9690\u85CF") + (n.bounds ? " \xB7 " + n.bounds.map((v) => +v.toFixed(2)).join(", ") : "")
    );
  });
  return h12(
    "section",
    { className: "wd-panel" },
    h12("h3", null, "\u7ED3\u6784\u5206\u6790"),
    note(s.nodes + " \u4E2A\u56FE\u5C42 \xB7 " + s.hidden + " \u4E2A\u9690\u85CF \xB7 " + s.texts + " \u4E2A\u6587\u672C \xB7 " + s.components + " \u4E2A\u7EC4\u4EF6 \xB7 " + s.assets + " \u4E2A\u8D44\u6E90\u5019\u9009 \xB7 " + s.issues + " \u5904\u5F85\u6838\u5BF9"),
    h12("div", { className: "lb-row wd-tabs" }, tabs.map((label) => button2(label, () => {
      setTab(label);
      setLimit(80);
    }, "", { key: label, "aria-pressed": tab === label }))),
    tab === "\u7ED3\u6784" && h12(
      "div",
      { className: "wd-tags" },
      a.colors.slice(0, 12).map((c) => h12("span", { key: c.value }, h12("i", { style: { background: c.value } }), c.value + " \xD7 " + c.count)),
      a.fonts.slice(0, 12).map((f) => h12("span", { key: f.value }, f.value + " \xD7 " + f.count))
    ),
    note({
      \u7ED3\u6784: "\u8FB9\u754C\u4E3A\u76F8\u5BF9\u672C\u7A3F\u7684 x\u3001y\u3001\u5BBD\u548C\u9AD8\u3002",
      \u7EC4\u4EF6: "\u6309\u7EC4\u4EF6\u548C\u5B9E\u4F8B\u5F15\u7528\u8BC6\u522B\uFF0C\u5DE5\u7A0B\u6620\u5C04\u9700\u53E6\u884C\u786E\u8BA4\u3002",
      \u8D44\u6E90: "\u56FE\u5C42\u53EA\u5217\u5019\u9009\u3002\u5DF2\u5BFC\u5165\u7684 PNG \u53EF\u4ECE\u5207\u56FE\u6761\u76EE\u4E0B\u8F7D\u3002",
      \u95EE\u9898: "\u5305\u542B\u6E90\u6570\u636E\u7F3A\u53E3\u4E0E\u51E0\u4F55\u68C0\u67E5\u7ED3\u679C\u3002",
      JSON: "\u53EA\u9884\u89C8\u524D 60,000 \u4E2A\u5B57\u7B26\uFF0C\u53EF\u4E0B\u8F7D\u5B8C\u6574\u6E90\u6570\u636E\u3002"
    }[tab]),
    h12(
      "div",
      { className: "wd-result", key: tab },
      section,
      tab !== "JSON" && data.length > limit && button2("\u663E\u793A\u66F4\u591A", () => setLimit((n) => n + 80))
    ),
    row3(
      button2("\u4E0B\u8F7D\u7ED3\u6784 JSON", () => saveFile("node-" + item.nodeId + ".json", item.document)),
      button2("\u4E0B\u8F7D\u5206\u6790\u62A5\u544A", () => saveFile("analysis-" + item.nodeId + ".json", {
        nodeId: item.nodeId,
        documentId: item.documentId,
        pngId: item.pngId,
        gaps,
        analysis: a
      }))
    )
  );
}
function Inspector({ item, patch, busy }) {
  const [scale, setScale] = useState12("2");
  const [full, setFull] = useState12(false);
  const png = useRef8(null);
  const src = item.png ? "data:image/png;base64," + item.png.base64 : "";
  return h12(
    "section",
    { className: "lb-panel wd-panel" },
    row3(
      h12("h3", { className: "lb-grow" }, item.name),
      h12(
        "select",
        { "aria-label": "\u8BBE\u8BA1\u9879\u7528\u9014", disabled: busy, value: item.purpose, onChange: (e) => patch({ purpose: e.target.value }) },
        Object.entries(purposeNames).map(([k, v]) => option3(k, v))
      )
    ),
    note(item.nodeId + " \xB7 " + item.width + " \xD7 " + item.height + " \xB7 " + imageLabel(item)),
    h12("div", { className: "wd-canvas" }, src ? h12("img", { src, className: full ? "wd-full" : "", alt: item.name + " \xB7 " + imageLabel(item) }) : note("\u6CA1\u6709 PNG\u3002\u4ECD\u53EF\u68C0\u67E5\u7ED3\u6784\u548C\u7EC4\u4EF6\u3002")),
    src && row3(
      button2(full ? "\u9002\u5E94\u7A97\u53E3" : "\u5B9E\u9645\u50CF\u7D20", () => setFull((v) => !v)),
      button2("\u4E0B\u8F7D PNG", () => saveFile(item.nodeId + "@" + item.scale + "x.png", src, true))
    ),
    row3(
      h12(
        "select",
        { "aria-label": "\u8865\u56FE\u500D\u7387", value: scale, onChange: (e) => setScale(e.target.value) },
        option3("2", "2\xD7 \u539F\u56FE"),
        option3("3", "3\xD7 \u539F\u56FE"),
        option3("1", "1\xD7 \u9884\u89C8")
      ),
      h12("input", { type: "file", hidden: true, accept: ".png,image/png", ref: png, onChange: (e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) patch({ file, scale: Number(scale) });
      } }),
      button2(src ? "\u66FF\u6362 PNG" : "\u8865\u5145 PNG", () => png.current.click(), "", { disabled: busy })
    ),
    note("\u7528\u9014\u8C03\u6574\u548C\u624B\u52A8\u8865\u56FE\u4F1A\u4FDD\u5B58\u4E3A\u72EC\u7ACB\u6279\u6B21\u3002\u5DF2\u6838\u5BF9\u5C3A\u5BF8\u4E0D\u7B49\u4E8E\u901A\u8FC7\u89C6\u89C9\u5BA1\u67E5\u3002"),
    h12(Report, { item })
  );
}
function SpecPanel({ api: api2, owner, batchId }) {
  const [state, setState] = useState12(null);
  const [report, setReport] = useState12(null);
  const [loading, setLoading] = useState12(false);
  const [error, fail] = useState12("");
  useEffect10(() => {
    let alive = true, timer;
    async function refresh() {
      let data;
      try {
        data = await api2("spec/status", { ...owner, batchId });
        if (alive) setState(data);
      } catch {
        if (alive) setState({ offline: true });
      }
      if (alive) timer = setTimeout(refresh, data?.progress ? 1400 : 6e3);
    }
    void refresh();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [batchId, owner.project, owner.id, owner.revision]);
  const { latest, progress } = state || {};
  const current = report && report.id === latest?.uiSpecId ? report.data : null;
  async function open() {
    fail("");
    setLoading(true);
    try {
      const data = await api2("spec/report", { ...owner, batchId, uiSpecId: latest.uiSpecId });
      setReport({ id: latest.uiSpecId, data });
    } catch (e) {
      fail(e.message);
    } finally {
      setLoading(false);
    }
  }
  const label = state?.offline ? "\u65E0\u6CD5\u8BFB\u53D6\u8FDB\u5EA6" : progress ? progress.finished + "/" + progress.total + " \xB7 " + progress.phase : latest?.summary || (state ? "\u5C1A\u672A\u751F\u6210" : "\u8BFB\u53D6\u4E2D\u2026");
  return h12(
    "details",
    { className: "lb-panel" },
    h12("summary", { className: "lb-truncate", title: label }, "UI Spec \xB7 " + label),
    h12(
      "div",
      { className: "wd-panel wd-result" },
      progress && h12("div", { role: "status" }, "\u53EA\u8BFB\u5206\u6790\u4E2D \xB7 " + progress.phase),
      !latest && !progress && note("\u5728 Flowx \u5C06\u300C\u751F\u6210 UI Spec\u300D\u63A5\u5230\u300C\u91C7\u96C6\u8BBE\u8BA1\u7A3F\u300D\u540E\u3002\u5355\u72EC\u8FD0\u884C\u53EF\u7C98\u8D34\u5E26\u53CC\u5F15\u53F7\u7684\u91C7\u96C6\u8FD0\u884C ID\u3002"),
      latest && row3(
        note((progress ? "\u4E0A\u6B21\u7ED3\u679C \xB7 " : "") + latest.summary),
        !current ? button2(loading ? "\u8BFB\u53D6\u4E2D\u2026" : "\u67E5\u770B\u89C4\u683C", open, "", { disabled: loading }) : button2("\u4E0B\u8F7D\u5B8C\u6574 UI Spec", () => saveFile("workshop-ui-spec-" + latest.uiSpecId.slice(0, 12) + ".json", current))
      ),
      error && h12("small", { className: "lb-error" }, error),
      current && h12(
        "div",
        { className: "lb-stack" },
        !!current.source.reviews.length && h12(
          "details",
          null,
          h12("summary", null, "\u5F85\u590D\u6838 \xB7 " + current.source.reviews.length),
          h12("ul", null, current.source.reviews.map((text, i) => h12("li", { key: i }, text)))
        ),
        current.source.specs.map((spec, i) => h12(
          "section",
          { key: i },
          h12("h3", null, spec.title),
          h12("p", null, spec.shared),
          spec.pages.map((page, j) => h12(
            "details",
            { key: j },
            h12("summary", null, page.title + " \xB7 " + Object.keys(page.states).length + " \u4E2A\u72B6\u6001"),
            h12("p", null, page.layout),
            Object.entries(page.states).map(([id, text]) => {
              const frame = current.source.frames.find((f) => f.id === id);
              return h12("p", { key: id }, h12("b", null, (frame?.name || id) + " \xB7 " + (frame?.nodeId || id)), h12("br"), text);
            }),
            page.uncertainties.map((text, k) => h12("p", { key: k }, "\u5F85\u786E\u8BA4 \xB7 " + text))
          ))
        ))
      )
    )
  );
}
function Manager({ doc, api: api2, post: post2, notify, refresh, selectBatch, batchId }) {
  const ref4 = { project: doc.project, id: doc.id, revision: doc.revision };
  const [versions, setVersions] = useState12([]);
  const [batch, setBatch] = useState12(null);
  const [item, setItem] = useState12(null);
  const [selected, setSelected] = useState12("");
  const [filter, setFilter] = useState12("");
  const [notice, setNotice] = useState12("");
  const [error, setError] = useState12("");
  const [working, setWorking] = useState12(false);
  const [tick, setTick] = useState12(0);
  const upload = useRef8(null);
  const active4 = useRef8(true);
  useEffect10(() => {
    active4.current = true;
    return () => {
      active4.current = false;
    };
  }, []);
  useEffect10(() => {
    let current = true;
    api2("design/list", ref4).then((list) => {
      if (!current) return;
      setVersions(list);
      if (list.length && !list.some((v) => v.batchId === batchId)) selectBatch(list[0].batchId);
    }).catch((e) => {
      if (current) setError(e.message);
    });
    return () => {
      current = false;
    };
  }, [refresh, tick]);
  useEffect10(() => {
    if (!batchId) return;
    let current = true;
    api2("design/read", { ...ref4, batchId }).then((data) => {
      if (!current) return;
      setBatch(data);
      setSelected((old) => data.items.some((i) => i.nodeId === old) ? old : data.items[0]?.nodeId);
    }).catch((e) => {
      if (current) setError(e.message);
    });
    return () => {
      current = false;
    };
  }, [batchId, tick]);
  useEffect10(() => {
    if (!batch || !selected || batch.batchId !== batchId) return;
    let current = true;
    api2("design/detail", { ...ref4, batchId, nodeId: selected }).then((data) => {
      if (current) setItem({ ...data, batchId });
    }).catch((e) => {
      if (current) setError(e.message);
    });
    return () => {
      current = false;
    };
  }, [selected, batch, batchId]);
  const pending = batchId && batch?.batchId !== batchId || selected && (item?.nodeId !== selected || item?.batchId !== batchId);
  async function run(fn) {
    if (working) return;
    setWorking(true);
    setError("");
    setNotice("");
    try {
      const result = await fn();
      if (!result || !active4.current) return;
      setNotice(result.reused ? "\u8D44\u6599\u76F8\u540C\uFF0C\u5DF2\u6CBF\u7528\u5DF2\u6709\u6279\u6B21\u3002" : "\u8BBE\u8BA1\u8D44\u6599\u5DF2\u4FDD\u5B58\u3002");
      setFilter("");
      selectBatch(result.batchId);
      setTick((n) => n + 1);
      notify();
    } catch (e) {
      if (active4.current) setError(e.message);
    } finally {
      if (active4.current) setWorking(false);
    }
  }
  function patch(change) {
    void run(async () => {
      const body = change.file ? { png: { scale: change.scale, base64: await pickImage(change.file) } } : change;
      return post2("design/patch", { ...ref4, batchId, expectedLatest: versions[0]?.batchId, nodeId: selected, ...body });
    });
  }
  function loadFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    void run(async () => {
      if (file.size > 64 * 1024 * 1024) throw Error("\u8D44\u6599\u5305\u4E0D\u80FD\u8D85\u8FC7 64 MiB");
      let pack;
      try {
        pack = JSON.parse(await file.text());
      } catch {
        throw Error("\u8BF7\u9009\u62E9\u6709\u6548\u7684 UTF-8 JSON \u6587\u4EF6");
      }
      return post2("design/import", { ...ref4, pack });
    });
  }
  const rows = batch?.items.filter((i) => !filter || filter === i.purpose) || [];
  return h12(
    "section",
    { className: "wd-panel" },
    h12("style", null, css3),
    row3(
      h12("h3", { className: "lb-grow" }, "\u8BBE\u8BA1\u8D44\u6599"),
      h12("input", { type: "file", hidden: true, accept: ".json,application/json", ref: upload, onChange: loadFile }),
      button2("\u5BFC\u5165 JSON", () => upload.current.click(), "lb-primary", { disabled: working }),
      batch && button2("\u5BFC\u51FA\u8D44\u6599\u5305", () => void run(async () => {
        const pack = await api2("design/export", { ...ref4, batchId });
        saveFile("workshop-r" + ref4.revision + "-v" + batch.version + ".json", pack);
      }), "", { disabled: working || !!pending }),
      batch && button2("\u4E0B\u8F7D\u7EC4\u4EF6\u4E0E\u8D44\u6E90\u6E05\u5355", () => void run(async () => {
        const inventory = await api2("design/inventory", { ...ref4, batchId });
        saveFile("inventory-r" + ref4.revision + "-v" + batch.version + ".json", inventory);
      }), "", { disabled: working || !!pending })
    ),
    h12(
      "div",
      { className: "wd-alert " + (error ? "lb-error" : "lb-muted"), role: "status" },
      error || (working ? "\u6B63\u5728\u5904\u7406\u8BBE\u8BA1\u8D44\u6599\u2026" : pending ? "\u6B63\u5728\u8BFB\u53D6\u8BBE\u8BA1\u8D44\u6599\u2026" : notice || (batch ? "\u5BFC\u51FA\u7684\u8D44\u6599\u5305\u5305\u542B\u672C\u6279\u6240\u6709\u7ED3\u6784\u4E0E\u56FE\u7247\u3002" : "\u652F\u6301 workshop \u8D44\u6599\u5305\u548C Chrome \u539F\u59CB\u8BBE\u8BA1 JSON\uFF0C\u6700\u591A 64 MiB\u3002"))
    ),
    versions.length > 0 && row3(
      h12(
        "select",
        { "aria-label": "\u8BBE\u8BA1\u7248\u672C", disabled: working, value: batchId || "", onChange: (e) => {
          setError("");
          setFilter("");
          selectBatch(e.target.value);
        } },
        versions.map((v) => option3(v.batchId, "v" + v.version + " \xB7 " + new Date(v.created).toLocaleString("zh-CN")))
      ),
      h12("select", { "aria-label": "\u7B5B\u9009\u7528\u9014", value: filter, onChange: (e) => {
        const value = e.target.value;
        setFilter(value);
        const first = batch?.items.find((i) => !value || i.purpose === value);
        if (first) setSelected(first.nodeId);
      } }, option3("", "\u5168\u90E8\u7528\u9014"), ...Object.entries(purposeNames).map(([k, v]) => option3(k, v)))
    ),
    batch && h12(Summary, { batch }),
    batch?.source === "chrome" && h12(SpecPanel, { key: batch.batchId, owner: ref4, api: api2, batchId: batch.batchId }),
    batch && h12(
      "div",
      { className: "wd-grid", "aria-busy": !!pending },
      h12("div", { className: "wd-list" }, !rows.length && note("\u6CA1\u6709\u5339\u914D\u9879"), rows.map((i) => button2(
        h12("span", null, h12("b", null, i.name), h12("br"), note(purposeNames[i.purpose] + " \xB7 " + i.nodeId + " \xB7 " + imageLabel(i))),
        () => {
          setError("");
          setSelected(i.nodeId);
        },
        "wd-item",
        { key: i.nodeId, "aria-pressed": selected === i.nodeId, disabled: working }
      ))),
      rows.length > 0 && item && h12(Inspector, { key: item.batchId + "/" + item.nodeId, item, patch, busy: working || !!pending })
    )
  );
}
function Designs(props) {
  const { project, id, revision } = props.doc;
  return h12(Manager, { ...props, key: project + "/" + id + "/" + revision });
}

// client.modules/tasks.js
import { createElement as h13, useEffect as useEffect11, useState as useState13, useRef as useRef9 } from "react";
var scopes = { analysis: "\u4EC5\u5206\u6790", ui: "\u4EC5 UI", business: "\u4EC5\u4E1A\u52A1", binding: "UI \u4E0E\u4E1A\u52A1\u7ED1\u5B9A" };
var states2 = {
  frozen: "\u7B49\u5F85\u89C4\u5212",
  running: "\u8FD0\u884C\u4E2D",
  review: "\u5F85\u786E\u8BA4\u8BA1\u5212",
  reported: "\u5DF2\u6536\u5230\u56DE\u6267 \xB7 \u5F85\u4EBA\u5DE5\u590D\u6838",
  unverified: "\u7ED3\u679C\u5F85\u6838\u5B9E",
  failed: "\u8C03\u7528\u5931\u8D25",
  interrupted: "\u5DF2\u4E2D\u65AD",
  authorized: "\u7B49\u5F85\u5DE5\u4F5C\u6D41",
  rejected: "\u5DF2\u62D2\u7EDD",
  expired: "\u6388\u6743\u5DF2\u8FC7\u671F"
};
var btn = (label, onClick, disabled = false, primary = false) => h13("button", { type: "button", onClick, disabled, className: primary ? "lb-primary" : "" }, label);
var stack = (...children) => h13("div", { className: "lb-stack" }, ...children);
var row4 = (...children) => h13("div", { className: "lb-row lb-wrap" }, ...children);
var small3 = (text) => h13("small", null, text);
var option4 = (value, text) => h13("option", { value, key: value }, text);
var time6 = (value) => new Date(value).toLocaleString("zh-CN");
var ref3 = ({ project, id, revision }) => ({ project, id, revision });
var identity = (task) => ({ ...ref3(task), taskId: task.taskId, snapshotId: task.snapshotId });
function agentTemplate(task) {
  const args = identity(task);
  if (task.state !== "authorized" || !task.grant) throw Error("\u8BF7\u5148\u6388\u6743\u5DE5\u4F5C\u6D41");
  const node = (id, type, x, config) => ({ id, type, config, position: { x, y: 140 } });
  return {
    id: "workshop-" + task.taskId,
    title: "workshop \xB7 \u5B8C\u6574\u9700\u6C42\u5F00\u53D1 \xB7 " + task.taskId.slice(0, 8),
    description: "\u672C\u673A\u5355\u6B21\u6388\u6743\u3002\u786E\u8BA4\u540E\u6309\u5DF2\u51BB\u7ED3\u8303\u56F4\u7531 Flowx Agent \u6267\u884C\uFF0C\u518D\u6838\u5BF9\u7ED3\u6784\u5316\u56DE\u6267\u3002",
    graph: {
      nodes: [
        node("manual", "trigger.manual", 60, {}),
        node("context", "workshop.task.context", 360, args),
        node("review", "human.confirm", 660, { question: "\u786E\u8BA4\u5728 workshop \u4EFB\u52A1 " + task.taskId + " \u7684\u51BB\u7ED3\u9879\u76EE\u4E2D\u6267\u884C\u5DF2\u5BA1\u6838\u8BA1\u5212\uFF1F\u62D2\u7EDD\u5C06\u64A4\u9500\u6388\u6743\u3002" }),
        node("execute", "workshop.task.run", 960, { ...args, grant: task.grant, approved: "{{review}}" }),
        node("verify", "workshop.task.verify", 1260, args)
      ],
      edges: ["manual", "context", "review", "execute"].map((from, i) => ({
        id: "step" + i,
        from,
        to: ["context", "review", "execute", "verify"][i]
      }))
    }
  };
}
function download3(task) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(agentTemplate(task), null, 2)], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "workshop-" + task.taskId + ".flowx.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 3e3);
}
function CreateTask({ doc, info, batch, choose, choices: choices2, freeze, busy, dirty }) {
  const [scope, setScope] = useState13("analysis");
  const [choice, setProject] = useState13("");
  const agentProject = info.defaultProject || choice;
  const [clauses, setClauses] = useState13("");
  const [notes, setNotes] = useState13("");
  const [checked, setChecked] = useState13([]);
  const [review, selectReview] = useState13("");
  const nodeIds = checked.filter((id) => batch?.items.some((item) => item.nodeId === id));
  const reports = (info.evaluations ?? []).filter((e) => e.batchId === batch?.batchId && (!e.nodeId || nodeIds.includes(e.nodeId)));
  const reportRun = nodeIds.length && reports.some((r) => r.runId === review) ? review : void 0;
  const designs = batch?.items.filter((item) => item.purpose === "design") ?? [];
  const needsUI = scope === "ui" || scope === "binding";
  const needsLogic = scope === "business" || scope === "binding";
  const note2 = info.defaultProject && !info.projects.some((p) => p.id === info.defaultProject) ? "\u5DE5\u7A0B\u7ED1\u5B9A\u5DF2\u5931\u6548\uFF0C\u8BF7\u6253\u5F00\u9879\u76EE\u8BBE\u7F6E\u91CD\u65B0\u9009\u62E9\u3002" : dirty ? "\u8BF7\u5148\u4FDD\u5B58\u7814\u53D1\u8349\u7A3F\u3002" : scope !== "analysis" && !agentProject ? "\u5B9E\u65BD\u4EFB\u52A1\u9700\u8981\u5148\u9009\u62E9\u672C\u5730\u9879\u76EE\u3002" : needsUI && !nodeIds.length ? "\u8BF7\u4ECE\u8BBE\u8BA1\u8D44\u6599\u4E2D\u9009\u62E9\u8981\u5B9E\u73B0\u7684\u9875\u9762\u3002" : needsLogic && !clauses.trim() ? "\u8BF7\u586B\u5199\u6388\u6743\u5B9E\u73B0\u7684\u4E1A\u52A1\u6761\u6B3E\u3002" : "";
  const submit = () => freeze({
    ...ref3(doc),
    expectedEdit: doc.edit,
    scope,
    agentProject,
    notes,
    nodeIds,
    reportRun,
    batchId: nodeIds.length ? batch.batchId : "",
    clauses: clauses.split("\n").map((s) => s.trim()).filter(Boolean)
  });
  return h13(
    "section",
    { className: "lb-stack lb-panel" },
    h13("h3", null, "\u51BB\u7ED3\u4EFB\u52A1\u8303\u56F4"),
    row4(
      h13("label", null, "\u4EFB\u52A1\u7C7B\u578B ", h13(
        "select",
        { value: scope, onChange: (e) => setScope(e.target.value) },
        Object.entries(scopes).map(([id, name]) => option4(id, name))
      )),
      h13("label", null, "Agent \u5DE5\u7A0B ", h13(
        "select",
        { value: agentProject, disabled: !!info.defaultProject, onChange: (e) => setProject(e.target.value) },
        option4("", "\u65E0\u7ED1\u5B9A\u5DE5\u7A0B"),
        info.projects.map((p) => option4(p.id, p.name))
      ))
    ),
    agentProject && small3(info.projects.find((p) => p.id === agentProject)?.cwd),
    h13(
      "label",
      { className: "lb-stack" },
      "\u9700\u6C42\u6761\u6B3E \xB7 \u6BCF\u884C\u4E00\u9879",
      h13("textarea", { value: clauses, maxLength: 4e4, style: { minHeight: 90 }, placeholder: "\u4F8B\u5982\uFF1A\u5012\u8BA1\u65F6\u7ED3\u675F\u540E\u6062\u590D\u53D1\u9001\u6309\u94AE", onChange: (e) => setClauses(e.target.value) })
    ),
    choices2.length > 0 ? stack(
      row4(
        h13("label", null, "\u8BBE\u8BA1\u6279\u6B21 ", h13(
          "select",
          { value: batch?.batchId ?? "", onChange: (e) => {
            setChecked([]);
            choose(e.target.value);
          } },
          choices2.map((b) => option4(b.batchId, "v" + b.version + " \xB7 " + b.coverage.designs + " \u5F20\u7A3F"))
        )),
        small3("\u4EC5\u52FE\u9009\u7684\u8BBE\u8BA1\u4F1A\u52A0\u5165\u5FEB\u7167")
      ),
      h13("div", { className: "lb-task-picks" }, designs.map((item) => h13(
        "label",
        { key: item.nodeId },
        h13("input", { type: "checkbox", checked: nodeIds.includes(item.nodeId), onChange: (e) => setChecked(e.target.checked ? [...nodeIds, item.nodeId] : nodeIds.filter((id) => id !== item.nodeId)) }),
        item.name + " \xB7 " + item.nodeId + (item.scale >= 2 ? "" : " \xB7 \u7F3A\u539F\u56FE")
      )))
    ) : small3("\u5F53\u524D\u7248\u672C\u672A\u5BFC\u5165\u8BBE\u8BA1\uFF0C\u53EF\u5148\u505A\u9700\u6C42\u5206\u6790\u6216\u4E1A\u52A1\u4EFB\u52A1\u3002"),
    nodeIds.length > 0 && reports.length > 0 && h13("label", null, "\u9644\u52A0 AI \u8BBE\u8BA1\u8BC4\u5BA1 ", h13(
      "select",
      { value: reportRun || "", onChange: (e) => selectReview(e.target.value) },
      option4("", "\u4E0D\u9644\u52A0"),
      reports.map((r) => option4(r.runId, time6(r.created) + " \xB7 " + (r.nodeId || "\u6574\u6279\u8BC4\u5BA1\uFF0C\u4EC5\u5E26\u5165\u52FE\u9009\u9875\u9762")))
    )),
    h13("label", null, "\u8865\u5145\u8BF4\u660E ", h13("input", { value: notes, maxLength: 4e3, onChange: (e) => setNotes(e.target.value), placeholder: "\u53EF\u9009 \xB7 \u5DE5\u7A0B\u7EA6\u5B9A\u4E0E\u4E0D\u505A\u9879" })),
    small3("\u4FDD\u5B58\u540E\u9501\u5B9A r" + doc.revision + " \u7684\u6B63\u6587\u3001\u8349\u7A3F\u3001\u6240\u9009\u8BBE\u8BA1\u6458\u8981\u4E0E\u4EFB\u52A1\u8303\u56F4\u3002\u6B64\u6B65\u9AA4\u4E0D\u4F1A\u81EA\u52A8\u8C03\u7528 Agent\u3002"),
    row4(btn("\u51BB\u7ED3\u4EFB\u52A1", submit, busy || !!note2, true), small3(note2))
  );
}
function Round({ round, work }) {
  const report = round.receipt;
  return h13(
    "section",
    { className: "lb-panel lb-stack" },
    row4(
      h13("h3", null, round.phase === "plan" ? "\u53EA\u8BFB\u8BA1\u5212" : "\u6267\u884C\u56DE\u6267"),
      small3(time6(round.started)),
      small3(report?.status || (round.finished ? "\u5F85\u6838\u5BF9" : "\u7B49\u5F85\u56DE\u590D"))
    ),
    round.chat && small3("Flowx \u4F1A\u8BDD " + round.chat + " \xB7 \u8F6E\u6B21 " + round.turn),
    round.gaps.length > 0 && h13("div", { className: "lb-error" }, round.gaps.join(" \xB7 ")),
    report && h13(
      "div",
      null,
      h13("h3", null, "\u5DE5\u4F5C\u9879\u8986\u76D6 " + report.results.length + " / " + work.length),
      work.map((w) => {
        const result = report.results.find((r) => r.id === w.id);
        return h13(
          "div",
          { key: w.id, className: "lb-rule" },
          h13("strong", null, w.label),
          small3(" \xB7 " + w.id),
          h13("p", null, result?.summary ?? "\u7F3A\u5C11\u56DE\u6267"),
          result?.evidence.length > 0 && h13("small", null, "\u8BC1\u636E\u5F15\u7528 \xB7 " + result.evidence.join("\uFF0C"))
        );
      }),
      report.observations?.length > 0 && h13("details", {}, h13("summary", {}, "\u8865\u5145\u8BF4\u660E \xB7 " + report.observations.length), ...report.observations.map((note2) => h13("p", {}, note2))),
      report.issues.length > 0 && h13("p", { className: "lb-error" }, "\u5F85\u5904\u7406 \xB7 " + report.issues.join("\uFF1B")),
      report.build && h13("p", null, "\u6784\u5EFA\u6807\u8BC6 \xB7 " + report.build),
      report.tests.length > 0 && h13("p", null, "\u6D4B\u8BD5\u8BB0\u5F55 \xB7 " + report.tests.join("\uFF1B"))
    ),
    round.reply && h13("details", null, h13("summary", null, "\u67E5\u770B Agent \u539F\u59CB\u56DE\u590D\uFF08\u6700\u591A 3 \u4E07\u5B57\uFF09"), h13("pre", null, round.reply)),
    small3("\u6838\u9A8C\u4EC5\u8986\u76D6\u56DE\u6267\u683C\u5F0F\u3001\u4EFB\u52A1\u8EAB\u4EFD\u4E0E\u5DE5\u4F5C\u9879\u3002\u6784\u5EFA\u3001\u6D4B\u8BD5\u3001\u6E90\u7801\u548C\u89C6\u89C9\u7ED3\u679C\u9700\u53E6\u884C\u590D\u6838\u3002")
  );
}
function Task({ task, act, busy, available, workflow }) {
  const m = task.material;
  const authorizations = {
    plan: "\u5C06\u51BB\u7ED3\u7684\u6B63\u6587\u3001\u8349\u7A3F\u3001\u9879\u76EE\u914D\u7F6E\u4E0E\u6240\u9009\u8BBE\u8BA1\u8D44\u6599\u6458\u8981\u53D1\u7ED9 Flowx Codex \u8FDB\u884C\u53EA\u8BFB\u5206\u6790\u3002\u6D89\u53CA\u7684\u5DE5\u7A0B\u4E3A " + (task.local?.cwd ?? "\u72EC\u7ACB\u4F1A\u8BDD\u76EE\u5F55") + "\u3002\u786E\u8BA4\u53D1\u9001\uFF1F",
    implement: "\u6388\u6743 Flowx Codex \u6309\u5DF2\u5BA1\u9605\u8BA1\u5212\u5728 " + task.local?.cwd + " \u4FEE\u6539\u4EE3\u7801\u53CA\u8FD0\u884C\u6D4B\u8BD5\uFF1F\u989D\u5916\u6743\u9650\u7531\u4F60\u5BA1\u6279\u3002",
    authorize: "\u5141\u8BB8\u6301\u6709\u8FD9\u4EFD\u5DE5\u4F5C\u6D41\u7684\u672C\u673A\u64CD\u4F5C\u8005\u5728 15 \u5206\u949F\u5185\u6267\u884C\u4E00\u6B21\u8BA1\u5212\uFF1F\u5141\u8BB8\u4FEE\u6539 " + task.local?.cwd + " \u7684\u4EE3\u7801\u5E76\u8FD0\u884C\u6D4B\u8BD5\u3002"
  };
  const invoke = (action2) => {
    if (authorizations[action2] && !window.confirm(authorizations[action2])) return;
    act({ ...identity(task), edit: task.edit, action: action2, confirm: true });
  };
  return stack(
    h13(
      "section",
      { className: "lb-panel lb-stack" },
      row4(h13("span", { className: "lb-chip" }, states2[task.state]), h13("strong", null, scopes[m.scope]), small3("r" + m.revision + " \xB7 " + time6(task.created))),
      h13("p", null, "\u5DE5\u7A0B \xB7 " + (task.local?.cwd ?? "\u72EC\u7ACB\u4F1A\u8BDD\u76EE\u5F55")),
      h13("p", null, "\u5DE5\u4F5C\u9879 \xB7 " + m.work.map((item) => item.label).join("\u3001")),
      m.evaluation && small3("\u5DF2\u9644\u52A0 " + m.evaluation.findings.length + " \u5F20\u8BBE\u8BA1\u7A3F\u7684\u8BC4\u5BA1\u4E0E\u7EC4\u4EF6\u6620\u5C04\u3002"),
      m.notes && h13("p", null, "\u8BF4\u660E \xB7 " + m.notes),
      m.batchId && small3("\u9009\u4E2D " + m.pages.length + " \u5F20\u7A3F\uFF0C\u7F3A\u539F\u56FE " + m.pages.filter((p) => !p.original).length + (task.pipeline ? " \u5F20\u3002\u5DF2\u51BB\u7ED3 UI Spec\u3002" : " \u5F20\u3002\u53EA\u53D1\u9001\u7ED3\u6784\u6458\u8981\uFF0C\u4E0D\u53D1\u9001\u56FE\u7247\u3002")),
      h13("details", null, h13("summary", null, "\u67E5\u770B\u51BB\u7ED3\u6750\u6599\u4E0E\u4EFB\u52A1\u6807\u8BC6"), h13("pre", null, JSON.stringify({ ...identity(task), material: m }, null, 2))),
      !task.pipeline && task.state === "frozen" && row4(btn("\u901A\u8FC7\u5DE5\u4F5C\u6D41\u89C4\u5212", () => workflow("plan"), busy, true), btn("\u542F\u52A8\u53EA\u8BFB\u89C4\u5212", () => invoke("plan"), busy || !available), small3("\u65B0\u5EFA Flowx Codex \u4F1A\u8BDD\uFF0C\u4E0D\u81EA\u52A8\u5B9E\u65BD\u3002")),
      task.state === "running" && row4(btn("\u8BF7\u6C42\u505C\u6B62", () => invoke("cancel"), busy), small3("\u8BF7\u5728 Agent \u9875\u5904\u7406\u5BA1\u6279\u3002\u505C\u6B62\u65E0\u6CD5\u56DE\u6EDA\u5DF2\u5199\u5165\u7684\u53D8\u66F4\u3002"))
    ),
    ...task.rounds.map((round) => h13(Round, { round, work: m.work, key: round.roundId })),
    task.pipeline && task.state === "review" && small3("\u8BF7\u56DE\u5230\u300C\u5DE5\u4F5C\u6D41 \u2192 \u6267\u884C\u8BB0\u5F55\u300D\u5BA1\u6279\u6B64\u8BA1\u5212\u3002"),
    !task.pipeline && task.state === "review" && stack(
      small3("\u6838\u5BF9\u8BA1\u5212\u4E0E\u672C\u5730\u9879\u76EE\u540E\u9009\u62E9\u4E00\u79CD\u6267\u884C\u65B9\u5F0F\u3002\u989D\u5916\u6743\u9650\u5728 Agent \u9875\u7531\u4F60\u5BA1\u6279\u3002"),
      row4(
        btn("\u786E\u8BA4\u8BA1\u5212\u5E76\u6267\u884C", () => invoke("implement"), busy || !available, true),
        btn("\u6388\u6743\u5DE5\u4F5C\u6D41\u6267\u884C\u4E00\u6B21", () => invoke("authorize"), busy || !available),
        btn("\u62D2\u7EDD\u8BA1\u5212", () => invoke("reject"), busy)
      )
    ),
    task.state === "authorized" && stack(
      small3("\u4EC5\u9650\u5F53\u524D\u4E3B\u673A\u3002\u8BF7\u5728 " + time6(task.expires) + " \u524D\u542F\u52A8\u5E76\u786E\u8BA4\u5DE5\u4F5C\u6D41\u3002\u6388\u6743\u4EC5\u53EF\u4F7F\u7528\u4E00\u6B21\uFF0C\u8BF7\u52FF\u5916\u53D1\u3002"),
      row4(btn("\u542F\u52A8\u5B9E\u65BD\u5DE5\u4F5C\u6D41", () => workflow("implement"), busy, true), btn("\u4E0B\u8F7D\u5B8C\u6574\u9700\u6C42\u5F00\u53D1\u5DE5\u4F5C\u6D41", () => download3(task), busy), btn("\u64A4\u9500\u6388\u6743", () => invoke("reject"), busy))
    ),
    ["failed", "expired", "interrupted", "unverified"].includes(task.state) && small3("\u8BF7\u5148\u6838\u67E5 Agent \u5386\u53F2\u548C\u5DE5\u7A0B\u73B0\u72B6\u3002\u9700\u8981\u7EE7\u7EED\u65F6\uFF0C\u8BF7\u8BB0\u5F55\u7F3A\u9879\u5E76\u521B\u5EFA\u65B0\u4EFB\u52A1\u3002")
  );
}
function Tasks({ doc, api: api2, post: post2, notify, refresh, selectBatch, batchId, dirty, taskId, pickTask, showRun }) {
  const [data, setData] = useState13(null);
  const [selected, setSelected] = useState13(taskId || "");
  const [task, setTask] = useState13(null);
  const [busy, setBusy] = useState13(false);
  const [error, setError] = useState13("");
  const [reload, setReload] = useState13(0);
  const lock = useRef9(false);
  const update = () => setReload((n) => n + 1);
  const pick = (id) => {
    pickTask?.(id);
    setSelected(id);
    setTask(null);
    setError("");
  };
  useEffect11(() => {
    let current = true;
    const load = async () => {
      const [info, choices2] = await Promise.all([api2("task/list", ref3(doc)), api2("design/list", ref3(doc))]);
      const batch = choices2.find((b) => b.batchId === batchId) ?? choices2[0];
      const details = batch && !selected ? await api2("design/read", { ...ref3(doc), batchId: batch.batchId }) : null;
      if (current) setData({ info, choices: choices2, batch: details });
    };
    load().catch((e) => {
      if (current) setError(e.message);
    });
    return () => {
      current = false;
    };
  }, [api2, doc.project, doc.id, doc.revision, batchId, reload, refresh, selected]);
  useEffect11(() => {
    if (!selected) return;
    let current = true, timer;
    async function poll() {
      try {
        const detail = await api2("task/read", { ...ref3(doc), taskId: selected });
        if (!current) return;
        setTask(detail);
        if (["running", "authorized"].includes(detail.state)) timer = setTimeout(poll, 2400);
      } catch (e) {
        if (current) setError(e.message);
      }
    }
    void poll();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api2, selected, doc.project, doc.id, doc.revision, reload, refresh]);
  async function workflow(kind2) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const meta = await api2("run/list", ref3(doc));
      const run = await launch(
        doc,
        kind2,
        { taskId: task.taskId, snapshotId: task.snapshotId },
        meta,
        (kind2 === "plan" ? "\u5C06\u51BB\u7ED3\u8D44\u6599\u53D1\u7ED9 Codex \u8FDB\u884C\u53EA\u8BFB\u89C4\u5212\u3002" : "\u5141\u8BB8\u5DE5\u4F5C\u6D41\u4F7F\u7528\u4E00\u6B21\u5B9E\u65BD\u6388\u6743\uFF0C\u4FEE\u6539\u9009\u5B9A\u5DE5\u7A0B\u5E76\u8FD0\u884C\u6D4B\u8BD5\u3002") + " \u5DE5\u7A0B " + (task.local?.cwd ?? "\u72EC\u7ACB\u4F1A\u8BDD\u76EE\u5F55")
      );
      if (run) showRun(run.runId);
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function submit(path, values) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await post2("task/" + path, values);
      pickTask?.(result.taskId);
      setSelected(result.taskId);
      update();
      notify();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return h13(
    "div",
    { className: "lb-stack lb-tasks" },
    h13("style", null, `
      .lb-tasks .lb-task-picks{max-height:220px;overflow:auto}
      .lb-tasks .lb-task-picks label{display:flex;align-items:center;gap:8px;padding:5px;overflow-wrap:anywhere}
      .lb-tasks :is(label,select,input){max-width:100%}
      .lb-tasks :is(.lb-rule,summary){margin-block:10px}
      .lb-tasks details pre{max-height:360px;overflow:auto}
      .lb-tasks :is(summary,select){cursor:pointer}
      .lb-tasks small{overflow-wrap:anywhere}
    `),
    row4(
      h13("h3", null, "\u7814\u53D1\u4EFB\u52A1"),
      data && h13(
        "select",
        { "aria-label": "\u4EFB\u52A1\u5386\u53F2", value: selected, disabled: busy, onChange: (e) => pick(e.target.value) },
        option4("", "\uFF0B \u65B0\u5EFA\u4EFB\u52A1"),
        data.info.tasks.map((item) => option4(
          item.taskId,
          scopes[item.scope] + " \xB7 " + states2[(task?.taskId === item.taskId ? task : item).state] + " \xB7 " + time6(item.created)
        ))
      ),
      btn("\u5237\u65B0", () => {
        setError("");
        update();
      }, busy)
    ),
    error && h13("p", { role: "alert", className: "lb-error" }, error),
    data && !data.info.available && small3("Flowx Agent \u672A\u52A0\u8F7D\uFF0C\u53EF\u5148\u51BB\u7ED3\u53EA\u8BFB\u5206\u6790\u4EFB\u52A1\u3002"),
    data && (selected ? task ? h13(Task, { task, busy, workflow, available: data.info.available, act: (v) => submit("action", v) }) : small3("\u6B63\u5728\u8BFB\u53D6\u4EFB\u52A1\u2026") : h13(CreateTask, { doc, info: data.info, batch: data.batch, choices: data.choices, choose: selectBatch, dirty, busy, freeze: (v) => submit("freeze", v) }))
  );
}

// client.js
var inject = ["slots", "shell"];
var reference = ({ project, id, revision }) => ({ project, id, revision });
var date = (value) => new Date(value).toLocaleDateString("zh-CN");
var tabs2 = ["\u9700\u6C42\u6B63\u6587", "\u8BBE\u8BA1\u8D44\u6599", "\u7814\u53D1\u8349\u7A3F", "\u7814\u53D1\u4EFB\u52A1", "AI \u8FDB\u5EA6", "\u7248\u672C\u5BF9\u6BD4", "\u5DE5\u4F5C\u6D41"];
function Workbench({ storage, sidebar, closeSidebar, bridge, FilePicker }) {
  const [focusRun, focus] = useState14("");
  const [taskId, pickTask] = useState14("");
  const [batchId, selectBatch] = useState14("");
  const [refresh, bump] = useState14(0);
  const [lib, setLib] = useState14(null);
  const [doc, setDoc] = useState14(null);
  const [draft, setDraft] = useState14("");
  const [tab, setTab] = useState14(tabs2[0]);
  const [search, setSearch] = useState14("");
  const [mode, setMode] = useState14("");
  const [notice, setNotice] = useState14("");
  const [error, setError] = useState14("");
  const [busy, setBusy] = useState14(false);
  const lock = useRef10(false);
  const dirty = doc && draft !== doc.draft;
  const currentProject = lib?.project || "";
  function open(next) {
    setError("");
    setNotice("");
    setMode(next);
  }
  async function run(fn) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function load(project, requested, nextTab = tabs2[0]) {
    const data = await api("library", project ? { project } : {});
    const item = data.documents.find((row5) => row5.id === requested?.id);
    const ref4 = item ? { project, id: item.id, revision: requested.revision || item.revision } : data.documents.length ? { project: data.project, id: data.documents[0].id, revision: data.documents[0].revision } : null;
    const selected = ref4 ? await api("document", ref4) : null;
    if (selected?.id !== doc?.id || selected?.revision !== doc?.revision) {
      selectBatch("");
      focus("");
      pickTask("");
    }
    bump((n) => n + 1);
    setLib(data);
    setDoc(selected);
    setDraft(selected?.draft ?? "");
    setTab(nextTab);
    if (data.project !== currentProject) setSearch("");
    const last = ref4 || { project: data.project };
    if (data.project) void storage.set("last", last).catch(() => setError("\u672A\u80FD\u4FDD\u5B58\u4E0A\u6B21\u6D4F\u89C8\u4F4D\u7F6E"));
  }
  function navigate(project, ref4, nextTab) {
    if (dirty && !window.confirm("\u7814\u53D1\u8349\u7A3F\u5C1A\u672A\u4FDD\u5B58\uFF0C\u786E\u5B9A\u653E\u5F03\u672C\u6B21\u4FEE\u6539\uFF1F")) return;
    void run(() => load(project, ref4, nextTab));
  }
  useEffect12(() => {
    void run(async () => {
      const last = await storage.get("last");
      await load(last?.project, last);
    });
  }, []);
  useEffect12(() => {
    if (!dirty) return;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  useEffect12(() => {
    if (!lib) return;
    let active4 = true;
    async function sync() {
      if (lock.current || !active4) return;
      try {
        const data = await api("library", currentProject ? { project: currentProject } : {});
        if (!active4 || lock.current) return;
        setLib(data);
        const latest = data.documents.find((row5) => row5.id === doc?.id);
        if (latest && (latest.revision !== doc.latest || doc.revision === latest.revision && latest.edit !== doc.edit))
          setNotice("\u6B64\u9700\u6C42\u6709\u65B0\u5185\u5BB9\uFF0C\u91CD\u65B0\u8F7D\u5165\u53EF\u67E5\u770B");
      } catch (e) {
        if (active4) setError(e.message);
      }
    }
    const stop = storage.onChange((key) => {
      if (!key || key === "updated") {
        bump((n) => n + 1);
        void sync();
      }
    });
    window.addEventListener("focus", sync);
    return () => {
      active4 = false;
      stop();
      window.removeEventListener("focus", sync);
    };
  }, [lib, doc]);
  function notify() {
    bump((n) => n + 1);
    void storage.set("updated", crypto.randomUUID()).catch(() => setError("\u5DF2\u4FDD\u5B58\uFF0C\u7A97\u53E3\u540C\u6B65\u6682\u65F6\u4E0D\u53EF\u7528"));
  }
  function submit({ name, title, text }) {
    void run(async () => {
      if (mode !== "project" && (!text.trim() || !title.trim() || new TextEncoder().encode(text).length > 524288 || text.includes("\0"))) {
        throw Error("\u8BF7\u63D0\u4F9B\u6807\u9898\u548C 512 KiB \u4EE5\u5185\u7684\u975E\u7A7A\u6B63\u6587");
      }
      const project = mode === "project" || !currentProject ? (await post("project", { name })).id : currentProject;
      if (mode === "project") {
        await load(project);
        setNotice("\u9879\u76EE\u5DF2\u521B\u5EFA");
      } else {
        const result = await post("import", {
          project,
          title,
          text,
          ...mode === "update" ? { id: doc.id, expected: doc.latest } : { expected: 0 }
        });
        await load(project, result, mode === "update" && !result.reused ? "\u7248\u672C\u5BF9\u6BD4" : tabs2[0]);
        setSearch("");
        setNotice(result.reused ? "\u6B63\u6587\u672A\u53D8\uFF0C\u5DF2\u6CBF\u7528\u539F\u7248\u672C" : "\u5DF2\u4FDD\u5B58 r" + result.revision);
      }
      setMode("");
      notify();
    });
  }
  function change(action2, values) {
    void run(async () => {
      const result = await post(action2, { ...reference(doc), edit: doc.edit, ...values });
      if (action2 === "target") setLib((old) => ({ ...old, documents: old.documents.map((row5) => row5.id === doc.id && row5.revision === doc.revision ? { ...row5, status: "ready", edit: result.edit } : row5) }));
      setDoc((old) => ({ ...old, ...result, ...values, ...action2 === "target" ? { status: "ready" } : {} }));
      setNotice(action2 === "draft" ? "\u5DF2\u4FDD\u5B58 r" + doc.revision + " \u7684\u7814\u53D1\u8349\u7A3F" : "\u5DF2\u66F4\u65B0\u672C\u7248\u672C\u7684\u8BBE\u8BA1\u76EE\u6807");
      notify();
    });
  }
  function begin(next) {
    if (dirty) {
      setTab("\u7814\u53D1\u8349\u7A3F");
      setError("\u8BF7\u5148\u4FDD\u5B58\u5F53\u524D\u7814\u53D1\u8349\u7A3F");
      return;
    }
    open(next);
  }
  const detailProps = { doc, api, post, notify, refresh, batchId, selectBatch, dirty, bridge };
  function showRun(id) {
    focus(id);
    setTab("\u5DE5\u4F5C\u6D41");
    notify();
  }
  function showTask(id) {
    pickTask(id);
    setTab("\u7814\u53D1\u4EFB\u52A1");
  }
  function content() {
    if (tab === "\u8BBE\u8BA1\u8D44\u6599") return h14("div", { className: "lb-stack" }, h14(Capture, detailProps), h14(Designs, detailProps));
    if (tab === "AI \u8FDB\u5EA6") return h14(ActivityHistory, { doc });
    if (tab === "\u7814\u53D1\u4EFB\u52A1") return h14(Tasks, { ...detailProps, taskId, pickTask, showRun });
    const base = h14(Content, { doc, tab, draft, setDraft, busy, select: (target) => change("target", { target }), save: () => change("draft", { draft }) });
    return tab === "\u5DE5\u4F5C\u6D41" ? h14(
      "div",
      { className: "lb-stack" },
      button2("\u8FD0\u884C\u76D1\u63A7 \xB7 \u67E5\u770B\u753B\u5E03\u8282\u70B9\u548C\u5386\u53F2\u91C7\u96C6", () => open("monitor"), "lb-quiet"),
      h14(Automation, { ...detailProps, tab: setTab, showTask, focusRun, settings: () => open("settings") }),
      h14("details", null, h14("summary", null, "\u624B\u52A8\u5BFC\u5165\u6A21\u677F\u548C\u8282\u70B9\u53C2\u6570"), h14(CaptureFlow, { doc }), base)
    ) : base;
  }
  const filtered = lib?.documents.filter((row5) => row5.title.toLowerCase().includes(search.trim().toLowerCase()));
  return h14(
    "div",
    { className: "lb" },
    h14("style", null, style + automationStyle + importStyle),
    lib && createPortal(h14(
      "aside",
      { className: "lb lb-side" },
      h14(
        "div",
        { className: "lb-row" },
        h14("h3", { className: "lb-grow" }, "\u9700\u6C42\u5E93 \xB7 " + lib.documents.length),
        currentProject && button2("\uFF0B \u65B0\u5EFA\u9700\u6C42", () => {
          closeSidebar();
          begin("import");
        }, "lb-primary", { disabled: busy })
      ),
      h14("input", { type: "search", value: search, placeholder: "\u641C\u7D22\u9700\u6C42\u6807\u9898", "aria-label": "\u641C\u7D22\u9700\u6C42", onChange: (e) => setSearch(e.target.value) }),
      h14(
        "div",
        { className: "lb-list" },
        !filtered.length && h14("small", null, !currentProject ? "\u521B\u5EFA\u9879\u76EE\u540E\uFF0C\u9700\u6C42\u4F1A\u663E\u793A\u5728\u8FD9\u91CC\u3002" : search ? "\u6CA1\u6709\u5339\u914D\u7684\u9700\u6C42" : "\u5F53\u524D\u9879\u76EE\u6682\u65E0\u9700\u6C42\u3002"),
        filtered.map((row5) => button2(
          h14(
            "span",
            null,
            h14("b", { className: "lb-truncate" }, row5.title),
            h14("small", null, h14("span", null, "r" + row5.revision + " \xB7 " + date(row5.created)), labels2[row5.status])
          ),
          () => {
            closeSidebar();
            if (doc?.id !== row5.id) navigate(currentProject, row5);
          },
          "lb-doc",
          {
            key: row5.id,
            "aria-current": doc?.id === row5.id,
            disabled: busy
          }
        ))
      )
    ), sidebar),
    h14(
      "header",
      null,
      mark(),
      h14("strong", null, "workshop"),
      h14("div", { className: "lb-grow" }),
      currentProject && h14("select", {
        value: currentProject,
        "aria-label": "\u5F53\u524D\u9879\u76EE",
        disabled: busy,
        onChange: (e) => navigate(e.target.value)
      }, lib.projects.map((p) => h14("option", { key: p.id, value: p.id }, p.name))),
      currentProject && button2("\u9879\u76EE\u8BBE\u7F6E", () => open("settings"), "lb-quiet", { disabled: busy }),
      currentProject && button2("\u5BFC\u5165\u9879\u76EE", () => begin("bring"), "lb-quiet", { disabled: busy }),
      lib && button2("\u8FD0\u884C\u76D1\u63A7", () => open("monitor"), "lb-quiet"),
      lib && button2("\u73AF\u5883\u68C0\u67E5", () => open("check"), "lb-quiet")
    ),
    !lib ? h14("div", { className: "lb-empty" }, error ? button2("\u91CD\u8BD5", () => navigate()) : "\u6B63\u5728\u8BFB\u53D6\u9700\u6C42\u5E93\u2026") : !lib.documents.length ? h14(Empty, { hasProject: !!currentProject, open: begin }) : h14(
      "div",
      { className: "lb-grid" },
      doc ? h14(
        "section",
        { className: "lb-desk" },
        h14(
          "div",
          { className: "lb-title" },
          h14(
            "div",
            { className: "lb-row" },
            h14("h1", { className: "lb-grow" }, doc.title),
            h14(
              "select",
              {
                "aria-label": "\u9700\u6C42\u7248\u672C",
                value: doc.revision,
                disabled: busy,
                onChange: (e) => navigate(currentProject, { id: doc.id, revision: Number(e.target.value) }, tab)
              },
              Array.from({ length: doc.latest }, (_, i) => h14("option", { key: i, value: doc.latest - i }, "r" + (doc.latest - i) + (i ? "" : " \xB7 \u6700\u65B0")))
            ),
            doc.revision === doc.latest && button2("\u6DFB\u52A0\u65B0\u7248\u672C", () => begin("update"), "", { disabled: busy })
          ),
          h14("small", null, "\u5BFC\u5165\u4E8E " + new Date(doc.created).toLocaleString("zh-CN")),
          h14("nav", { "aria-label": "\u9700\u6C42\u8BE6\u60C5" }, tabs2.map((name) => button2(name + (name === "\u7814\u53D1\u8349\u7A3F" && dirty ? " \xB7" : ""), () => setTab(name), "lb-tab", {
            key: name,
            "aria-pressed": tab === name
          })))
        ),
        h14(
          "div",
          { className: "lb-body", key: doc.id + ":" + doc.revision + ":" + tab },
          content()
        )
      ) : h14("div", { className: "lb-empty" }, "\u9009\u62E9\u9700\u6C42\u67E5\u770B\u8BE6\u60C5")
    ),
    h14(
      "div",
      { className: "lb-state lb-row" },
      h14(
        "span",
        { className: "lb-grow " + (error ? "lb-error" : "lb-muted"), role: "status" },
        error || notice || (busy ? "\u6B63\u5728\u540C\u6B65\u2026" : dirty ? "\u7814\u53D1\u8349\u7A3F\u6709\u672A\u4FDD\u5B58\u7684\u4FEE\u6539" : "workshop 1.9.0 alpha.10 \xB7 \u5F53\u524D\u4E3B\u673A")
      ),
      lib && button2("\u91CD\u65B0\u8F7D\u5165", () => navigate(currentProject, doc && { id: doc.id }, tab), "lb-quiet", { disabled: busy })
    ),
    mode === "monitor" && createPortal(h14(RunMonitor, { close: () => open("") }), document.body),
    mode === "check" && h14(Check, { key: currentProject, bridge, project: currentProject, settings: () => open("settings"), close: () => open("") }),
    mode === "settings" && h14(ProjectSettings, {
      project: currentProject,
      api,
      post,
      close: () => open(""),
      saved: (config) => {
        setLib((old) => ({ ...old, projects: old.projects.map((p) => p.id === config.project ? { ...p, name: config.name } : p) }));
        open("");
        notify();
        setNotice("\u9879\u76EE\u8BBE\u7F6E\u5DF2\u4FDD\u5B58");
      },
      jump: (r) => {
        if (dirty && !window.confirm("\u8DF3\u8F6C\u4F1A\u653E\u5F03\u672A\u4FDD\u5B58\u7684\u8349\u7A3F\uFF0C\u7EE7\u7EED\u5417\uFF1F")) return;
        open("");
        void run(async () => {
          await load(currentProject, r, "\u5DE5\u4F5C\u6D41");
          focus(r.runId);
        });
      }
    }),
    mode === "bring" && h14(ImportProject, {
      api,
      post,
      FilePicker,
      close: () => open(""),
      empty: () => open("project"),
      complete: async (result) => {
        await load(result.id);
        open("");
        notify();
        setNotice(result.reused ? "\u5DF2\u6253\u5F00\u539F\u9879\u76EE" : "\u5DF2\u5BFC\u5165 " + result.name + " \xB7 \u5DF2\u7ED1\u5B9A Agent \u5DE5\u7A0B");
      }
    }),
    mode && !["monitor", "check", "settings", "bring"].includes(mode) && h14(Modal, { mode, doc, submit, error, busy, project: currentProject, close: () => open("") })
  );
}
function apply(ctx) {
  const bridge = createBridge();
  ctx.effect(() => {
    let live = true;
    if (globalThis.chrome?.runtime?.sendMessage) void api("extension").then((info) => {
      if (live && info.reconnect?.includes(location.origin) && !bridge.snapshot().connected)
        return bridge.connect(info.id, info.publicKey, true);
    }).catch(() => {
    });
    return () => {
      live = false;
    };
  });
  ctx.effect(() => {
    const label = document.createElement("style");
    label.textContent = '.fx-nav-item[data-nav="workshop"] .fx-nav-item-label {font: 500 10px Arial, sans-serif}';
    document.head.append(label);
    const stopAI = monitorAI();
    const dispose = monitorCaptures();
    return () => {
      stopAI();
      dispose();
      bridge.stop();
      label.remove();
    };
  });
  ctx.shell.registerPage({
    id: "workshop",
    label: "workshop",
    sidebar: true,
    order: 24,
    icon: "\u25EB",
    iconPath: "M3 6h13v15H3zM8 6V3h13v15h-5M6 16l4-4 3 3"
  }, ({ sidebar, closeSidebar }) => {
    const node = document.createElement("div");
    node.style.display = "contents";
    const root = createRoot3(node);
    root.render(h14(Workbench, { storage: ctx.storage, sidebar, closeSidebar, bridge, FilePicker: ctx.get?.("filePicker") }));
    return { node, dispose: () => root.unmount() };
  });
}
export {
  apply,
  inject
};
