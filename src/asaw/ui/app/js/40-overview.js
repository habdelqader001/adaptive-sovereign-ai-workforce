  // ============================================================ Overview
  // Answers four questions at a glance: what is active, what needs attention, which models are
  // available, and whether the Spark is healthy. Everything here comes from /api/system,
  // /api/models and /api/jobs; figures the server does not report are shown as unavailable.
  VIEWS.overview = {
    build: function (root) {
      const U = ui.overview = { body: h("div", { class: "stack g4" }), jobsRunning: null };
      put(root,
        pageHead({ title: "Overview", info: "Status figures refresh on the interval set in Preferences while this page is visible. Nothing is refreshed in a background tab.",
          actions: [btn("New run", function () { go("runs"); openNewRun(); }, { cls: "primary", icon: "play" })] }),
        U.body);
    },
    enter: function () {
      renderOverview(false);
      loadOverview();
      if (!state.systemAt || Date.now() - state.systemAt.getTime() > 3000) refreshSystem(); else scheduleSystem();
    },
    reload: function () { state.modelsAt = 0; loadOverview(); },
    onSystem: function () {
      const U = ui.overview, s = state.system || {};
      renderOverview(true);
      // the job list is only asked for again when the number of live jobs changed or something is running
      if (s.jobs_running !== U.jobsRunning || s.jobs_running > 0) {
        U.jobsRunning = s.jobs_running;
        fetchJobList().then(function (ok) { if (ok && state.view === "overview") renderOverview(true); });
      }
    },
    onTasks: function () { renderOverview(true); },
    onUpdateHint: function () { renderOverview(true); }
  };
  async function loadOverview() {
    await Promise.all([fetchModels(30000), fetchJobList()]);
    if (state.token && state.view === "overview") {
      if (state.system) ui.overview.jobsRunning = state.system.jobs_running;
      renderOverview(true);
    }
  }
  // What needs a person. Each item is a real condition reported by the server, never a guess.
  function attentionItems(s) {
    const items = [], c = s.container, running = !!(c && c.running), lv = memoryLevel(s), busy = mcBusy();
    if (busy) {
      items.push({ kind: "run", text: busy.kind === "loading" ? (busy.model || "The model") + " is loading. " + mcExpect(busy.model) + " Runs started now wait for it."
        : (busy.model || "The model") + " is being unloaded.", action: ["Spark health", function () { go("health"); }] });
    } else if (running && !s.healthy) items.push({ kind: "bad", text: "The inference container is running but its endpoint does not answer.", action: ["Spark health", function () { go("health"); }] });
    if (lv.level !== "ok") items.push({ kind: lv.level === "bad" ? "bad" : "warn", text: "Memory: " + lv.word.toLowerCase() + ". " + lv.text, action: ["Spark health", function () { go("health"); }] });
    if (!s.active_model) {
      items.push({ kind: "warn", text: "No production model is active. Jobs are refused until an approver activates an approved model.", action: ["Model registry", function () { go("models"); }] });
    } else if (busy) {
      /* said above */
    } else if (!running) {
      if (mcHas()) {
        const inUse = mcInUse();
        items.push({ kind: "warn", text: "The production model is not loaded. The next run loads it by itself, which adds the loading time to that run. " + mcExpect(),
          action: inUse.length ? ["Spark health", function () { go("health"); }] : ["Load it now", function (b) { mcLoadOpen(null, b); }], id: "ov-load" });
      } else {
        // one Update button is enough: when the item about the differing files is shown as well, that one carries it
        items.push({ kind: "warn", text: "The production model is not loaded. A run loads it by itself. This Spark runs an earlier version of the app, which has no Load button; "
          + (gwCanUpdate() ? "updating it adds one." : "to load it now, run scripts/start.sh --model on the Spark."),
          action: gwUpdateWaiting() ? null : gwCanUpdate() ? ["Update this Spark…", function (b) { gwUpdateOpen(b); }] : ["Spark health", function () { go("health"); }] });
      }
    } else if (s.loaded_model && s.loaded_model !== s.active_model) {
      items.push({ kind: "warn", text: "The endpoint serves " + s.loaded_model + ", not the active production model " + s.active_model + ". The next run loads the production model back by itself.",
        action: ["Spark health", function () { go("health"); }] });
    }
    if (gwNewVersion()) {
      items.push({ kind: "info", text: "Version " + gwNewVersion() + " of the app is out. " + (gwSparkVersion() ? gwSparkName() + " runs " + gwSparkVersion() + "." : gwSparkName() + " does not run a published version yet."),
        action: ["Versions…", function (b) { gwVersionsOpen(b); }], id: "ov-version" });
    } else if (gwUpdateWaiting()) {
      const u = gwUpdateHint();
      items.push({ kind: "info", text: "The app on " + gwSparkName() + " is not the same as this computer's copy: " + plural(u.changes, "file") + (u.changes === 1 ? " differs" : " differ") + ". Updating copies them and restarts the API; the model stays loaded.",
        action: ["Update this Spark…", function (b) { gwUpdateOpen(b); }], id: "ov-update" });
    }
    if (s.pending_approvals > 0) {
      items.push({ kind: "wait", text: plural(s.pending_approvals, "approval") + (s.pending_approvals === 1 ? " waits" : " wait") + " for an approver's decision.", action: ["Review", function () { go("approvals"); }] });
    }
    const bg = s.background_tasks && typeof s.background_tasks === "object" ? s.background_tasks : {};
    Object.keys(bg).forEach(function (key) {
      const t = bg[key] || {};
      if (t.status === "failed") items.push({ kind: "bad", text: compact(describeTask(key, t).text, 280), action: null });
    });
    modelList().forEach(function (m) {
      if (m.rolled_back) items.push({ kind: "warn", text: m.model_id + " was rolled back and needs a new approval and activation before it can serve production.", action: ["Open", function () { openModel(m.model_id); }] });
      if (m.profile && m.profile.recheck && m.profile.recheck.confirmed === false) {
        items.push({ kind: "warn", text: "A re-check did not confirm the approved prompt profile of " + m.model_id + ".", action: ["Cookbook", function () { openCookbook(m.model_id); }] });
      }
      if (m.metadata && m.metadata.upstream_revision_available) {
        items.push({ kind: "info", text: "Upstream published a newer revision of " + m.model_id + ". The pinned revision stays in use.", action: ["Open", function () { openModel(m.model_id); }] });
      }
    });
    return items;
  }
  // Suggested next steps, derived from registry states. Promotion steps stay with the approver.
  function nextSteps(s) {
    const steps = [], list = modelList();
    const ready = list.filter(function (m) { return m.state === "compatibility_checked" && m.resources && m.resources.ok; });
    if (ready.length) steps.push({ text: plural(ready.length, "candidate") + " passed the compatibility check. Staging one needs an approver.", action: ["Review candidates", function () { go("discovery"); }] });
    list.filter(function (m) { return m.state === "benchmarked"; }).forEach(function (m) {
      steps.push({ text: shortModel(m.model_id) + " is benchmarked. Request approval to put its evidence in front of an approver.", action: ["Open", function () { openModel(m.model_id); }] });
    });
    list.filter(function (m) { return m.state === "approved"; }).forEach(function (m) {
      steps.push({ text: shortModel(m.model_id) + " is approved but not the production model.", action: ["Open", function () { openModel(m.model_id); }] });
    });
    if (state.jobs.list && !state.jobs.list.length && s.active_model) steps.push({ text: "No runs yet. Run the built-in example to watch the workforce end to end.", action: ["New run", function () { go("runs"); openNewRun(); }] });
    return steps.slice(0, 4);
  }
  function attentionCard(s) {
    const items = attentionItems(s), steps = nextSteps(s);
    const rowOf = function (it, kind) {
      return h("li", null, st(kind, ""), h("span", { class: "grow small" }, it.text),
        it.action ? h("span", { class: "list-end" }, btn(it.action[0], it.action[1], { cls: "sm", id: it.id || null })) : null);
    };
    const c = card(h("h2", null, "Needs attention", items.length ? [" ", h("span", { class: "count attn" }, String(items.length), h("span", { class: "vh" }, items.length === 1 ? " item" : " items"))] : null));
    c.body.className = "card-body flush";
    if (!items.length) {
      put(c.body, h("ul", { class: "list attn-list" }, h("li", null, st("ok", ""), h("span", { class: "grow small dim" }, "Nothing needs your attention."))));
    } else {
      put(c.body, h("ul", { class: "list attn-list" }, items.map(function (it) { return rowOf(it, it.kind); })));
    }
    if (steps.length) {
      put(c.body, h("div", { class: "card-sub" }, "Next steps"),
        h("ul", { class: "list attn-list" }, steps.map(function (it) { return h("li", null, icon("arrow-right", "sm muted"), h("span", { class: "grow small" }, it.text), h("span", { class: "list-end" }, btn(it.action[0], it.action[1], { cls: "sm ghost" }))); })));
    }
    return c;
  }
  function productionCard(s) {
    const active = s.active_model, m = active ? modelById(active) : null;
    const c = card("Production model", active ? badge("ok", "Active") : badge("warn", "None active"));
    c.classList.add("col-4");
    if (!active) {
      put(c.body, emptyState({ inline: true, title: "No production model", text: "Jobs cannot run until an approver approves and activates a model.",
        actions: [btn("Open model registry", function () { go("models"); }, { cls: "sm" })] }));
      return c;
    }
    const loaded = s.loaded_model === active, p = m ? m.profile : null, b = m ? m.benchmark : null, busy = mcBusy();
    put(c.body,
      h("div", { class: "stack" },
        linkBtn("ov-open-active", String(active), function () { openModel(active); }, { class: "linkbtn quiet big-link" }),
        h("div", { class: "row" }, busy && busy.model === active ? st("run", busy.kind === "loading" ? "Loading…" : "Unloading…")
          : loaded ? (s.healthy ? st("ok", "Loaded · endpoint healthy") : st("bad", "Loaded · endpoint not healthy")) : st("warn", "Not loaded"),
          !loaded && !busy && mcHas() && !mcInUse().length ? btn("Load", function (b2) { mcLoadOpen(null, b2); }, { cls: "sm", icon: "play", id: "ov-prod-load", tip: "Load the production model now. " + mcExpect() }) : null)),
      kv([
        m ? ["Role", human(m.role || "other")] : null,
        m ? ["Runtime", m.backend] : null,
        ["Prompt profile", p ? h("span", { class: "row tight" }, "v" + p.version, statusEl("profile", p.status),
          p.recheck ? st(p.recheck.confirmed ? "ok" : "bad", p.recheck.confirmed ? "re-check passed" : "re-check failed") : null)
          : (m ? "none" : null)],
        ["Latest benchmark", b ? linkBtn("ov-open-bench", String(b.suite) + " #" + b.run_id + " · " + (isNum(b.passed) ? b.passed + "/" + b.cases : "?") + (isNum(b.tokens_per_second) ? " · " + fnum(b.tokens_per_second, 1) + " tok/s" : ""),
          function () { openRun(b.run_id); }) : (m ? "no finished run" : null)]
      ]));
    return c;
  }
  function activityCard(s) {
    const J = state.jobs, list = J.list || [], active = list.filter(jobActive);
    const running = runningTasks();
    const c = card("Activity", btn("Agent workspace", function () { openWorkspace(active.length ? active[0].id : null); }, { cls: "sm ghost", icon: "workspace" }));
    c.classList.add("col-4");
    c.body.className = "card-body flush";
    const rows = [];
    active.forEach(function (j) {
      rows.push(h("li", { class: "clickable", onclick: function () { openWorkspace(j.id); } }, statusEl("job", j.status),
        h("span", { class: "grow" }, h("button", { type: "button", class: "rowbtn trunc", onclick: function (ev) { ev.stopPropagation(); openWorkspace(j.id); } }, j.id), h("span", { class: "list-sub trunc" }, j.objective ? compact(j.objective, 90) : "")),
        h("span", { class: "list-end num" }, j.started_at ? between(j.started_at) : "queued")));
    });
    running.forEach(function (key) {
      const t = tasks.seen.get(key) || {};
      rows.push(h("li", null, st("run", "Task"), h("span", { class: "grow" }, h("span", { class: "list-title trunc" }, taskLabel(key))),
        h("span", { class: "list-end num" }, t.started_at ? between(t.started_at) : "")));
    });
    if (!rows.length) {
      const jobsKnown = isNum(s.jobs_running);
      rows.push(h("li", null, st("idle", ""), h("span", { class: "grow small dim" },
        jobsKnown && s.jobs_running > 0 ? plural(s.jobs_running, "run") + " queued or running." : "No run or background task is in progress.")));
      const last = list.find(function (j) { return !jobActive(j); });
      if (last) {
        rows.push(h("li", { class: "clickable", onclick: function () { openJob(last.id); } }, statusEl("job", last.status),
          h("span", { class: "grow" }, h("button", { type: "button", class: "rowbtn trunc", onclick: function (ev) { ev.stopPropagation(); openJob(last.id); } }, "Last run " + last.id),
            h("span", { class: "list-sub trunc" }, last.objective ? compact(last.objective, 90) : "")),
          h("span", { class: "list-end" }, timeEl(last.finished_at || last.created_at, true))));
      }
    }
    put(c.body, h("ul", { class: "list" }, rows));
    if (J.error && !J.list) put(c.body, h("div", { class: "card-pad" }, errorBox("Could not load the runs: " + J.error, loadOverview)));
    return c;
  }
  function sparkCard(s) {
    const hl = sparkHealth(), mem = s.memory || {}, total = mem.MemTotal, used = s.memory_used_gb, lv = memoryLevel(s);
    const c = card("DGX Spark", badge(hl.level === "ok" ? "ok" : hl.level === "warn" ? "warn" : hl.level === "bad" ? "bad" : "neutral", hl.word, hl.text));
    c.classList.add("col-4");
    if (!isNum(total) || total <= 0 || !isNum(used)) {
      put(c.body, muted("The server did not report memory figures."));
    } else {
      const text = fnum(used, 1) + " of " + fnum(total, 1) + " GiB used (" + fnum(used / total * 100, 0) + "%)";
      const hist = state.history.map(function (x) { return x.used; });
      put(c.body,
        h("div", { class: "row between nowrap" },
          stat("Unified memory", [fnum(used, 1), h("span", { class: "unit" }, "/ " + fnum(total, 1) + " GiB")], { big: true, measure: "measured",
            tip: "The GPU and CPU share one memory pool on this device, so this figure is also the GPU memory. Read from /proc/meminfo on the Spark." }),
          h("div", { class: "stack", style: "align-items:flex-end" },
            sparkline(hist, { w: 110, h: 30, min: 0, max: total, label: "Memory used during this session: " + plural(hist.length, "sample") + ", now " + fnum(used, 1) + " GiB" }),
            h("span", { class: "xs muted" }, "this session"))),
        meter(used, total, "Unified memory in use", text, lv.level));
    }
    put(c.body, h("div", { class: "stats" },
      stat("Inference container", isNum(s.engine_memory_gb) ? fnum(s.engine_memory_gb, 1) : null, { unit: "GiB", measure: isNum(s.engine_memory_gb) ? "measured" : null,
        note: isNum(s.engine_memory_gb) ? null : "not running", tip: "Memory of the model container as counted by the container runtime. GPU allocations made through the driver are not included in this figure." }),
      stat("GPU power", isNum(s.gpu_power_w) ? fnum(s.gpu_power_w, 1) : null, { unit: "W", measure: isNum(s.gpu_power_w) ? "measured" : null, note: isNum(s.gpu_power_w) ? null : "not reported",
        tip: "GPU rail only, instantaneous reading from nvidia-smi. Not whole-system power." }),
      stat("Disk free", isNum(s.disk_free_gb) ? fnum(s.disk_free_gb, 0) : null, { unit: "GiB", tip: "Free space on the volume that holds this deployment." })));
    return c;
  }
  function overviewModelsCard(s) {
    const rich = modelList(), list = rich.length ? rich : (Array.isArray(s.models) ? s.models : []);
    const c = card("Models", btn("Model registry", function () { go("models"); }, { cls: "sm ghost", icon: "arrow-right" }));
    c.classList.add("col-7");
    c.body.className = "card-body flush";
    if (!list.length) {
      put(c.body, emptyState({ icon: "models", title: "No models registered yet", text: "Candidates appear once they are documented or recorded by a discovery scan.",
        actions: [btn("Discovery & evaluation", function () { go("discovery"); }, { cls: "sm" })] }));
      return c;
    }
    put(c.body, rowKeys(table({ caption: "Models in the registry", key: "ov-models", bare: true,
      cols: [{ label: "Model", head: true, cls: "key" }, { label: "State", cls: "nowrap" }, { label: "Role" }, { label: "Runtime" }, { label: "Size", cls: "num" }, { label: "Serving", cls: "nowrap" }],
      rows: list.map(function (m) {
        return { onClick: function () { openModel(m.model_id); }, cells: [
          h("div", { class: "cell-main" }, h("button", { type: "button", class: "rowbtn", id: "ov-m-" + idOf(m.model_id), "data-rowbtn": "", onclick: function () { openModel(m.model_id); } }, shortModel(m.model_id)),
            h("span", { class: "cell-sub" }, String(m.model_id).split("/")[0])),
          statusEl("modelState", m.state), human(m.role || "other"), m.backend, funit(m.size_gb, "GB", 1),
          mcServing(m.model_id)] };
      }) })));
    return c;
  }
  function recentRunsCard() {
    const J = state.jobs;
    const c = card("Recent runs", btn("All runs", function () { go("runs"); }, { cls: "sm ghost", icon: "arrow-right" }));
    c.classList.add("col-5");
    c.body.className = "card-body flush";
    if (!J.list) { put(c.body, J.error ? h("div", { class: "card-pad" }, errorBox("Could not load the runs: " + J.error, loadOverview)) : skeleton(4)); return c; }
    if (!J.list.length) {
      put(c.body, emptyState({ icon: "runs", title: "No runs yet", text: "Run the built-in example or submit your own objective.", actions: [btn("New run", function () { go("runs"); openNewRun(); }, { cls: "sm primary" })] }));
      return c;
    }
    put(c.body, rowKeys(h("ul", { class: "list" }, J.list.slice(0, 6).map(function (j) {
      const s = statusOf("job", j.status);
      return h("li", { class: "clickable", onclick: function () { openJob(j.id); } },
        h("span", { "data-tip": s.label }, st(s.kind, "")),
        h("span", { class: "grow" },
          h("button", { type: "button", class: "rowbtn trunc", "data-rowbtn": "", onclick: function (ev) { ev.stopPropagation(); openJob(j.id); } }, j.objective ? compact(j.objective, 70) : j.id, h("span", { class: "vh" }, ", " + s.label)),
          h("span", { class: "list-sub trunc" }, j.id + (j.error ? " · " + compact(j.error, 60) : ""))),
        h("span", { class: "list-end num" }, j.started_at && j.finished_at ? h("span", null, between(j.started_at, j.finished_at)) : null, timeEl(j.finished_at || j.created_at, true)));
    }))));
    return c;
  }
  function renderOverview(auto) {
    const U = ui.overview;
    if (!U) return;
    const body = U.body;
    if (auto && busyIn(body)) return;                // the next refresh catches up
    const s = state.system;
    if (!s) {
      swap(body, [state.systemError ? errorBox("Could not load the system status: " + state.systemError, refreshSystem)
        : h("div", { class: "grid" }, [0, 1, 2].map(function () { const c = card(null, null, skeleton(4)); c.classList.add("col-4"); return c; }))]);
      return;
    }
    const out = [];
    if (state.systemError) out.push(staleBox("The last refresh failed: " + state.systemError + " These figures are from " + (state.systemAt ? stamp(state.systemAt) : "an earlier load") + "."));
    out.push(attentionCard(s));
    out.push(h("div", { class: "grid" }, productionCard(s), activityCard(s), sparkCard(s)));
    out.push(h("div", { class: "grid" }, overviewModelsCard(s), recentRunsCard()));
    swap(body, out);
  }
