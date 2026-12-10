""""Evaluate this model": one candidate from a scan, taken from the scan to the approval request.

Two parts, with a person's decision between them:

  prepare(model)   reads its documentation and records it, checks memory, license and security
                   (what agents may do on their own), then says what the rest would do: the
                   download and its size, the review flags, the time the production model is away.
  start(model)     needs the approver (the API checks the approver token, as for Stage): downloads
                   the container image and the weights, stages them (checked against the pinned
                   digest and revision: the approver's decision, recorded as theirs), waits for runs
                   to finish, loads the model for evaluation, validates its prompt profile, runs the
                   smoke benchmark, loads the production model back and requests approval.

Approving and activating stay separate decisions in the registry. Nothing here can promote a model.
While the model is measured it holds the run lock of the workflow, so queued runs wait for it
instead of loading the production model in the middle of a benchmark.

Progress is one record per model in the kv table ("evaluation:<model>"), so the dashboard can follow
it and a restart of the API shows that it was interrupted.
"""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any, Callable

from .. import db
from ..config import settings
from ..logging_utils import get_logger, log

logger = get_logger("evaluation.onboard")
KV = "evaluation:"
GB = 1e9
PREPARED_FOR = 30 * 60          # a confirmation screen is good for half an hour; then it is looked at afresh
MODEL_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,95}/[A-Za-z0-9][A-Za-z0-9._-]{0,95}$")

PREPARE_STEPS = [("document", "Read its documentation and record it"), ("check", "Check memory, license and security")]
RUN_STEPS = [("download", "Download the container image and the weights"), ("stage", "Verify the files and stage it"),
             ("wait", "Wait until no run is using the GPU"), ("load", "Load it for evaluation"),
             ("validate", "Validate its prompt profile"), ("benchmark", "Run the smoke benchmark"),
             ("restore", "Load the production model back"), ("request", "Request your approval")]

_lock = threading.Lock()
_threads: dict[str, threading.Thread] = {}
_stops: dict[str, threading.Event] = {}
_procs: dict[str, subprocess.Popen] = {}


class Stopped(Exception):
    """The person stopped the evaluation."""


class StepFailed(Exception):
    def __init__(self, message: str, tail: list[str] | None = None) -> None:
        super().__init__(message)
        self.tail = tail or []


# ---------------------------------------------------------------------------- the record
def _key(model_id: str) -> str:
    return KV + model_id


def _live(model_id: str) -> bool:
    thread = _threads.get(model_id)
    return bool(thread and thread.is_alive())


def get(model_id: str) -> dict[str, Any] | None:
    rec = db.kv_get(_key(model_id))
    if not isinstance(rec, dict):
        return None
    if rec.get("phase") in ("preparing", "running") and not _live(model_id):
        rec = dict(rec, phase="interrupted",
                   error="The API on the Spark was restarted while this was running, so it stopped. Evaluate it again to go on: "
                         "what is done (the download, for one) is not done again.")
    return rec


def list_records() -> list[dict[str, Any]]:
    rows = db.query("SELECT key FROM kv WHERE key LIKE ? ORDER BY updated_at DESC LIMIT 20", [KV + "%"])
    return [r for r in (get(row["key"][len(KV):]) for row in rows) if r]


def _save(rec: dict[str, Any]) -> None:
    rec["updated_at"] = db.now()
    db.kv_set(_key(rec["model_id"]), rec)


def _step(rec: dict[str, Any], step_id: str, status: str, note: str = "") -> None:
    for step in rec["steps"]:
        if step["id"] == step_id:
            step["status"] = status
            if note or status in ("running", "done"):
                step["note"] = note
    if status == "running":
        rec["current"] = step_id
    _save(rec)


def _busy_elsewhere(model_id: str) -> str | None:
    for other, thread in list(_threads.items()):
        if other != model_id and thread.is_alive():
            return other
    return None


def _check_id(model_id: str) -> str:
    model_id = (model_id or "").strip()
    if not MODEL_ID.match(model_id):
        raise ValueError("Give the model as publisher/name, for example nvidia/Qwen3.6-27B-NVFP4.")
    return model_id


def _launch(model_id: str, target: Callable[..., None], *args: Any) -> None:
    stop = threading.Event()
    _stops[model_id] = stop
    thread = threading.Thread(target=target, args=(model_id, stop) + args, daemon=True, name="evaluate:" + model_id)
    _threads[model_id] = thread
    thread.start()


# ---------------------------------------------------------------------------- part 1: look (no decision needed)
def prepare(model_id: str) -> dict[str, Any]:
    """Record and check the model, then describe what the rest would do. Returns the new record."""
    model_id = _check_id(model_id)
    with _lock:
        if _live(model_id):
            raise ValueError(f"{model_id} is being evaluated already.")
        other = _busy_elsewhere(model_id)
        if other:
            raise ValueError(f"{other} is being evaluated right now. One model at a time: the GPU measures one.")
        rec = {"model_id": model_id, "phase": "preparing", "started_at": db.now(), "current": "document",
               "steps": [{"id": i, "title": t, "status": "pending", "note": ""} for i, t in PREPARE_STEPS + RUN_STEPS],
               "facts": {}, "error": "", "tail": []}
        _save(rec)
        _launch(model_id, _prepare, rec)
    return rec


def _prepare(model_id: str, stop: threading.Event, rec: dict[str, Any]) -> None:
    from .. import pipeline
    from ..model_registry import registry
    try:
        row = registry.get(model_id)
        if row and row["state"] not in ("discovered", "documented", "rejected"):
            _step(rec, "document", "done", "already in the registry as '%s'" % row["state"])
        else:
            _step(rec, "document", "running", "fetching its model card, recipe and documentation")
            doc = pipeline.document_model(model_id)
            if not doc.get("ok"):
                raise StepFailed("Its documentation could not be read: " + "; ".join(map(str, doc.get("errors") or ["no revision found"]))[:400])
            _step(rec, "document", "done", "%s sources read, profile v%s" % (doc.get("sources"), doc.get("profile_version")))
        row = registry.get(model_id)
        if row["state"] in ("documented", "compatibility_checked"):
            _step(rec, "check", "running")
            check = pipeline.check_compatibility(model_id)
            row = registry.get(model_id)
            if row["state"] == "rejected":
                raise StepFailed("The check refused it: " + "; ".join(check.get("issues") or []))
            _step(rec, "check", "done", "fits" if (check.get("estimate") or {}).get("fits") else "checked")
        else:
            if row["state"] == "rejected":
                raise StepFailed("It is rejected in the registry; a rejected model is not evaluated again.")
            _step(rec, "check", "done", "already past this step ('%s')" % row["state"])
        rec["facts"] = facts(model_id)
        blocked = rec["facts"].get("blocked")
        rec["phase"] = "blocked" if blocked else "prepared"
        rec["error"] = blocked or ""
        rec["prepared_at"] = time.time()
        _save(rec)
    except StepFailed as exc:
        _fail(rec, str(exc), exc.tail)
    except Exception as exc:                                   # reported, never swallowed
        log(logger, "evaluation_prepare_crashed", model=model_id, error=str(exc))
        _fail(rec, "%s: %s" % (type(exc).__name__, exc))


def facts(model_id: str) -> dict[str, Any]:
    """What the confirmation screen says. Reads only."""
    from ..inference import resources
    from ..inference.manager import ModelManager
    from ..model_registry import registry
    row = registry.get(model_id)
    if not row:
        return {"blocked": "It is not in the registry."}
    runtime = row["runtime"] or {}
    res = row["resources"] or {}
    out: dict[str, Any] = {"state": row["state"], "revision": row["revision"], "license": row["license"], "weights_gb": row["size_gb"],
                           "risks": list(res.get("risks") or []), "issues": list(res.get("issues") or []),
                           "estimate": res.get("estimate") or {}, "disk_free_gb": round(resources.disk_free_gb(), 1),
                           "active_model": registry.active_model()}
    if not runtime:
        out["blocked"] = ("There is no verified NVIDIA DGX Spark recipe for this checkpoint, so the gateway cannot know how to run it. "
                          "A runtime has to be written and reviewed by hand before it can be evaluated.")
        return out
    mgr = ModelManager()
    spec = mgr.spec_from_row(model_id, row["revision"], runtime)
    digest = mgr.image_digest(spec.image)
    out["image"] = {"name": spec.image, "pinned": spec.image_digest, "present": digest is not None,
                    "matches": digest is not None and (not spec.image_digest or digest == spec.image_digest)}
    repos = []
    for repo in spec.model_repos:
        have = resources.cached_revision(repo["repo"])
        repos.append({"repo": repo["repo"], "revision": repo.get("revision"), "present": bool(have) and (not repo.get("revision") or have == repo.get("revision"))})
    out["repos"] = repos
    out["download_needed"] = not out["image"]["matches"] or not all(r["present"] for r in repos)
    status = mgr.status()
    out["loaded_model"] = status.get("loaded_model") if status.get("healthy") else None
    load = db.kv_get("load_seconds:" + out["active_model"]) if out["active_model"] else None
    out["production_load_seconds"] = load
    out["jobs_running"] = len(db.query("SELECT id FROM jobs WHERE status IN ('queued','running')"))
    if out["issues"]:
        out["blocked"] = "; ".join(out["issues"])
    if row["state"] in ("awaiting_approval", "approved", "active"):
        out["blocked"] = "It is '%s' already: there is nothing left to evaluate. Approve or activate it in the Model registry." % row["state"]
    return out


# ---------------------------------------------------------------------------- part 2: the approver's decision
def start(model_id: str, actor: str, reason: str | None = None) -> dict[str, Any]:
    """Download, stage, measure and request approval. The API lets only the approver call this."""
    model_id = _check_id(model_id)
    with _lock:
        rec = get(model_id)
        if not rec or rec.get("phase") != "prepared":
            raise ValueError("Look at the model first (Evaluate), then confirm what it will do.")
        if time.time() - float(rec.get("prepared_at") or 0) > PREPARED_FOR:
            raise ValueError("What was shown is more than half an hour old. Evaluate it again to see it afresh.")
        other = _busy_elsewhere(model_id)
        if other:
            raise ValueError(f"{other} is being evaluated right now. One model at a time.")
        rec.update(phase="running", approver=actor, reason=reason or "", confirmed_at=db.now(), error="", tail=[])
        _save(rec)
        _launch(model_id, _run, rec)
    log(logger, "evaluation_started", model=model_id, actor=actor)
    return rec


def stop(model_id: str) -> bool:
    """Stop an evaluation: the running step ends, the production model is loaded back."""
    event = _stops.get(model_id)
    if not event or not _live(model_id):
        return False
    event.set()
    proc = _procs.get(model_id)
    if proc and proc.poll() is None:
        proc.terminate()
    return True


def _check_stop(stop: threading.Event) -> None:
    if stop.is_set():
        raise Stopped()


def _run(model_id: str, stop: threading.Event, rec: dict[str, Any]) -> None:
    from .. import pipeline
    from ..inference.manager import ModelManager
    from ..model_registry import registry
    from ..orchestrator import workflow
    holding = False
    before: str | None = None
    outcome: tuple[str, str, list[str] | None] | None = None   # reported only after the Spark is put back as it was
    try:
        row = registry.get(model_id)
        if row["state"] == "compatibility_checked":
            _step(rec, "download", "running", "")
            _download(model_id, stop, rec)
            _step(rec, "download", "done", "the files are on the Spark")
            _check_stop(stop)
            _step(rec, "stage", "running")
            staged = pipeline.stage_model(model_id, rec.get("approver") or "operator", "human",
                                          ("approved with its download from the dashboard" + (": " + rec["reason"] if rec.get("reason") else ""))[:300])
            if not staged.get("ok"):
                raise StepFailed("The files on the Spark do not match the pinned versions: " + "; ".join(staged.get("problems") or []))
            _step(rec, "stage", "done", "image and weights match the pinned digest and revision")
        else:
            _step(rec, "download", "done", "already staged")
            _step(rec, "stage", "done", "already '%s'" % row["state"])
        _check_stop(stop)
        _step(rec, "wait", "running", "")
        while not workflow._run_lock.acquire(timeout=5):           # runs go first; runs queued later wait for this
            _check_stop(stop)
            waiting = len(db.query("SELECT id FROM jobs WHERE status IN ('queued','running')"))
            _step(rec, "wait", "running", "%d run%s still queued or running" % (waiting, "" if waiting == 1 else "s"))
        holding = True
        _step(rec, "wait", "done", "the GPU is free")
        mgr = ModelManager()
        status = mgr.status()
        before = status.get("loaded_model") if status.get("healthy") else None
        rec["facts"]["loaded_before"] = before
        _check_stop(stop)
        _step(rec, "load", "running", "unloading %s first" % before if before and before != model_id else "")
        if before != model_id:
            mgr.switch(model_id, purpose="evaluation") if before else mgr.start(model_id, purpose="evaluation", wait=True)
        _step(rec, "load", "done")
        _check_stop(stop)
        _step(rec, "validate", "running", "the profile's tests against the live endpoint")
        from ..prompt_adapters.validation import validate_profile
        checked = validate_profile(model_id)
        profile = registry.latest_profile(model_id)
        if not checked.get("ok") or not profile or profile.profile_status not in ("validated", "approved"):
            raise StepFailed("Its prompt profile did not pass its tests on the live model (%s). See its cookbook and profile page."
                             % (checked.get("error") or (profile.profile_status if profile else "no profile")))
        _step(rec, "validate", "done", "profile v%s validated" % profile.profile_version)
        _check_stop(stop)
        _step(rec, "benchmark", "running", "the smoke suite; the GPU is busy until it ends")
        from .harness import run_benchmark
        bench = run_benchmark(model_id, "smoke")
        if not bench.get("ok"):
            raise StepFailed("The benchmark did not run: " + str(bench.get("error")))
        summary = bench.get("summary") or {}
        rec["facts"]["benchmark"] = {k: summary.get(k) for k in ("cases", "passed", "accuracy", "p50_latency_s", "tokens_per_second", "peak_system_memory_gb")}
        rec["facts"]["benchmark_run"] = bench.get("run_id")
        _step(rec, "benchmark", "done", "%s of %s cases passed" % (summary.get("passed"), summary.get("cases")))
        _restore(rec, before, model_id)
        before = model_id                                           # restored: nothing left to put back
        workflow._run_lock.release()
        holding = False
        _step(rec, "request", "running")
        from .recommend import request_promotion
        asked = request_promotion(model_id, "evaluation")
        if not asked.get("ok"):
            raise StepFailed("The approval request was refused: " + str(asked.get("error")))
        _step(rec, "request", "done", "approval #%s waits for you" % asked.get("approval_id"))
        rec["facts"]["approval_id"] = asked.get("approval_id")
        rec["phase"] = "done"
        rec["finished_at"] = db.now()
        _save(rec)
        log(logger, "evaluation_done", model=model_id, approval=asked.get("approval_id"))
    except Stopped:
        outcome = ("stopped", "Stopped from the dashboard. What was downloaded stays on the Spark.", None)
    except StepFailed as exc:
        outcome = ("failed", str(exc), exc.tail)
    except Exception as exc:                                   # reported, never swallowed
        log(logger, "evaluation_crashed", model=model_id, error=str(exc))
        outcome = ("failed", "%s: %s" % (type(exc).__name__, exc), None)
    finally:
        if holding:
            if before != model_id:
                try:
                    _restore(rec, before, model_id)
                except Exception as exc:
                    log(logger, "evaluation_restore_failed", model=model_id, error=str(exc))
                    note = " The model that was loaded before could not be loaded back (%s); load it from Spark health or with scripts/start.sh --model." % exc
                    outcome = (outcome[0], outcome[1] + note, outcome[2]) if outcome else ("failed", note.strip(), None)
            workflow._run_lock.release()
        _procs.pop(model_id, None)
    if outcome:
        _fail(rec, outcome[1], outcome[2], phase=outcome[0])


def _restore(rec: dict[str, Any], before: str | None, model_id: str) -> None:
    """Put the Spark back the way it was: the model that was loaded before, or nothing."""
    from ..inference.manager import ModelManager
    from ..model_registry import registry
    mgr = ModelManager()
    active = registry.active_model()
    _step(rec, "restore", "running", ("loading %s again" % before) if before else "unloading the candidate")
    if before and before != model_id:
        mgr.switch(before, purpose="production" if before == active else "evaluation")
        _step(rec, "restore", "done", "%s is loaded again" % before)
    elif not before:
        mgr.stop("evaluation of %s finished" % model_id)
        _step(rec, "restore", "done", "nothing was loaded before; the candidate was unloaded")
    else:
        _step(rec, "restore", "done", "nothing to change")


def _fail(rec: dict[str, Any], message: str, tail: list[str] | None = None, phase: str = "failed") -> None:
    for step in rec["steps"]:
        if step["status"] == "running":
            step["status"] = "failed" if phase == "failed" else "stopped"
    rec.update(phase=phase, error=message[:900], tail=[str(t)[:300] for t in (tail or rec.get("tail") or [])][-20:], finished_at=db.now())
    _save(rec)
    log(logger, "evaluation_" + phase, model=rec["model_id"], error=message[:200])


# ---------------------------------------------------------------------------- the download
def _hf_command() -> str:
    beside = Path(sys.executable).parent / "hf"
    return str(beside) if beside.exists() else (shutil.which("hf") or "hf")


def _dir_bytes(path: Path) -> int:
    total = 0
    for root, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.lstat(os.path.join(root, name)).st_size
            except OSError:
                pass
    return total


def _stream(model_id: str, stop: threading.Event, rec: dict[str, Any], cmd: list[str], env: dict[str, str], what: str,
            progress: Callable[[], str] | None = None) -> None:
    """Run one download command, keep the end of its output, and say how far it is."""
    proc = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env, bufsize=1)
    _procs[model_id] = proc
    tail: list[str] = []
    last = 0.0

    def read() -> None:
        for line in proc.stdout:                               # type: ignore[union-attr]
            line = re.sub(r"\x1b\[[0-9;?]*[A-Za-z]", "", line).strip()
            if line and "token" not in line.lower():
                tail.append(line[:300])
                del tail[:-20]

    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    while proc.poll() is None:
        time.sleep(1)
        if stop.is_set():
            proc.terminate()
        if time.time() - last > 5:
            last = time.time()
            rec["tail"] = list(tail[-8:])
            _step(rec, "download", "running", what + ((": " + progress()) if progress else ""))
    reader.join(5)
    _procs.pop(model_id, None)
    _check_stop(stop)
    if proc.returncode != 0:
        raise StepFailed("%s did not finish (exit code %s)." % (what[0].upper() + what[1:], proc.returncode), tail)


def _download(model_id: str, stop: threading.Event, rec: dict[str, Any]) -> None:
    from ..inference import resources
    from ..inference.manager import ModelManager
    from ..model_registry import registry
    cfg = settings()
    row = registry.get(model_id)
    mgr = ModelManager()
    spec = mgr.spec_from_row(model_id, row["revision"], row["runtime"] or {})
    env = {k: v for k, v in os.environ.items()}
    env.update(HF_HUB_DISABLE_XET="1", HF_HUB_DISABLE_TELEMETRY="1", HF_HOME=str(cfg.hf_cache))
    hf_token = _env_value("HF_TOKEN")
    if hf_token:
        env["HF_TOKEN"] = hf_token
    digest = mgr.image_digest(spec.image)
    if digest is None or (spec.image_digest and digest != spec.image_digest):
        pull = spec.image.split("@")[0] + ("@" + spec.image_digest if spec.image_digest else "")
        _stream(model_id, stop, rec, ["docker", "pull", pull], env, "pulling " + spec.image)
        if spec.image_digest and "@" not in spec.image:              # pulled by digest: give it the name the recipe uses
            subprocess.run(["docker", "tag", pull, spec.image], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
    sizes = {r.get("repo"): r for r in ((row["metadata"] or {}).get("repos") or [])}
    for repo in spec.model_repos:
        name, revision = repo["repo"], repo.get("revision")
        if revision and resources.cached_revision(name) == revision:
            continue
        cache = resources.repo_cache_dir(name)
        expect = float(row["size_gb"] or 0) * GB if name == model_id else float((sizes.get(name) or {}).get("bytes") or 0)

        def progress(cache: Path = cache, expect: float = expect) -> str:
            have = _dir_bytes(cache) / GB
            return "%.1f of %.1f GB" % (have, expect / GB) if expect else "%.1f GB so far" % have

        cmd = [_hf_command(), "download", name] + (["--revision", revision] if revision else [])
        _stream(model_id, stop, rec, cmd, env, "downloading " + name, progress)
        if revision:                                                 # where the preflight and staging look for the pinned revision
            (cache / "refs").mkdir(parents=True, exist_ok=True)
            (cache / "refs" / "main").write_text(revision)


def _env_value(name: str) -> str:
    try:
        for line in (settings().root / ".env").read_text().splitlines():
            if line.startswith(name + "="):
                return line.split("=", 1)[1].strip().strip('"').strip("'")
    except OSError:
        pass
    return ""
