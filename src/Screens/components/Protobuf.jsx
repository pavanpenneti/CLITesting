import { Fragment, useEffect, useMemo, useRef, useState } from "react";

/* ---------------------------------------------------------------
   Minimal .proto parser (proto2 + proto3): messages (nested), enums,
   oneofs, maps, services. Good for documentation views, not codegen.
---------------------------------------------------------------- */
function tokenize(src) {
  const clean = src.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, s) => s || " ");
  return clean.match(/"(?:\\.|[^"\\])*"|\.?[A-Za-z_][\w.]*|-?\d[\w.]*|[{}=;<>,\[\]()]/g) || [];
}

function parseProto(text, path) {
  const t = tokenize(text);
  let i = 0;
  const out = { path, syntax: "", pkg: "", imports: [], items: [] };

  const skipStatement = () => {
    let depth = 0;
    while (i < t.length) {
      const x = t[i++];
      if (x === "[" || x === "{") depth++;
      else if (x === "]" || x === "}") depth--;
      else if (x === ";" && depth <= 0) return;
    }
  };
  const skipBlock = () => {
    while (i < t.length && t[i] !== "{") i++;
    let depth = 0;
    while (i < t.length) {
      const x = t[i++];
      if (x === "{") depth++;
      if (x === "}" && --depth === 0) return;
    }
  };
  const readOptions = () => {
    if (t[i] !== "[") return "";
    const start = ++i;
    let depth = 1;
    while (i < t.length && depth) {
      if (t[i] === "[") depth++;
      if (t[i] === "]") depth--;
      i++;
    }
    return t.slice(start, i - 1).join(" ").replace(/ = /g, "=");
  };
  const add = (item) => out.items.push({ ...item, file: path, pkg: out.pkg, id: `${path}::${item.name}` });

  function parseEnum(prefix) {
    const name = t[i++];
    i++; // {
    const values = [];
    while (i < t.length && t[i] !== "}") {
      if (t[i] === "option" || t[i] === "reserved") { skipStatement(); continue; }
      const vName = t[i++];
      i++; // =
      const number = t[i++];
      const options = readOptions();
      skipStatement();
      values.push({ name: vName, number, options });
    }
    i++; // }
    add({ kind: "enum", name: prefix + name, values });
  }

  function parseMessage(prefix) {
    const name = prefix + t[i++];
    i++; // {
    const fields = [];
    const readField = (label, oneof) => {
      let type = t[i++];
      if (type === "map") {
        i++; const k = t[i++]; i++; const v = t[i++]; i++;
        type = `map<${k}, ${v}>`; label = label || "map";
      }
      const fname = t[i++];
      i++; // =
      const number = t[i++];
      const options = readOptions();
      skipStatement();
      fields.push({ label: label || "", type, name: fname, number, options, oneof });
    };
    while (i < t.length && t[i] !== "}") {
      const x = t[i];
      if (x === "message") { i++; parseMessage(name + "."); }
      else if (x === "enum") { i++; parseEnum(name + "."); }
      else if (x === "extend") { i++; skipBlock(); }
      else if (x === "option" || x === "reserved" || x === "extensions") { skipStatement(); }
      else if (x === "oneof") {
        i++; const oname = t[i++]; i++;
        while (i < t.length && t[i] !== "}") {
          if (t[i] === "option") skipStatement(); else readField("", oname);
        }
        i++;
      } else if (["optional", "required", "repeated"].includes(x)) { i++; readField(x); }
      else if (x === ";") i++;
      else readField("");
    }
    i++; // }
    add({ kind: "message", name, fields });
  }

  function parseService() {
    const name = t[i++];
    i++;
    const rpcs = [];
    while (i < t.length && t[i] !== "}") {
      if (t[i] !== "rpc") { skipStatement(); continue; }
      i++;
      const rname = t[i++];
      i++;
      let reqStream = false, resStream = false;
      if (t[i] === "stream") { reqStream = true; i++; }
      const req = t[i++];
      i += 2; // ) returns
      i++;    // (
      if (t[i] === "stream") { resStream = true; i++; }
      const res = t[i++];
      i++;    // )
      if (t[i] === "{") skipBlock(); else if (t[i] === ";") i++;
      rpcs.push({ name: rname, req, res, reqStream, resStream });
    }
    i++;
    add({ kind: "service", name, rpcs });
  }

  while (i < t.length) {
    const x = t[i++];
    if (x === "syntax") { i++; out.syntax = (t[i++] || "").replace(/"/g, ""); skipStatement(); }
    else if (x === "package") { out.pkg = t[i++]; skipStatement(); }
    else if (x === "import") {
      if (t[i] === "public" || t[i] === "weak") i++;
      out.imports.push((t[i++] || "").replace(/"/g, "")); skipStatement();
    }
    else if (x === "message") parseMessage("");
    else if (x === "enum") parseEnum("");
    else if (x === "service") parseService();
    else if (x === "option") skipStatement();
    else if (x === "extend") skipBlock();
  }
  return out;
}

/* ---------------------------------------------------------------
   UI
---------------------------------------------------------------- */
// consecutive fields of the same oneof become one group
function groupFields(fields) {
  const out = [];
  fields.forEach((f) => {
    const last = out[out.length - 1];
    if (f.oneof && last && last.oneof === f.oneof) last.fields.push(f);
    else if (f.oneof) out.push({ oneof: f.oneof, fields: [f] });
    else out.push({ field: f });
  });
  return out;
}

const KINDS = ["message", "enum", "service"];

function Hl({ text, q }) {
  const s = String(text ?? "");
  if (!q) return s;
  const parts = s.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "i"));
  return parts.map((p, n) =>
    p.toLowerCase() === q.toLowerCase() ? <mark key={n}>{p}</mark> : p
  );
}

export default function Protobuf() {
  const [files, setFiles] = useState([]);
  const [query, setQuery] = useState("");
  const [kinds, setKinds] = useState({ message: true, enum: true, service: true });
  const [fileFilter, setFileFilter] = useState("all");
  const [collapsed, setCollapsed] = useState({});
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [fileQuery, setFileQuery] = useState("");
  const [depth, setDepth] = useState(0); // how many "Back" steps are available
  const stackRef = useRef([]);

  // Adds files to what is already loaded, so you can pick folder after folder.
  async function addEntries(entries) {
    const protos = entries.filter((e) => e.path.toLowerCase().endsWith(".proto"));
    if (!protos.length) { setError("No .proto files found in that selection."); return; }
    setError("");
    const parsed = await Promise.all(
      protos.map(async ({ file, path }) => {
        const key = `${path}|${file.size}|${file.lastModified}`;
        try { return { ...parseProto(await file.text(), path), key }; }
        catch (e) { return { path, key, syntax: "", pkg: "", imports: [], items: [], error: String(e) }; }
      })
    );
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => f.key));
      const merged = [...prev];
      parsed.forEach((p) => {
        if (seen.has(p.key)) return; // same file picked twice
        let path = p.path, n = 2;
        while (merged.some((m) => m.path === path)) path = `${p.path} (${n++})`; // same path, different folder
        const items = p.items.map((it) => ({ ...it, file: path, id: `${path}::${it.name}` }));
        merged.push({ ...p, path, items });
        seen.add(p.key);
      });
      return merged.sort((x, y) => x.path.localeCompare(y.path));
    });
  }

  function onPick(e) {
    const list = Array.from(e.target.files);
    e.target.value = ""; // lets you pick the same folder again
    addEntries(list.map((f) => ({ file: f, path: f.webkitRelativePath || f.name })));
  }

  async function readEntry(entry, out) {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      out.push({ file, path: entry.fullPath.replace(/^\//, "") });
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      for (;;) {
        const batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        if (!batch.length) break;
        for (const child of batch) await readEntry(child, out);
      }
    }
  }

  async function onDrop(e) {
    e.preventDefault();
    setDragging(false);
    const entries = Array.from(e.dataTransfer.items || [])
      .map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry())
      .filter(Boolean);
    const out = [];
    for (const en of entries) await readEntry(en, out);
    addEntries(out);
  }

  function clearAll() { stackRef.current = []; setDepth(0); setFileQuery(""); setFiles([]); setFileFilter("all"); setQuery(""); setError(""); }

  const items = useMemo(() => files.flatMap((f) => f.items), [files]);

  // resolve a type name to a defined item, so type cells can link to it
  const index = useMemo(() => {
    const m = new Map();
    items.forEach((it) => {
      m.set(`${it.pkg}.${it.name}`, it);
      if (!m.has(it.name)) m.set(it.name, it);
      m.set(it.name.split(".").pop() + "#", m.get(it.name.split(".").pop() + "#") || it);
    });
    return m;
  }, [items]);

  const resolve = (type) => {
    const base = type.replace(/^map<.*,\s*/, "").replace(/>$/, "").replace(/^\./, "");
    return index.get(base) || index.get(base.split(".").pop() + "#");
  };

  const q = query.trim().toLowerCase();
  const has = (v) => String(v ?? "").toLowerCase().includes(q);

  const visible = useMemo(() => {
    return items
      .filter((it) => kinds[it.kind] && (fileFilter === "all" || it.file === fileFilter))
      .map((it) => {
        if (!q) return { it, rows: null };
        const nameHit = has(it.name);
        const rowsAll = it.fields || it.values || it.rpcs;
        const rows = rowsAll.filter((r) => Object.entries(r).some(([k, v]) => k !== "options" && has(v)));
        if (!nameHit && !rows.length) return null;
        return { it, rows: nameHit ? null : rows };
      })
      .filter(Boolean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, kinds, fileFilter, q]);

  // Each jump remembers where you were, so Back (button or browser back) returns there.
  function jump(target) {
    stackRef.current.push({ scrollY: window.scrollY, query, fileFilter, kinds });
    setDepth(stackRef.current.length);
    window.history.pushState({ pv: true }, "");
    setQuery("");
    setFileFilter("all");
    setKinds({ message: true, enum: true, service: true });
    setCollapsed((c) => ({ ...c, [target.id]: false }));
    setTimeout(() => {
      const el = document.getElementById(target.id);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.add("pv-flash");
      setTimeout(() => el.classList.remove("pv-flash"), 1400);
    }, 50);
  }

  function restore() {
    const prev = stackRef.current.pop();
    if (!prev) return;
    setDepth(stackRef.current.length);
    setQuery(prev.query);
    setFileFilter(prev.fileFilter);
    setKinds(prev.kinds);
    setTimeout(() => window.scrollTo({ top: prev.scrollY, behavior: "smooth" }), 80);
  }

  useEffect(() => {
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  });

  const TypeCell = ({ type }) => {
    const target = resolve(type);
    return target ? (
      <button className="pv-link" onClick={() => jump(target)}><Hl text={type} q={q} /></button>
    ) : <Hl text={type} q={q} />;
  };

  const FieldRow = ({ f, inner }) => (
    <tr className={inner ? "pv-inner" : ""}>
      <td><Hl text={f.name} q={q} /></td>
      <td><TypeCell type={f.type} /></td>
      <td className="num"><Hl text={f.number} q={q} /></td>
      <td><Hl text={f.label} q={q} /></td>
    </tr>
  );

  const fq = fileQuery.trim().toLowerCase();
  const shownFiles = files.filter((f) => f.path.toLowerCase().includes(fq));

  const counts = {
    message: items.filter((i) => i.kind === "message").length,
    enum: items.filter((i) => i.kind === "enum").length,
    service: items.filter((i) => i.kind === "service").length,
  };

  return (
    <div
      className={`pv ${dragging ? "pv-drag" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
      onDrop={onDrop}
    >
      <style>{CSS}</style>

      <header className="pv-top">
        
        {depth > 0 && (
          <button className="pv-btn ghost" onClick={() => window.history.back()} title="Back to where you were (Alt+←)">
            ← Back
          </button>
        )}
        <div className="pv-load">
          <label className="pv-btn">
            {files.length ? "Add folder" : "Open folder"}
            <input type="file" webkitdirectory="" directory="" multiple hidden onChange={onPick} />
          </label>
          <label className="pv-btn ghost">
            Add files
            <input type="file" accept=".proto" multiple hidden onChange={onPick} />
          </label>
          {files.length > 0 && <button className="pv-btn ghost" onClick={clearAll}>Clear all</button>}
        </div>
        <input
          className="pv-search" type="search" value={query} disabled={!files.length}
          placeholder="Search names, field types, numbers, enum values…"
          onChange={(e) => setQuery(e.target.value)}
        />
      </header>

      {error && <p className="pv-error">{error}</p>}

      {!files.length ? (
        <div className="pv-empty">
          <p>Open a folder, or drag several folders here at once. Subfolders are included.</p>
          <p className="pv-dim">You can also keep adding folders one after another; they stack up.</p>
          <p className="pv-dim">Files stay in your browser; nothing is uploaded.</p>
        </div>
      ) : (
        <div className="pv-body">
          <aside className="pv-side">
            <h2>Show</h2>
            {KINDS.map((k) => (
              <label key={k} className="pv-check">
                <input type="checkbox" checked={kinds[k]}
                  onChange={() => setKinds({ ...kinds, [k]: !kinds[k] })} />
                {k}s <span className="pv-dim">{counts[k]}</span>
              </label>
            ))}
            <h2>Files</h2>
            <input className="pv-fsearch" type="search" value={fileQuery} placeholder="Search files…"
              onChange={(e) => setFileQuery(e.target.value)} />
            <button className={`pv-file ${fileFilter === "all" ? "on" : ""}`} onClick={() => setFileFilter("all")}>
              All files <span className="pv-dim">{files.length}</span>
            </button>
            {shownFiles.map((f) => (
              <button key={f.path} title={f.path}
                className={`pv-file ${fileFilter === f.path ? "on" : ""}`}
                onClick={() => setFileFilter(f.path)}>
                <span><Hl text={f.path} q={fileQuery.trim()} /></span> <span className="pv-dim">{f.items.length}</span>
              </button>
            ))}
            {!shownFiles.length && <p className="pv-dim pv-pad">No files match.</p>}
          </aside>

          <main className="pv-main">
            <p className="pv-dim pv-count">
              {visible.length} of {items.length} definitions{q && <> matching “{query}”</>}
            </p>
            {visible.map(({ it, rows }) => {
              const isOpen = q ? true : !collapsed[it.id];
              const data = rows || it.fields || it.values || it.rpcs;
              return (
                <section key={it.id} id={it.id} className={`pv-card ${it.kind}`}>
                  <button className="pv-head" onClick={() => setCollapsed({ ...collapsed, [it.id]: isOpen })}>
                    <span className="pv-kind">{it.kind}</span>
                    <strong><Hl text={it.name} q={q} /></strong>
                    <span className="pv-dim pv-meta">
                      {it.pkg && `${it.pkg} · `}{it.file} · {data.length} {it.kind === "enum" ? "values" : it.kind === "service" ? "methods" : "fields"}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="pv-scroll">
                      {it.kind === "message" && (
                        <table>
                          <thead><tr><th>Field</th><th>Type</th><th>#</th><th>Label</th></tr></thead>
                          <tbody>
                            {groupFields(data).map((g, n) =>
                              g.oneof ? (
                                <Fragment key={"o" + n}>
                                  <tr className="pv-oneof">
                                    <td colSpan={4}>oneof <strong><Hl text={g.oneof} q={q} /></strong></td>
                                  </tr>
                                  {g.fields.map((f) => <FieldRow key={f.name + f.number} f={f} inner />)}
                                </Fragment>
                              ) : (
                                <FieldRow key={g.field.name + g.field.number} f={g.field} />
                              )
                            )}
                          </tbody>
                        </table>
                      )}
                      {it.kind === "enum" && (
                        <table>
                          <thead><tr><th>Name</th><th>Value</th></tr></thead>
                          <tbody>
                            {data.map((v) => (
                              <tr key={v.name}>
                                <td><Hl text={v.name} q={q} /></td>
                                <td className="num"><Hl text={v.number} q={q} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {it.kind === "service" && (
                        <table>
                          <thead><tr><th>Method</th><th>Request</th><th>Response</th></tr></thead>
                          <tbody>
                            {data.map((r) => (
                              <tr key={r.name}>
                                <td><Hl text={r.name} q={q} /></td>
                                <td>{r.reqStream && "stream "}<TypeCell type={r.req} /></td>
                                <td>{r.resStream && "stream "}<TypeCell type={r.res} /></td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                      {!data.length && <p className="pv-dim pv-pad">No entries.</p>}
                    </div>
                  )}
                </section>
              );
            })}
            {!visible.length && <p className="pv-empty">Nothing matches “{query}”.</p>}
          </main>
        </div>
      )}
    </div>
  );
}

const CSS = `
.pv{--bg:#f2f4f6;--panel:#fff;--ink:#1c2530;--dim:#6b7785;--line:#dde2e8;--msg:#0f6b6b;--enm:#9a5b00;--svc:#5b4a9a;
  font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg);min-height:100vh}
.pv *{box-sizing:border-box}
.pv-top{position:sticky;top:0;z-index:5;display:flex;gap:16px;align-items:center;flex-wrap:wrap;padding:12px 20px;background:var(--panel);border-bottom:1px solid var(--line)}
.pv-top h1{font-size:17px;margin:0}
.pv-load{display:flex;gap:8px}
.pv-btn{cursor:pointer;padding:7px 14px;border-radius:6px;background:var(--ink);color:#fff;font-weight:600}
.pv-drag{outline:3px dashed var(--msg);outline-offset:-6px}
.pv-btn.ghost{font:inherit;font-weight:600;background:transparent;color:var(--ink);border:1px solid var(--line)}
.pv-btn:focus-within,.pv button:focus-visible,.pv-search:focus{outline:2px solid var(--msg);outline-offset:2px}
.pv-search{flex:1;min-width:220px;padding:8px 12px;border:1px solid var(--line);border-radius:6px;font:inherit;background:#fff}
.pv-error{color:#b3261e;padding:8px 20px;margin:0}
.pv-empty{padding:60px 20px;text-align:center}
.pv-dim{color:var(--dim)}
.pv-body{display:grid;grid-template-columns:260px 1fr;gap:20px;padding:20px;align-items:start}
.pv-side{position:sticky;top:70px;max-height:calc(100vh - 90px);overflow:auto;background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:12px}
.pv-side h2{font-size:13px;margin:10px 0 6px}
.pv-side h2:first-child{margin-top:0}
.pv-check{display:flex;gap:8px;align-items:center;padding:3px 0;text-transform:capitalize}
.pv-file{display:flex;justify-content:space-between;gap:8px;width:100%;text-align:left;border:0;background:none;padding:5px 8px;border-radius:4px;cursor:pointer;font:inherit;color:inherit;word-break:break-all}
.pv-file:hover{background:var(--bg)}
.pv-file.on{background:#e3f0f0;font-weight:600}
.pv-count{margin:0 0 10px}
.pv-card{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--msg);border-radius:6px;margin-bottom:14px;scroll-margin-top:80px}
.pv-card.enum{border-left-color:var(--enm)}
.pv-card.service{border-left-color:var(--svc)}
.pv-card.pv-flash{box-shadow:0 0 0 3px #ffd54a}
.pv-head{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;width:100%;border:0;background:none;padding:10px 14px;cursor:pointer;font:inherit;color:inherit;text-align:left}
.pv-head strong{font-size:15px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace}
.pv-kind{font-size:12px;font-weight:600;color:var(--msg)}
.enum .pv-kind{color:var(--enm)}.service .pv-kind{color:var(--svc)}
.pv-meta{font-size:12px}
.pv-scroll{overflow-x:auto;border-top:1px solid var(--line)}
.pv table{width:auto;min-width:320px;max-width:100%;border-collapse:collapse;font-size:13px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}
.pv th{text-align:left;font-weight:600;color:var(--dim);padding:6px 14px;background:#f8f9fb;white-space:nowrap;border-right:1px solid var(--line)}
.pv td{padding:6px 14px;background:#fff;border-top:1px solid var(--line);border-right:1px solid var(--line);font-family:ui-monospace,SFMono-Regular,Menlo,monospace;vertical-align:top}
.pv td.num{color:var(--dim);text-align:right}
.pv-oneof td{background:#f1f7f7;color:var(--msg);border-top:1px solid var(--line)}
.pv-inner td:first-child{padding-left:36px;border-left:3px solid #b9d6d6}
.pv th:last-child,.pv td:last-child{border-right:0}
.pv-fsearch{width:100%;padding:6px 8px;margin-bottom:6px;border:1px solid var(--line);border-radius:6px;font:inherit}
.pv-pad{padding:10px 14px;margin:0}
.pv-link{border:0;background:none;padding:0;font:inherit;color:var(--msg);cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.pv mark{background:#ffe27a;color:inherit;padding:0 1px;border-radius:2px}
@media (max-width:800px){.pv-body{grid-template-columns:1fr}.pv-side{position:static;max-height:none}}
@media (prefers-reduced-motion:reduce){.pv *{scroll-behavior:auto!important}}
`;
