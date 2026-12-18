  // ============================================================ Spark health & settings
  // Every figure says where it comes from: measured on the Spark, measured by this browser, an
  // estimate, or a configured limit. What the server does not report is shown as not reported.
  VIEWS.health = {
    build: function (root) {
      const U = ui.health = { body: h("div", { class: "stack g4" }), refreshHost: h("div", { class: "page-actions" }) };
      put(root,
        h("header", { class: "page-head" },
          h("div", { class: "page-title" }, h("h1", { tabindex: "-1" }, "Spark health"),
            hint("Status of the DGX Spark and of this control plane. Each refresh asks the Spark for memory, container, endpoint and GPU power figures, so a slower interval is lighter on the device.", "Spark health")),
          U.refreshHost),
        U.body);
    },
    enter: function () { renderHealth(false); if (!state.systemAt || Date.now() - state.systemAt.getTime() > 3000) refreshSystem(); else scheduleSystem(); },
    reload: function () {},
    onSystem: function () { renderHealth(true); },
    onTasks: function () { renderHealth(true); },
    onUpdateHint: function () { renderHealth(true); }
  };
  function reserveTotal(pol) {
    return ["os_margin_gb", "control_plane_gb", "sandbox_reserve_gb"].reduce(function (a, k) { return a + (isNum(pol[k]) ? pol[k] : 0); }, 0);
  }
  function renderHealth(auto) {
    const U = ui.health;
    if (!U) return;
    if (U.refreshShown !== prefs.refresh) {
      U.refreshShown = prefs.refresh;
      keepFocus(function () {
        swap(U.refreshHost, [h("span", { class: "toolbar-note" }, "Status refresh"),
          segmented({ label: "Status refresh interval", value: prefs.refresh, onChange: setRefresh,
            options: REFRESH_CHOICES.map(function (sec) { return { value: sec, label: sec ? sec + " s" : "Paused", tip: sec ? null : "No periodic request. Use Refresh to update by hand." }; }) })]);
      });
    }
    const body = U.body;
    if (auto && busyIn(body)) return;
    const s = state.system;
    if (!s) {
      swap(body, [state.systemError ? errorBox("Could not load the system status: " + state.systemError, refreshSystem) : h("div", { class: "grid" }, [0, 1, 2].map(function () { const c = card(null, null, skeleton(4)); c.classList.add("col-4"); return c; }))]);
      return;
    }
    const out = [];
    if (state.systemError) out.push(staleBox("The last refresh failed: " + state.systemError + " These figures are from " + (state.systemAt ? stamp(state.systemAt) : "an earlier load") + "."));
    const hl = sparkHealth(), mem = s.memory || {}, pol = s.memory_policy || {}, c = s.container, running = !!(c && c.running), lv = memoryLevel(s), busy = mcBusy();
    const hist = state.history;

    // -- connection
    const conn = card("Control plane", badge(state.systemError ? "bad" : "ok", state.systemError ? "Unreachable" : "Reachable"));
    conn.classList.add("col-4");
    const msHist = hist.map(function (x) { return x.ms; });
    put(conn.body,
      h("div", { class: "row between nowrap" },
        stat("Round trip", isNum(state.systemMs) ? fint(state.systemMs) : null, { unit: "ms", measure: "measured by this browser", tip: "Time for the last status request, through the tunnel and back. It includes the Spark gathering the figures." }),
        sparkline(msHist, { w: 104, h: 30, min: 0, label: "Round-trip time of the status requests in this session: " + plural(msHist.length, "sample") })),
      kv([
        ["Last answer", state.systemAt ? clock(state.systemAt) : "none yet"]].concat(state.mode === "gateway" ? gwFacts() : []).concat([
        ["Refresh", prefs.refresh ? h("span", { class: "stack" }, h("span", null, "every " + prefs.refresh + " s here and on the Overview"),
          h("span", { class: "xs muted" }, "every " + Math.max(prefs.refresh, 30) + " s on other pages while nothing runs; never in a hidden tab")) : "paused"],
        ["Jobs queued or running", isNum(s.jobs_running) ? linkBtn(null, String(s.jobs_running), function () { go("runs"); }) : null],
        ["Pending approvals", isNum(s.pending_approvals) ? linkBtn(null, String(s.pending_approvals), function () { go("approvals"); }) : null]])),
      state.mode === "gateway" ? h("div", { class: "row wrap" }, btn("Switch Spark…", gwSwitch, { cls: "sm", icon: "spark", id: "health-switch" }),
        gwHas("releases") ? btn("Versions…", function (b) { gwVersionsOpen(b); }, { cls: "sm" + (gwNewVersion() ? " primary" : ""), icon: "upload", id: "health-versions",
          tip: "The published versions of the app: install a newer one on this Spark, or go back to an earlier one." }) : null,
        gwFolderUpdates() ? gwUpdateButton("health-update", gwUpdateWaiting()) : null,
        gwCanRestart() ? btn("Restart this Spark…", function () { gwRestartOpen(); }, { cls: "sm", icon: "power", id: "health-restart",
          tip: "Restarts the Spark with your password on it, then starts the AI Workforce again and reconnects." }) : null,
        tsShown() ? btn("Tailscale", function () { go("tailscale"); }, { cls: "sm", icon: "route", id: "health-tailscale",
          tip: "Put this Spark in a Tailscale network, or take it out. Also under System in the sidebar." }) : null) : null);

    // -- inference
    const inf = card("Inference endpoint", busy ? badge("run", busy.kind === "loading" ? "Loading" : "Unloading")
      : badge(s.healthy ? "ok" : running ? "bad" : "neutral", s.healthy ? "Healthy" : running ? "Not healthy" : "Not running"));
    inf.id = "h-inference";
    inf.classList.add("col-8");
    put(inf.body,
      h("div", { class: "stack" }, h("span", { class: "big-link" }, s.loaded_model ? String(s.loaded_model) : "No model loaded"),
        h("div", { class: "row" }, busy ? st("run", (busy.kind === "loading" ? "Loading" : "Unloading") + (busy.model === s.active_model ? " the production model" : " " + (busy.model || "a model")))
          : s.active_model ? (s.loaded_model === s.active_model ? (s.healthy ? st("ok", "Serving the production model") : st("bad", "The production model is in the container, but its endpoint does not answer"))
            : st("warn", "Production model is " + s.active_model)) : st("warn", "No production model is active"),
          h("span", { class: "xs muted" }, isNum(pol.max_resident_models) ? "at most " + plural(pol.max_resident_models, "model") + " resident (configured)" : ""))),
      kv([
        ["Endpoint", s.endpoint ? h("span", { class: "copyrow" }, h("span", { class: "grow mono xs" }, String(s.endpoint)), copyBtn(s.endpoint, "Endpoint")) : null],
        ["Served models", Array.isArray(s.served_models) && s.served_models.length ? s.served_models.join(", ") : "none"],
        ["Container", c ? h("span", { class: "row tight" }, st(running ? "ok" : "neutral", human(String(c.status || (running ? "running" : "stopped")))), !running && isNum(c.exit_code) ? h("span", { class: "muted" }, "exit code " + c.exit_code) : null,
          running && c.started_at ? h("span", { class: "muted" }, ["started ", timeEl(c.started_at, true)]) : null) : "no managed inference container"],
        c && c.image ? ["Image", code(c.image)] : null,
        c && (c.network_mode || c.ipc_mode || c.user) ? ["Isolation", [c.network_mode ? "network " + c.network_mode : null, c.ipc_mode ? "IPC " + c.ipc_mode : null, c.user ? "user " + c.user : null].filter(Boolean).join(" · ")] : null]),
      mcControls(s));
    out.push(h("div", { class: "grid" }, conn, inf));

    // -- memory
    const total = mem.MemTotal, used = s.memory_used_gb;
    const mc = card(h("h2", null, "Unified memory ", hint("The GPU and CPU share one memory pool on this device, so this is also the GPU memory. Read from /proc/meminfo on the Spark.", "unified memory")),
      h("span", { class: "row tight" }, h("span", { class: "measure" }, "measured"), badge(lv.level === "bad" ? "bad" : lv.level === "warn" ? "warn" : "ok", lv.word, lv.text)));
    mc.classList.add("col-8");
    if (!isNum(total) || total <= 0 || !isNum(used)) put(mc.body, muted("The server did not report memory figures."));
    else {
      const text = fnum(used, 1) + " of " + fnum(total, 1) + " GiB used (" + fnum(used / total * 100, 0) + "%)";
      const reserve = reserveTotal(pol), usedHist = hist.map(function (x) { return x.used; });
      const bar = h("div", { class: "membar", role: "img", "aria-label": "Memory: " + text + (reserve ? ". Configured reserves " + fnum(reserve, 1) + " GiB." : "") });
      const seg = function (cls, gb, tipText) { const el = h("span", { class: cls, "data-tip": tipText }); el.style.width = Math.max(0, gb / total * 100).toFixed(2) + "%"; return el; };
      const engine = isNum(s.engine_memory_gb) ? Math.min(s.engine_memory_gb, used) : 0;
      put(bar, seg("m-used", used - engine, "In use, outside the container's own count: " + fnum(used - engine, 1) + " GiB"),
        engine ? seg("m-engine", engine, "Inference container, as counted by the container runtime: " + fnum(engine, 1) + " GiB") : null,
        isNum(mem.MemAvailable) ? seg("m-free", Math.max(0, mem.MemAvailable - reserve), "Available beyond the configured reserves: " + fnum(Math.max(0, mem.MemAvailable - reserve), 1) + " GiB") : null,
        reserve ? seg("m-reserve", Math.min(reserve, isNum(mem.MemAvailable) ? mem.MemAvailable : reserve), "Configured reserves (OS margin, control plane, sandbox): " + fnum(reserve, 1) + " GiB") : null);
      put(mc.body,
        h("div", { class: "row between nowrap" },
          h("div", { class: "stat" }, h("div", { class: "stat-value big" }, fnum(used, 1), h("span", { class: "unit" }, "of " + fnum(total, 1) + " GiB used · " + fnum(used / total * 100, 0) + "%"))),
          h("div", { class: "stack", style: "align-items:flex-end" }, sparkline(usedHist, { w: 150, h: 32, min: 0, max: total, label: "Memory used during this session: " + plural(usedHist.length, "sample") + ", now " + fnum(used, 1) + " GiB" }),
            h("span", { class: "xs muted" }, plural(usedHist.length, "sample") + " this session"))),
        bar,
        h("div", { class: "membar-key" }, h("span", null, h("i", { class: "m-used" }), "In use"), engine ? h("span", null, h("i", { class: "m-engine" }), "Inference container") : null,
          h("span", null, h("i", { class: "m-free" }), "Available"), reserve ? h("span", null, h("i", { class: "m-reserve" }), "Configured reserves") : null),
        h("div", { class: "stats" },
          stat("Available", isNum(mem.MemAvailable) ? fnum(mem.MemAvailable, 1) : null, { unit: "GiB", measure: "measured" }),
          stat("Free", isNum(mem.MemFree) ? fnum(mem.MemFree, 1) : null, { unit: "GiB", note: isNum(mem.Cached) ? fnum(mem.Cached, 1) + " GiB cached" : null }),
          stat("Swap used", isNum(mem.SwapTotal) && isNum(mem.SwapFree) ? fnum(mem.SwapTotal - mem.SwapFree, 1) : null, { unit: isNum(mem.SwapTotal) ? "of " + fnum(mem.SwapTotal, 0) + " GiB" : "GiB" }),
          stat("Inference container", isNum(s.engine_memory_gb) ? fnum(s.engine_memory_gb, 1) : null, { unit: "GiB", measure: isNum(s.engine_memory_gb) ? "measured" : null, note: isNum(s.engine_memory_gb) ? null : "not running",
            tip: "As counted by the container runtime. Memory the GPU driver allocates for the model is part of “in use” but not of this figure." }),
          stat("Reserves", reserve ? fnum(reserve, 0) : null, { unit: "GiB", measure: "configured", tip: "OS margin, control plane and sandbox reserve from config/settings.yaml. The estimator refuses a runtime that would eat into them." })));
    }

    // -- gpu and disk
    const gc = card("GPU and storage");
    gc.classList.add("col-4");
    const pw = hist.map(function (x) { return x.power; });
    put(gc.body,
      h("div", { class: "row between nowrap" },
        stat("GPU power", isNum(s.gpu_power_w) ? fnum(s.gpu_power_w, 1) : null, { unit: "W", measure: isNum(s.gpu_power_w) ? "measured" : null, note: isNum(s.gpu_power_w) ? null : "not reported by nvidia-smi",
          tip: "GPU rail only, instantaneous reading. Not whole-system power." }),
        sparkline(pw, { w: 104, h: 30, min: 0, label: "GPU power during this session: " + plural(pw.filter(isNum).length, "sample") })),
      kv([
        ["GPU utilization", h("span", { class: "muted" }, "not reported by the API")],
        ["GPU memory", "shared with system memory (see unified memory)"],
        ["Disk free", isNum(s.disk_free_gb) ? fnum(s.disk_free_gb, 0) + " GiB on the deployment's volume" : null]]));
    out.push(h("div", { class: "grid" }, mc, gc));

    // -- documents: what this Spark can read of an uploaded file, and how much room uploads have
    const sup = state.uploads;
    if (!state.uploadsAsking && (sup === undefined || (sup && Date.now() - (state.uploadsAt || 0) > 60000))) {
      state.uploadsAsking = true;                                  // the room on the disk changes: ask again after a minute
      if (sup !== undefined) state.uploads = undefined;
      uploadSupport().then(function () { state.uploadsAsking = false; if (state.view === "health") renderHealth(true); },
        function () { state.uploadsAsking = false; if (state.uploads === undefined) state.uploads = sup === undefined ? null : sup; });
    }
    const dc = card(h("h2", null, "Documents ", hint("What this Spark reads of a file given to a run, and how much may be uploaded. Reported by the API from what is installed on the Spark.", "documents")));
    dc.id = "h-documents";
    if (sup === undefined) put(dc.body, skeleton(3));
    else if (!sup) put(dc.body, muted("This Spark's API does not take uploads; a run names a folder under data/ on the Spark."));
    else if (!sup.limits.part_bytes) put(dc.body, muted("This Spark runs an earlier version that takes text files only, up to " + fsize(sup.limits.max_file_bytes) + " each."));
    else {
      const rd = sup.reading || {}, room = sup.storage || {};
      put(dc.body, kv([
        ["Parsers run in", rd.problem ? st("bad", "Could not be checked", String(rd.problem)) : rd.isolation === "container" ? st("ok", "A container without network", "Each run's files are parsed in a throwaway container that sees only the installed programs, the files and one output folder.")
          : st("warn", "A plain process", "No container was available, so the parsers run under the operator account. A flaw in a parser is then a flaw in that account.")],
        ["PDF", rd.pdf ? String(rd.pdf) : st("warn", "Not readable", "poppler is not installed on the Spark: PDF files are kept but not read.")],
        ["Word, Excel, PowerPoint", rd.office ? "built-in readers; old formats through " + String(rd.office).replace(/ \d+\(Build.*$/, "") : st("info", "New formats only", "LibreOffice is not installed: .docx, .xlsx and .pptx are read, .doc, .xls, .ppt and .rtf are kept but not read.")],
        ["Pictures and scans", rd.vision_model ? "read by " + String(rd.vision_model) : rd.ocr ? "OCR engine: " + String(rd.ocr)
          : st("warn", "Not readable", "No active model has verified image input and no OCR engine is installed: pictures and scanned pages are kept but not read.")],
        ["Room for uploads", isNum(room.available_bytes) ? fsize(room.available_bytes) + " (" + fsize(room.disk_free_bytes) + " free on the disk, " + fsize(room.keep_free_bytes) + " of it stay free)" : null],
        ["Held by uploads", isNum(room.uploads_bytes) ? fsize(room.uploads_bytes) + (room.max_store_bytes ? " of at most " + fsize(room.max_store_bytes) : "") : null]]));
    }
    out.push(dc);

    // -- background tasks
    const bg = s.background_tasks && typeof s.background_tasks === "object" ? s.background_tasks : {};
    const keys = Object.keys(bg).sort(function (a, b) {
      const ta = bg[a] || {}, tb = bg[b] || {};
      return (ta.status === "running" ? 0 : 1) - (tb.status === "running" ? 0 : 1) || String(tb.started_at || "").localeCompare(String(ta.started_at || ""));
    });
    const tcard = card(h("h2", null, "Background tasks ", hint("Documentation refreshes, profile validations, benchmarks and discovery scans started through the API since the API process started.", "background tasks")),
      keys.length ? h("span", { class: "xs muted" }, plural(keys.filter(function (k) { return (bg[k] || {}).status === "running"; }).length, "task") + " running") : null);
    tcard.body.className = keys.length ? "card-body flush" : "card-body";
    put(tcard.body, keys.length
      ? table({ caption: "Background tasks", key: "h-tasks", bare: true, plain: true,
          cols: [{ label: "Task", head: true, cls: "key" }, { label: "Status", cls: "nowrap" }, { label: "Started", cls: "nowrap" }, { label: "Finished", cls: "nowrap" }, { label: "Error", cls: "text" }],
          rows: keys.map(function (k) {
            const t = bg[k] || {};
            return [h("div", { class: "cell-main" }, h("span", null, taskLabel(k)), h("span", { class: "cell-sub mono" }, k)), statusEl("task", t.status), timeEl(t.started_at, true),
              t.finished_at ? timeEl(t.finished_at, true) : (t.status === "running" ? "running for " + (between(t.started_at) || "?") : null), t.error ? String(t.error) : null];
          }) })
      : muted("No background task has run since the API process started."));
    out.push(tcard);

    // -- configuration (advanced, read-only)
    const sb = s.sandbox || {}, budgets = s.budgets || {};
    out.push(details("h-config", "Configuration (read-only)", function () {
      return [
        callout("info", h("p", null, "These values come from config/settings.yaml on the Spark. This page shows them; it cannot change them.")),
        h("div", { class: "grid" },
          (function () { const c2 = card("Safety switches"); c2.classList.add("col-4"); put(c2.body, kv([
            ["Web research", s.web_research_enabled ? st("warn", "Enabled", "Agents may fetch pages from operator-approved domains.") : st("ok", "Disabled", "Agents have no web access.")],
            ["Scheduled discovery", s.discovery_schedule_enabled ? st("info", "Enabled", "Scans run on the configured schedule and record candidates.") : st("neutral", "Disabled", "Scans run only when started by hand.")],
            ["Sandbox", sb.backend ? String(sb.backend) : "not configured"], ["Sandbox image", sb.image ? code(sb.image) : null]])); return c2; })(),
          (function () { const c2 = card("Job budgets"); c2.classList.add("col-4"); put(c2.body, Object.keys(budgets).length ? kvObject(budgets) : muted("Not reported.")); return c2; })(),
          (function () { const c2 = card("Memory policy (GiB)"); c2.classList.add("col-4"); put(c2.body, Object.keys(pol).length ? kvObject(pol) : muted("Not reported.")); return c2; })())];
    }));
    out.push(h("p", { class: "view-foot" }, "Overall: " + hl.word + ". " + hl.text));
    swap(body, out);
  }
