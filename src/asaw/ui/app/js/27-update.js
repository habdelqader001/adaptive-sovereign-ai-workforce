  // ============================================================ updating the app on the connected Spark
  // The project folder on this computer is the source of truth. The gateway compares it with the Spark
  // (reading only), lists what would change, and after the confirmation here copies the files, restarts
  // the app's API on the Spark and checks that it answers; a failed update puts the previous files back.
  // The model stays loaded. This is only there when the gateway on this computer serves the page.
  function gwCanUpdate() { return state.mode === "gateway" && gwHas("update") && gwConn().state === "connected"; }
  // What the gateway found the last time it compared: {available, changes, build_here, build_spark, possible}, or null.
  function gwUpdateHint() { const u = gw.info && gw.info.update; return u && typeof u === "object" ? u : null; }
  // A Spark that runs a published version is not "behind" this computer's folder: see 28-versions.js for what it is told.
  function gwUpdateWaiting() { const u = gwUpdateHint(); return !!(gwCanUpdate() && u && u.available && u.possible !== false && gwFolderUpdates() && !gwSparkVersion()); }
  function gwUpdateLabel() {
    const u = gwUpdateHint();
    return u && u.available ? plural(u.changes, "file") + " differ" + (u.changes === 1 ? "s" : "") + " from this computer" : u && u.possible ? "same as this computer" : null;
  }
  // `version`: a published version. Without one it is this computer's own copy of the app, where that is what Sparks get.
  async function gwUpdateOpen(opener, version) {
    if (!gwCanUpdate() || gw.busy) return;
    if (!version && !gwFolderUpdates()) { gwVersionsOpen(opener); return; }
    gw.busy = true;
    if (opener && opener.nodeType) lock(opener, true);
    let plan = null;
    try { plan = await gwCall("/gateway/update/check", version ? { version: version } : {}, version ? 180000 : 90000); }
    catch (err) { notify("error", gwErr(err)); }
    finally { gw.busy = false; if (opener && opener.nodeType) lock(opener, false); }
    if (plan) { gwRefresh(); gwUpdateDialog(plan); }
  }
  function gwUpdateFiles(plan) {
    const rows = [];
    (plan.put || []).forEach(function (f) {
      rows.push(h("li", null, st(f.why === "new" ? "info" : "ok", f.why === "new" ? "New" : "Replaced"),
        h("span", { class: "upd-name" }, h("span", { class: "mono xs break" }, String(f.name)),
          f.edited ? st("warn", "changed on the Spark", "This file is not what the last copy left on the Spark. Its version there is kept in the copy made before the update.") : null),
        h("span", { class: "xs muted num upd-size" }, fsize(f.size))));
    });
    (plan.remove || []).forEach(function (name) {
      rows.push(h("li", null, st("neutral", "Removed"), h("span", { class: "upd-name" }, h("span", { class: "mono xs break" }, String(name))), h("span", { class: "xs muted upd-size" }, plan.release ? "not part of version " + plan.release : "no longer on this computer")));
    });
    const more = (plan.put_count || 0) + (plan.remove_count || 0) - rows.length;
    if (more > 0) rows.push(h("li", null, h("span"), h("span", { class: "xs muted" }, "and " + more + " more")));
    return h("ul", { class: "upd-files plain" }, rows);
  }
  function gwUpdateDialog(plan) {
    const sp = plan.spark || {}, name = sp.name || gwSparkName(), who = sp.user || "your account", build = plan.build || {};
    const blockers = Array.isArray(plan.blockers) ? plan.blockers : [], busy = Array.isArray(plan.busy) ? plan.busy : [];
    const rel = plan.release ? String(plan.release) : "";
    const where = rel ? "Version " + rel + ", checked on " + (plan.computer || "this computer") + ", to " + (plan.resolved || plan.path) + " on " + name + ", as " + who + "." : "From " + (plan.source || "this computer") + " on " + (plan.computer || "this computer") + " to " + (plan.resolved || plan.path) + " on " + name + ", as " + who + ".";
    if (plan.nothing && !blockers.length) {
      const last = plan.last || {};
      const d0 = openDialog({ title: rel ? name + " already has version " + rel : name + " is up to date", sub: where,
        body: [callout("ok", [h("p", null, h("strong", null, "Nothing to update. "), "The app on " + name + " is " + (rel ? "exactly version " + rel : "the same as on this computer") + ": " + plural(plan.same || 0, "file") + (build.here && !rel ? ", version " + build.here : "") + "."),
          last.updated_at ? h("p", { class: "small" }, "Last updated ", timeEl(last.updated_at, true), last.updated_from ? " from " + last.updated_from : "", ".") : null]),
          plan.left_count ? muted(plural(plan.left_count, "file") + " inside the app's folders " + (plan.left_count === 1 ? "is" : "are") + " only on the Spark and " + (plan.left_count === 1 ? "stays" : "stay") + " there: " + (plan.left || []).slice(0, 6).join(", ") + (plan.left_count > 6 ? " and more" : "") + ".") : null],
        foot: [btn("Close", function () { d0.close(); }, { cls: "primary", id: "gw-update-close" })] });
      return d0;
    }
    const msg = h("p", { class: "form-msg", role: "alert", id: "gw-update-msg" });
    const force = busy.length ? h("input", { type: "checkbox", id: "gw-update-force" }) : null;
    const go2 = btn(rel ? (plan.older ? "Go back to " : "Install ") + rel : "Update " + name, null, { cls: "primary", icon: "upload", id: "gw-update-go" });
    const cancel = btn("Cancel", function () { d.close(); }, { cls: "ghost" });
    const again = btn("Check again", function () { d.close(); gwUpdateOpen(null, rel || undefined); }, { icon: "refresh", cls: "ghost" });
    lock(go2, blockers.length > 0);
    const total = (plan.put_count || 0) + (plan.remove_count || 0);
    const lu = plan.last_update, luWhen = lu && isNum(lu.finished) ? timeEl(new Date(lu.finished * 1000).toISOString(), true) : null;
    const body = [
      blockers.length ? callout("bad", [h("p", null, h("strong", null, "The update cannot start yet. ")), ul(blockers.map(String), "tight small")]) : null,
      // an update that ended badly while nobody was watching (the page was closed, or the gateway was restarted)
      lu && lu.done && lu.ok === false ? callout("warn", h("p", null, h("strong", null, "The last update of " + name + " did not go through"), luWhen ? [" (", luWhen, ")"] : null, ": " + String(lu.error || "no reason was written down") + (lu.rolled_back ? " It was undone." : "")))
        : lu && !lu.done && !(plan.blockers || []).length ? callout("warn", h("p", null, h("strong", null, "An earlier update of " + name + " was interrupted before it finished. "), "The files below are what still differs; updating again completes it.")) : null,
      h("p", null, h("strong", null, plural(total, "file") + (total === 1 ? " differs" : " differ") + (rel ? " from version " + rel + ". " : " from this computer's copy. ")),
        plural(plan.same || 0, "file") + (plan.same === 1 ? " is" : " are") + " the same" + (plan.size ? "; " + plan.size + " are copied" : "") + ".",
        build.here && !rel ? h("span", { class: "xs muted" }, " Version here " + build.here + (build.spark ? ", on the Spark " + build.spark : "") + ".") : null),
      details("gw-update-files", "The files (" + total + ")", function () { return gwUpdateFiles(plan); }, total <= 14),
      (plan.notes || []).map(function (n) { return callout(n.kind === "warn" ? "warn" : "info", h("p", null, String(n.text))); }),
      h("div", { class: "stack g1" }, h("span", { class: "sub-label" }, "What will be done, in this order"),
        h("ol", { class: "plan-steps" }, (plan.steps || []).map(function (st2) { return h("li", null, h("strong", null, String(st2.title)), h("span", { class: "small" }, String(st2.detail || ""))); }))),
      h("div", { class: "stack g1" }, h("span", { class: "sub-label" }, "What stays as it is"), ul((plan.keeps || []).map(String), "tight small")),
      busy.length ? callout("warn", [h("p", null, h("strong", null, "Something is running on " + name + ": "), busy.join(", ") + ". The restart of the API ends it."),
        h("label", { class: "check", for: "gw-update-force" }, force, h("span", null, "Stop it and update anyway"))]) : null,
      plan.api_running && plan.answered === false ? callout("info", h("p", null, "The app on " + name + " did not say what is running, so a run in progress may be cut off. The update asks again before it changes anything.")) : null,
      plan.api_running === false ? callout("info", h("p", null, "The app's API is not running on " + name + " right now. The update starts it.")) : null,
      msg];
    const d = openDialog({ title: rel ? (plan.older ? "Go back to version " + rel + " on " + name + "?" : "Install version " + rel + " on " + name + "?") : "Update " + name + "?", cls: "wide", sub: where, body: body, foot: [cancel, again, go2] });
    focusLater(cancel);                  // the safe choice has the focus; updating takes a deliberate step
    go2.addEventListener("click", async function () {
      if (locked(go2)) return;
      if (busy.length && !force.checked) { msg.textContent = "Tick \"Stop it and update anyway\", or wait until it has finished and check again."; force.focus(); return; }
      lock(go2, true); msg.textContent = "";
      try { await gwCall("/gateway/update/start", { plan: plan.plan, force: !!(force && force.checked) }, 90000); d.close(); await gwRefresh(); }
      catch (err) { msg.textContent = gwErr(err); lock(go2, false); }
    });
    return d;
  }
  // The screen while an update runs. The gateway reports the step the Spark is at.
  function gwUpdating() {
    const c = gwConn(), up = c.update || {}, steps = Array.isArray(up.steps) ? up.steps : [], order = steps.map(function (s2) { return s2.id; }), at = order.indexOf(up.current);
    return [h("ol", { class: "gw-steps plain" }, steps.map(function (s2, i) {
        const done = at > i, now = at === i;
        return h("li", { class: done ? "done" : now ? "current" : null, "aria-current": now ? "step" : null },
          icon(done ? "check" : now ? "st-running" : "dot", now ? "spin" : null),
          h("span", { class: "stack" }, h("span", null, String(s2.title)), now && up.note ? h("span", { class: "xs muted" }, String(up.note)) : null));
      })),
      muted([plural(up.files || 0, "file") + (up.size ? " (" + up.size + ")" : "") + (up.removed ? ", " + up.removed + " removed" : "") + ". ",
        up.pip ? "The Python packages are installed again, which can take a few minutes. " : "This usually takes under a minute. ",
        "The model stays loaded. If a step fails, the previous files are put back. The dashboard opens again by itself; this page may be closed meanwhile."]),
      h("div", { class: "row" }, btn("Stop waiting", function () { gwSwitch(); }, { cls: "ghost sm", id: "gw-update-leave",
        tip: "The update goes on on the Spark all the same. Connect to it again to see how it ended." }))];
  }
  // Once back in the app: say how the update ended, once.
  function gwUpdateResult() {
    const r = gw.info && gw.info.last_update;
    if (!r || !state.token || gw.updateShown === r.id) return;
    gw.updateShown = r.id;
    gwCall("/gateway/update/seen", {}).catch(function () { /* it is forgotten after an hour either way */ });
    if (r.ok) {
      notify("ok", (r.name || "The Spark") + (r.version ? " now runs version " + r.version + ": " : " was updated: ") + plural(r.files || 0, "file") + " copied" + (r.removed ? ", " + r.removed + " removed" : "") + ". Its API restarted and answers; the model was left as it was.", 15000);
      refreshSystem(); viewHook("reload");
      return;
    }
    gwUpdateFailed(r);
  }
  function gwUpdateFailedParts(r) {
    const name = r.name || gwSparkName();
    return [callout(r.rolled_back || r.changed === false ? "warn" : "bad", [h("p", null, h("strong", null, r.rolled_back ? "The update was undone. " : r.changed === false ? "Nothing was changed. " : "The update did not finish. "), String(r.message || "")),
        r.rolled_back ? h("p", null, name + " has the files it had before" + (r.api_running === false ? ", but its API is not running." : " and runs that version.")) : null,
        r.unknown ? h("p", null, "The gateway lost sight of the update before it ended. It runs on the Spark by itself and undoes itself if a step fails; Update this Spark shows what differs now.") : null]),
      Array.isArray(r.output) && r.output.length ? h("div", { class: "stack g1" }, h("span", { class: "sub-label" }, "What the Spark printed"), pre(r.output.join("\n"), "logtail")) : null,
      r.kept_in ? muted(["What this update wrote down, and the copy of the files from before it, are on the Spark in ", code(String(r.kept_in)), "."]) : null];
  }
  function gwUpdateFailed(r) {
    const name = r.name || gwSparkName();
    const d = openDialog({ title: "The update of " + name + " did not go through", cls: "wide", body: gwUpdateFailedParts(r),
      foot: [btn("Close", function () { d.close(); }, { cls: "ghost" }), gwCanUpdate() ? btn("Update this Spark…", function () { d.close(); gwUpdateOpen(null); }, { icon: "upload", id: "gw-update-again" }) : null] });
    return d;
  }
  // A row for the health page, and a button where the page says "this Spark runs an earlier version".
  function gwUpdateFact() {
    if (!(state.mode === "gateway" && gwHas("update"))) return null;
    const u = gwUpdateHint();
    const text = !u ? h("span", { class: "muted" }, "being compared with this computer…") : u.possible === false ? h("span", { class: "muted" }, "cannot be compared from this computer")
      : u.possible === null || u.possible === undefined ? h("span", { class: "muted" }, "could not be compared just now")
        : u.available ? st("warn", plural(u.changes, "file") + (u.changes === 1 ? " differs" : " differ"), "The app on the Spark is not the same as this computer's copy. Update this Spark shows the files.")
          : st("ok", "Same as this computer");
    const when = u && u.checked ? ["checked ", timeEl(new Date(u.checked * 1000).toISOString(), true)] : null;
    const more = !u || !u.possible ? null : u.available ? ["from this computer's copy", when ? " · " : null, when] : [u.build_here ? "version " + u.build_here : null, u.build_here && when ? " · " : null, when];
    return ["App version", h("span", { class: "stack" }, text, more ? h("span", { class: "xs muted" }, more) : null)];
  }
  function gwUpdateButton(id, primary) {
    return gwCanUpdate() ? btn("Update this Spark…", function (b) { gwUpdateOpen(b); }, { cls: "sm" + (primary ? " primary" : ""), icon: "upload", id: id,
      tip: "Shows what differs between this computer's copy of the app and " + gwSparkName() + ", then copies it and restarts the API there. The model stays loaded." }) : null;
  }
