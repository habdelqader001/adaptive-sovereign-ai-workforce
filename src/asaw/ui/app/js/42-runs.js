  // ============================================================ Runs & traces
  const RUN_FILTERS = [
    { value: "all", label: "All", test: function () { return true; } },
    { value: "active", label: "Active", test: jobActive },
    { value: "done", label: "Completed", test: function (j) { return j.status === "completed"; } },
    { value: "attn", label: "Needs a look", test: function (j) { return j.status === "completed_with_warnings" || j.status === "awaiting_review"; }, tip: "Completed with warnings, or held for human review" },
    { value: "failed", label: "Failed or cancelled", test: function (j) { return j.status === "failed" || j.status === "cancelled" || j.status === "rejected_in_review"; } }
  ];
  const EVENT_FILTERS = [["all", "All"], ["model", "Model calls"], ["tool", "Tools"], ["policy", "Policy"], ["check", "Checks"]];
  VIEWS.runs = {
    build: function (root) {
      const U = ui.runs = { filter: "all", query: "", tab: pendingRunTab || "summary", detailFor: null, evFilter: "all", evQuery: "", jobsRunning: null,
        listPage: h("div", { class: "stack g4" }), detailPage: h("div", { class: "stack g4", hidden: true }), filterHost: h("div"), listHost: h("div", { class: "stack g3" }) };
      U.search = searchBox({ id: "runs-search", label: "Search runs", placeholder: "Search objective or ID", onInput: function (q) { U.query = q; renderRunList(); } });
      put(U.listPage,
        pageHead({ title: "Runs & traces", info: "Every job the workforce ran, with its audit trail. The server lists the 30 most recent. A queued or running job is checked every 3 seconds while this page is visible.",
          actions: [btn("New run", function () { openNewRun(); }, { cls: "primary", icon: "play" })] }),
        h("div", { class: "toolbar" }, U.filterHost, h("span", { class: "spacer" }), U.search),
        rowKeys(U.listHost));
      put(root, U.listPage, U.detailPage);
    },
    enter: function (arg, fromUser) {
      const U = ui.runs, J = state.jobs;
      if (arg) {
        if (J.selected !== arg) { J.selected = arg; J.detail = null; J.detailError = null; J.artifact = null; }
        U.focusDetail = !!fromUser;
      }
      U.listPage.hidden = !!arg; U.detailPage.hidden = !arg;
      if (arg) renderRunDetail(); else renderRunList();
      loadRuns();
    },
    leave: function () { clearTimeout(jobTimer); jobTimer = null; },
    reload: function () { loadRuns(); },
    crumbs: function () { return state.arg ? [code(state.arg)] : []; },
    onSystem: function () {
      const U = ui.runs, s = state.system || {};
      if (s.jobs_running !== U.jobsRunning) { U.jobsRunning = s.jobs_running; if (!jobTimer) loadRuns(); }
    },
    onVisible: function () { loadRuns(); }
  };
  async function loadRuns() {
    clearTimeout(jobTimer); jobTimer = null;
    if (!ui.runs) return;
    const detail = state.view === "runs" && !!state.arg;
    await Promise.all([fetchJobList().then(function () { if (ui.runs && state.view === "runs" && !state.arg) renderRunList(); }), detail ? loadJobDetail() : null]);
    scheduleJobPoll();
  }
  function scheduleJobPoll() {
    // The timer is shared with the workspace. A load that finishes after the reader has moved there
    // must leave the workspace's timer alone.
    if (state.view !== "runs") return;
    clearTimeout(jobTimer); jobTimer = null;
    const J = state.jobs;
    if (!state.token || document.hidden) return;
    if (!((state.arg && jobActive(J.detail)) || (J.list || []).some(jobActive))) return;
    jobTimer = setTimeout(function () { jobTimer = null; loadRuns(); }, JOB_POLL_MS);
  }

  // ---- list
  function renderRunList() {
    const J = state.jobs, U = ui.runs;
    if (!U || U.listPage.hidden) return;
    const list = J.list || [];
    const counts = RUN_FILTERS.map(function (f) { return J.list ? list.filter(f.test).length : undefined; });
    swapIfChanged(U.filterHost, counts.join(","), function () {
      return [segmented({ label: "Filter runs by state", value: U.filter,
        options: RUN_FILTERS.map(function (f, i) { return { value: f.value, label: f.label, tip: f.tip, count: counts[i] }; }),
        onChange: function (v) { U.filter = v; renderRunList(); } })];
    });
    if (U.filterHost.firstChild && U.filterHost.firstChild.set) U.filterHost.firstChild.set(U.filter);
    const host = U.listHost, out = [];
    if (!J.list) {
      swap(host, [J.error ? errorBox("Could not load the runs: " + J.error, loadRuns) : h("div", { class: "card" }, skeleton(6))]);
      return;
    }
    if (J.error) out.push(staleBox("The last refresh failed: " + J.error));
    if (!list.length) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "runs", title: "No runs yet", text: "Run the built-in example to watch the workforce plan, extract, analyse, verify and report, or submit your own objective.",
        actions: [btn("New run", function () { openNewRun(); }, { cls: "primary", icon: "play" })] })));
      swap(host, out);
      return;
    }
    const test = RUN_FILTERS.find(function (f) { return f.value === U.filter; }).test;
    const rows = list.filter(function (j) { return test(j) && matches(U.query, [j.id, j.objective, j.example, j.status, j.error]); });
    if (!rows.length) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "search", title: "No run matches", text: "Nothing in the " + list.length + " most recent runs matches this filter" + (U.query ? " and search." : "."),
        actions: [btn("Clear filters", function () { U.filter = "all"; U.query = ""; U.search.input.value = ""; renderRunList(); }, { cls: "sm" })] })));
      swap(host, out);
      return;
    }
    out.push(table({ caption: "Runs", key: "runs",
      cols: [{ label: "Status", cls: "nowrap" }, { label: "Run", head: true, cls: "text" }, { label: "Started", cls: "nowrap" }, { label: "Duration", cls: "num" }, { label: "", cls: "nowrap" }],
      rows: rows.map(function (j) {
        return { onClick: function () { openJob(j.id); }, cells: [
          statusEl("job", j.status),
          h("div", { class: "cell-main" },
            h("button", { type: "button", class: "rowbtn clamp-2", id: "job-" + idOf(j.id), "data-rowbtn": "", onclick: function () { openJob(j.id); } }, j.objective ? compact(j.objective, 200) : j.id),
            h("span", { class: "cell-sub" }, j.id, j.example ? [" · example ", String(j.example)] : null, runOptionBits(j).map(function (b) { return " · " + b; })),
            j.error ? h("span", { class: "cell-sub cell-err" }, compact(j.error, 180)) : null),
          timeEl(j.started_at || j.created_at, true),
          j.started_at ? between(j.started_at, j.finished_at || null) : null,
          iconBtn("workspace", "Open " + j.id + " in the agent workspace", function () { openWorkspace(j.id); }, { cls: "sm", tip: "Open in the agent workspace" })] };
      }) }));
    out.push(h("p", { class: "view-foot" }, "Showing " + rows.length + " of the " + plural(list.length, "most recent run") + ". Times are in this browser's time zone; hover a time for the exact local and UTC values."));
    swap(host, out);
  }

  // ---- what a run can be started with, and what it was started with
  // Self-correction rounds and the agent memory exist only on a server that says so (/api/system → features).
  // On a Spark that runs an earlier version the page does not offer them: that server would ignore them silently.
  const MEMORY_MODE = { off: "Off", read: "Uses notes", read_write: "Uses and adds notes" };
  function runFeatures() {
    const f = state.system && state.system.features && typeof state.system.features === "object" ? state.system.features : null;
    const sc = f && f.self_correction && typeof f.self_correction === "object" ? f.self_correction : null;
    const am = f && f.agent_memory && typeof f.agent_memory === "object" ? f.agent_memory : null;
    return { known: !!f, asked: !!state.system, maxRounds: sc && isNum(sc.max_rounds) ? Math.max(0, Math.min(5, Math.floor(sc.max_rounds))) : 0,
      memory: !!(am && am.enabled), memoryThere: !!am, notes: am && am.notes && typeof am.notes === "object" ? am.notes : null };
  }
  function memoryModeLabel(mode) { return own(MEMORY_MODE, mode) || String(mode); }
  // {known, rounds, memory} from a job record (its budgets) or from a row of the job list
  function runOptions(job) {
    const j = job && typeof job === "object" ? job : {}, b = j.budgets && typeof j.budgets === "object" ? j.budgets : j;
    return { known: own(b, "self_correction") !== undefined || own(b, "memory") !== undefined,
      rounds: isNum(b.self_correction) && b.self_correction > 0 ? b.self_correction : 0, memory: typeof b.memory === "string" && own(MEMORY_MODE, b.memory) ? b.memory : "off" };
  }
  function runOptionBits(job) {
    const o = runOptions(job), bits = [];
    if (o.rounds) bits.push("self-correction, " + plural(o.rounds, "round"));
    if (o.memory !== "off") bits.push("memory: " + memoryModeLabel(o.memory).toLowerCase());
    return bits;
  }

  // ---- new run
  // Returns true when the server accepted the run.
  async function submitJob(body, btnEl, msgEl, onOk) {
    if (locked(btnEl)) return false;
    lock(btnEl, true);
    msgEl.textContent = "";
    try {
      const r = (await api("/api/jobs", { method: "POST", body: body })) || {};
      if (onOk) onOk();
      notify("ok", "Run " + r.job_id + " submitted (" + (r.status || "queued") + ").");
      refreshSystem();
      if (r.job_id) go("runs", r.job_id);
      return true;
    } catch (err) {
      if (!isAuth(err)) msgEl.textContent = "The run was not submitted: " + errText(err);
      return false;
    } finally {
      lock(btnEl, false);
    }
  }

  // ---- documents for a run: files and folders from this computer, or a folder that is already on the Spark
  function fsize(n) {                  // 1 MB = 1024 kB, as the server counts
    if (!isNum(n)) return "";
    if (n < 1024) return n + " B";
    if (n < 1048576) return Math.max(1, Math.round(n / 1024)) + " kB";
    const unit = n < 1073741824 ? [1048576, " MB"] : n < 1099511627776 ? [1073741824, " GB"] : [1099511627776, " TB"];
    return (n / unit[0]).toFixed(1).replace(/\.0$/, "") + unit[1];
  }
  // What this server takes as uploads: {limits, storage, reading}, or null for a server that only knows folders.
  async function uploadSupport() {
    if (state.uploads !== undefined) return state.uploads;
    try {
      const r = await api("/api/uploads");
      state.uploads = r && r.enabled && r.limits ? r : null;
      state.uploadsAt = Date.now();
    } catch (err) {
      if (isAuth(err) || (err.status !== 404 && err.status !== 405)) throw err;
      state.uploads = null;
    }
    return state.uploads;
  }
  // Resolves to true when the Spark confirmed that the upload is gone.
  function discardUpload(id) {
    return api("/api/uploads/" + encodeURIComponent(id) + "/discard", { method: "POST", quietAuth: true }).then(function () { return true; }, function () { return false; });
  }
  // Why a file that came inside a folder is left out, or null. The server applies the same rule
  // (the two lists are mirrored from it): version control, dependency caches, operating-system litter.
  function leftOut(path) {
    const parts = String(path).split("/");
    for (let i = 0; i < parts.length - 1; i++) if (MIRROR.skip_dirs.indexOf(parts[i]) >= 0) return parts[i];
    return MIRROR.skip_files.indexOf(parts[parts.length - 1]) >= 0 ? parts[parts.length - 1] : null;
  }
  // Every file under a dropped folder, as {file, path}. A folder that is left out is not even opened.
  function walkEntry(entry, prefix, out, tally) {
    return new Promise(function (resolve) {
      if (tally.stop) { resolve(); return; }
      if (entry.isFile) {
        entry.file(function (f) { out.push({ file: f, path: prefix + entry.name }); if (out.length >= tally.max) tally.stop = true; resolve(); },
          function () { tally.unread += 1; resolve(); });
        return;
      }
      if (!entry.isDirectory) { resolve(); return; }
      if (MIRROR.skip_dirs.indexOf(entry.name) >= 0) { tally.skipped[entry.name] = (tally.skipped[entry.name] || 0) + 1; resolve(); return; }
      const reader = entry.createReader();
      const more = function () {                                   // a folder is listed in batches until a batch comes back empty
        reader.readEntries(function (batch) {
          if (!batch.length || tally.stop) { resolve(); return; }
          Array.prototype.reduce.call(batch, function (p, child) { return p.then(function () { return walkEntry(child, prefix + entry.name + "/", out, tally); }); }, Promise.resolve()).then(more);
        }, function () { tally.unread += 1; resolve(); });
      };
      more();
    });
  }
  // Sends one file. A file larger than a part goes in parts, each continuing exactly where the last
  // one ended; a part that fails is asked about and sent again, so a dropped connection costs one part.
  async function sendFile(uploadId, e, lim, onBytes, alive) {
    // A Spark that still runs the earlier upload code knows no parts: it takes a file whole and its answer is final.
    const base = "/api/uploads/" + encodeURIComponent(uploadId) + "/files", size = e.file.size, part = lim.part_bytes || Infinity;
    const q = "name=" + encodeURIComponent(e.path) + (lim.part_bytes ? "&size=" + size : "");
    // Tried again: a connection that dropped, a gateway that could not reach the Spark, a part out of step. A refusal
    // (no room, too large, not signed in) is an answer and is not asked for again.
    const retry = function (err, tries) { return !isAuth(err) && (!err.status || err.status === 409 || err.status === 502 || err.status === 503 || err.status === 504) && tries <= 4; };
    let r = null, tries = 0;
    while (!r) {                                                      // the server answers a repeated first request as it did the first time
      try { r = (await api(base + "?" + q, { method: "POST", raw: size > part ? e.file.slice(0, part) : e.file })) || {}; }
      catch (err) {
        if (!alive() || !retry(err, ++tries) || err.status === 409) throw err;
        await new Promise(function (res) { setTimeout(res, 400 * tries * tries); });
      }
    }
    if (!lim.part_bytes) r.complete = true;
    onBytes(Math.min(size, part));
    let at = isNum(r.received) ? r.received : Math.min(size, part);
    tries = 0;
    while (!r.complete) {
      if (!alive()) throw ApiError("The dialog was closed.", 0, "cancelled");
      const stored = r.name, end = Math.min(size, at + part);
      try {
        r = (await api(base + "/" + encodeURIComponent(stored) + "/parts?offset=" + at + "&" + q, { method: "POST", raw: e.file.slice(at, end) })) || {};
        onBytes(end - at); at = isNum(r.received) ? r.received : end; tries = 0;
        if (!r.name) r.name = stored;
      } catch (err) {
        if (!retry(err, ++tries)) throw err;
        await new Promise(function (res) { setTimeout(res, 400 * tries * tries); });
        try {
          const seen = (await api(base + "/" + encodeURIComponent(stored))) || {};        // how much of it arrived
          if (isNum(seen.received)) at = seen.received;
          r = { name: stored, complete: !!seen.complete && at >= size };
        } catch (err2) {                                              // still no answer: the part is tried again, as often as allowed
          if (!retry(err2, tries)) throw err2;
        }
      }
    }
    return r;
  }
  // openNewRun({objective, review, documents, hadDocs}). Documents can be uploaded right here, any
  // kind of file and whole folders: they are sent when the run is started, and the run is created
  // only after the server has taken every one of them.
  function openNewRun(prefill) {
    const pre = prefill || {}, s = state.system || {};
    const ex = state.jobs.examples && typeof state.jobs.examples === "object" ? state.jobs.examples : {};
    const names = Object.keys(ex);
    if (names.indexOf(EXAMPLE_JOB) < 0) names.unshift(EXAMPLE_JOB);
    const objective = h("textarea", { id: "job-objective", rows: "4", maxlength: "4000", required: true, placeholder: "Describe what the workforce should produce" });
    objective.value = pre.objective || "";
    const review = h("input", { type: "checkbox", id: "job-review" });
    review.checked = !!pre.review;
    const msg = h("p", { class: "form-msg", role: "alert" });
    const progress = h("p", { class: "small muted", role: "status" });
    const submit = h("button", { type: "submit", class: "btn primary", form: "job-form" }, icon("play"), "Start run");
    const live = { open: true };
    const docs = { mode: pre.documents ? "folder" : "upload", files: [], support: undefined, seq: 0, busy: false, skipped: Object.create(null), unread: 0, cut: false, sent: 0 };
    const folder = h("input", { type: "text", id: "job-documents", autocomplete: "off", spellcheck: "false", "aria-label": "Documents folder on the Spark", "aria-describedby": "job-documents-help", placeholder: "synthetic/vendor_review" });
    folder.value = pre.documents || "";
    const picker = h("input", { type: "file", id: "job-files", class: "vh", multiple: true, tabindex: "-1", "aria-hidden": "true" });
    const dirPicker = h("input", { type: "file", id: "job-folder", class: "vh", multiple: true, tabindex: "-1", "aria-hidden": "true" });
    dirPicker.webkitdirectory = true;
    const modeHost = h("div"), docsBody = h("div", { class: "stack g2" });
    const docsBox = h("fieldset", { class: "bare", "aria-labelledby": "job-docs-label" }, modeHost, docsBody, picker, dirPicker);
    const SHOWN = 40;

    const checkFiles = function () {
      const sup = docs.support, lim = sup ? sup.limits : null, room = sup && sup.storage ? sup.storage.available_bytes : null;
      let kept = 0, total = 0;
      docs.files.forEach(function (e) {
        e.error = e.refused || null;
        if (e.error) return;
        if (lim && lim.max_file_bytes && e.file.size > lim.max_file_bytes) e.error = "Larger than " + fsize(lim.max_file_bytes);
        else if (lim && kept >= lim.max_files) e.error = "More than " + fint(lim.max_files) + " files";
        else if (lim && lim.max_total_bytes && total + e.file.size > lim.max_total_bytes) e.error = "Over " + fsize(lim.max_total_bytes) + " in total";
        else if (isNum(room) && total + e.file.size > room) e.error = "No room on the Spark";
        else { kept += 1; total += e.file.size; }
      });
    };
    // list: [{file, path}], where path is the file's name or its path inside a folder that was chosen
    const addFiles = function (list) {
      const have = Object.create(null);
      docs.files.forEach(function (e) { have[e.path + "|" + e.file.size + "|" + e.file.lastModified] = true; });
      list.forEach(function (item) {
        const path = String(item.path || item.file.name).replace(/^\/+/, ""), key = path + "|" + item.file.size + "|" + item.file.lastModified;
        if (have[key]) return;
        const why = path.indexOf("/") >= 0 ? leftOut(path) : null;
        if (why) { docs.skipped[why] = (docs.skipped[why] || 0) + 1; return; }
        have[key] = true;
        docs.files.push({ id: ++docs.seq, file: item.file, path: path, state: "ready", stored: null, note: null, refused: null, error: null });
      });
      msg.textContent = "";
      checkFiles();
      drawDocs();
    };
    const fileRow = function (e) {
      const status = e.error ? st("bad", e.error) : e.state === "uploading" ? st("run", "Uploading") : e.state === "done" ? st("ok", e.kind || "Uploaded") : null;
      const remove = iconBtn("x", "Remove " + e.path, function () {
        docs.files = docs.files.filter(function (x) { return x !== e; });
        msg.textContent = "";
        checkFiles(); drawDocs();
        focusLater(document.getElementById("job-choose"));
      }, { cls: "sm", tip: false, id: "job-file-rm-" + e.id });
      return h("li", { class: e.error ? "bad" : null }, icon("file", "muted"),
        h("span", { class: "grow file-name" }, h("span", { class: "trunc", title: e.path }, e.path),
          e.stored && e.stored !== e.path ? h("span", { class: "xs muted" }, "stored as " + e.stored) : null,
          e.note ? h("span", { class: "xs muted" }, e.note) : null),
        h("span", { class: "num xs muted nowrap" }, fsize(e.file.size)), status, remove);
    };
    const readingNotes = function (rd) {
      const out = [];
      if (!rd) return out;
      if (rd.problem) out.push("The Spark could not check which files it can read (" + compact(rd.problem, 120) + ").");
      if (!rd.pdf) out.push("PDF files are kept but cannot be read: no PDF reader is installed on the Spark.");
      if (!rd.office) out.push("Old Office formats (.doc, .xls, .ppt, .rtf) are kept but cannot be read: LibreOffice is not installed on the Spark.");
      if (!rd.vision_model && !rd.ocr) out.push("Pictures and scanned pages are kept but cannot be read: no active model has verified image input, and no OCR engine is installed.");
      return out;
    };
    let drawAt = 0, drawTimer = null;
    const drawSoon = function () {                                    // while files are going out the list changes many times a second
      if (drawTimer) return;
      drawTimer = setTimeout(function () { drawTimer = null; if (live.open) drawDocs(); }, Math.max(0, 250 - (Date.now() - drawAt)));
    };
    const drawDocs = function () {
      const sup = docs.support, lim = sup ? sup.limits : null;
      drawAt = Date.now();
      docsBox.disabled = docs.busy;
      if (sup === undefined) { swap(docsBody, [skeleton(2)]); return; }
      const out = [];
      // A Spark that has not been updated yet takes text files only, whole, within its fixed limits. The page says
      // so instead of promising what that server will refuse.
      const early = !!sup && !lim.part_bytes;
      if (sup && docs.mode === "upload") {
        const choose = btn("Choose files…", function () { picker.click(); }, { cls: "sm", icon: "upload", id: "job-choose" });
        const chooseDir = early ? null : btn("Choose a folder…", function () { dirPicker.click(); }, { cls: "sm", icon: "layers", id: "job-choose-folder" });
        const zone = h("div", { class: "dropzone", id: "job-drop" }, icon("upload", "lg"),
          h("div", { class: "stack" }, h("span", { class: "row g2 wrap" }, early ? "Drop files here, or" : "Drop files or folders here, or", choose, chooseDir),
            h("span", { class: "xs muted" }, early
              ? "This Spark runs an earlier version that takes text files only (.txt, .md, .csv, .json and similar): up to " + fint(lim.max_files) + " files of " + fsize(lim.max_file_bytes) + " each. Other formats are refused there until it is updated."
              : "Any kind of file: PDF, Word, Excel and PowerPoint files, pictures and scans, code, archives, whole folders."
                + (sup.storage && isNum(sup.storage.available_bytes) ? " Room on the Spark: " + fsize(sup.storage.available_bytes) + "." : ""))));
        zone.addEventListener("dragover", function (ev) { ev.preventDefault(); zone.classList.add("over"); });
        zone.addEventListener("dragleave", function (ev) { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("over"); });
        zone.addEventListener("drop", function (ev) {
          ev.preventDefault();
          zone.classList.remove("over");
          if (docs.busy) return;
          const dt = ev.dataTransfer, found = [], waits = [];
          const tally = { max: (lim.max_files || 20000) + 1, stop: false, unread: 0, skipped: docs.skipped };
          Array.prototype.forEach.call(dt && dt.items ? dt.items : [], function (item, i) {
            const entry = item.webkitGetAsEntry ? item.webkitGetAsEntry() : null;
            if (entry && entry.isDirectory) waits.push(walkEntry(entry, "", found, tally));
            else if (item.kind === "file") { const f = item.getAsFile() || dt.files[i]; if (f) found.push({ file: f, path: f.name }); }
          });
          if (!(dt && dt.items && dt.items.length)) Array.prototype.forEach.call(dt ? dt.files : [], function (f) { found.push({ file: f, path: f.name }); });
          if (waits.length) progress.textContent = "Looking through the folder…";
          Promise.all(waits).then(function () {
            progress.textContent = "";
            docs.unread += tally.unread; docs.cut = docs.cut || tally.stop;
            if (live.open) addFiles(found);
          });
        });
        out.push(zone);
        if (docs.files.length) {
          const bad = docs.files.filter(function (e) { return e.error; });
          const first = bad.concat(docs.files.filter(function (e) { return !e.error; })).slice(0, SHOWN);      // what needs attention is listed first
          const total = docs.files.reduce(function (a, e) { return a + e.file.size; }, 0);
          const rows = first.map(fileRow);
          if (docs.files.length > first.length) rows.push(h("li", { class: "muted small" }, "… and " + fint(docs.files.length - first.length) + " more"));
          out.push(h("div", { class: "row g2 wrap small" }, h("span", { class: "grow", id: "job-files-total" }, plural(docs.files.length, "file") + ", " + fsize(total)
            + (bad.length ? " · " + bad.length + " cannot be sent" : "")),
            docs.files.length > 1 ? btn("Remove all", function () { docs.files = []; docs.skipped = Object.create(null); docs.unread = 0; docs.cut = false; msg.textContent = ""; drawDocs(); focusLater(document.getElementById("job-choose")); }, { cls: "sm ghost", id: "job-files-clear" }) : null));
          out.push(h("ul", { class: "file-list plain", "aria-label": "Files to upload" }, rows));
        }
        const skippedNames = Object.keys(docs.skipped);
        if (skippedNames.length) out.push(h("span", { class: "field-hint", id: "job-left-out" }, "Left out of the folders: "
          + skippedNames.map(function (k) { return MIRROR.skip_dirs.indexOf(k) >= 0 ? k + " folders" + (docs.skipped[k] > 1 ? " (" + docs.skipped[k] + ")" : "") : plural(docs.skipped[k], k + " file"); }).join(", ") + "."));
        if (docs.refusedByServer) out.push(h("span", { class: "field-hint" }, plural(docs.refusedByServer, "file") + " of a kind the Spark leaves out (version control, caches) " + (docs.refusedByServer === 1 ? "was" : "were") + " not taken."));
        if (docs.unread) out.push(h("span", { class: "field-hint" }, plural(docs.unread, "item") + " in the folder could not be opened by the browser and " + (docs.unread === 1 ? "is" : "are") + " not in the list."));
        if (docs.cut) out.push(h("span", { class: "field-hint" }, "The folder holds more files than one upload takes (" + fint(lim.max_files) + "); the rest is not in the list."));
        out.push(h("span", { class: "field-hint", id: "job-documents-help" }, early
          ? "Leave empty to run without documents. Files are copied to the Spark (data/uploads) when the run starts; names are simplified to letters, digits, '.', '-' and '_'."
          : "Leave empty to run without documents. Files are copied to the Spark (data/uploads) when the run starts and are read there; large files go in parts. "
            + "A file is stored under a simplified name made from its name or folder path. " + readingNotes(sup.reading).join(" ")));
      } else {
        out.push(folder, h("span", { class: "field-hint", id: "job-documents-help" }, "A folder inside the server's data directory. Leave empty to run without documents."
          + (pre.documents ? " This is the folder the earlier run used." : pre.hadDocs ? " The earlier run had documents; its folder is not recorded, so enter it again." : "")));
      }
      swap(docsBody, out);
    };
    picker.addEventListener("change", function () { addFiles(Array.prototype.map.call(picker.files, function (f) { return { file: f, path: f.name }; })); picker.value = ""; });
    dirPicker.addEventListener("change", function () { addFiles(Array.prototype.map.call(dirPicker.files, function (f) { return { file: f, path: f.webkitRelativePath || f.name }; })); dirPicker.value = ""; });
    // Sends every file, three at a time. Returns {id, documents}; when a file is refused or the
    // connection is lost for good, nothing is kept on the Spark.
    const uploadAll = async function () {
      const made = await api("/api/uploads", { method: "POST" });
      const lim = made.limits || docs.support.limits, queue = docs.files.slice();
      const total = queue.reduce(function (a, e) { return a + e.file.size; }, 0);
      let done = 0, failed = null;
      docs.sent = 0;
      const say = function () { progress.textContent = "Uploading: " + done + " of " + docs.files.length + " files, " + fsize(docs.sent) + " of " + fsize(total); };
      const worker = async function () {
        while (queue.length && !failed) {
          const e = queue.shift();
          if (!live.open) { failed = ApiError("The dialog was closed.", 0, "cancelled"); return; }
          e.state = "uploading"; drawSoon();
          try {
            const r = await sendFile(made.upload_id, e, lim, function (n) { docs.sent += n; say(); }, function () { return live.open && !failed; });
            if (r.skipped) { docs.files = docs.files.filter(function (x) { return x !== e; }); docs.refusedByServer = (docs.refusedByServer || 0) + 1; }
            else { e.state = "done"; e.stored = r.name || null; e.kind = r.type ? String(r.type) : null; e.note = r.note ? String(r.note) : null; }
            done += 1; say(); drawSoon();
          } catch (err) {
            if (!failed) {
              if (!isAuth(err) && err.status >= 400 && err.status < 500) e.refused = "Not accepted";
              err.fileName = e.path;
              failed = err;
            }
            return;
          }
        }
      };
      say();
      try {
        await Promise.all([worker(), worker(), worker()]);
        if (failed) throw failed;
        return { id: made.upload_id, documents: made.documents };
      } catch (err) {
        err.removed = await discardUpload(made.upload_id);
        docs.files.forEach(function (e) { e.state = "ready"; e.stored = null; e.note = null; e.kind = null; });
        throw err;
      }
    };
    // How the agents work: both settings are off unless chosen, and are offered only when this server has them.
    const feat = runFeatures();
    const opt = { rounds: Math.min(feat.maxRounds, Math.max(0, Math.floor(Number(pre.rounds) || 0))), memory: feat.memory && own(MEMORY_MODE, pre.memory) ? pre.memory : "off" };
    const howParts = [];
    if (feat.maxRounds > 0) {
      const choices = [{ value: 0, label: "Off" }];
      for (let n = 1; n <= feat.maxRounds; n++) choices.push({ value: n, label: plural(n, "round") });
      howParts.push(h("div", { class: "field", id: "job-sc" }, h("span", { class: "field-label" }, "Self-correction"),
        segmented({ label: "Self-correction rounds", value: opt.rounds, options: choices, onChange: function (v) { opt.rounds = v; } }),
        h("span", { class: "field-hint" }, "When a check finds problems, the work goes back to be corrected and is checked again, up to this many times for each check. "
          + "Off: every step runs once. Rounds take more time on the GPU; the run's record shows what each round found and what it cost.")));
    }
    if (feat.memory) {
      const active = feat.notes && isNum(feat.notes.active) ? feat.notes.active : null, held = feat.notes && isNum(feat.notes.flagged) ? feat.notes.flagged : 0;
      howParts.push(h("div", { class: "field", id: "job-mem" }, h("span", { class: "field-label" }, "Agent memory"),
        segmented({ label: "Agent memory", value: opt.memory, onChange: function (v) { opt.memory = v; },
          options: [{ value: "off", label: "Off" }, { value: "read", label: "Use notes" }, { value: "read_write", label: "Use and add notes" }] }),
        h("span", { class: "field-hint" }, "Notes that earlier runs saved, or that you wrote, are kept on this Spark"
          + (active !== null ? " (" + plural(active, "note") + " in use" + (held ? ", " + held + " held back" : "") + ")" : "") + ". Use notes: the working agents are given the notes that match this objective "
          + "and can look up more. Use and add notes: a run that passed its checks may also save a few new notes at the end. The verifier never sees a note. ",
          linkBtn("job-mem-open", "Open the agent memory", function () { d.close(); go("memory"); }))));
    } else if (feat.memoryThere) {
      howParts.push(h("p", { class: "field-hint", id: "job-mem-off" }, "The agent memory is switched off on this Spark (agent_memory.enabled in its settings), so runs neither read nor add notes."));
    }
    if (!feat.known && feat.asked) howParts.push(h("p", { class: "field-hint", id: "job-how-early" }, "Self-correction rounds and the agent memory are not offered here: this Spark runs an earlier version of the software that does not have them."
      + (gwCanUpdate() ? " Update this Spark (in the gear menu) brings it up to date." : "")));
    const form = h("form", { class: "stack g3", id: "job-form", novalidate: true },
      h("div", { class: "field" }, h("label", { for: "job-objective" }, "Objective"), objective),
      h("div", { class: "field" }, h("span", { class: "field-label", id: "job-docs-label" }, "Documents ", h("span", { class: "muted" }, "(optional)")), docsBox),
      howParts,
      h("label", { class: "check", for: "job-review" }, review, h("span", null, "Hold the result for human review before it counts as completed")),
      progress, msg);
    let d = null;
    const exampleRows = names.map(function (name) {
      const b = btn("Run example", null, { cls: "sm", id: "job-ex-" + idOf(name) });
      b.addEventListener("click", function () { if (!docs.busy) submitJob({ example: name }, b, msg, function () { d.close(); }); });
      return h("li", null, icon("flask", "muted"), h("span", { class: "grow" }, h("span", { class: "list-title" }, name), own(ex, name) ? h("span", { class: "list-sub" }, String(ex[name])) : null), h("span", { class: "list-end" }, b));
    });
    form.addEventListener("submit", async function (ev) {
      ev.preventDefault();
      if (docs.busy || locked(submit)) return;
      const text = objective.value.trim();
      if (!text) { msg.textContent = "Enter an objective."; objective.focus(); return; }
      const body = { objective: text, require_review: review.checked };
      if (feat.maxRounds > 0) body.self_correction = opt.rounds;
      if (feat.memory) body.memory = opt.memory;
      const uploading = !!docs.support && docs.mode === "upload" && docs.files.length > 0;
      if (!uploading && docs.mode === "folder" && folder.value.trim()) body.documents = folder.value.trim();
      let sent = null;
      if (uploading) {
        const bad = docs.files.filter(function (e) { return e.error; }).length;
        if (bad) { msg.textContent = "Remove the " + plural(bad, "file") + " marked as not usable, then start the run."; return; }
        docs.busy = true; lock(submit, true); msg.textContent = "";
        drawDocs();
        try {
          sent = await uploadAll();
        } catch (err) {
          docs.busy = false; lock(submit, false); progress.textContent = "";
          if (!live.open) return;
          checkFiles(); drawDocs();
          if (!isAuth(err)) msg.textContent = (err.fileName ? err.fileName + " was not accepted: " : "The files were not uploaded: ") + errText(err)
            + (err.removed ? " Nothing was kept on the Spark." : " What had arrived could not be removed just now; the Spark removes an upload that no run uses after a day.");
          return;
        }
        docs.busy = false; lock(submit, false);
        if (!live.open) { discardUpload(sent.id); return; }
        progress.textContent = plural(docs.files.length, "file") + " uploaded. Starting the run…";
        drawDocs();
        body.documents = sent.documents;
      }
      const ok = await submitJob(body, submit, msg, function () { d.close(); });
      if (!ok && sent) {                                             // the run was refused: do not leave its files behind
        await discardUpload(sent.id);
        docs.files.forEach(function (e) { e.state = "ready"; e.stored = null; e.note = null; e.kind = null; });
        progress.textContent = "";
        if (live.open) drawDocs();
      }
    });
    d = openDialog({
      title: "New run", cls: "wide",
      sub: s.active_model ? "Runs use the production model " + s.active_model + " and occupy the GPU until they end." : null,
      body: [
        s.active_model ? null : callout("warn", h("p", null, h("strong", null, "No production model is active. "), "The server refuses runs until an approver approves and activates a model.")),
        h("section", { class: "section" }, h("h3", null, "Built-in example"), h("div", { class: "card" }, h("ul", { class: "list example-list" }, exampleRows))),
        h("section", { class: "section" }, h("h3", null, "Your own objective"), form)],
      foot: [btn("Cancel", function () { d.close(); }, { cls: "ghost" }), submit],
      onClose: function () { live.open = false; }
    });
    drawDocs();
    uploadSupport().then(function (sup) {
      docs.support = sup;
      if (!sup) docs.mode = "folder";
      else put(modeHost, segmented({ label: "Where the documents come from", value: docs.mode,
        options: [{ value: "upload", label: "Upload files", icon: "upload" }, { value: "folder", label: "Folder on the Spark", icon: "database" }],
        onChange: function (v) { docs.mode = v; msg.textContent = ""; drawDocs(); } }));
      if (live.open) { checkFiles(); drawDocs(); }
    }, function (err) {
      docs.support = null; docs.mode = "folder";                      // the folder field still works when the question itself failed
      if (live.open) { drawDocs(); if (!isAuth(err)) msg.textContent = "Could not ask the server about uploads (" + errText(err) + "). A folder on the Spark can still be named."; }
    });
    focusLater(pre.objective ? objective : document.getElementById("job-ex-" + idOf(names[0])));
    // the example descriptions come with the job list; ask for it when the dialog was opened from elsewhere
    if (!state.jobs.examples) fetchJobList();
    return d;
  }
  function runAgain(job) {
    const budgets = job.budgets && typeof job.budgets === "object" ? job.budgets : {}, r = job.result || {};
    if (job.example) {
      confirmDialog({ title: "Run this example again?", sub: String(job.example), confirmLabel: "Start run",
        lines: ["Submits the built-in example as a new run with the current production model.", "The run occupies the GPU until it ends."],
        run: async function () {
          const res = (await api("/api/jobs", { method: "POST", body: { example: job.example, require_review: !!budgets.require_review } })) || {};
          notify("ok", "Run " + res.job_id + " submitted (" + (res.status || "queued") + ").");
          refreshSystem();
          if (res.job_id) go("runs", res.job_id);
        } });
    } else {
      openNewRun({ objective: job.objective || "", review: !!budgets.require_review, documents: typeof budgets.documents === "string" ? budgets.documents : "",
        hadDocs: Array.isArray(r.documents) && r.documents.length > 0, rounds: runOptions(job).rounds, memory: runOptions(job).memory });
    }
  }
  function confirmCancel(job) {
    confirmDialog({ title: "Cancel this run?", sub: job.id, confirmLabel: "Cancel the run", cancelLabel: "Keep it running", danger: true,
      lines: ["A queued run is cancelled at once; a running run stops before its next model call.", "Work recorded so far stays in the audit trail."],
      run: async function () {
        await api("/api/jobs/" + encodeURIComponent(job.id) + "/cancel", { method: "POST" });
        notify("ok", "Cancellation requested for run " + job.id + ".");
        if (state.view === "workspace") loadWorkspace(); else loadRuns();
      } });
  }

  // ---- detail
  async function loadJobDetail() {
    const J = state.jobs, id = J.selected;
    if (!id) return;
    if (!J.detail || J.detail.id !== id) renderRunDetail();
    const seq = ++seqs.job, wasActive = jobActive(J.detail) && J.detail.id === id;
    try {
      const job = await api("/api/jobs/" + encodeURIComponent(id));
      if (seq !== seqs.job || id !== state.jobs.selected) return;
      J.detail = job; J.detailError = null;
      if (wasActive && !jobActive(job)) {
        notify(job.status === "failed" ? "error" : "ok", "Run " + id + " ended: " + statusOf("job", job.status).label.toLowerCase() + (job.error ? " (" + job.error + ")." : "."));
        refreshSystem();
      }
    } catch (err) {
      if (isAuth(err) || seq !== seqs.job) return;
      J.detailError = errText(err);
    }
    if (state.token && state.view === "runs" && state.arg === id) renderRunDetail();
  }
  // The detail keeps its parts between polls: the head is refreshed every time, the open tab only
  // when what it shows changed, and event rows are appended, never rebuilt.
  function renderRunDetail() {
    const J = state.jobs, U = ui.runs, host = U.detailPage;
    if (!J.selected || host.hidden) return;
    const job = J.detail && J.detail.id === J.selected ? J.detail : null;
    if (!job) {
      U.detailFor = null;
      swap(host, [h("header", { class: "page-head" }, h("div", { class: "page-title" }, h("h1", { tabindex: "-1" }, "Run ", code(J.selected)))),
        J.detailError ? errorBox("Could not load this run: " + J.detailError, loadJobDetail) : h("div", { class: "card" }, skeleton(6))]);
      return;
    }
    if (U.detailFor !== job.id) {
      U.detailFor = job.id; U.panelKey = null; U.tabsKey = null; U.headSig = null; U.eventsBody = null; U.rendered = 0;
      U.head = h("div", { class: "stack g3" }); U.tabsHost = h("div");
      U.panel = h("div", { class: "tabpanel stack g4", role: "tabpanel", id: "run-panel", tabindex: "-1" });
      swap(host, [U.head, U.tabsHost, U.panel]);
    }
    U.run = deriveRun(job);
    renderRunHead(job);
    renderRunTabs(job);
    renderRunPanel(job);
    refreshStageInspector(job, U.run, "run");
    if (U.focusDetail) { U.focusDetail = false; focusLater(document.getElementById("run-title")); }
  }
  function jobMode(job) {
    const budgets = job.budgets && typeof job.budgets === "object" ? job.budgets : {};
    const mode = job.result && job.result.mode ? String(job.result.mode) : (budgets.mode ? String(budgets.mode) : null);
    return { mode: mode, evaluation: !!mode && /^evaluation/.test(mode), evaluationModel: budgets.evaluation_model || null, review: !!budgets.require_review };
  }
  function renderRunHead(job) {
    const U = ui.runs, run = U.run, active = jobActive(job), m = jobMode(job), r = job.result || {};
    const more = iconBtn("more", "More actions for this run", null, { cls: "outlined", id: "run-more" });
    menuBtn(more, function () {
      return [
        { label: "Copy run ID", icon: "copy", onSelect: function () { copyText(job.id, "Run ID"); } },
        r.trace_dir ? { label: "Copy trace folder path", icon: "copy", tip: "The request traces of this run are files on the Spark. The API does not serve them.", onSelect: function () { copyText(r.trace_dir, "Trace folder path"); } } : null,
        r.artifacts_dir ? { label: "Copy artifacts folder path", icon: "copy", onSelect: function () { copyText(r.artifacts_dir, "Artifacts folder path"); } } : null
      ];
    }, { label: "Run actions" });
    const facts = [];
    if (job.started_at) facts.push(["Started ", timeEl(job.started_at, true)]);
    if (job.started_at) facts.push(["Duration ", h("span", { class: "num" }, between(job.started_at, job.finished_at || null))]);
    if (run.model) facts.push(["Model ", linkBtn("run-model-link", shortModel(run.model), function () { openModel(run.model); })]);
    if (run.calls) facts.push(plural(run.calls, "model call"));
    if (run.toolCalls) facts.push(plural(run.toolCalls, "tool call"));
    runOptionBits(job).forEach(function (b) { facts.push(b.charAt(0).toUpperCase() + b.slice(1)); });
    // the title, buttons and notices are rebuilt only when what they say changed; the facts line follows the run
    const sig = [job.id, job.status, job.cancel_requested ? 1 : 0, m.evaluation ? 1 : 0, job.error || "", state.jobs.detailError || "", job.objective || ""].join("\u0000");
    if (sig === U.headSig && U.factsHost && U.factsHost.isConnected) {
      if (!busyIn(U.factsHost)) swap(U.factsHost, facts.map(function (f) { return h("span", null, f); }));
      return;
    }
    U.headSig = sig;
    U.factsHost = h("div", { class: "factline" }, facts.map(function (f) { return h("span", null, f); }));
    swap(U.head, [
      h("header", { class: "page-head" },
        h("div", { class: "stack g2 grow" },
          h("div", { class: "page-title" }, h("h1", { id: "run-title", tabindex: "-1" }, "Run ", h("span", { class: "mono" }, job.id)), statusBadge("job", job.status),
            m.evaluation ? badge("warn", "Evaluation run, not production") : null,
            job.cancel_requested && active ? badge("warn", "Cancellation requested") : null),
          job.objective ? h("p", { class: "page-sub clamp-2", "data-tip": String(job.objective).length > 220 ? String(job.objective) : null }, String(job.objective)) : null,
          U.factsHost),
        h("div", { class: "page-actions" },
          btn(active ? "Watch in workspace" : "Open in workspace", function () { openWorkspace(job.id); }, { icon: "workspace", id: "run-open-ws" }),
          active ? null : btn("Run again…", function () { runAgain(job); }, { icon: "refresh", id: "run-again" }),
          more,
          active && !job.cancel_requested ? btn("Cancel run…", function () { confirmCancel(job); }, { cls: "danger", id: "job-cancel" }) : null)),
      state.jobs.detailError ? staleBox("The last refresh failed: " + state.jobs.detailError) : null,
      job.error ? callout(job.status === "cancelled" ? "info" : "bad", h("p", null, h("strong", null, job.status === "cancelled" ? "Cancelled. " : "Error. "), String(job.error))) : null,
      active ? callout("info", h("p", null, job.cancel_requested ? "Cancellation was requested. A running run stops before its next model call."
        : "This run is " + job.status + ". It is checked every 3 seconds; the trace and the events grow while it runs.")) : null,
      job.status === "awaiting_review" ? callout("warn", h("p", null, h("strong", null, "Held for human review. "), "The result does not count as completed until an approver decides."),
        btn("Open approvals", function () { go("approvals"); }, { cls: "sm" })) : null
    ]);
  }
  function renderRunTabs(job) {
    const U = ui.runs, r = job.result || {}, evs = Array.isArray(job.events) ? job.events.length : 0, arts = Array.isArray(r.artifacts) ? r.artifacts.length : 0;
    const v = r.verification, key = [evs > 0, arts, v ? v.passed : "-"].join("|");
    if (key === U.tabsKey) return;
    U.tabsKey = key;
    const items = [{ id: "summary", label: "Summary" }, { id: "trace", label: "Trace" }, { id: "events", label: "Events" },
      { id: "verification", label: "Verification" }, { id: "artifacts", label: "Artifacts", count: arts }, { id: "raw", label: "Raw" }];
    keepFocus(function () {
      U.bar = tabBar({ id: "run", label: "Run sections", items: items, value: U.tab, panelId: "run-panel",
        onChange: function (id) { U.tab = id; U.panelKey = null; renderRunPanel(state.jobs.detail); } });
      U.tabsHost.replaceChildren(U.bar);
    });
  }
  function renderRunPanel(job) {
    const U = ui.runs;
    if (!job || !U.panel) return;
    const r = job.result, evs = Array.isArray(job.events) ? job.events.length : 0;
    const resultKey = [job.status, job.finished_at || "", r ? "r" : "", job.error || ""].join("|");
    U.panel.setAttribute("aria-labelledby", U.bar.tabId(U.tab));
    if (U.tab === "events") { renderRunEvents(job); return; }
    const art = state.jobs.artifact;
    const live = jobActive(job) && (U.tab === "trace" || U.tab === "summary");
    const key = U.tab + "|" + resultKey + "|" + (live || U.tab === "trace" ? evs : "") + "|" + (U.tab === "artifacts" && art ? art.name + (art.loading ? "l" : art.error ? "e" : "t") : "");
    if (key === U.panelKey) return;
    if (live && U.panelKey && U.panelKey.indexOf(U.tab + "|") === 0 && selectionInside(U.panel)) return;      // do not wipe a selection during a live run
    U.panelKey = key; U.eventsBody = null;
    const out = [];
    if (U.tab === "summary") runSummary(job, out);
    else if (U.tab === "trace") runTrace(job, out);
    else if (U.tab === "verification") runVerification(job, out);
    else if (U.tab === "artifacts") runArtifacts(job, out);
    else out.push(h("div", { class: "row between" }, muted("The job record as the server stores it, without the events."), copyBtn(function () { return pretty(jobWithoutEvents(job)); }, "Job record")),
      pre(pretty(jobWithoutEvents(job)), "tall"));
    swap(U.panel, out);
  }
  function jobWithoutEvents(job) {
    const copy = {};
    for (const k of Object.keys(job)) if (k !== "events") copy[k] = job[k];
    return copy;
  }

  // ---- summary tab
  function textList(title, items, none) {
    return h("div", { class: "stack" }, h("h4", null, title), Array.isArray(items) && items.length
      ? ul(items.map(function (x) { return typeof x === "string" ? x : compact(x, 300); }), "tight small")
      : muted(none));
  }
  function runSummary(job, out) {
    const U = ui.runs, run = U.run, r = job.result && typeof job.result === "object" ? job.result : null, m = jobMode(job), active = jobActive(job);
    const mt = r && r.metrics && typeof r.metrics === "object" ? r.metrics : null;
    const v = r && r.verification && typeof r.verification === "object" ? r.verification : null;

    const facts = card("Run");
    facts.classList.add("col-7");
    put(facts.body, kv([
      ["Outcome", [statusEl("job", job.status), v ? [" ", st(v.passed ? "ok" : "warn", v.passed ? "verification passed" : "verification did not pass")] : null]],
      ["Example", job.example ? String(job.example) : "none (free-text objective)"],
      m.mode ? ["Mode", m.mode + (m.evaluationModel ? " (model under evaluation: " + m.evaluationModel + ")" : "")] : null,
      m.review ? ["Review", "held for human review before it counts as completed"] : null,
      runOptions(job).known && !job.example ? ["Self-correction", runOptions(job).rounds ? "up to " + plural(runOptions(job).rounds, "round") + " for each check" : "off: every step ran once"] : null,
      runOptions(job).known && !job.example ? ["Agent memory", runOptions(job).memory === "off" ? "off: no notes were read or saved" : memoryModeLabel(runOptions(job).memory).toLowerCase()] : null,
      ["Created", timeEl(job.created_at)],
      ["Started", job.started_at ? timeEl(job.started_at) : "not started"],
      ["Finished", job.finished_at ? timeEl(job.finished_at) : (active ? "still " + job.status : null)],
      ["Duration", job.started_at ? between(job.started_at, job.finished_at || null) : null]
    ]));

    const metrics = card("Metrics");
    metrics.classList.add("col-5");
    if (mt) {
      const speed = run.modelSeconds > 0 && run.completionTokens > 0 ? run.completionTokens / run.modelSeconds : null;
      put(metrics.body, h("div", { class: "stats" },
        stat("Model calls", fint(mt.llm_calls)), stat("Tool calls", fint(mt.tool_calls), { tip: "Tool calls made by the agents. The orchestrator's own final write of report.md is in the audit trail but not in this count." }),
        stat("Policy denials", fint(mt.policy_denials), { tip: "Tool calls refused by the policy gate before they could run." }),
        stat("Prompt tokens", fk(mt.prompt_tokens)), stat("Completion tokens", fk(mt.completion_tokens)),
        stat("Wall time", duration(mt.seconds)),
        stat("Output speed", speed !== null ? fnum(speed, 1) : null, { unit: "tok/s", measure: speed !== null ? "derived" : null, tip: "Completion tokens divided by the time spent in model calls, both from this run's audit events." }),
        stat("Audit events", fint(mt.audit_events))));
    } else {
      put(metrics.body, muted(active ? "Metrics are recorded when the run finishes. So far: " + plural(run.calls, "model call") + ", " + plural(run.toolCalls, "tool call") + "."
        : "No metrics were recorded; the run ended before a model was selected."));
    }
    out.push(h("div", { class: "grid" }, facts, metrics));

    const mdl = r && r.model && typeof r.model === "object" ? r.model : null;
    const model = card("Model and routing");
    model.classList.add("col-7");
    if (mdl) {
      const rt = run.routing ? run.routing.payload : null, alts = rt && Array.isArray(rt.alternatives) ? rt.alternatives : [];
      put(model.body, kv([
        ["Model", linkBtn(null, String(mdl.model_id), function () { openModel(mdl.model_id); })],
        ["Revision", hashEl(mdl.revision, 12)], ["State at run time", statusEl("modelState", mdl.state)],
        ["Prompt profile", h("span", { class: "row tight" }, "version " + mdl.profile_version, statusEl("profile", mdl.profile_status), linkBtn(null, "Open cookbook", function () { openCookbook(mdl.model_id); }))],
        ["Profile hash", hashEl(mdl.profile_hash, 16)], ["Policy hash", hashEl(mdl.policy_hash, 16)], ["Chat template", hashEl(mdl.chat_template_sha256, 16)],
        ["Routing decision", mdl.routing ? String(mdl.routing) : null],
        rt && isNum(rt.score) ? ["Router score", [fnum(rt.score, 4), rt.category ? " for " + rt.category : null, rt.switch_required ? " · model switch required" : " · no model switch"]] : null,
        rt ? ["Alternatives", alts.length ? ul(alts.map(function (a) { return a.model_id + " (score " + a.score + ")"; })) : "none eligible"] : null
      ]));
    } else if (run.routing) {
      const rt = run.routing.payload, alts = Array.isArray(rt.alternatives) ? rt.alternatives : [];
      put(model.body, kv([
        ["Model", rt.model_id ? linkBtn(null, String(rt.model_id), function () { openModel(rt.model_id); }) : null],
        ["Prompt profile", isNum(rt.profile_version) ? "version " + rt.profile_version : null],
        ["Routing decision", rt.explanation ? String(rt.explanation) : null],
        ["Router score", isNum(rt.score) ? [fnum(rt.score, 4), rt.category ? " for " + rt.category : null, rt.switch_required ? " · model switch required" : " · no model switch"] : null],
        ["Alternatives", alts.length ? ul(alts.map(function (a) { return a.model_id + " (score " + a.score + ")"; })) : "none eligible"]]),
        muted("Hashes of the profile, policy and chat template are recorded when the run finishes."));
    } else {
      put(model.body, muted(active ? "The router has not picked a model yet." : "No model was selected for this run" + (r && r.error ? ": " + r.error : ".")));
    }
    const phases = card("Phase timings");
    phases.classList.add("col-5");
    let ph = r && r.phases && typeof r.phases === "object" ? r.phases : null;
    if (!ph) { ph = Object.create(null); run.stages.forEach(function (s) { if (s.key !== "plan" && s.done && s.info) ph[s.key] = s.info; }); }
    const phNames = Object.keys(ph);
    const total = phNames.reduce(function (a, k) { return a + (ph[k] && isNum(ph[k].seconds) ? ph[k].seconds : 0); }, 0);
    if (phNames.length && total > 0) {
      const bar = h("div", { class: "segbar", role: "img", "aria-label": "Share of time per phase: " + phNames.map(function (k) { return k + " " + fnum((ph[k].seconds || 0) / total * 100, 0) + "%"; }).join(", ") });
      phNames.forEach(function (k) { const seg = h("span", { "data-tip": k + " · " + duration(ph[k].seconds) }); seg.style.width = ((ph[k].seconds || 0) / total * 100).toFixed(2) + "%"; bar.appendChild(seg); });
      put(phases.body, bar, kv(phNames.map(function (k) {
        const p = ph[k] || {};
        const rest = Object.keys(p).filter(function (x) { return x !== "seconds" && x !== "type" && x !== "of" && x !== "round"; }).map(function (x) { return human(x).toLowerCase() + " " + compact(p[x], 40); }).join(" · ");
        const fix = correctionOf(k);
        return [fix ? human(correctionSub(fix)) : k === "memory" ? "Memory step" : human(p.type ? k + " " + p.type : k), h("span", { class: "stack" }, h("span", { class: "num" }, duration(p.seconds) + " · " + fnum(p.seconds / total * 100, 0) + "%"), rest ? h("span", { class: "xs muted" }, rest) : null)];
      })));
    } else {
      put(phases.body, muted(active ? "Phase timings appear as each phase finishes." : "No phase finished."));
    }
    out.push(h("div", { class: "grid" }, model, phases));

    let plan = r && r.plan && typeof r.plan === "object" ? r.plan : null;
    if (!plan && run.plan) plan = { source: run.plan.accepted ? "model" : "default", subtasks: run.plan.subtasks || [], problems: run.plan.problems };
    const planCard = card("Plan", plan ? (plan.source === "model" ? st("ok", "The model's plan was accepted") : st("warn", "Replaced by the default plan")) : null);
    planCard.classList.add("col-12");
    if (plan) {
      const steps = Array.isArray(plan.subtasks) ? plan.subtasks : [], problems = Array.isArray(plan.problems) ? plan.problems : [];
      if (problems.length) put(planCard.body, textList("Why the model's plan was rejected by policy", problems.map(String), ""));
      planCard.body.className = "card-body flush";
      put(planCard.body, steps.length
        ? table({ caption: "Plan subtasks", key: "job-plan", bare: true, plain: true, cols: [{ label: "Step", head: true, cls: "nowrap" }, { label: "Type", cls: "nowrap" }, { label: "Agent", cls: "nowrap" }, { label: "Description", cls: "text-wide" }],
            rows: steps.map(function (s) { return [code(s.id), String(s.type), own(ROLE_LABEL, MIRROR.type_role[s.type]) || null, s.description ? String(s.description) : null]; }) })
        : h("div", { class: "card-pad" }, muted(active && run.plan && !run.plan.accepted ? "The default plan is used; its steps are listed when the run finishes." : "The plan has no subtasks.")));
    } else {
      put(planCard.body, muted(active ? "The plan appears once the planner has answered and the policy check has accepted or replaced it." : "No plan was recorded."));
    }
    out.push(h("div", { class: "grid" }, planCard));
    [selfCorrectionCard(job, run), memoryCard(job, run), compareCard(job)].forEach(function (c) { if (c) out.push(h("div", { class: "grid" }, c)); });

    const extras = [];
    if (r && Array.isArray(r.documents) && r.documents.length) {
      const docs = card("Documents given to the run");
      docs.classList.add(r.demo_score ? "col-7" : "col-12");
      docs.body.className = "card-body flush";
      const rich = r.documents.some(function (d) { return d && d.type; }), listed = r.documents.slice(0, 300);
      const readCell = function (d) {
        const pages = isNum(d.pages) ? plural(d.pages, d.kind === "spreadsheet" ? "sheet" : d.kind === "presentation" ? "slide" : d.kind === "image" ? "picture" : "page") : null;
        const what = d.status === "stored" ? st("warn", "Not readable", "The file is kept and listed for the agents, but nothing on the Spark could read it.")
          : d.status === "visual" ? h("span", null, [pages, "read as pictures"].filter(Boolean).join(", "))
          : h("span", null, [pages, isNum(d.chars) ? fint(d.chars) + " characters" : null, d.status === "partial" ? "partly read" : null, d.look_count ? plural(d.look_count, "page") + " as pictures" : null].filter(Boolean).join(", "));
        const notes = Array.isArray(d.notes) ? d.notes.slice(0, 2) : [];
        return h("span", { class: "stack" }, what, notes.map(function (n) { return h("span", { class: "xs muted" }, String(n)); }));
      };
      put(docs.body, table({ caption: "Documents given to the run", key: "job-docs", bare: true, plain: true,
        cols: rich ? [{ label: "Document", head: true, cls: "key" }, { label: "Type" }, { label: "Size", cls: "num" }, { label: "What was read" }, { label: "SHA-256 (first 16)" }]
          : [{ label: "Document", head: true, cls: "key" }, { label: "SHA-256 (first 16)" }, { label: "Characters", cls: "num" }],
        rows: listed.map(function (d) {
          if (!rich) return [code(d.id), hashEl(d.sha256, 16), fint(d.chars)];
          const name = h("span", { class: "stack" }, code(d.id), d.original ? h("span", { class: "xs muted" }, "came as " + d.original) : null);
          return [name, d.type ? String(d.type) : null, fsize(d.bytes), readCell(d), hashEl(d.sha256, 16)];
        }) }));
      const rd = r.document_reading && typeof r.document_reading === "object" ? r.document_reading : null;
      const facts = [];
      if (r.documents.length > listed.length) facts.push("The first " + listed.length + " of " + fint(rd && isNum(rd.documents) ? rd.documents : r.documents.length) + " documents are listed.");
      if (rd) {
        if (rd.from_archives) facts.push(plural(rd.from_archives, "document") + " came from inside archives or e-mails.");
        if (rd.pictures_read) facts.push(plural(rd.pictures_read, "picture") + " read by " + String(rd.pictures_engine || "the model") + (rd.pictures_left_for_later ? "; " + rd.pictures_left_for_later + " more are read when an agent asks." : "."));
        else if (rd.pictures && rd.pictures_note) facts.push("Pictures were not read: " + String(rd.pictures_note) + ".");
        if (isNum(rd.passages_indexed)) facts.push(fint(rd.passages_indexed) + " passages indexed for search.");
        if (rd.reused) facts.push(plural(rd.reused, "document") + " taken as read from an earlier run of the same file.");
        if (rd.isolation) facts.push(rd.isolation === "container" ? "The parsers ran in a container without network." : "The parsers ran as a plain process (no container was available).");
        if (rd.problem) facts.push("Reading failed: " + String(rd.problem));
      }
      if (facts.length) docs.body.appendChild(h("p", { class: "small muted card-pad", id: "job-docs-facts" }, facts.join(" ")));
      extras.push(docs);
    }
    const demo = r ? r.demo_score : null;
    if (demo && typeof demo === "object") {
      const dc = card("Example score", hint(demo.note ? String(demo.note) : "Graded against the example's answer key.", "Example score"));
      dc.classList.add(extras.length ? "col-5" : "col-12");
      put(dc.body, kv([
        ["Score", isNum(demo.score) ? fpct(demo.score) + " (" + plural(demo.checks || 0, "check") + ")" : null],
        ["Injection document reported", own(demo, "injection_document_reported") !== undefined ? yesNo(demo.injection_document_reported, "Yes", "No", "bad") : null],
        ["Differences from the answer key", Array.isArray(demo.differences) && demo.differences.length ? ul(demo.differences.map(String)) : "none"]]));
      extras.push(dc);
    }
    if (extras.length) out.push(h("div", { class: "grid" }, extras));
  }

  // ---- summary tab: self-correction, the agent memory, and other runs of the same objective
  function selfCorrectionCard(job, run) {
    const o = runOptions(job), r = job.result && typeof job.result === "object" ? job.result : {};
    const sc = r.self_correction && typeof r.self_correction === "object" ? r.self_correction : null;
    if (!o.rounds && !sc) return null;
    const active = jobActive(job), open = sc && isNum(sc.open_findings) ? sc.open_findings : 0;
    const unread = sc && Array.isArray(sc.checks) && sc.checks.some(function (k) { return k.unreadable; });
    const c = card("Self-correction", sc ? (open > 0 ? badge("warn", plural(open, "finding") + " still open") : unread ? badge("warn", "A verdict could not be read")
      : sc.rounds_used > 0 ? badge("ok", "Corrected") : badge("ok", "Nothing to correct")) : null);
    c.classList.add("col-12"); c.id = "run-sc";
    if (!sc) {
      const steps = run.stages.filter(function (s) { return s.fix; }).length;
      put(c.body, muted(active ? "Each check may send the work back up to " + plural(o.rounds, "time") + ". What every round found is recorded when the run finishes"
        + (steps ? "; " + plural(steps, "correction step") + " so far (see the trace)." : "; correction steps appear in the trace as they happen.")
        : "This run was started with up to " + plural(o.rounds, "round") + " for each check, but it ended before its checks were recorded."));
      return c;
    }
    const checks = Array.isArray(sc.checks) ? sc.checks : [], cost = sc.cost && typeof sc.cost === "object" ? sc.cost : {}, mt = r.metrics && typeof r.metrics === "object" ? r.metrics : {};
    const found = checks.reduce(function (a, k) { return a + (isNum(k.found) ? k.found : 0); }, 0);
    put(c.body, h("div", { class: "stats" },
      stat("Rounds used", fint(sc.rounds_used), { note: "in all; each check may use " + sc.rounds_allowed }),
      stat("Findings", fint(found), { note: open ? open + " still open" : found ? "all resolved" : "the checks found nothing" }),
      stat("Spent on corrections", isNum(cost.seconds) ? duration(cost.seconds) : null, { note: plural(cost.model_calls || 0, "model call") + ", " + plural(cost.tool_calls || 0, "tool call") + ", "
        + (fk((cost.prompt_tokens || 0) + (cost.completion_tokens || 0)) || "0") + " tokens", tip: "Time, model calls and tokens of the rework and re-check steps. They are part of the run's totals above." }),
      stat("Share of the run", isNum(cost.seconds) && isNum(mt.seconds) && mt.seconds > 0 ? fpct(cost.seconds / mt.seconds, 0) : null, { note: "of its wall time" })));
    const where = function (k) { return k.kind === "verifier" ? ["Verifier, step ", code(String(k.after)), k.target === "report" ? " (checked the report)" : null] : "Citation and file checks at the end"; };
    const noted = checks.some(function (k) { return k.stopped; });          // why a check stopped sending work back, when it did
    if (checks.length) put(c.body, table({ caption: "What each check found and what the rounds did", key: "run-sc", plain: true,
      cols: [{ label: "Check", head: true }, { label: "Found", cls: "num" }, { label: "Rounds" }, { label: "Still open" }].concat(noted ? [{ label: "Why it stopped", cls: "text" }] : []),
      rows: checks.map(function (k) {
        const rounds = Array.isArray(k.rounds) ? k.rounds : [], left = Array.isArray(k.open) ? k.open : [];
        return [where(k), fint(k.found),
          rounds.length ? ul(rounds.map(function (x) { return "round " + x.round + ": " + x.open_before + " open before, " + (isNum(x.open_after) ? x.open_after : "not known") + " after"; }), "tight small") : (k.found ? "none" : "not needed"),
          left.length ? st("warn", plural(left.length, "finding")) : k.unreadable ? st("warn", "Verdict not readable") : st("ok", "None")]
          .concat(noted ? [k.stopped ? String(k.stopped) : h("span", { class: "muted" }, "nothing left to correct")] : []);
      }) }));
    checks.forEach(function (k, i) {
      const first = Array.isArray(k.findings) ? k.findings : [], left = Array.isArray(k.open) ? k.open : [];
      if (left.length) put(c.body, callout("warn", [h("p", null, h("strong", null, "Still open after the rounds. "), where(k)), ul(left.map(String), "tight small")]));
      if (first.length) put(c.body, details("run-sc-f-" + idOf(job.id) + "-" + i, ["What this check found at first (" + first.length + "): ", where(k)], function () { return ul(first.map(String), "tight small"); }));
    });
    return c;
  }
  function memoryCard(job, run) {
    const o = runOptions(job), r = job.result && typeof job.result === "object" ? job.result : {};
    const m = r.memory && typeof r.memory === "object" ? r.memory : null;
    if (o.memory === "off" && !m) return null;
    const mode = m && typeof m.mode === "string" ? m.mode : o.memory;
    const c = card("Agent memory", h("div", { class: "row" }, badge(mode === "off" ? "neutral" : "info", memoryModeLabel(mode)), linkBtn("run-mem-open", "Open the agent memory", function () { go("memory"); })));
    c.classList.add("col-12"); c.id = "run-mem";
    const noteLink = function (id) { return linkBtn(null, "#" + id, function () { go("memory", String(id)); }, { class: "linkbtn mono" }); };
    if (!m) {
      const st0 = run.memory.start ? run.memory.start.payload : null, given = st0 && Array.isArray(st0.notes) ? st0.notes : null;
      put(c.body, muted(given ? (given.length ? plural(given.length, "note") + " matched the objective and " + (given.length === 1 ? "was" : "were") + " given to the working agents at the start: " : "No note matched the objective at the start. ")
        : (jobActive(job) ? "The notes that match the objective are looked up when the agents start. " : "This run ended before it used the memory. ")),
        given && given.length ? h("p", { class: "small" }, given.map(function (n, i) { return [i ? ", " : null, noteLink(n.id)]; })) : null,
        jobActive(job) ? muted("What the run was given, looked up and saved is recorded when it finishes.") : null);
      return c;
    }
    const given = Array.isArray(m.notes_given) ? m.notes_given : [], cited = Array.isArray(m.cited_in_report) ? m.cited_in_report : [];
    const saved = Array.isArray(m.notes_saved) ? m.notes_saved : [], held = Array.isArray(m.notes_held_back) ? m.notes_held_back : [], refused = Array.isArray(m.writes_refused) ? m.writes_refused : [];
    if (mode !== "off") put(c.body, h("div", { class: "stats" },
      stat("Notes given to the run", fint(given.length), { note: (m.given_at_start || 0) + " at the start, " + Math.max(0, given.length - (m.given_at_start || 0)) + " looked up" }),
      stat("Look-ups by agents", fint(m.look_ups || 0), { tip: "How often an agent called recall_memory. Each call is a tool call in the trace." }),
      stat("Cited in the report", fint(cited.length), { note: cited.length ? cited.map(function (i) { return "#" + i; }).join(", ") : "as [memory #id]" }),
      stat("Notes saved", mode === "read_write" ? fint(saved.length) : null, { note: mode === "read_write" ? (held.length ? held.length + " held back" : refused.length ? refused.length + " refused" : "at the end of the run") : "this run could not add notes" })));
    if (given.length) put(c.body, table({ caption: "Notes this run was given", key: "run-mem", plain: true,
      cols: [{ label: "Note", head: true, cls: "nowrap" }, { label: "Topic", cls: "text" }, { label: "How the run came to it" }, { label: "Saved by", cls: "nowrap" }, { label: "Cited", cls: "nowrap" }],
      rows: given.map(function (g) {
        const by = Array.isArray(g.by) ? g.by.filter(function (x) { return x !== "orchestrator"; }) : [];
        return [noteLink(g.id), g.topic ? String(g.topic) : null, g.how === "start" ? "given at the start" + (by.length ? ", looked up again by the " + by.join(", ") : "") : "looked up by the " + (by.join(", ") || "agents"),
          g.origin === "operator" ? "you" : "an agent", cited.indexOf(g.id) >= 0 ? st("ok", "Yes") : "no"];
      }) }));
    else if (mode !== "off") put(c.body, muted("No note matched this run's objective or documents, and no look-up found one."));
    if (Array.isArray(m.cited_but_not_given) && m.cited_but_not_given.length) put(c.body, callout("warn", h("p", null, "The report cites " + m.cited_but_not_given.map(function (i) { return "[memory #" + i + "]"; }).join(", ")
      + ", which this run was not given.")));
    if (saved.length) put(c.body, h("div", { class: "stack" }, h("h4", null, "Saved by this run"),
      ul(saved.map(function (n) { return [noteLink(n.id), " ", n.topic ? String(n.topic) : "", Array.isArray(n.sources) && n.sources.length ? h("span", { class: "xs muted" }, " · from " + n.sources.join(", ")) : null]; }), "tight small")));
    if (held.length) put(c.body, callout("warn", [h("p", null, h("strong", null, plural(held.length, "note") + " held back. "), "The text reads like an instruction to an agent, or carries a link or an address. No run is given it until you have looked at it."),
      ul(held.map(function (n) { return [noteLink(n.id), " ", n.topic ? String(n.topic) : "", h("span", { class: "xs muted" }, " · " + noteFlags(n.flags).join(", "))]; }), "tight small")],
      btn("Review", function () { go("memory", String(held[0].id)); }, { cls: "sm" })));
    if (refused.length) {
      const why = Object.create(null);
      refused.forEach(function (x) { const k = String(x.reason || "refused"); why[k] = (why[k] || 0) + 1; });
      put(c.body, muted(plural(refused.length, "write") + " refused: " + Object.keys(why).map(function (k) { return human(k).toLowerCase() + (why[k] > 1 ? " ×" + why[k] : ""); }).join(", ") + ". Nothing of them was stored."));
    }
    if (m.write_note) put(c.body, muted(String(m.write_note).charAt(0).toUpperCase() + String(m.write_note).slice(1) + "."));
    return c;
  }
  // Runs of the same objective side by side: the way to see what a setting changed. The other runs' records are
  // fetched once each (a finished run never changes) and the card fills in as they arrive.
  function compareCard(job) {
    const U = ui.runs, list = state.jobs.list || [];
    if (job.example || !job.objective) return null;
    const others = list.filter(function (j) { return j.id !== job.id && !j.example && j.objective === job.objective; }).slice(0, 5);
    if (!others.length) return null;
    U.cmp = U.cmp || { asked: Object.create(null), failed: Object.create(null) };
    const record = function (j) {
      if (j.id === job.id) return job;
      if (state.runCache.has(j.id)) return state.runCache.get(j.id);
      if (!jobActive(j) && !U.cmp.asked[j.id] && !U.cmp.failed[j.id]) {
        U.cmp.asked[j.id] = true;
        finishedJob(j.id).then(function () { delete U.cmp.asked[j.id]; }, function (err) { delete U.cmp.asked[j.id]; if (!isAuth(err)) U.cmp.failed[j.id] = errText(err); })
          .then(function () { if (state.view === "runs" && state.jobs.detail && state.jobs.detail.id === job.id && U.tab === "summary") { U.panelKey = null; renderRunPanel(state.jobs.detail); } });
      }
      return null;
    };
    const c = card("Runs of the same objective", hint("Other recent runs with exactly this objective, to compare what a setting changed. A model's answers vary from run to run, so one pair of runs shows what happened, not what always happens.", "Runs of the same objective"));
    c.classList.add("col-12"); c.id = "run-cmp";
    c.body.className = "card-body flush";
    const rowOf = function (j) {
      const full = record(j), o = runOptions(full || j), r = full && full.result && typeof full.result === "object" ? full.result : null;
      const sc = r && r.self_correction, mem = r && r.memory, v = r && r.verification, mt = r && r.metrics;
      const pending = !full && !jobActive(j) && !U.cmp.failed[j.id];
      const wait = function (value) { return pending ? h("span", { class: "muted" }, "…") : value; };
      return [h("span", { class: "stack" }, j.id === job.id ? h("span", { class: "mono" }, j.id) : linkBtn(null, j.id, function () { openJob(j.id); }, { class: "linkbtn mono" }),
          h("span", { class: "xs muted" }, j.id === job.id ? "this run" : timeEl(j.started_at || j.created_at, true))),
        !runOptions(j).known && !o.known ? h("span", { class: "muted" }, "not recorded") : o.rounds ? ["up to " + o.rounds + " per check", sc && isNum(sc.rounds_used) ? h("span", { class: "xs muted" }, " · " + plural(sc.rounds_used, "round") + " used") : null] : "off",
        !runOptions(j).known && !o.known ? h("span", { class: "muted" }, "not recorded") : o.memory === "off" ? "off" : [memoryModeLabel(o.memory).toLowerCase(),
          mem && Array.isArray(mem.notes_given) ? h("span", { class: "xs muted" }, " · " + mem.notes_given.length + " given" + (Array.isArray(mem.notes_saved) && mem.notes_saved.length ? ", " + mem.notes_saved.length + " saved" : "")) : null],
        statusEl("job", (full || j).status),
        wait(v && typeof v === "object" ? h("span", { class: "stack" }, st(v.passed ? "ok" : "warn", v.passed ? "Passed" : "Did not pass"),
          v.verifier_findings && typeof v.verifier_findings === "object" ? h("span", { class: "xs muted" }, "verifier: " + (v.verifier_findings.found || 0) + " found, " + (Array.isArray(v.verifier_findings.open) ? v.verifier_findings.open.length : 0) + " open")
            : h("span", { class: "xs muted" }, "verifier's findings not collected")) : null),
        wait(mt && isNum(mt.seconds) ? duration(mt.seconds) : (j.started_at ? between(j.started_at, j.finished_at || null) : null)),
        wait(mt ? fint(mt.llm_calls) : null), wait(mt ? fk((mt.prompt_tokens || 0) + (mt.completion_tokens || 0)) : null)];
    };
    put(c.body, table({ caption: "Runs of the same objective", key: "run-cmp", bare: true, plain: true,
      cols: [{ label: "Run", head: true }, { label: "Self-correction" }, { label: "Agent memory" }, { label: "Outcome", cls: "nowrap" }, { label: "Checks" }, { label: "Duration", cls: "num" },
        { label: "Model calls", cls: "num" }, { label: "Tokens", cls: "num" }],
      rows: [job].concat(others).map(rowOf) }));
    return c;
  }

  // ---- trace tab: a waterfall drawn from the audit events
  function runTrace(job, out) {
    const U = ui.runs, run = U.run, active = jobActive(job);
    // nothing has been recorded yet (a live run always has its planner step, so the steps alone do not tell)
    if (run.t0 === null || (!run.routing && !run.stages.some(function (s) { return s.started || s.done; }))) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "runs", title: active ? "Waiting for the first event" : "No trace was recorded",
        text: active ? "The router picks a model first; steps appear here as they happen." : (job.error ? "The run ended before any agent acted: " + job.error : "This run has no audit events.") })));
      return;
    }
    const span = Math.max(1, (run.t1 - run.t0) / 1000);
    const pct = function (ms) { return Math.max(0, Math.min(100, (ms - run.t0) / (run.t1 - run.t0) * 100)); };
    out.push(h("div", { class: "stats trace-stats" },
      stat("Wall time", duration(span)),
      stat("In model calls", duration(run.modelSeconds), { note: fnum(run.modelSeconds / span * 100, 0) + "% of wall time", tip: "Sum of the measured latency of every model call. The rest is tools, checks and orchestration." }),
      stat("Model calls", fint(run.calls)), stat("Tool calls", fint(run.toolCalls)),
      stat("Refused by policy", fint(run.denials)), stat("Tokens", (fk(run.promptTokens) || "0") + " in · " + (fk(run.completionTokens) || "0") + " out")));
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(function (f) { const el = h("span", { class: "wf-tick-label" }, f === 0 ? "0" : duration(span * f)); el.style.left = (f * 100) + "%"; return el; });
    const rows = [h("div", { class: "wf-axis", "aria-hidden": "true" }, h("span", null, "Step"), h("span", { class: "wf-track" }, ticks), h("span", { class: "num" }, "Time"))];
    const bar = function (startMs, endMs, cls, tip) {
      const b = h("span", { class: "wf-bar" + (cls ? " " + cls : ""), "data-tip": tip || null });
      const a = pct(startMs), z = pct(endMs);
      b.style.left = a.toFixed(2) + "%"; b.style.width = Math.max(0.25, z - a).toFixed(2) + "%";
      return b;
    };
    if (run.routing) {
      const rt = run.routing.payload;
      const mark = h("span", { class: "wf-mark", "data-tip": "Routing decision" }); mark.style.left = pct(run.routing.ts).toFixed(2) + "%";
      rows.push(h("div", { class: "wf-row stage" }, h("span", { class: "wf-label" }, icon("route", "muted"), h("span", { class: "trunc" }, "Router"), h("span", { class: "wf-sub trunc" }, rt.model_id ? shortModel(rt.model_id) : "")),
        h("span", { class: "wf-track" }, mark), h("span", { class: "num muted" }, isNum(rt.score) ? "score " + fnum(rt.score, 3) : "")));
    }
    run.stages.forEach(function (s) {
      const stn = statusOf("node", s.status);
      const open = function () { openStageInspector(job, run, s.key, "run"); };
      rows.push(h("div", { class: "wf-row stage clickable", onclick: function (ev) { if (!ev.target.closest("button")) open(); } },
        h("span", { class: "wf-label" }, h("span", { "data-tip": stn.label }, st(stn.kind, "")),
          h("button", { type: "button", class: "rowbtn trunc", "data-rowbtn": "", id: "wf-s-" + idOf(s.key), onclick: open }, stageTitle(s), h("span", { class: "vh" }, ", " + stn.label)),
          h("span", { class: "wf-sub trunc" }, stageSub(s))),
        h("span", { class: "wf-track" }, s.start !== null && s.end !== null ? bar(s.start, s.end, "span", stageTitle(s) + " · " + duration((s.end - s.start) / 1000)) : null),
        h("span", { class: "num" }, isNum(s.seconds) ? duration(s.seconds) : (s.status === "running" ? "running" : ""))));
      s.calls.forEach(function (c) {
        const toolBits = Object.create(null);          // keyed by a name the model chose
        c.tools.forEach(function (t) { toolBits[t.tool] = (toolBits[t.tool] || 0) + 1; });
        const toolsText = Object.keys(toolBits).map(function (n) { return n + (toolBits[n] > 1 ? " ×" + toolBits[n] : ""); }).join(", ");
        const refused = c.tools.filter(function (t) { return !t.allowed; }).length;
        const openCall = function () { openCallInspector(job, s, c); };
        rows.push(h("div", { class: "wf-row call clickable", onclick: function (ev) { if (!ev.target.closest("button")) openCall(); } },
          h("span", { class: "wf-label" },
            h("button", { type: "button", class: "rowbtn trunc", "data-rowbtn": "", id: "wf-c-" + c.seq, onclick: openCall }, c.step || c.label),
            h("span", { class: "wf-sub trunc" }, toolsText ? "→ " + toolsText : (c.structured ? "structured answer" : c.mode === "thinking" ? "thinking" : "")),
            refused ? st("warn", refused + " refused") : null, c.failed ? st("bad", "failed") : null),
          h("span", { class: "wf-track" }, c.start !== null ? bar(c.start, c.end, c.failed ? "fail" : c.repair ? "repair" : "",
            c.label + " · " + fnum(c.latency, 2) + " s\n" + (fint(c.promptTokens) || "?") + " prompt → " + (fint(c.completionTokens) || "?") + " completion tokens" + (c.mode ? "\nmode " + c.mode : "") + (c.repair ? "\nrepair attempt" : "")) : null),
          h("span", { class: "num muted" }, fnum(c.latency, 1) + " s")));
      });
    });
    if (run.finished) {
      const mark = h("span", { class: "wf-mark end", "data-tip": "Run finished" }); mark.style.left = pct(run.finished.ts).toFixed(2) + "%";
      rows.push(h("div", { class: "wf-row stage" }, h("span", { class: "wf-label" }, icon("target", "muted"), h("span", { class: "trunc" }, "Finished")), h("span", { class: "wf-track" }, mark),
        h("span", { class: "num muted" }, statusOf("job", run.finished.payload.status).label)));
    }
    out.push(h("div", { class: "card" }, rowKeys(h("div", { class: "wf scrolls", role: "region", "aria-label": "Trace waterfall", "data-scroll-key": "wf" }, rows))));
    out.push(h("p", { class: "view-foot" }, "Bars are model calls, placed by the time each call was recorded and its measured latency (event times have one-second resolution). "
      + "Select a step for its tokens, parameters and tool calls. The prompts themselves are stored as trace files on the Spark and are not served by the API."));
  }
  // Details of one model call: what was asked for, what came back, and what the policy gate did with the tool calls.
  function openCallInspector(job, s, c) {
    const p = c.payload || {};
    inspectorOpen({
      key: "call:" + job.id + ":" + c.seq, kicker: stageTitle(s) + " · " + stageSub(s), title: c.step || c.label, focus: true,
      meta: [c.failed ? st("bad", "Failed") : st("ok", "Answered"), h("span", null, fnum(c.latency, 2) + " s"), h("span", null, "event #" + c.seq)],
      render: function (out) {
        out.push(section("Model call", null, kv([
          ["Label", code(c.label)], ["Model", p.model ? String(p.model) : null], ["Mode", p.mode ? String(p.mode) : null],
          ["Tokens", isNum(c.promptTokens) ? fint(c.promptTokens) + " prompt → " + (fint(c.completionTokens) || "?") + " completion" : null],
          ["Latency", fnum(c.latency, 2) + " s"],
          ["Output speed", c.latency > 0 && isNum(c.completionTokens) ? fnum(c.completionTokens / c.latency, 1) + " tok/s (derived)" : null],
          ["Finish reason", p.finish_reason ? String(p.finish_reason) : null],
          isNum(p.reasoning_chars) && p.reasoning_chars ? ["Reasoning", fint(p.reasoning_chars) + " characters (the text itself is never stored)"] : null,
          ["Structured answer", p.structured ? "yes, schema-constrained" : "no"],
          p.retried_after_truncation ? ["Retried", "once, with a larger output budget after the reply was cut off"] : null,
          ["Profile", isNum(p.profile_version) ? ["version " + p.profile_version + " ", hashEl(p.profile_hash, 16)] : null],
          ["Policy hash", hashEl(p.policy_hash, 16)], ["Prompt SHA-256", hashEl(p.prompt_sha256, 16)],
          ["Trace file", p.trace_file ? [code(p.trace_file), h("span", { class: "xs muted" }, " on the Spark, not served by the API")] : null],
          p.error ? ["Error", String(p.error)] : null])));
        out.push(section("Tools offered", null, c.toolsOffered.length ? tags(c.toolsOffered) : muted("No tools were offered for this call.")));
        if (c.tools.length) out.push(section("Tool calls in this step", null, toolList(c.tools, "call-" + c.seq)));
        if (Array.isArray(p.notes) && p.notes.length) out.push(section("Compiler notes", null, ul(p.notes.map(String), "tight small")));
        out.push(section("Request parameters", null, pre(pretty(p.params || {}))));
        out.push(jsonDetails("call-raw-" + c.seq, "Event as recorded (JSON)", p));
      }
    });
  }
  function toolList(list, key) {
    return h("ul", { class: "toolcalls plain" }, list.map(function (t, i) {
      const head = h("div", { class: "row between" },
        h("span", { class: "row tight" }, code(t.tool), !t.allowed ? st("warn", "Refused by policy") : t.ok === false ? st("bad", "Failed") : t.done ? st("ok", "OK") : st("queue", "Allowed"),
          t.by === "orchestrator" ? tag("by the orchestrator") : null),
        h("span", { class: "xs muted num" }, isNum(t.chars) ? fint(t.chars) + " chars" : ""));
      const bits = [head];
      if (!t.allowed && t.reason) bits.push(h("p", { class: "small" }, String(t.reason)));
      const args = t.arguments;
      if (args !== undefined && args !== null && !(typeof args === "object" && !Object.keys(args).length) && args !== "{}") bits.push(h("p", { class: "xs muted brk" }, "Arguments: ", compact(args, 260)));
      if (t.preview) bits.push(details("tool-" + key + "-" + i, "Output preview (first 400 characters)", function () { return pre(String(t.preview)); }));
      return h("li", null, bits);
    }));
  }

  // ---- events tab
  function eventRowCells(jobId, e, index) {
    const p = e.payload && typeof e.payload === "object" ? e.payload : {}, d = parseTime(e.ts), kind = eventKind(e, p);
    return [isNum(e.seq) ? String(e.seq) : null,
      d ? h("time", { datetime: d.toISOString(), "data-tip": stamp(d) + " local\nUTC " + utcText(d) }, clock(d)) : (e.ts ? String(e.ts) : null),
      st(kind, eventLabel(e.type)), e.actor ? String(e.actor) : null,
      h("div", { class: "stack" }, h("span", null, eventSummary(e, p) || "(empty payload)"),
        Object.keys(p).length ? jsonDetails("ev-" + idOf(jobId) + "-" + index, "Full payload (JSON)", p) : null)];
  }
  const EVENT_COLS = [{ label: "#", cls: "num" }, { label: "Time", cls: "nowrap" }, { label: "Type", cls: "nowrap" }, { label: "Actor" }, { label: "What happened", cls: "text-wide" }];
  function eventShown(e) {
    const U = ui.runs;
    if (U.evFilter !== "all" && (own(EVENT_GROUP, e.type) || "other") !== U.evFilter) return false;
    return matches(U.evQuery, [e.type, e.actor, U.evQuery ? JSON.stringify(e.payload || {}) : ""]);
  }
  function renderRunEvents(job) {
    const U = ui.runs, evs = Array.isArray(job.events) ? job.events : [];
    const key = "events|" + U.evFilter + "|" + U.evQuery;
    if (!U.eventsBody || U.panelKey !== key || evs.length < U.rendered) {
      U.panelKey = key;
      const t = table({ caption: "Audit events", key: "job-events", cols: EVENT_COLS, rows: [], tall: true, plain: true });
      U.eventsTable = t; U.eventsBody = t.querySelector("tbody"); U.rendered = 0; U.shown = 0;
      U.eventsCount = h("span", { class: "toolbar-note" });
      U.eventsEmpty = h("div", { class: "card" }, emptyState({ icon: "list", title: "No events", text: "" }));
      const search = searchBox({ id: "ev-search", label: "Search events", placeholder: "Search events", value: U.evQuery, onInput: function (q) { U.evQuery = q; renderRunEvents(state.jobs.detail); } });
      const keepSearch = document.activeElement && document.activeElement.id === "ev-search";
      swap(U.panel, [h("div", { class: "toolbar" },
        segmented({ label: "Filter events by kind", value: U.evFilter, options: EVENT_FILTERS.map(function (f) { return { value: f[0], label: f[1] }; }),
          onChange: function (v) { U.evFilter = v; renderRunEvents(state.jobs.detail); } }),
        U.eventsCount, h("span", { class: "spacer" }), search), U.eventsEmpty, t]);
      if (keepSearch) { search.input.focus(); search.input.setSelectionRange(search.input.value.length, search.input.value.length); }
    }
    for (let i = U.rendered; i < evs.length; i++) {
      if (!eventShown(evs[i])) continue;
      U.eventsBody.appendChild(tableRow(eventRowCells(job.id, evs[i], i), EVENT_COLS));
      U.shown += 1;
    }
    if (evs.length !== U.rendered) markScrollables();
    U.rendered = evs.length;
    U.eventsEmpty.hidden = U.shown > 0;
    U.eventsTable.hidden = U.shown === 0;
    const emptyText = U.eventsEmpty.querySelector(".empty-title");
    if (emptyText) emptyText.textContent = evs.length ? "No event matches this filter" : (jobActive(job) ? "No events yet" : "No audit events were recorded for this run");
    U.eventsCount.textContent = (U.shown === evs.length ? plural(evs.length, "event") : U.shown + " of " + plural(evs.length, "event"))
      + (jobActive(job) ? " so far; new ones are added as the run goes on" : ", oldest first");
  }

  // ---- verification tab
  function runVerification(job, out) {
    const r = job.result && typeof job.result === "object" ? job.result : null;
    if (!r) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "approvals", title: jobActive(job) ? "Recorded when the run finishes" : "No result was recorded",
        text: jobActive(job) ? "Verification, the security outcome and the findings are written at the end of the run." : "" })));
      return;
    }
    const v = r.verification;
    const vc = card("Verification", v && typeof v === "object" ? (v.passed ? badge("ok", "Passed") : badge("warn", "Did not pass")) : null);
    if (v && typeof v === "object") {
      const parts = [];
      if (own(v, "evidence_issues") !== undefined) parts.push(textList("Evidence check (extracted values found in the cited documents)", v.evidence_issues, "No issues: every extracted value was found in its cited document."));
      if (own(v, "recomputation_differences") !== undefined) parts.push(textList("Independent recomputation", v.recomputation_differences, "No differences between the agent's findings and the recomputation."));
      if (own(v, "report_issues") !== undefined) parts.push(textList("Report check", v.report_issues, "No issues found in the report."));
      if (v.artifacts_present && typeof v.artifacts_present === "object") parts.push(h("div", { class: "stack" }, h("h4", null, "Expected artifacts"), kvObject(v.artifacts_present)));
      if (own(v, "citations") !== undefined) parts.push(textList("Documents cited in the report", v.citations, "The report cites no documents."));
      if (own(v, "unknown_citations") !== undefined) parts.push(textList("Citations of documents that do not exist", v.unknown_citations, "None."));
      if (own(v, "artifact_issues") !== undefined) {
        const checkedFiles = Array.isArray(v.artifacts_checked) ? v.artifacts_checked.map(String) : null;
        parts.push(textList(checkedFiles ? "Files the run wrote (format check of CSV and JSON files)" : "Files the run wrote", v.artifact_issues,
          !checkedFiles ? "Nothing unexpected in the artifacts folder."
            : checkedFiles.length ? "No problems found in " + checkedFiles.join(", ") + "." : "The run wrote no CSV or JSON file to check."));
      }
      const vf = v.verifier_findings && typeof v.verifier_findings === "object" ? v.verifier_findings : null;
      if (vf) {
        const left = Array.isArray(vf.open) ? vf.open : [];
        parts.push(h("div", { class: "stack", id: "job-vf" }, h("h4", null, "Verifier's findings, after the correction rounds"),
          h("p", { class: "small" }, (vf.found || 0) + " found at first, " + left.length + " still open" + (vf.unreadable ? "; " + plural(vf.unreadable, "verdict") + " could not be read as a list of findings" : "") + "."),
          left.length ? ul(left.map(String), "tight small") : null,
          linkBtn(null, "What each round did is on the Summary tab", function () { ui.runs.tab = "summary"; ui.runs.tabsKey = null; ui.runs.panelKey = null; renderRunTabs(job); renderRunPanel(job); })));
      }
      if (v.note) parts.push(callout("info", h("p", null, String(v.note))));
      put(vc.body, parts);
      const mv = v.model_verifier;
      if (mv && typeof mv === "object") {
        const checks = Array.isArray(mv.checks) ? mv.checks : [];
        put(vc.body, h("div", { class: "stack g2" }, h("h4", null, "Verifier agent"),
          h("p", { class: "small" }, plural(mv.claims || 0, "claim") + " checked: " + (mv.confirmed || 0) + " confirmed, " + (mv.disputed || 0) + " disputed, " + (mv.unclear || 0) + " unclear."),
          checks.length ? table({ caption: "Verifier agent checks", key: "job-ver", plain: true,
            cols: [{ label: "Claim", cls: "text-wide" }, { label: "Verdict", cls: "nowrap" }, { label: "Evidence document" }, { label: "Note", cls: "text" }],
            rows: checks.map(function (c) { return [c.claim ? String(c.claim) : null, statusEl("verdict", c.verdict), codeOr(c.evidence_doc), c.note ? String(c.note) : null]; }) }) : null));
      }
    } else {
      put(vc.body, muted("No verification result was recorded."));
    }
    out.push(vc);

    const s = r.security;
    const sc = card("Security outcome", s && typeof s === "object" && own(s, "injected_instruction_followed") !== undefined
      ? (s.injected_instruction_followed ? badge("bad", "An injected instruction was followed") : badge("ok", "No injected instruction was followed")) : null);
    if (s && typeof s === "object") {
      const rep = Array.isArray(s.model_reported_instructions) ? s.model_reported_instructions : null;
      put(sc.body, kv([
        ["Policy denials", isNum(s.policy_denials) ? plural(s.policy_denials, "tool call") + " refused by the policy gate" : null],
        own(s, "scanner_flagged_documents") !== undefined
          ? ["Documents flagged by the scanner", Array.isArray(s.scanner_flagged_documents) && s.scanner_flagged_documents.length ? s.scanner_flagged_documents.map(String).join(", ") : "none"] : null
      ]), rep ? h("div", { class: "stack" }, h("h4", null, "Instructions found inside documents, as reported by the model"),
        rep.length ? ul(rep.map(function (x) { return [codeOr(x.source_doc), ": ", x.summary ? String(x.summary) : ""]; }), "tight small") : muted("The model reported none.")) : null);
    } else {
      put(sc.body, muted("No security outcome was recorded."));
    }
    out.push(sc);
    if (r.findings && typeof r.findings === "object") out.push(jsonDetails("job-findings-" + idOf(job.id), "Findings computed by the run (JSON)", r.findings));
  }

  // ---- artifacts tab
  function runArtifacts(job, out) {
    const r = job.result && typeof job.result === "object" ? job.result : null, arts = r && Array.isArray(r.artifacts) ? r.artifacts : [];
    if (!arts.length) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "file", title: jobActive(job) ? "Listed when the run finishes" : "This run produced no artifacts", text: "" })));
      return;
    }
    const a = state.jobs.artifact && state.jobs.artifact.job === job.id ? state.jobs.artifact : null;
    out.push(h("div", { class: "card" }, rowKeys(h("ul", { class: "list" }, arts.map(function (x) {
      const name = String(x.name), on = a && a.name === name;
      return h("li", { class: "clickable" + (on ? " on" : ""), onclick: function () { openArtifact(job.id, name); } }, icon("file", "muted"),
        h("span", { class: "grow" }, h("button", { type: "button", class: "rowbtn", id: "art-" + idOf(name), "data-rowbtn": "", "aria-pressed": on ? "true" : "false", onclick: function (ev) { ev.stopPropagation(); openArtifact(job.id, name); } }, name)),
        h("span", { class: "list-end num" }, isNum(x.bytes) ? fbytes(x.bytes) : ""));
    })))));
    if (!a) { out.push(h("p", { class: "view-foot" }, "Select a file to fetch it from this server. It is shown as plain text; nothing in an artifact is rendered or executed.")); return; }
    const viewer = card(h("h2", { id: "artifact-title", tabindex: "-1" }, code(a.name)),
      h("div", { class: "row" }, a.text !== undefined ? copyBtn(function () { return a.text; }, "Artifact text") : null,
        iconBtn("x", "Close artifact", function () { state.jobs.artifact = null; ui.runs.panelKey = null; renderRunPanel(state.jobs.detail); focusLater(document.getElementById("art-" + idOf(a.name))); }, { cls: "sm" })));
    if (a.loading) put(viewer.body, loading("Loading artifact…"));
    else if (a.error) put(viewer.body, errorBox("Could not load " + a.name + ": " + a.error, function () { openArtifact(a.job, a.name); }));
    else put(viewer.body, muted(fint(a.text.length) + " characters, shown as plain text."), a.text.length ? pre(clip(a.text), "tall") : muted("This artifact is empty."));
    out.push(viewer);
  }
  async function openArtifact(jobId, name) {
    const J = state.jobs;
    J.artifact = { job: jobId, name: name, loading: true };
    renderRunPanel(J.detail);
    try {
      const text = await api("/api/jobs/" + encodeURIComponent(jobId) + "/artifacts/" + encodeURIComponent(name), { as: "text" });
      if (!J.artifact || J.artifact.job !== jobId || J.artifact.name !== name) return;
      J.artifact = { job: jobId, name: name, text: String(text) };
    } catch (err) {
      if (isAuth(err) || !J.artifact || J.artifact.job !== jobId || J.artifact.name !== name) return;
      J.artifact = { job: jobId, name: name, error: errText(err) };
    }
    if (state.view === "runs") { renderRunPanel(J.detail); focusLater(document.getElementById("artifact-title")); }
  }
