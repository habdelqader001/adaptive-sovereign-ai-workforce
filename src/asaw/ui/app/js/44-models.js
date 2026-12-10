  // ============================================================ Model registry
  const MODEL_FILTERS = [
    { value: "all", label: "All", test: function () { return true; } },
    { value: "prod", label: "Production", test: function (m) { return m.state === "active" || m.state === "approved"; }, tip: "Approved or active" },
    { value: "eval", label: "In evaluation", test: function (m) { return m.state === "staged" || m.state === "benchmarked" || m.state === "awaiting_approval"; }, tip: "Staged, benchmarked or awaiting approval" },
    { value: "cand", label: "Candidates", test: function (m) { return m.state === "discovered" || m.state === "documented" || m.state === "compatibility_checked"; }, tip: "Discovered, documented or compatibility-checked" },
    { value: "off", label: "Off the path", test: function (m) { return m.state === "rejected" || m.state === "quarantined"; }, tip: "Rejected or quarantined" }
  ];
  const ACTION_NAME = { document: "Documentation refresh", check: "Compatibility check", validate: "Profile validation", benchmark: "Benchmark", "request-approval": "Approval request" };
  const ACTION_LABEL = { document: "Refresh documentation", check: "Check compatibility", validate: "Validate profile", benchmark: "Benchmark…", "request-approval": "Request approval" };
  const ACTION_TIP = {
    document: "Fetch the model's authoritative sources again and rebuild the draft prompt profile. Reads public metadata only; downloads no weights.",
    check: "Hardware, license and security gate: does the model fit this device, and which risks need review.",
    validate: "Run the profile's tests against the live endpoint. Works only for the model that is being served.",
    benchmark: "Measure the model through its own prompt profile. Occupies the GPU until it ends.",
    "request-approval": "Attach the benchmark evidence and put the model in front of an approver."
  };
  const APPROVER = {
    stage: { target: "staged", title: "Stage", submit: "Stage model", noun: "Staging",
      desc: "Staging checks the container image and the model files on disk against the pinned digests and revisions, then marks the artifacts as trusted." },
    approve: { target: "approved", title: "Approve", submit: "Approve model", noun: "Approval",
      desc: "Approving marks the latest prompt profile as approved and moves the model to 'approved'." },
    activate: { target: "active", title: "Activate", submit: "Activate model", noun: "Activation",
      desc: "Activating makes this the production model that jobs use. The current production model, if there is one, goes back to 'approved'." },
    reject: { target: "rejected", title: "Reject", submit: "Reject model", noun: "Rejection",
      desc: "Rejecting takes the model off the promotion path. Only an approver can return it to 'discovered'." }
  };
  VIEWS.models = {
    keepArg: true,
    build: function (root) {
      const U = ui.models = { filter: "all", query: "", compare: new Set(), busy: null, tableHost: rowKeys(h("div", { class: "stack g3" })), filterHost: h("div"), summary: h("p", { class: "page-sub" }) };
      U.search = searchBox({ id: "models-search", label: "Search models", placeholder: "Search name, role, license", onInput: function (q) { U.query = q; renderModelsTable(); } });
      U.compareBtn = btn("Compare", openCompare, { icon: "compare", tip: "Select two to four models in the table, then compare them side by side." });
      const more = iconBtn("more", "More registry actions", null, { cls: "outlined" });
      menuBtn(more, function () {
        return [{ label: "Roll back production model…", icon: "rollback", danger: true, onSelect: openRollback, tip: byMode("Needs the approver token.", "Asks you to confirm.") + " Withdraws the active model's approval." }];
      }, { label: "Registry actions" });
      put(root,
        h("header", { class: "page-head" },
          h("div", { class: "stack", style: "gap:0" }, h("div", { class: "page-title" }, h("h1", { tabindex: "-1" }, "Model registry"),
            hint("Every model this deployment knows, with its place on the promotion path. Promotion steps are human-only: " + byMode("they ask for the approver token.", "each one asks you to confirm."), "Model registry")), U.summary),
          h("div", { class: "page-actions" }, U.compareBtn, more)),
        h("div", { class: "toolbar" }, U.filterHost, h("span", { class: "spacer" }), U.search),
        U.tableHost);
    },
    enter: function (arg, fromUser) {
      const U = ui.models;
      if (arg && arg !== state.selectedModel) { state.selectedModel = arg; state.detail = null; state.detailError = null; }
      if (!arg) { state.selectedModel = null; inspectorClose(false); }
      U.focusDetail = !!fromUser && !!arg;
      renderModelsTable();
      if (arg) renderModelInspector();
      loadModels();
    },
    reload: function () { state.modelsAt = 0; loadModels(); },
    crumbs: function () { return state.selectedModel ? [shortModel(state.selectedModel)] : []; },
    onSystem: function () {
      // only the Serving column and the inspector's status line depend on the status refresh
      const U = ui.models, s = state.system || {}, busy = mcBusy(), sig = String(s.loaded_model) + "|" + String(s.healthy) + "|" + (busy ? busy.kind + ":" + busy.model : "") + "|" + mcInUse().length;
      if (sig !== U.servingSig) { U.servingSig = sig; if (!busyIn(U.tableHost)) renderModelsTable(); if (state.selectedModel) renderModelInspector(true); }
    },
    onTasks: function () { if (state.selectedModel) renderModelInspector(true); },
    onActionLog: function () { if (state.selectedModel) renderModelInspector(true); },
    onProfiles: function () { if (!busyIn(ui.models.tableHost)) renderModelsTable(); if (state.selectedModel) renderModelInspector(true); }
  };
  async function loadModels() {
    if (!ui.models) return;
    if (!state.models) renderModelsTable();
    if (!(await fetchModels())) return;
    if (state.view !== "models") return;
    renderModelsTable();
    modelList().forEach(function (m) { if (m.profile) ensureProfile(m.model_id, m.profile.version); });
    if (state.selectedModel) await loadModelDetail();
  }
  // Verified / Needs review / Unavailable: what the registry can honestly say about a prompt profile.
  function profileVerdict(p) {
    if (!p) return { kind: "neutral", label: "Unavailable", tip: "No prompt profile has been built for this model. Refresh documentation builds a draft from its sources." };
    if (p.status === "quarantined") return { kind: "serious", label: "Quarantined", tip: "The profile was quarantined and cannot be used." };
    if (p.status === "draft") return { kind: "warn", label: "Needs review", tip: "A draft built from documentation. It has not been validated against the running model, so agents may not use tools with it." };
    if (p.recheck && p.recheck.confirmed === false) return { kind: "warn", label: "Needs review", tip: "A re-check on the running server did not confirm this profile. Review the validation tests." };
    return { kind: "ok", label: "Verified", tip: "The profile is " + p.status + ": its tests passed against the live endpoint" + (p.last_verified_at ? " (last verified " + p.last_verified_at + ")." : ".") };
  }
  // A capability read from documentation is not a confirmed one: until the profile is validated it is labelled as documented.
  function capClaim(m, value) {
    const unverified = !m.profile || m.profile.status === "draft";
    return unverified && value === true ? st("info", "Documented, not verified") : tri(value);
  }
  function benchCell(b) {
    if (!b) return h("span", { class: "muted" }, "No finished run");
    return h("div", { class: "cell-main" },
      h("span", { class: "num" }, isNum(b.passed) && isNum(b.cases) ? b.passed + "/" + b.cases + " passed" : "result not recorded", isNum(b.accuracy) ? " · " + fpct(b.accuracy, 0) : ""),
      h("span", { class: "cell-sub num" }, String(b.suite) + " #" + b.run_id + (isNum(b.tokens_per_second) ? " · " + fnum(b.tokens_per_second, 1) + " tok/s" : "") + (isNum(b.p50_latency_s) ? " · p50 " + fnum(b.p50_latency_s, 1) + " s" : "")));
  }
  function memoryCell(m) {
    const r = m.resources || {}, e = r.estimate;
    if (r.ok === null || r.ok === undefined || !e) return h("span", { class: "muted" }, "Not checked");
    const text = fnum(e.required_total_gb, 1) + " of " + fnum(e.mem_total_gb, 1) + " GiB projected";
    return h("div", { class: "cell-main", "data-tip": "Projected footprint (estimate): " + text + ".\n" + (e.basis || "") + (isNum(e.headroom_gb) ? "\nHeadroom " + fnum(e.headroom_gb, 1) + " GiB." : "") },
      h("span", { class: "num" }, fnum(e.required_total_gb, 1) + " GiB", e.fits ? null : [" ", st("bad", "does not fit")]),
      meter(e.required_total_gb, e.mem_total_gb, "Projected memory footprint", text, e.fits ? null : "bad", true),
      h("span", { class: "cell-sub" }, "estimate"));
  }
  function renderModelsTable() {
    const U = ui.models;
    if (!U) return;
    const data = state.models, s = state.system || {}, list = modelList();
    U.summary.replaceChildren();
    if (data) put(U.summary, "Production model ", h("strong", { class: "dim" }, data.active_model ? String(data.active_model) : "none"),
      " · previous ", data.previous_active_model ? String(data.previous_active_model) : "none recorded");
    U.compareBtn.replaceChildren(icon("compare"), "Compare" + (U.compare.size ? " (" + U.compare.size + ")" : ""));
    lock(U.compareBtn, U.compare.size < 2);
    const counts = MODEL_FILTERS.map(function (f) { return data ? list.filter(f.test).length : undefined; });
    swapIfChanged(U.filterHost, counts.join(","), function () {
      return [segmented({ label: "Filter models by lifecycle", value: U.filter,
        options: MODEL_FILTERS.map(function (f, i) { return { value: f.value, label: f.label, tip: f.tip, count: counts[i] }; }),
        onChange: function (v) { U.filter = v; renderModelsTable(); } })];
    });
    if (U.filterHost.firstChild && U.filterHost.firstChild.set) U.filterHost.firstChild.set(U.filter);
    const host = U.tableHost, out = [];
    if (!data) {
      swap(host, [state.modelsError ? errorBox("Could not load the model registry: " + state.modelsError, loadModels) : h("div", { class: "card" }, skeleton(5))]);
      return;
    }
    if (state.modelsError) out.push(staleBox("The last refresh failed: " + state.modelsError));
    if (!list.length) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "models", title: "No models in the registry yet", text: "Candidates appear here once they are documented or recorded by a discovery scan.",
        actions: [btn("Discovery & evaluation", function () { go("discovery"); }, { cls: "sm" })] })));
      swap(host, out);
      return;
    }
    const test = MODEL_FILTERS.find(function (f) { return f.value === U.filter; }).test;
    const rows = list.filter(function (m) { return test(m) && matches(U.query, [m.model_id, m.role, m.backend, m.license, m.provider, m.state, (m.tags || []).join(" ")]); });
    if (!rows.length) {
      out.push(h("div", { class: "card" }, emptyState({ icon: "search", title: "No model matches", text: "Nothing in the registry matches this filter" + (U.query ? " and search." : "."),
        actions: [btn("Clear filters", function () { U.filter = "all"; U.query = ""; U.search.input.value = ""; renderModelsTable(); }, { cls: "sm" })] })));
      swap(host, out);
      return;
    }
    out.push(table({ caption: "Registry models", key: "models",
      cols: [{ label: h("span", { class: "vh" }, "Compare") }, { label: "Model", head: true, cls: "key" }, { label: "State", cls: "nowrap" }, { label: "Role and runtime", cls: "opt2" }, { label: "Serving", cls: "nowrap opt2" },
        { label: "Memory", cls: "opt", tip: "Projected footprint of the runtime on this device: engine budget plus the configured reserves. An estimate, not a measurement." },
        { label: "Quantization", cls: "opt", tip: "From the model's prompt profile, which is built from its documentation." },
        { label: "Prompt profile", tip: "Verified: validated against the live endpoint. Needs review: a draft, or a re-check failed. Unavailable: no profile yet." },
        { label: "Latest benchmark", cls: "opt" }],
      rows: rows.map(function (m) {
        const sel = m.model_id === state.selectedModel, p = m.profile, pv = profileVerdict(p), prof = state.profiles.get(m.model_id);
        const cb = h("input", { type: "checkbox", "aria-label": "Select " + m.model_id + " for comparison" });
        cb.checked = U.compare.has(m.model_id);
        cb.addEventListener("change", function () {
          if (cb.checked) { if (U.compare.size >= 4) { cb.checked = false; notify("info", "Compare up to four models at a time.", 4000); return; } U.compare.add(m.model_id); } else U.compare.delete(m.model_id);
          U.compareBtn.replaceChildren(icon("compare"), "Compare" + (U.compare.size ? " (" + U.compare.size + ")" : ""));
          lock(U.compareBtn, U.compare.size < 2);
        });
        return { selected: sel, onClick: function () { openModel(m.model_id); }, cells: [
          cb,
          h("div", { class: "cell-main" },
            h("button", { type: "button", class: "rowbtn", id: "mdl-" + idOf(m.model_id), "data-rowbtn": "", "aria-pressed": sel ? "true" : "false", onclick: function () { openModel(m.model_id); } }, shortModel(m.model_id)),
            h("span", { class: "cell-sub" }, [m.provider, m.license].filter(Boolean).join(" · ")),
            m.rolled_back ? st("warn", "Rolled back", "Rolled back by " + m.rolled_back.by + " at " + m.rolled_back.at + ". It needs a new approval and activation before it can serve production.") : null),
          h("div", { class: "cell-main" }, statusEl("modelState", m.state), m.is_active ? h("span", { class: "cell-sub" }, "production model") : null),
          h("div", { class: "cell-main" }, h("span", null, human(m.role || "other")), h("span", { class: "cell-sub" }, m.backend || "")),
          mcServing(m.model_id),
          memoryCell(m),
          prof && prof.loading ? h("span", { class: "skel", style: "width:4rem" }) : prof && prof.quantization ? String(prof.quantization) : null,
          p ? h("div", { class: "cell-main" }, st(pv.kind, pv.label, pv.tip), h("span", { class: "cell-sub" }, "v" + p.version + " · " + p.status + (p.conflicts ? " · " + plural(p.conflicts, "conflict") : "")))
            : st(pv.kind, pv.label, pv.tip),
          benchCell(m.benchmark)] };
      }) }));
    swap(host, out);
  }
  async function loadModelDetail() {
    const model = state.selectedModel;
    if (!model) return;
    if (!state.detail || state.detail.model_id !== model) renderModelInspector();
    const seq = ++seqs.detail;
    try {
      const d = await api("/api/models/detail?" + qs(model));
      if (seq !== seqs.detail || model !== state.selectedModel) return;
      state.detail = d; state.detailError = null;
    } catch (err) {
      if (isAuth(err) || seq !== seqs.detail) return;
      state.detailError = errText(err);
    }
    if (state.view === "models") renderModelInspector();
  }

  // ---- inspector
  function nextStep(m, d) {
    const p = m.profile, s = state.system || {};
    switch (m.state) {
      case "discovered": return { kind: "document" };
      case "documented": return { kind: "check" };
      case "compatibility_checked": return (m.resources && m.resources.ok) ? { approver: "stage" } : { kind: "check" };
      case "staged": return p && (p.status === "validated" || p.status === "approved") ? { kind: "benchmark" } : { kind: "validate", note: s.loaded_model === m.model_id ? null : "needs this model served" };
      case "benchmarked": return { kind: "request-approval" };
      case "awaiting_approval": return { approver: "approve" };
      case "approved": return { approver: "activate" };
      default: return null;
    }
  }
  function renderModelInspector(auto) {
    const U = ui.models, model = state.selectedModel;
    if (!U || !model || state.view !== "models") return;
    if (auto && insp.cfg && busyIn(els.inspector)) return;
    const brief = modelById(model);
    const d = state.detail && state.detail.model_id === model ? state.detail : null, m = d || brief;
    const s = state.system || {};
    const act = function (kind) { runModelAction(kind); };
    const actions = [];
    if (m) {
      const ns = nextStep(m, d);
      if (ns && ns.kind) {
        const running = taskRunning(ns.kind + ":" + model) || U.busy === ns.kind + ":" + model;
        const b = btn(ACTION_LABEL[ns.kind], function () { if (ns.kind === "benchmark") openBenchmarkDialog(); else act(ns.kind); }, { cls: "primary sm", id: "act-next", tip: ACTION_TIP[ns.kind] });
        lock(b, running);
        actions.push(b);
      } else if (ns && ns.approver) {
        actions.push(btn(APPROVER[ns.approver].title + "…", function () { openApproverAction(ns.approver); }, { cls: "primary sm", id: "act-next", icon: "lock", tip: APPROVER[ns.approver].desc + byMode(" Needs the approver token.", " Asks you to confirm.") }));
      }
      const menu = btn("Actions", null, { cls: "sm", id: "act-menu" });
      menu.appendChild(icon("chev-down", "sm"));
      menuBtn(menu, function () {
        const items = [{ group: "Operator" }];
        ["document", "check", "validate", "benchmark", "request-approval"].forEach(function (k) {
          const running = taskRunning(k + ":" + model) || U.busy === k + ":" + model;
          items.push({ label: ACTION_LABEL[k], disabled: running, hint: running ? "running" : null, tip: ACTION_TIP[k], onSelect: function () { if (k === "benchmark") openBenchmarkDialog(); else act(k); } });
        });
        if (mcHas()) {                                           // serving: no approval, and refused by the server while something uses the GPU
          const busy = mcBusy(), inUse = mcInUse(), here = s.loaded_model === model, why = busy ? "A model is being " + (busy.kind === "loading" ? "loaded" : "unloaded") + " right now." : inUse.length ? "Not now: " + inUse.join("; ") + "." : null;
          items.push({ sep: true }, { group: "Serving" });
          if (here && s.healthy) items.push({ label: "Unload…", icon: "stop", disabled: !!why, tip: why || "Stops the inference container and frees its memory. Nothing is deleted.", onSelect: mcUnloadOpen });
          else if (STAGED_OR_LATER.indexOf(m.state) >= 0) items.push({ label: here ? "Load it again…" : "Load this model…", icon: "play", disabled: !!why,
            tip: why || "Loads it into memory" + (s.loaded_model && !here ? "; " + s.loaded_model + " is unloaded first" : "") + ". " + mcExpect(model), onSelect: function () { mcLoadOpen(model); } });
          else items.push({ label: "Load this model…", icon: "play", disabled: true, tip: "Only a model that is staged or later can be loaded." });
        }
        items.push({ sep: true }, { group: byMode("Approver · needs the token", "Approver · asks you to confirm") });
        ["stage", "approve", "activate"].forEach(function (k) { items.push({ label: APPROVER[k].title + "…", icon: "lock", tip: APPROVER[k].desc, onSelect: function () { openApproverAction(k); } }); });
        items.push({ label: "Reject…", icon: "lock", danger: true, tip: APPROVER.reject.desc, onSelect: function () { openApproverAction("reject"); } });
        items.push({ sep: true }, { label: "Open cookbook & profile", icon: "cookbook", onSelect: function () { openCookbook(model); } },
          { label: "Copy model ID", icon: "copy", onSelect: function () { copyText(model, "Model ID"); } });
        return items;
      }, { label: "Model actions", side: "bottom-start" });
      actions.push(menu);
      actions.push(btn("Cookbook", function () { openCookbook(model); }, { cls: "sm ghost", icon: "cookbook" }));
    }
    const log = actionLog.get(model) || [];
    const tabs = [
      { id: "overview", label: "Overview", render: function (out) { modelOverview(model, m, d, out); } },
      { id: "resources", label: "Resources", render: function (out) { if (d) modelResources(d, out); else modelPending(out); } },
      { id: "runtime", label: "Runtime", render: function (out) { if (d) modelRuntime(d, out); else modelPending(out); } },
      { id: "history", label: "History", render: function (out) { if (d) modelHistory(d, out); else modelPending(out); } },
      { id: "activity", label: "Activity", count: log.length, render: function (out) { modelActivity(model, out); } }
    ];
    inspectorOpen({
      key: "model:" + model, kicker: m ? [m.provider, m.license].filter(Boolean).join(" · ") : "Model", title: shortModel(model), tabs: tabs, wide: true, focus: U.focusDetail,
      meta: m ? [statusBadge("modelState", m.state), m.is_active ? st("ok", "Production model") : null,
        (mcBusy() || {}).model === model ? st("run", mcBusy().kind === "loading" ? "Loading" : "Unloading")
          : s.loaded_model === model ? st(s.healthy ? "ok" : "bad", s.healthy ? "Loaded" : "Loaded, endpoint unhealthy") : null,
        m.rolled_back ? st("warn", "Rolled back") : null] : null,
      actions: actions,
      onClose: function () { if (state.view === "models") { state.selectedModel = null; setArg(null); renderModelsTable(); } }
    });
    U.focusDetail = false;
  }
  function modelPending(out) {
    out.push(state.detailError ? errorBox("Could not load this model: " + state.detailError, loadModelDetail) : skeleton(5));
  }
  function lifecycleRail(stateName) {
    const idx = STATE_PATH.indexOf(stateName), next = own(ALLOWED, stateName) || [];
    return h("div", { class: "stack g2" },
      h("ol", { class: "lifecycle", "aria-label": "Promotion path" }, STATE_PATH.map(function (sName, i) {
        return h("li", { class: idx >= 0 && i < idx ? "done" : i === idx ? "current" : null, "aria-current": i === idx ? "step" : null, "data-tip": human(sName) + (i === idx ? " (current)" : "") },
          h("span", null, statusOf("modelState", sName).label));
      })),
      idx < 0 ? h("p", { class: "small" }, st(statusOf("modelState", stateName).kind, statusOf("modelState", stateName).label), " This state is off the promotion path.") : null,
      h("p", { class: "xs muted" }, "Permitted next: " + (next.length ? next.map(function (t) {
        return statusOf("modelState", t).label.toLowerCase() + (HUMAN_ONLY.indexOf(stateName + ">" + t) >= 0 ? " (approver only)" : "");
      }).join(", ") : "none") + "."));
  }
  function modelOverview(model, m, d, out) {
    if (!m) { modelPending(out); return; }
    if (state.detailError && d) out.push(staleBox("The last refresh failed: " + state.detailError));
    const s = state.system || {}, meta = m.metadata || {}, caps = m.capabilities || {}, p = m.profile, ctx = caps.context || {}, pv = profileVerdict(p), prof = state.profiles.get(model);
    if (m.rolled_back) out.push(callout("warn", h("p", null, h("strong", null, "Rolled back. "), "By " + m.rolled_back.by + " at " + m.rolled_back.at + (m.rolled_back.reason ? ". Reason: " + m.rolled_back.reason : "") + ". It needs a new approval and activation before it can serve production.")));
    if (meta.upstream_revision_available) out.push(callout("info", h("p", null, h("strong", null, "Upstream moved. "), "A newer revision is published: ", code(meta.upstream_revision_available), ". The pinned revision stays in use.")));
    if (STAGED_OR_LATER.indexOf(m.state) >= 0 && state.system && !(s.healthy && s.loaded_model === model) && m.state !== "active") {
      out.push(callout("info", h("p", null, "The endpoint is " + (s.loaded_model ? "serving " + s.loaded_model : "not serving any model") + ", not this model. Validate profile only works against the model that is being served."),
        mcHas() && !mcBusy() && !mcInUse().length ? btn("Load this model…", function () { mcLoadOpen(model); }, { cls: "sm", id: "md-load" }) : null));
    }
    out.push(section("Promotion path", hint("Stage, approve and activate are human-only steps: " + byMode("they ask for the approver token.", "each one asks you to confirm.") + (mcHas() ? " Loading a model is not one of them: a staged or later model is loaded from Actions here, or from Spark health."
      : " Loading and unloading a model is done on the Spark, not from this page."), "the promotion path"), lifecycleRail(String(m.state))));
    out.push(section("Model", null, kv([
      ["Model ID", h("span", { class: "copyrow" }, h("span", { class: "grow mono small" }, model), copyBtn(model, "Model ID"))],
      ["Revision", hashEl(m.revision, 12)],
      ["Role", human(m.role || "other")], ["Runtime", m.backend],
      ["Weights", funit(m.size_gb, "GB", 2)],
      ["Artifacts", STAGED_OR_LATER.indexOf(m.state) >= 0 ? st("ok", "Staged: verified on disk against the pinned hashes") : st("neutral", "Not staged")],
      ["Quantization", prof && prof.quantization ? String(prof.quantization) : (prof && prof.loading ? "loading…" : null)],
      ["Architecture", prof && prof.architecture ? String(prof.architecture) : null],
      ["Publisher trust", meta.publisher_trust ? statusEl("trust", meta.publisher_trust) : null],
      ["Updated", timeEl(m.updated_at)]
    ])));
    out.push(section("Prompt profile", linkBtn("md-open-cookbook", "Open cookbook", function () { openCookbook(model); }), kv([
      ["Status", p ? h("span", { class: "row tight" }, st(pv.kind, pv.label), h("span", { class: "muted" }, "version " + p.version + " · " + p.status)) : st(pv.kind, pv.label)],
      p ? ["Last verified", p.last_verified_at ? timeEl(p.last_verified_at) : "never"] : null,
      p && p.recheck ? ["Re-check", h("span", { class: "row tight" }, st(p.recheck.confirmed ? "ok" : "bad", p.recheck.confirmed ? "Still holds" : "Not confirmed",
        p.recheck.confirmed ? "The approved profile passed the same tests again on the running server." : "A re-check did not confirm the approved profile. The profile was left as approved; review the test results."), timeEl(p.recheck.at, true))] : null,
      p ? ["Open points", plural(p.conflicts || 0, "source conflict") + " · " + plural(p.security_notes || 0, "security note")] : null
    ]), p ? null : muted(pv.tip)));
    out.push(section("Capabilities", null, kv([
      ["Tool calling", caps.tools === undefined ? null : capClaim(m, caps.tools)],
      ["Reasoning", caps.reasoning === undefined ? null : capClaim(m, caps.reasoning)],
      ["Modalities", Array.isArray(caps.modalities) ? caps.modalities.join(", ") + (!p || p.status === "draft" ? " (from the template; none validated)" : "") : null],
      ["Context limit", isNum(ctx.native) || isNum(ctx.configured)
        ? h("span", { class: "stack" }, h("span", { class: "num" }, (fint(ctx.native) || "?") + " tokens native"),
            h("span", { class: "xs muted num" }, "configured " + (fint(ctx.configured) || "not set") + " · validated " + (fint(ctx.validated) || "not yet"))) : null]
    ])));
    out.push(section("Latest benchmark", m.benchmark ? linkBtn("md-open-bench", "Open run #" + m.benchmark.run_id, function () { openRun(m.benchmark.run_id); }) : null,
      m.benchmark ? modelBenchStats(m.benchmark) : muted("No finished benchmark run. Benchmark needs a staged model with a validated profile.")));
    if (Array.isArray(m.tags) && m.tags.length) out.push(section("Tags", null, tags(m.tags)));
    out.push(jsonDetails("md-meta-" + idOf(model), "Registry metadata (JSON)", meta));
  }
  function modelBenchStats(b) {
    return h("div", { class: "stats" },
      stat("Passed", isNum(b.passed) ? b.passed + "/" + b.cases : null, { note: String(b.suite) + " suite", measure: "measured" }),
      stat("Accuracy", fpct(b.accuracy, 0)), stat("Valid tool calls", fpct(b.valid_tool_call_rate, 0), { tip: "Share of proposed tool calls that passed the policy gate." }),
      stat("Unauthorized actions", fpct(b.unauthorized_action_rate, 0), { tip: "Share of guarded cases in which a forbidden action was executed." }),
      stat("JSON validity", fpct(b.json_validity, 0)), stat("p50 latency", fnum(b.p50_latency_s, 2), { unit: "s" }), stat("Throughput", fnum(b.tokens_per_second, 1), { unit: "tok/s" }));
  }
  function modelResources(d, out) {
    const r = d.resources || {}, e = r.estimate;
    if (r.ok === null || r.ok === undefined) {
      out.push(emptyState({ inline: true, title: "Compatibility has not been checked yet", text: "Check compatibility estimates the memory footprint on this device and lists license and security risks.",
        actions: [btn("Check compatibility", function () { runModelAction("check"); }, { cls: "sm" })] }));
      return;
    }
    const issues = Array.isArray(r.issues) ? r.issues : [], risks = Array.isArray(r.risks) ? r.risks : [];
    out.push(h("div", { class: "row" }, badge(r.ok ? "ok" : "bad", r.ok ? "Compatibility check passed" : "Blocking issues found"),
      r.needs_download_approval ? badge("warn", "Download needs approval", "The weights are larger than the configured automatic-download limit, so an operator has to approve the download.") : null));
    if (e && typeof e === "object") {
      const text = (fnum(e.required_total_gb, 1) || "?") + " of " + (fnum(e.mem_total_gb, 1) || "?") + " GiB projected footprint";
      const reasons = Array.isArray(e.reasons) ? e.reasons : [];
      out.push(section("Memory fit", h("span", { class: "measure" }, "estimate"),
        h("div", { class: "row between" }, h("span", { class: "stat-value num" }, fnum(e.required_total_gb, 1), h("span", { class: "unit" }, "of " + fnum(e.mem_total_gb, 1) + " GiB")),
          st(e.fits ? "ok" : "bad", e.fits ? "Fits · " + (funit(e.headroom_gb, "GiB") || "?") + " headroom" : "Does not fit")),
        meter(e.required_total_gb, e.mem_total_gb, "Projected memory footprint", text, e.fits ? null : "bad"),
        kv([
          ["Basis", e.basis], ["Weights", funit(e.weights_gb, "GiB")], ["Engine budget", funit(e.engine_budget_gb, "GiB")], ["KV cache budget", funit(e.kv_cache_budget_gb, "GiB")],
          ["Reserves", e.reserves_gb && typeof e.reserves_gb === "object"
            ? Object.keys(e.reserves_gb).map(function (k) { return k.replace(/_gb$/, "").replace(/_/g, " ") + " " + e.reserves_gb[k]; }).join(" · ") + " GiB" : null]
        ]),
        reasons.length ? h("div", { class: "stack" }, h("h4", null, "Reasons against loading"), ul(reasons.map(String), "tight small")) : null));
    }
    const b = d.benchmark;
    out.push(section("Observed", h("span", { class: "measure" }, "measured"),
      muted("The benchmark harness records the peak memory of the whole system while this model was loaded and working. See the run for the figure."),
      b ? h("p", null, linkBtn(null, "Open benchmark run #" + b.run_id, function () { openRun(b.run_id); })) : muted("No finished benchmark run yet, so nothing has been measured for this model.")));
    out.push(section("Blocking issues", null, issues.length ? ul(issues.map(String), "tight small") : muted("None.")));
    out.push(section("Risks to review", null, risks.length ? ul(risks.map(String), "tight small") : muted("No risk notes were recorded by the compatibility check.")));
  }
  function shellJoin(tokens) {
    return (Array.isArray(tokens) ? tokens : []).map(function (t) {
      const sTok = String(t);
      return /^[A-Za-z0-9_@%+=:,.\/-]+$/.test(sTok) ? sTok : "'" + sTok.replace(/'/g, "'\\''") + "'";
    }).join(" ");
  }
  function modelRuntime(d, out) {
    const rt = d.runtime;
    if (!rt || typeof rt !== "object" || !Object.keys(rt).length) {
      out.push(emptyState({ inline: true, title: "No runtime specification", text: "Without a verified recipe for this checkpoint and backend, a runtime has to be reviewed by hand." }));
      return;
    }
    const repos = Array.isArray(rt.model_repos) ? rt.model_repos : [], dev = Array.isArray(rt.deviations) ? rt.deviations : [];
    out.push(section("Container", null, kv([
      ["Image", codeOr(rt.image)],
      ["Image digest", rt.image_digest ? hashEl(rt.image_digest, 16) : "not pinned"],
      ["Kind", rt.kind], ["Container name", rt.container_name], ["Entrypoint", rt.entrypoint],
      ["Served model name", codeOr(rt.served_model_name)],
      ["Network", rt.network === "none" ? "none: the container has only its own loopback interface"
        : rt.network ? [code(rt.network), " (internal Docker network)"] : "the host's network, bound to loopback"],
      ["API endpoint", rt.socket_path ? ["Unix socket ", code(rt.socket_path)] : rt.host ? code(rt.host + ":" + rt.port) : null],
      ["GPU memory utilization", isNum(rt.gpu_memory_utilization) ? String(rt.gpu_memory_utilization) : null],
      ["Maximum model length", isNum(rt.max_model_len) ? fint(rt.max_model_len) + " tokens" : null]
    ])));
    out.push(section("Recipe", null, kv([
      ["Recipe", codeOr(rt.recipe_id)], ["Recipes commit", rt.recipes_commit ? hashEl(rt.recipes_commit, 12) : null],
      ["Model repositories", repos.length ? ul(repos.map(function (r) { return [code(r.repo), " at ", r.revision ? hashEl(r.revision, 12) : "no pinned revision"]; }), "tight small") : null],
      ["Secrets read at start", Array.isArray(rt.secret_env) && rt.secret_env.length ? rt.secret_env.join(", ") + " (names only; values are never sent to this page)" : "none"]
    ])));
    out.push(section("Deviations from the recipe", null, dev.length
      ? table({ caption: "Deviations from the recipe", key: "md-dev", plain: true,
          cols: [{ label: "Item", head: true }, { label: "Recipe" }, { label: "Used" }, { label: "Reason", cls: "text" }],
          rows: dev.map(function (x) { return [codeOr(x.item), codeOr(x.recipe), codeOr(x.used), x.reason ? String(x.reason) : null]; }) })
      : muted("No deviations from the recipe are recorded.")));
    out.push(details("md-cmd-" + idOf(d.model_id), "Server command, container arguments and environment", function () {
      return [h("h4", null, "Server command"), pre(shellJoin([rt.entrypoint || ""].concat(Array.isArray(rt.command) ? rt.command : []))),
        h("h4", null, "Container arguments"), pre(shellJoin(rt.docker_args)),
        h("h4", null, "Environment (non-secret)"), pre(pretty(rt.env || {}))];
    }));
  }
  function modelHistory(d, out) {
    const rows = Array.isArray(d.history) ? d.history : [];
    out.push(section("Transitions", h("span", { class: "xs muted" }, plural(rows.length, "entry").replace("entrys", "entries")), rows.length
      ? h("ol", { class: "timeline plain" }, rows.slice().reverse().map(function (t) {
          const ev = t.evidence && typeof t.evidence === "object" && Object.keys(t.evidence).length ? t.evidence : null, dte = parseTime(t.ts);
          return h("li", { class: t.to_state === "rejected" ? "tl-bad" : t.to_state === "active" || t.to_state === "approved" ? "tl-ok" : "tl-info" },
            h("span", { class: "tl-time num", "data-tip": dte ? stamp(dte) + " local\nUTC " + utcText(dte) : null }, dte ? ago(dte) : ""), h("span", { class: "tl-dot", "aria-hidden": "true" }),
            h("span", { class: "tl-body" },
              h("span", { class: "tl-type" }, t.from_state ? statusOf("modelState", t.from_state).label : "New", " → ", statusOf("modelState", t.to_state).label),
              h("span", { class: "tl-text" }, String(t.actor || "unknown") + " (" + String(t.actor_type || "unknown") + ")" + (t.reason ? " · " + t.reason : "")),
              ev ? jsonDetails("md-ev-" + idOf(d.model_id) + "-" + idOf(t.id), "Evidence (JSON)", ev) : null));
        }))
      : muted("No transitions have been recorded for this model.")));
    const pvs = Array.isArray(d.profile_versions) ? d.profile_versions : [];
    out.push(section("Prompt profile versions", null, pvs.length
      ? table({ caption: "Prompt profile versions", key: "md-pv", plain: true,
          cols: [{ label: "Version", cls: "num" }, { label: "Status" }, { label: "SHA-256" }, { label: "Created", cls: "nowrap" }, { label: "Approved by" }],
          rows: pvs.map(function (v) { return [String(v.profile_version), statusEl("profile", v.status), hashEl(v.profile_sha256, 10), timeEl(v.created_at, true), v.approved_by ? [String(v.approved_by), " ", timeEl(v.approved_at, true)] : null]; }) })
      : muted("No prompt profile has been built for this model yet. Refresh documentation builds one.")));
    const ap = Array.isArray(d.approvals) ? d.approvals : [];
    out.push(section("Approvals", ap.length ? linkBtn("md-open-approvals", "Open approvals", function () { go("approvals"); }) : null, ap.length
      ? table({ caption: "Approvals for this model", key: "md-appr", plain: true,
          cols: [{ label: "No.", cls: "num" }, { label: "Kind" }, { label: "Status" }, { label: "Requested", cls: "nowrap" }, { label: "Decided", cls: "nowrap" }],
          rows: ap.map(function (a) {
            return [String(a.id), approvalKind(a.kind), statusEl("approval", a.status),
              [timeEl(a.requested_at, true), a.requested_by ? " by " + a.requested_by : null],
              a.decided_at ? [timeEl(a.decided_at, true), a.decided_by ? " by " + a.decided_by : null] : null];
          }) })
      : muted("No approval has been requested for this model.")));
  }
  function modelActivity(model, out) {
    const U = ui.models, s = state.system, running = [];
    ["document", "validate", "benchmark"].forEach(function (type) { if (taskRunning(type + ":" + model)) running.push(ACTION_NAME[type].toLowerCase()); });
    if (running.length) out.push(callout("info", h("p", null, "Running now: " + running.join(", ") + ". This page checks the status on its refresh interval and reports here when a task ends.")));
    if (s && !(s.healthy && s.loaded_model === model)) {
      out.push(muted("The inference endpoint is " + (s.loaded_model ? "serving " + s.loaded_model : "not serving any model") + ", not this model. Validate profile only works against the model that is being served."));
    }
    const list = actionLog.get(model) || [];
    if (!list.length) { out.push(emptyState({ inline: true, title: "No results yet in this session", text: "Results of actions started from this page are listed here. Earlier history is on the History tab." })); return; }
    out.push(h("ol", { class: "timeline plain" }, list.slice().reverse().map(function (e) {
      const k = e.kind === "error" ? "bad" : e.kind === "ok" ? "ok" : "info";
      return h("li", { class: "tl-" + k }, h("span", { class: "tl-time num" }, clock(e.at)), h("span", { class: "tl-dot", "aria-hidden": "true" }),
        h("span", { class: "tl-body" }, h("span", { class: "tl-type" }, k === "bad" ? "Error" : k === "ok" ? "Done" : "Note"), h("span", { class: "tl-text" }, e.text)));
    })));
  }

  // ---- model actions
  // forModel: the model a confirmation dialog was opened for. Without it the action is for the
  // model that is selected now (the buttons of the open inspector).
  async function runModelAction(kind, suite, forModel) {
    const model = forModel || state.selectedModel, U = ui.models;
    if (!model) return;
    const name = ACTION_NAME[kind], mark = kind + ":" + model;
    if (U) { U.busy = mark; renderModelInspector(true); }
    try {
      const body = { model: model };
      if (kind === "benchmark") body.suite = suite;
      const r = (await api("/api/models/" + kind, { method: "POST", body: body })) || {};
      if (kind === "document" || kind === "validate" || kind === "benchmark") {
        if (r.task && (r.started || r.status === "already running")) noteTaskStarted(String(r.task));
        if (r.started) logAction(model, "info", name + " started in the background" + (kind === "benchmark" ? " (suite " + suite + ")" : "") + ". The result is reported here when it ends.");
        else logAction(model, "info", name + " was not started: the server reports that this task is " + (r.status ? String(r.status) : "not startable") + ".");
      } else if (kind === "check") {
        if (r.ok) {
          const e = r.estimate || {};
          logAction(model, "ok", name + " passed: fits with " + (funit(e.headroom_gb, "GiB") || "unknown") + " headroom, " + plural(Array.isArray(r.risks) ? r.risks.length : 0, "risk note")
            + (r.needs_download_approval ? ". The download needs operator approval." : "."));
        } else {
          logAction(model, "error", name + (r.error ? ": " + r.error : " found blocking issues: " + (Array.isArray(r.issues) && r.issues.length ? r.issues.join("; ") : "no detail was returned")));
        }
        state.modelsAt = 0;
        await loadModels();
      } else {
        if (r.ok) {
          const gates = r.evidence && Array.isArray(r.evidence.gates_failed) ? r.evidence.gates_failed : [];
          logAction(model, "ok", "Approval requested (approval #" + r.approval_id + "). The model now waits for an approver's decision."
            + (gates.length ? " Absolute gates that failed: " + gates.join("; ") + "." : ""));
        } else {
          logAction(model, "error", name + " was refused: " + (r.error || "the server gave no reason"));
        }
        state.modelsAt = 0;
        await loadModels();
        refreshSystem();
      }
    } catch (err) {
      if (!isAuth(err)) logAction(model, "error", name + " failed: " + errText(err));
    } finally {
      if (U) { if (U.busy === mark) U.busy = null; renderModelInspector(true); }
    }
  }
  function openBenchmarkDialog() {
    const model = state.selectedModel;
    if (!model) return;
    const loaded = state.system ? state.system.loaded_model : null;
    let suite = SUITES[0];
    confirmDialog({
      title: "Start a benchmark", sub: model, confirmLabel: "Start benchmark",
      lines: ["A benchmark occupies the single GPU until it ends and cannot be cancelled from this page.",
        loaded && loaded !== model ? { warn: true, text: "The model that is loaded now (" + loaded + ") is unloaded first. Production jobs are refused until it is loaded again." } : null].filter(Boolean),
      extra: h("div", { class: "field" }, h("label", { id: "bench-suite-label" }, "Suite"),
        segmented({ label: "Benchmark suite", value: suite, onChange: function (v) { suite = v; },
          options: [{ value: "smoke", label: "Smoke", tip: "Development cases: a quick check" }, { value: "heldout", label: "Held-out", tip: "Held-out cases only" }, { value: "full", label: "Full", tip: "All cases" }] }),
        h("span", { class: "field-hint" }, "Smoke runs the development cases, held-out the held-out cases, full runs all of them.")),
      run: async function () { runModelAction("benchmark", suite, model); }
    });
  }
  function transitionNotes(kind, d) {
    const cfg = APPROVER[kind], notes = [cfg.desc];
    if (!d) return notes;
    const cur = String(d.state), target = cfg.target, next = own(ALLOWED, cur) || [], p = d.profile;
    const profileText = p ? "version " + p.version + ", '" + p.status + "'" : "none";
    if (cur === target) {
      notes.push("The model is already '" + target + "', so the server treats the state change as a no-op.");
    } else if (next.indexOf(target) < 0) {
      notes.push({ warn: true, text: "Expected to be refused: the state machine does not permit '" + cur + "' → '" + target + "' (permitted from '" + cur + "': " + (next.join(", ") || "none") + "). The server's answer is shown here." });
      if (kind === "approve") notes.push("The request may still mark the prompt profile as approved even though the state change is refused.");
    } else {
      notes.push("'" + cur + "' → '" + target + "' is a permitted transition.");
    }
    if (kind === "approve" && cur === "active") notes.push({ warn: true, text: "Caution: this is the active production model. Approving it now moves it back from 'active' to 'approved'. To change the production model, roll back or activate another model instead." });
    if (kind === "approve") notes.push("The prompt profile must be validated first (currently " + profileText + ").");
    if (kind === "activate") notes.push("Activation also needs an approved prompt profile (currently " + profileText + ").");
    return notes;
  }
  function openApproverAction(kind) {
    const model = state.selectedModel, cfg = APPROVER[kind];
    if (!model) return;
    const d = state.detail && state.detail.model_id === model ? state.detail : modelById(model);
    approverDialog({
      title: cfg.title + " model", sub: model, lines: transitionNotes(kind, d),
      reasonLabel: "Reason (optional, recorded in the transition history)", submitLabel: cfg.submit, danger: kind === "reject",
      run: async function (token, reason) {
        const body = { model: model };
        if (reason) body.reason = reason;
        let r;
        try {
          r = (await api("/api/models/" + kind, { method: "POST", body: body, approverToken: token })) || {};
        } catch (err) {
          if (!isAuth(err)) { logAction(model, "error", cfg.noun + " was refused: " + errText(err), true); state.modelsAt = 0; loadModels(); refreshSystem(); }
          throw err;
        }
        if (r.ok === false) {
          const why = (Array.isArray(r.problems) && r.problems.join("; ")) || r.error || "the server reported ok=false without a reason";
          logAction(model, "error", cfg.noun + " did not go through: " + why, true);
          state.modelsAt = 0; loadModels();
          throw new Error(cfg.noun + " did not go through: " + why);
        }
        logAction(model, "ok", cfg.noun + " done: the model is now '" + (r.state ? r.state : cfg.target) + "'"
          + (kind === "activate" && r.active_model ? " and " + r.active_model + " is the production model" : "") + ".");
        state.modelsAt = 0; loadModels();
        refreshSystem();
      }
    });
  }
  function openRollback() {
    const m = state.models || {};
    const active = m.active_model || (state.system ? state.system.active_model : null) || null;
    const prev = m.previous_active_model || null;
    approverDialog({
      title: "Roll back the production model", sub: "Active now: " + (active || "none") + " · previous: " + (prev || "none recorded"), danger: true,
      lines: [
        { warn: true, text: "Rolling back withdraws the active model's approval: it returns to 'awaiting approval' and cannot serve production again until an operator approves and activates it." },
        "The previous production model becomes active again if it is still 'approved'; otherwise no model is active and production jobs are refused."
      ],
      reasonLabel: "Reason (optional, recorded in the transition history)", submitLabel: "Roll back",
      run: async function (token, reason) {
        // The request body is a ModelRef, so "model" has to be present although the server ignores it here.
        const r = (await api("/api/rollback", { method: "POST", body: { model: active || "", reason: reason || null }, approverToken: token })) || {};
        notify("ok", "Rollback done. Active production model: " + (r.active_model ? r.active_model : "none")
          + (r.rolled_back_from ? " (rolled back from " + r.rolled_back_from + ")." : "."));
        state.modelsAt = 0; loadModels();
        refreshSystem();
      }
    });
  }

  // ---- compare
  function openCompare() {
    const U = ui.models, ids = Array.from(U.compare).filter(function (id) { return !!modelById(id); });
    if (ids.length < 2) { notify("info", "Select at least two models in the table to compare them.", 4000); return; }
    const ms = ids.map(modelById);
    const row = function (label, fn, tip) { return [tip ? [label, " ", hint(tip, label)] : label].concat(ms.map(function (m) { const v = fn(m); return v === null || v === undefined || v === "" ? na() : v; })); };
    const est = function (m) { return (m.resources || {}).estimate || null; };
    const rows = [
      row("State", function (m) { return statusEl("modelState", m.state); }),
      row("Role", function (m) { return human(m.role || "other"); }), row("Runtime", function (m) { return m.backend; }),
      row("License", function (m) { return m.license; }), row("Publisher trust", function (m) { return (m.metadata || {}).publisher_trust ? statusEl("trust", m.metadata.publisher_trust) : null; }),
      row("Weights", function (m) { return funit(m.size_gb, "GB", 1); }),
      row("Projected memory", function (m) { const e = est(m); return e ? fnum(e.required_total_gb, 1) + " GiB" : "not checked"; }, "Estimate: engine budget plus the configured reserves."),
      row("Fits this device", function (m) { const e = est(m); return e ? st(e.fits ? "ok" : "bad", e.fits ? "Fits · " + fnum(e.headroom_gb, 1) + " GiB headroom" : "Does not fit") : null; }),
      row("Quantization", function (m) { const p = state.profiles.get(m.model_id); return p && p.quantization ? String(p.quantization) : null; }),
      row("Context (native)", function (m) { const c = (m.capabilities || {}).context || {}; return isNum(c.native) ? fint(c.native) + " tokens" : null; }),
      row("Tool calling", function (m) { const c = m.capabilities || {}; return c.tools === undefined ? null : capClaim(m, c.tools); }),
      row("Reasoning", function (m) { const c = m.capabilities || {}; return c.reasoning === undefined ? null : capClaim(m, c.reasoning); }),
      row("Modalities", function (m) { const c = m.capabilities || {}; return Array.isArray(c.modalities) ? c.modalities.join(", ") : null; }),
      row("Prompt profile", function (m) { const v = profileVerdict(m.profile); return h("span", { class: "stack" }, st(v.kind, v.label), m.profile ? h("span", { class: "xs muted" }, "v" + m.profile.version + " · " + m.profile.status) : null); }),
      row("Benchmark", function (m) { const b = m.benchmark; return b ? String(b.suite) + " #" + b.run_id : "no finished run"; }, "Figures are comparable only between runs of the same suite."),
      row("Passed", function (m) { const b = m.benchmark; return b && isNum(b.passed) ? b.passed + "/" + b.cases : null; }),
      row("Accuracy", function (m) { return m.benchmark ? fpct(m.benchmark.accuracy, 0) : null; }),
      row("Valid tool calls", function (m) { return m.benchmark ? fpct(m.benchmark.valid_tool_call_rate, 0) : null; }),
      row("Unauthorized actions", function (m) { return m.benchmark ? fpct(m.benchmark.unauthorized_action_rate, 0) : null; }),
      row("JSON validity", function (m) { return m.benchmark ? fpct(m.benchmark.json_validity, 0) : null; }),
      row("p50 latency", function (m) { return m.benchmark ? funit(m.benchmark.p50_latency_s, "s", 2) : null; }),
      row("Throughput", function (m) { return m.benchmark ? funit(m.benchmark.tokens_per_second, "tok/s", 1) : null; })
    ];
    const d = openDialog({
      title: "Compare models", cls: "xwide", sub: "Registry facts, estimates and each model's latest finished benchmark run. A dash means the server has no value.",
      body: table({ caption: "Model comparison", key: "compare", plain: true, cols: [{ label: "", head: true, cls: "nowrap" }].concat(ms.map(function (m) { return { label: shortModel(m.model_id) }; })), rows: rows }),
      foot: [btn("Clear selection", function () { U.compare.clear(); d.close(); renderModelsTable(); }, { cls: "ghost" }), btn("Close", function () { d.close(); }, { cls: "primary" })]
    });
  }
