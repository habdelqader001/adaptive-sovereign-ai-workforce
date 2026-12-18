  // ============================================================ published versions
  // The gateway on this computer asks GitHub which versions exist, accepts only those signed by the
  // app's publisher, and copies the chosen one to the Spark over the connection it already has. The
  // Spark needs no account and no key for that. Installing goes through the same plan, confirmation,
  // backup and undo as every update (27-update.js); going back is installing an earlier version.
  function gwVersions() { const v = gw.info && gw.info.releases; return v && typeof v === "object" ? v : {}; }
  function gwSparkVersion() { const s = gwVersions().spark; return s && s.version ? String(s.version) : null; }
  // Do Sparks get this computer's own folder? Yes where somebody works on the app in it, or where no published version is known.
  function gwFolderUpdates() { const v = gwVersions(); return !gwHas("releases") || !v.latest || !!(v.dashboard && v.dashboard.working_copy); }
  function versionNewer(a, b) {
    const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
    for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
    return false;
  }
  // A published version newer than what the connected Spark runs, or null. A Spark with a copy of somebody's working folder is left in peace.
  function gwNewVersion() {
    const v = gwVersions(), on = gwSparkVersion(), u = gwUpdateHint();
    if (!gwCanUpdate() || !v.latest || !u || !u.possible) return null;
    if (on) return versionNewer(v.latest, on) ? String(v.latest) : null;
    return v.dashboard && v.dashboard.working_copy ? null : String(v.latest);
  }
  // The Mac app replaces itself with newer versions (gateway/appupdate.py); null when the dashboard does not run from it.
  function gwMacApp() { const a = gw.info && gw.info.app_update; return a && a.app ? a : null; }
  function gwMacAppWords(a) {
    if (!a.can) return a.why_not || "It does not update itself.";
    if (a.state === "downloading") return "Downloading version " + (a.available || "") + "…";
    if (a.state === "installing") return "Restarting as version " + (a.ready || a.available || "") + "…";
    if (a.state === "failed" && a.error) return a.error;
    if (a.state === "ready" && a.ready) return "Version " + a.ready + " is ready. " + (a.auto ? "It is put in place once the dashboard has not been used for ten minutes." : "");
    if (a.available) return "Version " + a.available + " is out." + (a.auto ? " It is downloaded by itself." : "");
    return a.auto ? "Up to date. It updates itself." : "Up to date.";
  }
  function gwDashboardFact() {
    const d = gwVersions().dashboard, a = gwMacApp();
    if (a) return ["Mac app version", h("span", { class: "stack" }, h("span", null, a.version || "unknown"), h("span", { class: "xs muted" }, gwMacAppWords(a)))];
    if (!gwHas("releases") || !d) return null;
    return ["Dashboard version", h("span", { class: "stack" }, h("span", null, d.version || "unknown"),
      d.working_copy ? h("span", { class: "xs muted" }, "runs from your working copy of the project") : d.behind ? h("span", { class: "xs muted" }, "version " + gwVersions().latest + " is out") : null)];
  }
  async function gwVersionsOpen(opener) {
    if (!gwHas("releases") || gw.busy) return;
    gw.busy = true;
    if (opener && opener.nodeType) lock(opener, true);
    let data = null;
    try { data = await gwCall("/gateway/releases", {}, 30000); }
    catch (err) { notify("error", gwErr(err)); }
    finally { gw.busy = false; if (opener && opener.nodeType) lock(opener, false); }
    if (data) gwVersionsDialog(data);
  }
  function gwVersionsDialog(first) {
    const box = h("div", { class: "stack g3", id: "versions-body" }), msg = h("p", { class: "form-msg", role: "alert", id: "versions-msg" });
    const check = btn("Check now", null, { icon: "refresh", cls: "ghost", id: "versions-check" }), close = btn("Close", function () { d.close(); }, { id: "versions-close" });
    let data = first;
    function install(version) { return function (b) { d.close(); gwUpdateOpen(b, version); }; }
    function row(item, i) {
      const here = gwSparkVersion(), on = here === item.version, back = here && versionNewer(here, item.version), can = gwCanUpdate() && !on;
      return h("li", { class: "ver" },
        h("div", { class: "ver-head" }, h("strong", { class: "num" }, item.version), i === 0 ? st("info", "Newest") : null, on ? st("ok", "On " + gwSparkName()) : null,
          item.created ? h("span", { class: "xs muted" }, timeEl(item.created, true)) : null,
          can ? btn(back ? "Go back to this…" : "Install…", install(item.version), { cls: "sm" + (i === 0 && !back ? " primary" : ""), id: "version-" + item.version.replace(/\./g, "-") }) : null),
        item.notes && item.notes.length ? (i === 0 || item.notes.length < 3 ? ul(item.notes.map(String), "tight small") : details("ver-" + item.version, "What changed (" + item.notes.length + ")", function () { return ul(item.notes.map(String), "tight small"); }, false)) : null);
    }
    function draw() {
      const items = Array.isArray(data.items) ? data.items : [], dash = data.dashboard || {}, conn = gwConn().state === "connected";
      const mac = data.mac_app && data.mac_app.app ? data.mac_app : null, macBusy = mac && (mac.state === "downloading" || mac.state === "installing");
      const macNow = mac && mac.can && mac.available && !macBusy ? btn((mac.state === "ready" ? "Restart as version " : "Update the app to ") + mac.available, null, { cls: "sm primary", id: "versions-app" }) : null;
      if (macNow) macNow.addEventListener("click", async function () {
        if (locked(macNow)) return;
        lock(macNow, true); msg.textContent = "";
        try {
          const r = await gwCall("/gateway/app-update/now", {}, 30000);
          notify("info", r.next === "installing" ? "The app is restarting as version " + mac.available + ". This page finds it again by itself."
            : "Version " + mac.available + " of the app is downloading. The app restarts as that version when it is ready.");
          d.close(); setTimeout(gwRefresh, 4000);
        } catch (err) { msg.textContent = gwErr(err); lock(macNow, false); }
      });
      const macAuto = h("input", { type: "checkbox", id: "versions-app-auto" });
      if (mac) {
        macAuto.checked = mac.auto !== false;
        macAuto.disabled = !mac.can;
        macAuto.addEventListener("change", async function () {
          try { mac.auto = (await gwCall("/gateway/app-update/auto", { on: macAuto.checked })).auto; } catch (err) { macAuto.checked = !macAuto.checked; msg.textContent = gwErr(err); }
        });
      }
      const move = dash.behind && !(mac && mac.can) ? btn("Update the dashboard to " + data.latest, null, { cls: "sm", id: "versions-dashboard" }) : null;
      if (move) move.addEventListener("click", async function () {
        if (locked(move)) return;
        lock(move, true); msg.textContent = "";
        try { await gwCall("/gateway/releases/dashboard", { version: data.latest }, 180000); notify("info", "The dashboard is starting again as version " + data.latest + ". This page reloads by itself."); d.close(); setTimeout(gwRefresh, 2500); }
        catch (err) { msg.textContent = gwErr(err); lock(move, false); }
      });
      const auto = h("input", { type: "checkbox", id: "versions-auto" });
      auto.checked = data.auto !== false;
      auto.addEventListener("change", async function () {
        try { data.auto = (await gwCall("/gateway/releases/auto", { on: auto.checked })).auto; } catch (err) { auto.checked = !auto.checked; msg.textContent = gwErr(err); }
      });
      put(box, [
        data.trusted === false ? callout("warn", h("p", null, h("strong", null, "This copy of the dashboard accepts no published version. "), "It does not carry the publisher's signing key.")) : null,
        data.error && data.trusted !== false ? callout("warn", h("p", null, h("strong", null, "The last check did not work. "), String(data.error) + (items.length ? " The versions below are the ones known from before." : ""))) : null,
        (data.refused || []).length ? callout("bad", [h("p", null, h("strong", null, "Not offered, because it could not be trusted:")), ul(data.refused.map(function (r) { return String(r.why); }), "tight small")]) : null,
        kv([["On " + (conn ? gwSparkName() : "the Spark"), !conn ? h("span", { class: "muted" }, "not connected") : gwSparkVersion() ? "version " + gwSparkVersion() : h("span", { class: "muted" }, gwUpdateHint() ? "not a published version" : "being compared…")],
          mac ? ["This Mac app", h("span", { class: "stack" }, h("span", { class: "row wrap" }, h("span", null, "version " + (mac.version || "unknown")), macNow), h("span", { class: "xs muted" }, gwMacAppWords(mac)))]
            : ["This dashboard", h("span", { class: "row wrap" }, h("span", null, "version " + (dash.version || "unknown") + (dash.working_copy ? ", from your working copy of the project" : "")), move)]]),
        items.length ? h("ul", { class: "vers plain" }, items.map(row)) : data.error || data.trusted === false ? null : muted(data.checked ? "No version has been published yet." : "GitHub has not been asked yet. Check now does that."),
        h("label", { class: "check", for: "versions-auto" }, auto, h("span", { class: "stack" }, h("span", null, "Look for new versions by itself"),
          h("span", { class: "xs muted" }, mac ? "This computer asks GitHub every six hours. Nothing is installed on a Spark without your confirmation." : "This computer asks GitHub every six hours while the dashboard is open. Nothing is installed without your confirmation."))),
        mac ? h("label", { class: "check", for: "versions-app-auto" }, macAuto, h("span", { class: "stack" }, h("span", null, "Update the Mac app by itself"),
          h("span", { class: "xs muted" }, "A new version is downloaded and checked: signed by the publisher, the same developer, accepted by Apple. The app then restarts as that version once the dashboard has not been used for ten minutes, or when you choose Update."))) : null,
        data.checked ? h("p", { class: "xs muted" }, "Last checked ", timeEl(new Date(data.checked * 1000).toISOString(), true), ".") : null
      ]);
    }
    draw();
    const d = openDialog({ title: "Versions", cls: "wide", sub: "Published versions of the app. Only versions signed by its publisher are offered.", body: [box, msg], foot: [check, close] });
    check.addEventListener("click", async function () {
      if (locked(check)) return;
      lock(check, true); msg.textContent = "";
      try { data = await gwCall("/gateway/releases", { refresh: true }, 180000); await gwRefresh(); draw(); }
      catch (err) { msg.textContent = gwErr(err); }
      lock(check, false);
    });
    if (first.trusted !== false && !first.checked && first.auto !== false) check.click();
    return d;
  }
