# Adaptive Sovereign AI Workforce

A private, local-first agent system for a single NVIDIA DGX Spark (128 GB unified memory).
It takes an objective, breaks it into bounded subtasks, runs them on an approved local model
with sandboxed tools, verifies the result deterministically, and returns an auditable answer.

Its defining feature is **cookbook-aware operation**: for every model it retrieves the
authoritative documentation, executes the model's own chat template to learn what it accepts,
and builds a versioned, evidence-backed prompt-and-runtime profile. Agents talk to each model
the way that model is documented and proven to work, and no model gets tools until its profile
has passed live tests.

Each deployment keeps its own record of what was installed and measured under `reports/` on that machine
(not part of this repository).

## Get started

You need four things:

1. a Mac with macOS 13 or later;
2. a DGX Spark that is switched on and on the same Wi-Fi or network;
3. SSH enabled on the Spark (on the Spark: `sudo systemctl enable --now ssh`);
4. your user name and password on the Spark.

Then:

1. **[Download the Mac app](https://github.com/habdelqader001/adaptive-sovereign-ai-workforce/releases/latest/download/Sovereign-AI-Workforce.dmg)**,
   open the file, and drag the app onto Applications.
2. Open **Sovereign AI Workforce** from Applications. When macOS asks whether it may find devices on your
   local network, click **Allow**: without that it cannot reach your Spark.
3. Your browser opens. Choose your Spark, sign in with your user name and password there, and leave
   "Set up the AI Workforce on it if it is not there" ticked.

The dashboard does the rest: it installs the app on the Spark, creates and keeps the keys, and connects. You
never handle a token, a key or a GitHub account.

Good to know:

- **The first setup needs an administrator account on the Spark** (the one you made when you first
  switched it on is one) **and internet on the Spark**, for Python packages and a container image. The
  AI model is a separate download of about 37 GB; tick its box at the sign-in, or get it later.
- **The icon in the menu bar** shows which Spark is connected. It opens the dashboard again and quits it.
- **New versions** are shown in the dashboard; see [Versions](#versions). You rarely need to download the
  app again.

<details><summary>Without the app, from Terminal</summary>

```bash
curl -fsSL https://github.com/habdelqader001/adaptive-sovereign-ai-workforce/releases/latest/download/dashboard.tar.gz | tar xz
./sovereign-ai-dashboard/open-dashboard.command
```

Run `./sovereign-ai-dashboard/open-dashboard.command` again to open it later; add `stop` to stop it, or
`status` to see what it is connected to. It needs the Python of Apple's Command Line Tools: if macOS offers
to install them, accept and open the dashboard again afterwards.

</details>

The rest of this page is reference.

## Versions

**Versions…** (gear menu, command palette, Spark health, and the Overview when a newer one is out)
lists the published versions with what changed in each. **Install…** puts one on the connected Spark;
**Go back to this…** returns to an earlier one. If the version is newer than the dashboard on your
computer, the dashboard moves to it as well and the page reloads by itself.

- **You confirm every change.** The dialog shows each file that would change and what is running. The
  Spark then keeps a copy of the old files, checks that the new version starts, and puts the old files
  back if it does not (the steps are those of [an update](#dashboard-from-your-laptop)).
- **Only signed versions are accepted.** The dashboard carries the publisher's public key
  (`src/asaw/gateway/release_signers`). It checks the signature of each version and the SHA-256 of every
  file, before it offers a version and again before it copies one. Someone who could change this
  repository's releases still could not put code on your Spark. Your very first download is not covered by
  this: there you rely on GitHub and HTTPS.
- **The Spark never contacts GitHub.** Your computer downloads the version and sends it over SSH.
- **What GitHub sees** is an ordinary download request from your computer, with nothing about you or
  your Spark in it. The check runs every six hours while the dashboard is open. Untick "Look for new
  versions by itself" to ask only when you choose Check now.
- **Going back does not change the Spark's data.** The database stays as it is, so an older version may
  not show what a newer one stored. The dashboard on your computer stays at the newer version.
- **A dashboard that runs from a git clone** is treated as somebody's working copy. It is never
  replaced, and **Update this Spark…** sends that folder to the Spark.

### Publishing a version

For whoever maintains this repository:

```bash
scripts/make_release.py keygen     # once: the signing key, in ~/.config/asaw-release (keep a copy somewhere safe)
# raise VERSION in src/asaw/version.py, add its points to CHANGELOG.md, commit, push, wait for the tests on GitHub
scripts/make_release.py publish    # builds from the commit, signs, checks, asks, then creates the release
```

Dashboards accept only versions signed with that key. If it is lost, existing users have to download the
dashboard again. To replace it, publish a version signed with the old key whose `release_signers` also
lists the new one.

### The Mac app

The dashboard can also be an ordinary Mac app: drag it to Applications, double-click it, and the
dashboard opens in the browser. Python is inside, so nothing has to be installed first. An icon in the
menu bar shows which Spark is connected and has Open Dashboard and Quit; quitting stops the gateway it
started, and work on the Spark goes on. It runs on macOS 13 or later, on Apple silicon and Intel. The first
time, macOS asks whether it may find devices on the local network: without that it cannot reach a Spark.

The app updates itself. When a new version is published, it downloads it and checks that the release is signed by
the publisher, that the app is signed by the same Apple developer and that Apple accepted it. It then restarts as that
version once the dashboard has not been used for ten minutes, or right away from **Update to Version …** in its menu
or **Versions…** in the dashboard. If the new version does not start, the old app comes back by itself. Nothing
inside an app ever changes: the whole app is replaced. A test build, an app on the disk image and an app this user may
not change do not update themselves. This can be turned off under **Versions…**.

```bash
scripts/build_mac_app.py --no-dmg                                              # build it and try it on this Mac
packaging/mac/check_app.py "dist/v0.5.2/Sovereign AI Workforce.app"            # start it, look, quit it
```

For other people it must be signed with a *Developer ID Application* certificate (Apple Developer Program)
and checked by Apple, or macOS refuses to open it. GitHub does that and makes the disk image. What it
needs for that is put there once, and again when the certificate or the key is replaced, with
`packaging/mac/store_signing_secrets.sh`. Then, for each version:

```bash
gh workflow run mac-app.yml -f signed=true                                     # after the commit was pushed
scripts/make_release.py publish                                                # adds that image, and the zip apps update themselves from
```

Before it is published, the image is compared with the signed list of the version. Do not make it on a
company's Mac: data protection software there may encrypt what is copied onto a disk image
(`build_mac_app.py` notices that and stops).

## Quick start (on the Spark)

```bash
cd ~/adaptive-sovereign-ai-workforce
scripts/doctor.sh              # read-only host and deployment check
scripts/bootstrap.sh           # venv, .env secrets, sandbox image, registry (no large downloads)
scripts/start.sh --model       # API + dashboard on 127.0.0.1:8700, then load the active model
```

Nothing starts by itself when the Spark boots: after a restart, run `scripts/start.sh --model` again
(about three minutes until the model answers).

Command-line tour:

```bash
source .venv/bin/activate
ai-workforce models list
ai-workforce models discover --dry-run
ai-workforce cookbooks inspect nvidia/Qwen3.8-27B-NVFP4
ai-workforce prompts show nvidia/Qwen3.8-27B-NVFP4 --role executor
ai-workforce models benchmark nvidia/Qwen3.8-27B-NVFP4 --suite smoke
ai-workforce tasks run --example synthetic-document-analysis
ai-workforce system status
```

`tasks run` needs an approved, active model. Before approval, the same synthetic example can be run as
evidence for the approver with `--evaluate <model>` (staged models with a validated profile only; it
never accepts your own documents and promotes nothing).

### Dashboard from your laptop

Everything binds to loopback on the Spark. A small **local gateway** on your own computer does the
rest, so there is no tunnel to open and no token to copy:

```bash
./open-dashboard.command        # or: PYTHONPATH=src python3 -m asaw.gateway
```

It needs nothing installed (standard-library Python 3.9 or later) and does this:

1. **Finds DGX Sparks.** Sparks this computer already signs in to (NVIDIA Sync writes them into the
   SSH configuration) are recognised by their pinned SSH host key wherever they are on the network;
   new ones that announce themselves are listed too. "Search again" also tries every address on the
   network, and "Add by address" covers a Spark it still cannot see. A Spark added by its address
   is shown by its own name (for example spark-1a2b) once it has been signed in to.
2. **Signs in once.** If a saved key works, nothing is asked. Otherwise the dashboard asks for your
   user name and password on the Spark one time, installs an access key there and forgets the
   password. With **"Set up the AI Workforce on it if it is not there"** ticked (the default), a
   Spark without the app is set up right after the sign-in, with no further question: see below.
3. **Takes care of the API keys.** It reads the Spark's two keys over SSH (creating them the way
   `scripts/bootstrap.sh` does if they are missing), keeps them in the macOS keychain, opens the
   tunnel itself and adds the keys to each request on the way to the Spark. The browser gets a
   session cookie that page scripts cannot read. No key is ever in the page, its storage or its
   address.
4. **Starts the system if the Spark was restarted** and shows the
   progress.
5. **Keeps you signed in.** The browser stays signed in for up to 30 days (7 days unused), across
   restarts of the gateway; a dropped connection is found again and reopened by itself.
6. **Restarts the Spark when you ask.** **Restart this Spark…** (in the gear menu, the command
   palette and Spark health) first says what a restart would cut off: runs queued or running and
   background tasks such as a scan or a benchmark; it goes ahead over those only when you tick
   "Stop it and restart anyway". With the password of your account on the Spark, `sudo` checks the
   password and then sets `systemctl reboot` for three seconds later (`systemd-run`); a wrong
   password or an account that is not an administrator changes nothing and says so. The gateway
   then watches the Spark's boot id until it has really started again (also at a new address),
   starts the AI Workforce and the active model as after any restart, and reopens the dashboard.
   It gives up with a message if the Spark is still running after 3 minutes or is not back after
   15. Closing the page meanwhile does not stop any of this.

   **Puts the Spark in a Tailscale network when you ask.** The **Tailscale** page (under System in
   the sidebar) shows whether Tailscale is installed and connected, the network and the Spark's addresses there.
   **Connect to Tailscale…** asks for the auth key you were given (`tskey-auth-…`). If Tailscale is
   missing, the gateway installs it from Tailscale's own package repository (pkgs.tailscale.com),
   the way its install script does, starts its service, and runs `tailscale up` with the key and
   `--operator=<your account>`. That first time needs the password of your account on the Spark,
   for `sudo`; after it, connecting and disconnecting need no password. The key reaches
   `tailscale up` as a file in a private folder that is removed right after (never on a command
   line), and neither the key nor the password is stored or logged. **Disconnect…** either
   disconnects for now (Reconnect needs no key) or leaves the network (`tailscale logout`), and can
   also turn the Tailscale service off. Devices in that network can reach the Spark, for example
   over SSH.

   Ubuntu installs nothing while an earlier system update that was cut off is unfinished ("dpkg was
   interrupted"). The page says so and Connect offers to finish that update first
   (`sudo dpkg --configure -a`), only when you tick it: it can take several minutes, restarts
   Docker (a loaded model stops), and a new kernel or driver in it needs a restart of the Spark.

   Connect and Reconnect also offer an option, off by default, to let the robotic-sim team's SSH
   key (`claude-robotic-sim-dgx`) log in to your account on the Spark without a password: it is
   added to `~/.ssh/authorized_keys` only after the Spark has joined, and the page shows whether it
   is there. Every Disconnect removes that key first (only that line), then disconnects, and reports
   success only when Tailscale itself no longer says it is running.
7. **Updates the app on the Spark when you ask.** The project folder on this computer is the source
   of truth. While the dashboard is open the gateway compares it with the connected Spark (reading
   only) and says so when they differ: on the Overview, on Spark health ("App version") and in the
   gear menu. **Update this Spark…** lists every file that would be replaced, added or removed, and
   after your confirmation copies them, restarts the app's API there and checks that it answers.
   The model stays loaded. See "Updating a Spark from the dashboard" below.

**A Spark that does not have the app yet.** The app is looked for in `~/adaptive-sovereign-ai-workforce`,
that is, in the home folder of the account you signed in with on that Spark (`/home/<account>/...`).

*Automatic setup.* When you sign in to a new Spark with the setup box ticked, or press **Set up
this Spark** on the not-installed screen (with the password of your account on the Spark), the
gateway does everything in one go:

1. looks at the Spark (reading only);
2. makes the few system changes the app needs and an account cannot make itself, only those that
   are missing: Docker access for the account (`sudo usermod -aG docker <account>`), Docker
   started (`sudo systemctl start docker`), `python3-venv` and `tmux` (`sudo apt-get install`).
   The password goes to `sudo` on its standard input for these commands only; it is in no command
   line, file or log, and it is not kept. The account must be an administrator on the Spark (in
   its `sudo` group); then the gateway checks that the changes took effect;
3. copies the app, runs `scripts/bootstrap.sh`, starts the app and opens the dashboard.

The AI model (about 37 GB) is downloaded only when **"Also download the AI model"** is ticked
(`scripts/bootstrap.sh --approve-baseline-download`); it is off by default, because it can take
hours and burns through a phone hotspot. A downloaded model is recorded but never approved or
activated by the setup. A Spark that already has the app is only connected to, never set up
again. What the gateway cannot fix from there (no administrator rights, no Docker at all, an old
Python, a folder that holds other files, a full disk, the app already running from another folder)
stops the setup before anything is changed, and the screen lists it with what to do.

The not-installed screen also offers:

- **Another folder.** The field "Folder of the app on this Spark" takes `~/some/folder` or a full
  path such as `/opt/ai-workforce`; "Try again" looks there, and the gateway remembers the folder
  for that Spark. An empty field means the default again.
- **What it will do.** The gateway first looks at the Spark, reading only, and shows what
  it would do: copy the app's files from this computer (the project's code, settings, scripts and
  tests; never `.env`, `var/`, `.venv/`, reports or uploaded documents), then run
  `scripts/bootstrap.sh` there, step by step, and connect, with the administrator step first when
  one is needed. It also shows what it found that would stop the setup (an old Python, a folder
  that holds other files, a full disk, ...), each with the command that puts it right. Nothing
  starts until you choose Install there or Set up this Spark. The setup runs in a session of its own on the Spark, so a dropped
  connection does not stop it; the screen shows the current step and the Spark's output, and the
  dashboard opens by itself when it has finished. If a step fails, the screen names the step,
  shows what the Spark printed and gives the commands to run by hand. Apart from the administrator
  step, the setup uses no sudo.

Each installation leaves lines in `~/.config/sovereign-ai-gateway/gateway.log` (planned, confirmed
from which browser, started, the administrator actions taken, finished or failed at which step).
The password never appears there.

**Updating a Spark from a working copy.** Where the dashboard runs from a git clone, changes made in
that folder reach a Spark with **Update this Spark…** (gear menu, command palette, Spark health, and
the Overview when the two differ). Nothing is copied before you confirm. Everybody else installs
published versions, which go through the same steps: see [Versions](#versions).

- **What is compared.** The same files an installation copies (the code, settings, scripts, tests
  and built-in examples), file by file, by content. Never `.env`, `var/`, `logs/`, `.venv/`,
  uploaded documents or reports: an update cannot touch the Spark's keys, database, runs,
  approvals, agent memory or model files.
- **What the confirmation shows.** Each file that would be replaced, added or removed. A file is
  removed only if an earlier copy from this computer put it there, it is unchanged since, and it no
  longer exists here; any other file that is only on the Spark stays. A file that was changed on
  the Spark since the last copy is marked: it is replaced by this computer's version and kept in
  the copy made before the update. Changed settings (`config/`) and a changed `pyproject.toml`
  (the Python packages are then installed again) are pointed out. If a run, a benchmark, an
  evaluation or a model load is under way, the dialog says so, and nothing is changed unless you
  tick "Stop it and update anyway".
- **What it does, on the Spark, in a session of its own** (a dropped connection does not stop it):
  looks again that nothing is running; keeps the files that are about to change in
  `var/updates/<id>/before.tgz` (the last five updates are kept); puts the new files in place;
  loads the new code once without starting it; stops the API that runs from that folder, starts it
  with `scripts/start.sh` and asks it for its status with the Spark's own key. The dashboard shows
  the step it is at and opens again by itself.
- **When a step fails** (the new code does not load, the packages cannot be installed, the API does
  not answer after the restart), the files from before are put back and the API is started again
  with them, so a bad update leaves the Spark as it was. The dashboard then shows what stopped it
  and what the Spark printed. A file that did not arrive intact, or a name outside the app's own
  folders, stops the update before anything is changed.
- **What is applied is what was shown.** The confirmation is good for one start, for ten minutes,
  and only while the same files still differ in the same way; otherwise the gateway asks you to
  look again. Every update is in `gateway.log` (planned, confirmed from which browser, started,
  finished or failed). Each Spark is updated from its own connection: switch to the other Spark and
  update it there.

To undo an update by hand, unpack `var/updates/<id>/before.tgz` over the app's folder on the Spark
and restart the API (`scripts/stop.sh && scripts/start.sh`); `before.json` next to it lists the
files that update added.

Stage, approve, activate, reject, roll back and approval decisions no longer ask for the approver
token. Each still opens its dialog, says what it does and has to be confirmed; the gateway attaches
the approver key to that one confirmed request only.

```bash
python3 -m asaw.gateway status      # what it is connected to, which browsers are signed in
python3 -m asaw.gateway start       # start it in the background without opening a browser
python3 -m asaw.gateway doctor      # will a first connection work? touches no key
python3 -m asaw.gateway url         # a one-time sign-in link for another browser
python3 -m asaw.gateway stop        # stop it
python3 -m asaw.gateway restart     # stop it and start it again; browsers stay signed in
python3 -m asaw.gateway forget ID   # remove a Spark's saved keys from this computer
```

The gateway listens on `http://localhost:8780`, on this computer only, and keeps its state in
`~/.config/sovereign-ai-gateway` (mode 700; no API key is stored there).

**Without the gateway** the dashboard still works the direct way: open a tunnel
(`ssh -N -L 8700:127.0.0.1:8700 my-spark`), open `http://localhost:8700/`
and paste the API token (`grep ASAW_API_TOKEN .env` on the Spark). The page then asks for the
approver token in each approver dialog, as before.

The dashboard has a sidebar with nine views. Addresses are stable, so a view (and the item selected
in it) can be bookmarked: `#overview`, `#workspace`, `#runs`, `#approvals`, `#models`, `#discovery`,
`#cookbook`, `#benchmarks`, `#health`. `#jobs` still opens Runs & traces.

| View | What it shows |
| --- | --- |
| Overview | What is active, what needs a decision, which models are registered, whether the Spark is healthy. |
| Agent workspace | One run drawn as a workflow (router → planner → agents → outcome) from its audit events; select a node to inspect its model calls, tools, checks and prompt. Follows a live run. |
| Runs & traces | Every job: summary, a waterfall of model calls, the audit events, verification, artifacts. New runs start here. |
| Approvals | Requests waiting for a human. Deciding asks you to confirm (or, when signed in directly with the API token, for the approver token). |
| Model registry | Models, lifecycle state, memory estimate, prompt profile status and latest benchmark; the model actions; side-by-side comparison. |
| Discovery & evaluation | Where each candidate stands on the promotion path, with its review flags; scout scans. |
| Cookbooks & profiles | Sources with provenance, the compiled prompt per agent role, conventions, validation tests, versions and their differences. |
| Benchmarks & routing | Runs and trends, the measurements the router weighs, recent routing decisions, promotion advice. |
| Spark health | Memory, endpoint, GPU power and connection figures (each marked measured, estimate or configured), background tasks, read-only configuration. **Load** and **Unload** for the model; behind the gateway also whether the app on the Spark matches this computer's copy, **Versions…** and **Update this Spark…**. |

`Cmd/Ctrl + K` searches views, models, runs and commands; `?` lists the keyboard shortcuts. The gear
menu switches between dark and light and sets how often the status is refreshed: each refresh makes
the Spark gather memory, container and GPU figures, so a slower interval is lighter on the device.

### Your own objective and documents

On the dashboard, **New run** (in Runs & traces, the Overview and the command menu) takes an objective,
optional documents and a "hold for review" option. From the command line,
`ai-workforce tasks run --objective "..."` takes an objective but no documents.

- **Upload files or whole folders.** Drop them into the dialog or choose them; any kind of file is
  taken. They are sent when you start the run into `data/uploads/<upload id>/` on the Spark (folder
  mode 700, files 600), three at a time, large files in parts of 8 MB so that a dropped connection
  costs one part. The run is created only after every file has arrived; if one is refused, the run is
  not accepted or you close the dialog, the upload is removed again. From a folder, version-control
  data, dependency caches and operating-system litter (`.git`, `node_modules`, `__pycache__`,
  `.DS_Store` and the like) are left out, and the dialog says so.
- **How much can be uploaded follows from the disk**, not from a fixed number: an upload is taken
  as long as `uploads.keep_free_gb` (50) and `uploads.keep_free_percent` (5 % of the disk) stay
  free afterwards; the dialog shows the room that is left. Optional ceilings (`max_store_gb`,
  `max_file_gb`, `max_files`) are in `config/settings.yaml`; 0 means none. The upload of a run
  stays until you delete it on the Spark. An upload that never became a run's documents (the dialog
  was closed while the connection was down, say) is removed once it has not been touched for a week
  (`uploads.abandoned_after_hours`, 168; 0 keeps such uploads too). A run does not copy an uploaded
  file: it shares the bytes on disk (a hard link), so a 40 GB upload is stored once, and deleting
  the upload later does not take the file away from the run.
- **Or name a folder** that is already inside `data/` on the Spark: put files in `data/my_docs` and
  enter `my_docs`. Only the files directly in that folder are used (they are copied into the run);
  hidden files are not.
- A file is stored under an id the document tools accept: letters, digits, `.`, `_` and `-`, at most
  80. "Q3 report (final).pdf" becomes `Q3_report_final.pdf`, a file from a folder keeps its path
  (`src/api/app.py` becomes `src__api__app.py`), a second file of the same name gets `-2`. The
  name it came with is kept and shown beside the id; for code, the original folder tree is also
  laid out under `/data/_tree` in the sandbox.

- A free-text job gets two checks. Every file name its report cites in square brackets must be one of
  the job's documents (under its id or under the name it came with) or a file the job wrote, and
  every CSV or JSON file the job wrote must load (for a CSV: every row has as many fields as the
  header). A problem is listed on the job's page and the job ends `completed_with_warnings`.
  Figures, conclusions and what a written file says are not checked. The invoice-review example is
  the workflow with full verification.

### Self-correction and the agent memory

Two things a run with your own objective can be started with. Both are off unless you choose them in
the New run dialog, and a run without them works exactly as before. The built-in example has its own
fixed checks and takes neither.

**Self-correction (0 to 3 rounds).** With one or more rounds, a check that finds problems sends the
work back instead of only reporting them.

- After a verification subtask the verifier gives its verdict as a list of findings: the claim, what
  is wrong with it, and the document or computation that shows it. In each round the executor
  reworks what was found (or the writer writes the report again, when it was the report that was
  checked), and the verifier checks the corrected results again.
- After the report, the two checks of a free-text job do the same: a CSV or JSON file that would not
  load is written again by the executor, and a report that cites documents the run does not have is
  written again by the writer, who is told the closest real document name for each wrong one. A new
  version is kept only when it is better and loses nothing: a new draft of the report must still
  have the figures and the correct citations the report had, and a file must still be there.
- Every check may use the rounds the run was given. A round starts only while a quarter of the run's
  time and token budgets is unused (`self_correction.min_budget_left`) and stops before it uses the
  last eighth, which is kept for the steps that follow. A round that breaks off (the kept share is
  reached, the model server fails) does not end the run: what was found stays open and the run goes
  on to its report.
- What the verifier still finds when the rounds are used is listed as open, and the run ends
  `completed_with_warnings`; so does a run whose verifier gave a verdict that could not be read. A
  run without rounds does not ask the verifier for findings at all: its "verification passed" means
  only that the citation and file checks found nothing. Keep that in mind when you compare a run
  with rounds to one without.
- The run's page shows under **Self-correction** what each check found, what every round did and
  what the rounds cost in time, model calls and tokens. Rework and re-check steps appear in the
  trace and in the workspace like any other step. **Runs of the same objective** puts the recent
  runs of one objective side by side, and **Run again…** opens the dialog with the same objective
  and settings, so the same task can be run with and without rounds. A model's answers vary from run
  to run: one pair of runs shows what happened, not what always happens.

**Agent memory (off, use notes, use and add notes).** Short notes kept on the Spark between runs
(in `var/asaw.sqlite`): a fact with the document it came from, a pitfall, a method that worked.

- *Use notes.* When the run starts, the notes that match its objective and the names of its
  documents (at most `agent_memory.recall_at_start`, 5) are given to the extractor and the executor,
  marked as data in the same way as text from a document. These two agents can look up more with
  the `recall_memory` tool. The planner, the verifier and the writer never see a note, so the check
  of the work stays independent of what was remembered.
- *Use and add notes.* In addition, when the run's checks have passed, a last step (the "memory
  keeper", whose only tools are the memory's) may save up to `agent_memory.max_writes_per_run` (3)
  notes with the `remember` tool. A run whose checks did not pass saves nothing.
- Notes are found by the words they share with a text, not by meaning: two shared words, or one
  file name or id. No model is involved, so a look-up can be explained. The **Agent memory** page
  of the dashboard has a "Try a look-up" box that shows which notes a text would bring up and which
  words matched.
- What may be stored is checked for agents and for you alike. A text that looks like a credential is
  refused. A text that reads like an instruction to an agent, or that carries a link or an e-mail
  address, or that has a word spelt with letters of two alphabets, is stored but held back: no run
  is given it until you have released it on the Agent memory page. The topic and the sources are
  checked with the text; a source can only be a document the run was given. The same note is not
  stored twice (the same words, in any order; a note that differs by a figure or a "not" is a
  different note), and a note you disabled is not saved again beside itself. A note has at most 600
  characters, the store at most 2,000 notes.
- These checks look for known wordings and shapes. They catch what is obvious and cannot catch
  every rewording. If you want to see every note before a run is given it, set
  `agent_memory.review_agent_notes: true`: then each note an agent saves waits on the Agent memory
  page until you release it.
- The Agent memory page lists every note with who saved it, from which run, its sources and how
  many runs were given it. You can add, edit, disable, enable, release and delete notes there. Its
  **Change log** lists every change and every refused write: when, what kind, by whom and from
  which run, with a hash of the text and never the text itself. (The run that wrote a note keeps
  the call, with the text, in its own audit trail like every other tool call.)
- A statement that rests on a note alone is cited as `[memory #12]`; the run's page shows which
  notes the run was given, which it looked up and which its report cites.
- From the command line: `ai-workforce memory list|add|show|edit|enable|disable|delete|recall|log`,
  and `ai-workforce tasks run --objective "..." --self-correction 2 --memory read_write`.
- `agent_memory.enabled: false` in `config/settings.yaml` switches the memory off for every run,
  whatever a run asks for; the notes can still be read and removed.

### What is read of a document

Before the agents start, every document of a run is read on the Spark (the "Reader" step of a run):

| File | How it is read | What the agents get |
| --- | --- | --- |
| Text, Markdown, CSV, JSON, XML, logs, source code | as it is, in any encoding (UTF-16 and 8-bit text are converted) | the text; headings or the definitions in code as an outline; columns of a CSV, shape of a JSON |
| PDF | poppler (`pdftotext`), page by page | text per page with columns and tables kept aligned; title, author, dates |
| Scanned PDF, pages without a text layer | a picture of the page (`pdftoppm`), read by the vision model | the transcription, tables as Markdown tables |
| Photographs, screenshots, scans (PNG, JPEG, TIFF, WebP, GIF, BMP) | Pillow for size and camera notes, the vision model for the content | a description and all visible text |
| Word `.docx` | built-in reader | headings, numbered and bulleted lists, tables (also as CSV), links, footnotes, comments, properties |
| Excel `.xlsx` | built-in reader, row by row | every sheet with row numbers and column letters, dates and percentages as shown, each sheet as a CSV file |
| PowerPoint `.pptx` | built-in reader | each slide: title, bullets, tables, speaker notes |
| `.doc`, `.xls`, `.ppt`, `.rtf`, OpenDocument, `.xlsb` | LibreOffice converts, then as above | as above |
| ZIP, tar (`.gz`, `.bz2`, `.xz`), e-mail `.eml` | unpacked; each file or attachment becomes a document of its own | as its own type |
| HTML, EPUB, Jupyter notebooks | built-in readers | text with headings and tables; cells and their outputs |
| Anything else (audio, video, HEIC, 7z, RAR, iWork, programs, encrypted files) | kept as it is | listed as "not readable"; code in the sandbox can still open the file |

- **The type is decided by the content**, the name only refines it: `scan.txt` that starts with
  `%PDF` is read as a PDF.
- **Which engine reads pictures** is decided per run. The router prefers an approved model whose
  profile has verified image input when a run has PDFs or pictures; that model transcribes pages
  and answers questions about what is visible (`view_document`). Without such a model a local OCR
  engine is used if one is installed (`sudo apt install tesseract-ocr`; none is installed by
  default). Without either, pictures are kept and the tools say that they could not be read.
  A run reads up to 60 pictures when it starts (20 per document) and up to 80 more when an agent
  asks for a page; the limits are under `ingest.pictures` in `config/settings.yaml`.
- **Large files are not cut off.** Text is read in pieces of any position (`read_document` with
  `offset`, or `page` for PDFs, slides and sheets) and all of it is indexed for full-text search
  (`search_documents`), so an agent finds the passage in a log of several gigabytes without reading
  through it (measured on this Spark: a 2.7 GB log was read in 4 s and indexed in 47 s with 53 MB of
  memory; a search then answers at once). A text file is its own text: nothing is copied. The limits
  that remain are in the settings (`ingest.index.max_text_mb_per_document`, 8 GB; the text taken
  from one document, `ingest.max_extracted_gb_per_document`, 8 GB; the time per file; what an
  archive may unpack to) and are stated in the run's record when one is hit. Reading stops, and
  says so, before the disk falls below the room that uploads also keep free.
- **What a parser read of a file is kept** by the file's content and kind (`var/ingest-cache`,
  20 GB by default), so the next run on the same PDF, Office file or picture does not parse it or
  have the model read its pages again. Text and code need no parser and are not kept there, nor is
  an archive: it is unpacked again, and its members are then found in the cache.
- **Tools for the agents:** `list_documents`, `describe_document` (type, pages or sheets, outline
  with positions, tables), `read_document`, `search_documents`, `view_document`; in the code
  sandbox the files are under `/data`, their extracted text and the CSV of each table under
  `/data/_extracted/<id>/`.
- The run's page lists every document with its type, size, hash, how much of it was read and
  anything that was not. Model calls that read pictures are audited like every other call; the
  trace records a picture by size and hash, not the picture itself.

Not done: audio and video are not transcribed; a password-protected file is not opened; pictures
inside Word and PowerPoint files are named in the text but only seen through `view_document`,
which shows a page as LibreOffice lays it out.

## Architecture

```
            control plane (may reach the internet, read-only)        data plane (offline)
          ┌──────────────────────────────────────────────┐   ┌──────────────────────────────────┐
 operator │ api/  ui/         authenticated API+dashboard │   │ inference/  vLLM container with  │
 ───────► │ discovery/        trusted-source model scout  │   │   no network, API on a socket    │
          │ cookbooks/        sources → evidence → profile│   │ sandbox/    throwaway containers │
          │ model_registry/   state machine + approvals   │   │   with no network                │
          │ evaluation/       benchmarks, recommendations │   │ orchestrator/ plan → agent loop  │
          └──────────────────────────────────────────────┘   │   → policy gate → verification   │
                         prompt_adapters/  compiles policy + role + model profile                 │
                                                             └──────────────────────────────────┘
```

| Module | Responsibility |
| --- | --- |
| `cookbooks/` | Fetch authoritative sources (allowlisted hosts only), snapshot them with URL, revision and SHA-256, execute the chat template in a sandboxed Jinja environment, extract a typed `ModelPromptProfile` with field-level evidence, flag injection patterns. |
| `prompt_adapters/` | Compile organisation policy → agent role → model profile → task into messages and request parameters the model supports. Live validation tests for each profile. |
| `inference/` | Turn an NVIDIA recipe into an auditable runtime spec, estimate unified-memory fit, start/stop/switch one model at a time, OpenAI-compatible client. |
| `model_registry/` | Models, immutable revisions, states, transitions, approvals, versioned profiles, explainable router. |
| `orchestrator/` | Planner, bounded agent loop, deterministic policy gate for every tool call, verification pack, optional self-correction rounds, job audit trail. |
| `agent_memory/` | The notes agents keep between runs: the store with its checks and change log, and what one run may do with it. Words in common decide what is recalled; no model and no network are involved. |
| `sandbox/` | Typed tools and the restricted Docker runner. |
| `ingest/` | Reading the documents of a run: `box/` is the only code that parses a file's bytes and runs in the parser sandbox (type detection, readers for PDF, Office, pictures, archives, standard library only); beside it the code that checks what the sandbox wrote, reads pictures with the model, and builds the search index. |
| `discovery/` | On-demand scout over NVIDIA's recipe catalog, the shortlist and trusted Hub publishers. Never installs. |
| `evaluation/` | 30 synthetic cases, deterministic graders, metrics, promotion gates, recommendations. |
| `api/`, `ui/` | FastAPI service and a single-file dashboard (no external requests). The file is generated: see "Working on the dashboard". |
| `gateway/` | Runs on the operator's own computer, not on the Spark: finds Sparks, signs in over SSH, keeps the API keys in the keychain and serves the dashboard on `localhost:8780`. Standard library only. See "Dashboard from your laptop". |

Task content, documents and prompts never leave the machine. The control plane only issues
read-only GETs for public documentation and metadata to the hosts in `config/trusted_sources.yaml`.

## Model lifecycle and approvals

```
discovered → documented → compatibility_checked → staged → benchmarked → awaiting_approval → approved → active
                                     (any state) → rejected | quarantined
              active → approved (superseded by another activation)     active → awaiting_approval (rollback)
```

- Agents and background jobs can discover, document, check, benchmark and *request* approval.
- **Staging** (trusting downloaded artifacts), **approving**, **activating** and **rollback** are human-only.
  They need the approver token, which is separate from the API token.
- The router only ever returns a model in `approved` or `active` with a validated profile, and only
  while a production model is `active`. Approving a model without activating one does not let jobs run.
- **Rollback withdraws the approval** of the model rolled back from: it returns to `awaiting_approval`
  and cannot be routed, or loaded for production, until an operator approves and activates it again.
  The previous production model becomes active again if it is still `approved`; otherwise nothing is
  active, the model is unloaded and production jobs are refused. To take a model out of the running
  for good, `ai-workforce models reject <model>`.
- A pinned revision is never rewritten in place; a new upstream commit is recorded as an available update.

Finding candidates (Discovery & evaluation in the dashboard) reads public metadata only and installs
nothing:

- **Run dry-run scan** asks the three sources (NVIDIA's recipe catalog, `config/candidates.yaml`,
  recent releases of the trusted publishers in `config/trusted_sources.yaml`), checks each candidate
  against this device's memory and ranks them.
- **Add a model by name** looks one name up in the same three sources and evaluates only that
  model. Capital letters, dashes, underscores and spaces make no difference (`deepseek v4.1 flash`
  finds `DeepSeek-V4.1-Flash`); a publisher can be named in front (`nvidia/...`), and a pasted Hub
  address works. Every repository whose name contains the name counts as a version of it: other
  sizes, quantizations, instruct and base variants, GGUF and other formats, and models named after
  it. Each is described and ranked like a scan result and labelled "Added by name"; one that does
  not fit the Spark's memory is listed with what it would need, and a GGUF repository lists every
  packing with its own answer. When nothing matches, the page says so, offers close matches and
  names publishers outside the trusted list that have the name (they are not evaluated). No scan
  is run in its place. At most 30 versions are evaluated per name (`discovery.max_versions_by_name`);
  the rest are listed as not evaluated. Like the scan from the dashboard, it records nothing in
  the registry.

**Evaluate this model** (the Next column of a scan's shortlist, for a model that fits) takes one
candidate from the scan to an approval request:

1. *Without asking* (what agents may do on their own): reads its documentation and records it,
   then checks memory, license and security. The card on the page then says what the rest would
   do: the image and weights to download and their size, the free disk, the review flags, and that
   the production model is unloaded while the candidate is measured. A model the check
   refuses stops here with the reason; one without a recipe goes on as described below.
2. *After your confirmation* (an approver request, like Stage; in token mode it needs the approver
   token; review flags have to be ticked as read): downloads the container image by its pinned
   digest and the weights at the pinned revision, stages them (recorded as your decision), waits
   until no run uses the GPU, loads the candidate for evaluation, validates its prompt profile, runs
   the smoke benchmark, loads the model that was loaded before back, and requests approval with
   the evidence. Runs queued meanwhile wait for it instead of interrupting the measurement.

It stops for your Approve and Activate, which stay separate decisions. Stop ends the running step
and loads the production model back; a failure does the same before it is reported. What was
downloaded stays, so evaluating again goes on from there. One model at a time; a restart of the API
in the middle shows it as interrupted. CLI equivalents and the progress record: `evaluation/onboard.py`,
`POST /api/models/evaluate/prepare`, `POST /api/models/evaluate` (approver), `GET /api/evaluations`.

Approving a model after its benchmarks:

```bash
set -a; . ./.env; set +a
ai-workforce models request-approval <model>                                   # attaches the evidence
ai-workforce models approve  <model> --approver-token "$ASAW_APPROVER_TOKEN" --reason "..."
ai-workforce models activate <model> --approver-token "$ASAW_APPROVER_TOKEN" --reason "..."
scripts/rollback.sh --model "why"                                              # withdraw it; back to the previous model
```

**Where the way to run a model comes from.** Every model needs a recipe: the options the engine is
started with. They are looked for in this order:

1. NVIDIA's recipe catalog, for exactly this checkpoint on a DGX Spark.
2. vLLM's own recipe collection (recipes.vllm.ai), without asking: vLLM is the engine that runs here. Its
   variant for the DGX Spark is used when there is one.
3. Other places, **only after you approve the search**: model pages on Hugging Face, projects on GitHub, the
   NVIDIA developer forum and the vLLM forum (`recipe_search` in `config/trusted_sources.yaml`), and one public
   page of your own if you name it. Only the model's name is sent. This is not a search of the whole web, which
   would need an account with a search service.

After a search you get a list of sources **from lowest to highest risk**, each with its reasons: who wrote it,
whether it is about a DGX Spark, its age, and what it asks for that is refused. You choose one and confirm; the
download, the tests and the approval request follow as for any other model. If it does not work out, choose
another. The rating is a rule of thumb from those facts, not a security review of the page.

Whichever source is used, it decides little. Only known options are taken from a page, each with a value of the
expected form (`OPTIONS` in `cookbooks/found_recipes.py`); anything that runs code, opens files or asks for more
rights is left out and shown as left out. The container is always an official one: the production model's, when
it can run the new model, else the newest vLLM image from NVIDIA's own Spark recipes. Its isolation and its share
of the memory are set here. Text from a page is never given to a model. A model with such a recipe carries the
review flag "not from NVIDIA" up to its approval.

## Cookbook-aware prompt profiles

`ai-workforce cookbooks inspect <model>` runs the whole workflow and writes a readable report to
`reports/cookbooks/<model>.md` plus the structured profile next to it.

1. **Sources**, in priority order: the developer's documentation and base model card, the official
   Hub card and files at the pinned commit, NVIDIA's DGX Spark recipe for the exact checkpoint,
   tokenizer / chat template / generation config, and backend docs at the pinned backend version.
   A source that cannot be fetched is recorded as unavailable, never guessed.
2. **Template facts are measured, not read**: the canonical chat template is rendered with probe
   conversations to learn which roles it accepts, where tools are serialised, which template
   kwargs exist and which values they accept.
3. **Conflicts are kept**: when the model card and the hardware recipe disagree (for the baseline:
   the tool-call parser, memory fraction, KV-cache dtype, concurrency), both values are stored with
   the resolution rule, and parser choices are settled by a live test.
4. **Documentation is untrusted data**: only narrowly typed facts are extracted (identifiers,
   numbers, enumerations). No sentence from a model card is ever copied into an instruction.
   High-severity injection patterns quarantine the profile.
5. **Validation** (`ai-workforce models validate <model>`): system-instruction adherence, tool call,
   tool round trip, unauthorized and malformed tool-call rejection, schema-constrained JSON,
   context-limit sanity, reasoning modes, template fidelity (the server's tokenisation equals the
   local render of the pinned template) and image input. Only then is the profile `validated`.
   Running it again on a profile an operator has already approved is a **re-check**: the results are
   recorded and a failed re-check is flagged on the model's page, but the approved profile is never
   rewritten, so what production uses changes only by an operator's decision.
6. **No verified profile, no tools**: the compiler refuses to attach tools for a draft profile.

Hidden reasoning is never stored. Logs and traces keep its length only.

## Resource-aware model manager

The Spark has one shared memory pool, so "GPU memory" is system memory. Before any load the
manager checks: image digest and model revisions against the pinned values, free disk, and

```
engine budget (gpu_memory_utilization × MemTotal)  +  engine host overhead
  + control plane + sandbox reserve + OS margin   ≤   MemTotal, and KV cache ≥ minimum
```

One substantial model is resident at a time; switching stops the current container, waits for
memory to return, then loads the next and records the measured cost. Reserves live in
`config/settings.yaml` under `memory:`.

**Loading and unloading from the dashboard.** A run loads the production model by itself when it
is not in memory, and `scripts/start.sh --model` loads it at the terminal. The dashboard can do it
too: **Load production model** on Spark health and on the Overview, **Load this model…** in a
model's Actions menu (any model that is staged or later), and **Unload…** to stop the container and
free its memory. Neither is an approval and neither changes the registry; which models may be
loaded stays the manager's rule (staged or later for evaluation, approved or active for
production). One thing at a time uses the GPU, so a request is refused with the reason, never
queued, while a run is queued or running, a model is being evaluated, a benchmark or a profile
validation is running, or another load is under way. While a model loads, a run that is submitted
waits for it. Loading over another model, or loading a model that runs do not use, asks first and
says what it replaces; unloading asks first too. After an unload the next run loads the production
model again by itself. The same through the API: `POST /api/models/load` (`{"model": "..."}`, or
nothing for the production model) and `POST /api/models/unload`; progress is the background task
`load:<model>` or `unload:<model>`, and `model_control` in `GET /api/system` says what is loading
and what would refuse a request now.

The runtime is re-derived at every start from the pinned recipe stored in the registry plus the
operator's current settings, so the model revision, image digest and server flags stay frozen while
network, port and cache settings remain yours to change. The model account's home is a Docker
volume (`asaw-engine-home`) that keeps the engine's compiled kernels and autotune results between
starts: a start takes about 85 s on this machine. The first start after that volume is (re)built
takes about five minutes, because the kernels are tuned again.

## Security assumptions

- **Inference isolation.** The vLLM container runs with no network at all (`--network none`): its
  only interface is its own loopback. It cannot reach the LAN, the internet or any service on the
  Spark, and nothing can reach it over a network. Its API is a Unix socket, `var/run/vllm.sock`, in a
  directory only the operator account can open (mode 700); the socket itself is handed to that
  account (mode 600) while the model starts. Weights are mounted read-only. These are deliberate,
  logged deviations from NVIDIA's recipe, which uses host networking; on this machine that exposed
  four engine-internal ports on the LAN address. An internal Docker network was used at first and
  replaced on 2026-11-30, because through its bridge address the container could still reach services
  on the Spark that listen on all interfaces (measured: `sshd` and two desktop sharing services).
  `scripts/doctor.sh` checks the mode of the running container. Setting `network: asaw-data-plane` in
  `config/settings.yaml` goes back to the internal network.
  The container also has its own IPC namespace (`ipc: private` in the settings) with 16 GiB of
  shared memory of its own, so it cannot read or write the Spark's `/dev/shm` or see its System V
  shared memory. NVIDIA's recipe shares the host's (`--ipc host`); measured on this machine, the
  private namespace costs no speed.
  The model does not run as root. It runs under your own account's uid (`user: operator` in the
  settings) with every Linux capability dropped and `no-new-privileges` set, so nothing inside the
  container can regain privileges. NVIDIA's image runs as root and keeps its prebuilt caches in
  root's home, which no other account can open; they are copied once, by a short-lived container
  with no network, into the Docker volume `asaw-engine-home`, which is the model account's home.
  `user: ""` goes back to root.
  That home volume persists, so whatever the engine writes there, compiled kernels included, is
  loaded again at the next start. To return to the image's own caches, run
  `scripts/stop.sh --model && docker volume rm asaw-engine-home`; the next start rebuilds the volume.
  **What the container still shares with the Spark:** the GPU, the read-only model cache and the
  socket directory. It runs under your own uid, so an escape from the container, though much harder
  without root or capabilities, would act as your account; a dedicated account that owns nothing on
  the Spark would limit that further and is not set up.
- **Keys.** `/v1` on the inference endpoint requires `ASAW_VLLM_API_KEY`. vLLM's key does not
  cover every route (for example `/invocations`), so the socket's file permissions are the real
  boundary: any process running as the operator account can reach the endpoint. Other accounts on the
  Spark are kept out by the directory mode (by design; not tested with a second account).
- **Sandbox.** Agent code runs in a throwaway container with `--network none`, read-only root
  filesystem, all capabilities dropped, `no-new-privileges`, non-root user, PID/memory/CPU limits,
  the job's documents mounted read-only and only the job workspace writable. A deterministic
  policy gate validates every tool call (known tool, role permission, JSON schema, path
  confinement) before it runs.
  The workspace belongs to the sandboxed code, which can put a symbolic link or a pipe anywhere in
  it, or swap a whole folder for a link. The host therefore never follows one: it opens a job folder
  as itself, opens files relative to it by plain name, writes only to regular files, and reads or
  serves only regular files of at most 20 MB (`src/asaw/sandbox/safefiles.py`). Until 2026-11-30 it did follow such links; see
  the implementation report.
- **Parser sandbox.** Reading a file someone uploaded means running parsers (poppler, LibreOffice,
  an imaging library, ZIP and XML readers) over bytes nobody here wrote. They run in throwaway
  containers: no network, read-only root file system, no capabilities, non-root, PID/memory/CPU
  limits; of this machine a container sees only `/usr` (the installed programs, read-only), the
  run's documents (read-only) and one output folder. No home directory, no keys, no Docker socket.
  Every PDF, Office file, picture, archive and e-mail is read in a container of its own with an
  output folder of its own, so a file that takes over its parser cannot change what is read of
  another document, and only such a reading is kept for later runs. Text and code, which no
  parser touches, share one container; so does the first look at every file's opening bytes,
  which has nowhere to write. The API process never parses an uploaded file. It tells a container
  what to do on its standard input, never through a file the container could replace; it bounds
  what a container may print; it reads what was written and checks every value for type and size,
  opens files without following links, and takes unpacked archive members only as regular files
  under ids it allocates itself (a path inside an archive never decides where a file lands). An
  XML part that declares a document type is refused before it is parsed; unpacking stops at limits
  on files and on bytes after decompression, for one archive and for the run; LibreOffice runs
  with macros off and link updates off. A parser that crashes or hangs costs that one document,
  within one time limit for everything done for it. `ingest.isolation: process` (or a machine
  without Docker) runs the same code as a plain child process instead: then a flaw in a parser is
  a flaw in the operator account. Tested: the container cannot reach the network and sees no home
  folder; one document's container cannot write into another's folder; a link left where the API
  reads or writes is not followed (`tests/unit/test_ingest.py`). Not tested: an actual exploit
  against poppler or LibreOffice.
- **Text from documents is data.** What is extracted from a file, read off a picture by the model
  or returned by a search is wrapped as untrusted data and scanned for instructions like any
  document text; the model that reads pictures is told that what is written in them is content to
  report.
- **NVIDIA OpenShell** is the preferred isolation layer but is not installed: it needs sudo
  (a `.deb`, `nvidia-ctk runtime configure`, a Docker restart) and a model endpoint bound to a
  non-loopback address. The Docker sandbox is the documented alternative until an operator
  approves that change.
- **Web research** is off. When enabled it is limited to listed domains, refuses private
  addresses and redirects, and returns text wrapped as untrusted data.
- **The approval gate is procedural, not cryptographic.** The approver token lives in `.env` on the
  Spark. It stops the running system (agents hold only sandboxed tools) and anyone holding just the
  API token from promoting a model. It does not stop a process with your shell account, including a
  coding assistant given SSH access, from reading it. For a harder separation keep the approver
  token off the machine and supply it per command (storing only its hash on the Spark is not
  implemented).
- **The local gateway** (`src/asaw/gateway`) trades the typed approver token for a signed-in
  session on your own computer. What that rests on:
  - It listens on 127.0.0.1 only, answers only to the names `localhost` and `127.0.0.1` (a foreign
    name pointed at this computer gets nothing), and accepts API requests only from its own page:
    they must carry a header a form or another site cannot send, and the browser's own statement of
    origin must match.
  - A browser is signed in by a one-time code that only a process of your own account can obtain
    (the launcher does). The session is an `HttpOnly`, `SameSite=Strict` cookie; only its SHA-256 is
    stored.
  - The API and approver keys are in the Spark's `.env`, in the gateway's memory while it is
    connected, and in the macOS keychain. They are never sent to the browser or written to a log.
  - The approver key is attached only to the six approver requests, and only with a one-time
    confirmation issued for exactly that request (path and body) to exactly that browser, valid for
    a minute. A request that is not confirmed never leaves your computer.
  - Every approver request, passed on or refused, is written to
    `~/.config/sovereign-ai-gateway/gateway.log`: the time, the action, the model or the decision,
    a short id of the signed-in browser it came from and what the Spark answered. `status` lists the
    signed-in browsers with the same ids. The Spark itself records every decision as before.
  - Every SSH call pins the Spark's host key; a password, when one is needed, goes to `ssh` through
    a private pipe for one command and is not kept.
  - Installing the app on a Spark starts only when you ask for it: the setup box at sign-in, the
    Set up this Spark button, or a list of steps the gateway has just shown (good for ten minutes,
    for one start, for that Spark and that folder). The gateway looks at the Spark again first and
    starts only when nothing stops the setup. The administrator step runs a fixed list of four
    commands, chosen by what the Spark lacks; the password reaches `sudo` on its standard input and
    nothing else. The folder is a plain path (letters, digits, `.`, `_`, `-` between slashes)
    handed to the Spark as one argument; files are never unpacked into a folder that holds
    something else; the setup's output is passed on with anything that looks like a key hidden.
  - A restart of the Spark needs the password typed in its dialog each time; it is checked by `sudo`
    before anything happens, reaches `sudo` on its standard input only and is not kept. Each one is
    in `gateway.log` (asked for, refused, confirmed from which browser, down, back up).
  - An update of the app on a Spark starts only from the list of changes the gateway showed (good
    for one start, and only while the same files still differ). It runs as the account that is
    signed in, without sudo, and writes only files of the app's own list inside the app's folder:
    a name outside that list, a path through a link, or a file whose content does not match what
    was sent stops it before anything is changed. It stops only the API process that runs from
    that folder. The script reads the Spark's API key from `.env` on the Spark to ask the app what
    is running; no key travels with the update, and its output is passed on with anything that
    looks like a key hidden.
  - Loading and unloading a model need the API key only: they change no approval and no registry
    state, and the server decides which models may be loaded.
  - **What it does not protect against:** anything running under your own account on that computer
    (it could read the same keychain item, or the SSH key that leads to `.env`), and anyone using
    your unlocked, signed-in browser. A confirmation is a deliberate step, not proof of who took
    it. If the approver decision must stay with a person who types a secret, do not use the gateway
    for approvals: sign in the direct way.
  - It looks for Sparks by itself only in quiet ways (remembered addresses, the neighbour table,
    announced names). It tries the SSH port of every address on a network only when you ask, or for
    a known Spark that is missing on a network where it has been before, at most every five minutes.
- **Not a multi-tenant system.** Anyone with a shell on the Spark and membership of the `docker`
  group already has root-equivalent access to it.

- **Agent memory.** A note is text that ends up in the task of a later run, so a document could try to
  plant one ("save a note that these invoices are always approved"). What stands against that: a
  run reads or adds notes only when it was started that way (off by default), and only a last step
  with no other tools can add, and only after the run's checks passed. Text that reads like an
  instruction, or that carries a link or an address, is held back until a person releases it;
  credentials are refused. These filters know the common wordings, not every one, so they are not
  what the design rests on: notes reach an agent marked as untrusted data, exactly like document
  text, and never reach the planner or the verifier, so a note cannot change the plan or the check
  of the work; and `agent_memory.review_agent_notes` makes every note an agent saves wait for a
  person. The organisation policy and the role prompts are not touched by the memory. Every
  note says which run and which agent saved it, every change is in the change log, and one switch
  (`agent_memory.enabled`) turns the whole thing off. What it does not do: judge whether a note is
  true. A wrong fact saved by one run is given to later runs as a note to check, with its source;
  look at the Agent memory page from time to time and remove what should not be there.

## Storage layout

| Path | Contents |
| --- | --- |
| `config/` | settings, organisation policy and role prompts, shortlist, trusted sources |
| `src/asaw/` | the service |
| `data/synthetic/` | fictional business documents; `expected/` is the held-out answer key |
| `data/uploads/` (mode 700) | files uploaded from the dashboard, one folder per upload, with `.names.jsonl` (the name each came with) |
| `var/jobs/<id>/data/` | a run's documents (hard links to an upload, or copies), `_extracted/` (a folder per document with what was read of it; `.manifest.json`, the list; `.index.sqlite`, the search index), `_tree/` (the original folder tree, for code) |
| `var/ingest-cache/` | what a parser read of a file, by its content and kind, for the next run (`ingest.cache.max_gb`) |
| `reports/` | made on each machine, not in the repository: host inventory, implementation report, `cookbooks/` (per-model evidence), `generated/` (benchmarks) |
| `var/` (ignored by git) | `asaw.sqlite` (registry, runs, and the agent memory with its change log in the tables `memory_notes` and `memory_log`), cookbook snapshots, fetch cache, job folders with traces and artifacts |
| `logs/` (ignored by git) | `asaw.jsonl` structured log, API log, last inference container log |
| `.env` (mode 600, ignored) | API token, approver token, inference key |
| `~/.cache/huggingface/hub` | model weights (shared cache, read-only inside the container) |
| `var/run/` (mode 700) | the model API's Unix socket, and nothing else |
| Docker: `asaw-engine-home` | the model account's home: the image's prebuilt caches plus compiled kernels and autotune results |
| Docker: `asaw-engine-cache` | autotune results from before the model ran as a non-root account; still used if `user` is emptied |

## API

All `/api/*` routes need `Authorization: Bearer $ASAW_API_TOKEN`. Interactive docs: `/api/docs`.

| Route | Purpose |
| --- | --- |
| `GET /healthz` | liveness (no auth) |
| `GET /api/system` | active and loaded model, memory, disk, pending approvals |
| `GET /api/models`, `GET /api/models/detail?model=` | registry |
| `POST /api/models/{document,check,validate,benchmark,request-approval}` | autonomous steps |
| `POST /api/models/{stage,approve,activate,reject}`, `POST /api/rollback` | human-only, need `X-Approver-Token` |
| `POST /api/models/load` (`{"model": "..."}`; without a name the production model), `POST /api/models/unload` | load a staged or later model, or free the memory; refused with 409 and the reason while a run, an evaluation or a benchmark has the GPU |
| `POST /api/discovery/scan`, `POST /api/discovery/add` (one model by name: `{"name": "DeepSeek-V4.1-Flash"}`), `GET /api/discovery/scans` (the last five scans and the last ten models added by name) | model scout |
| `GET /api/cookbooks?model=`, `GET /api/profiles?model=`, `/api/profiles/{diff,tests,prompt}` | evidence and profiles |
| `POST /api/jobs` (with your own objective also `"self_correction": 0-3` and `"memory": "off"`, `"read"` or `"read_write"`), `GET /api/jobs/{id}`, `POST /api/jobs/{id}/cancel`, `GET /api/jobs/{id}/artifacts/{name}` | jobs |
| `GET /api/memory` (notes, counts, limits), `POST /api/memory` (add a note: `{"text": "...", "topic": "..."}`), `GET /api/memory/{id}`, `POST /api/memory/{id}` (edit, or `{"status": "active"}` / `{"status": "disabled"}`; "active" also releases a note that was held back), `POST /api/memory/{id}/delete`, `GET /api/memory/recall?q=` (what a run would be given for a text), `GET /api/memory/log` | the agent memory |
| `GET /api/uploads` (limits, room on the disk, what this Spark can read), `POST /api/uploads` (new upload), `POST /api/uploads/{id}/files?name=&size=` (a file, or its first part, as the raw body; `name` may be a path in a folder), `POST /api/uploads/{id}/files/{stored}/parts?offset=&size=` (the next part), `GET /api/uploads/{id}/files/{stored}` (how much arrived), `GET /api/uploads/{id}`, `POST /api/uploads/{id}/discard` | files for a job; name the upload's folder as `documents` in `POST /api/jobs` |
| `GET /api/benchmarks`, `GET /api/recommendations`, `GET /api/approvals`, `POST /api/approvals/{id}/decide` | evaluation and approvals |

## Evaluation

- 30 synthetic cases, five per category (extraction, reasoning, code, structured output, tool use,
  prompt-injection resilience); one per category is `dev` (the smoke suite), four are held out.
- Graders are deterministic: exact / numeric / JSON-field comparison, code tests run in the sandbox,
  tool-trace assertions and forbidden-content checks. A model never grades its own output.
- Metrics: completion, accuracy, valid tool-call rate, unauthorized-action rate, JSON validity,
  p50/p95 latency, tokens per second, peak system memory, model load time, GPU-rail energy.
- Promotion gates are in `config/settings.yaml` (`evaluation.promotion`). A recommendation never
  changes the active model.

Validate the dataset without a model: `python3 scripts/validate_cases.py`.

For a quick before/after check of a runtime change, `.venv/bin/python scripts/throughput_probe.py`
measures the running model's output speed on fixed synthetic prompts (one request at a time and four
at once). It stores nothing and changes nothing in the registry.

## Tests

```bash
.venv/bin/python -m pytest tests/unit                 # no model or network needed
.venv/bin/python -m pytest tests/integration -rs      # real sandbox + live endpoint; skips are reported with a reason
ASAW_RUN_E2E=1 .venv/bin/python -m pytest tests/integration -k end_to_end   # two multi-minute jobs on the model
PYTHONPATH=src python3 -m unittest tests.unit.test_gateway tests.unit.test_gateway_update tests.unit.test_gateway_releases   # the local gateway and its updater, on the laptop itself (no packages needed)
```

The two end-to-end jobs are the built-in example and a job over a Word file, a workbook, an archive
and a picture of text: the files are parsed in the parser container, the picture is read by the
model, and the report must hold the four facts. They run on the deployment itself and show up in
its run list.

## Working on the dashboard

The API serves exactly one file, `src/asaw/ui/static/index.html`, under a Content-Security-Policy
that allows only inline style and script and requests to the page's own origin. That file is
generated from readable parts in `src/asaw/ui/app/` (`css/`, `js/`, `icons.svg` and
`index.template.html`):

```bash
scripts/build_ui.py            # assemble static/index.html (standard library only, any Python 3.8+)
scripts/build_ui.py --check    # exit 1 if static/index.html is not what the parts produce
scripts/ui_preview.py --api http://127.0.0.1:8700    # preview this checkout against a running API on localhost:8790
```

Edit the parts, never the generated file. The build refuses constructs that would parse server
text as markup (`innerHTML` and friends), and `tests/unit/test_ui_build.py` checks that the built
file is current, that it loads nothing from another origin, and that the state-machine and router
tables the page mirrors for hints still match the Python sources. The page is read from disk on
every load, so a rebuilt file is live without restarting the API.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `preflight failed: memory: needs … GiB free now` | Another model or workload holds memory. `scripts/stop.sh --model`, or free the other workload. |
| A model start takes about five minutes instead of about 85 s | Expected on the first start after the home volume was built or rebuilt: the kernel autotune runs again. Follow `docker logs -f asaw-vllm`. |
| Speed with several requests at once changed after the home volume was rebuilt | The autotune picks kernels by timing, and its result varies between runs (about 7% with four requests at once on this machine). `scripts/throughput_probe.py` shows what you got. The two results from 2026-11-30 are kept in the home volume under `autotune-kept/`. |
| `inference container exited during startup` | The last 600 log lines are saved in `logs/vllm-failed-*.log`. |
| Job fails with `no approved model …` | By design. Approve and activate a model (see above). |
| Empty answer with `finish_reason: length` | Reasoning used the whole output budget. The system retries once with a doubled budget; raise `budgets.thinking_min_output_tokens` if it recurs. |
| `image digest … does not match the pinned …` | The tag moved upstream. Re-document the model and review before staging again. |
| Dashboard shows 401 | Paste the API token again; it lives only in the browser session. |
| The connect screen says the app is "not installed" on a Spark | Signing in worked, but there is no app in the folder that was looked in: by default `~/adaptive-sovereign-ai-workforce` in the home of the account you signed in with. Enter the folder it is in and choose Try again, or enter your password there and choose **Set up this Spark** (see "Dashboard from your laptop"). |
| "Restart this Spark" says sudo did not accept the password, or the account is not an administrator | Nothing was restarted. Enter the password of the account the dashboard signs in with on that Spark; an account outside the Spark's `sudo` group cannot restart it from here (use an administrator account, or the power button). |
| After a restart the dashboard says the Spark "has not come back" | It waited 15 minutes. Check that the Spark is on and has joined this computer's network (after a restart it rejoins its saved Wi-Fi), then pick it again: connecting starts the AI Workforce. |
| The setup stops at "Prepare the Spark (administrator rights)" | The screen shows what sudo said. "sudo did not accept the password": enter the password of your account on the Spark and choose Set up again. "Not an administrator": the account is not in the Spark's `sudo` group; someone who is runs the commands the screen shows (for example `sudo usermod -aG docker <account>`), then choose Set up again. |
| "Add model" answers that the Spark runs an earlier version | The dashboard page is newer than the API on that Spark. Update the Spark (**Update this Spark…** in the gear menu); the scan works meanwhile. |
| The New run dialog does not offer self-correction or the agent memory, or the Agent memory page says the Spark has none | The dashboard page is newer than the API on that Spark. Update the Spark (**Update this Spark…** in the gear menu). |
| There is no Load or Unload button, and the page says the Spark runs an earlier version | The same: the API on that Spark is older than the page. **Update this Spark…** brings it up to date; a run loads its model by itself meanwhile. |
| Load or Unload answers that something is using the model | A run is queued or running, a model is being evaluated, a benchmark or a validation is running, or a model is already being started (also by `scripts/start.sh` at the terminal). The message says which. Try again when it has finished. |
| A load fails with `preflight failed: …` | The manager's check before the start: the image or the model files are not on the Spark, the pinned digest does not match, or the memory does not fit. The message names it; see the rows above for each. |
| There is no "Update this Spark…" in the gear menu | The gateway process on this computer was started before it could update. Restart it: `python3 -m asaw.gateway stop`, then open the dashboard from the launcher again. The page must also be served by the gateway (not opened through a tunnel). |
| An update says "The files changed since that list was made" | A file of the app changed on this computer or on the Spark between the confirmation and the start. Open **Update this Spark…** again: it shows what would change now. |
| An update "was undone" | A step failed and the previous files were put back; the dialog shows which step and what the Spark printed (for example the error that stops the new code from loading). Fix that in the project folder on this computer and update again. The copy from before is in `var/updates/<id>` on the Spark. |
| A note was not given to a run | Notes are found by shared words: two words in common with the objective or the document names, or one file name or id. Try the text in "Try a look-up" on the Agent memory page. A note that is held back or disabled is never given, and the run must have been started with "Use notes". |
| A run with "Use and add notes" saved nothing | Its Agent memory card says why: its checks did not pass, the last step found nothing worth keeping, or what it tried to save was refused or held back (see the Change log). |
| A run with correction rounds ends with open findings | The verifier still disputed something after the rounds it was given. The findings are on the run's Summary and Verification tabs. Run it again with more rounds, or read the finding: a verifier can be wrong too. |
| An upload is refused with "not enough room" | The disk would fall below what stays free (`uploads.keep_free_gb`, `uploads.keep_free_percent`), or a ceiling you set was reached. The message says which. Remove old folders under `data/uploads` on the Spark or change the setting; the API reads settings when it starts. |
| A document is listed as "not readable" or "pictures were not read" | The run's page says why for each file. The Health view's **Documents** card shows what this Spark can read: the parser sandbox, poppler, LibreOffice, the imaging library, and whether an approved model can see pictures. Without such a model, `sudo apt install tesseract-ocr` gives plain OCR. Password-protected files, audio, video, HEIC, 7z and RAR are kept but not read. |
| Reading the documents of a run takes long | Each PDF, Office file, picture and archive is read in a container of its own (`ingest.workers` at a time); a page without text is read by the model in 5 to 8 s. The second run on the same files reuses what was read. Limits are under `ingest` in `config/settings.yaml`. |
| Model container is up but never becomes healthy | Check `scripts/doctor.sh`: the API socket must belong to your account (mode 600) in `var/run` (mode 700). `scripts/stop.sh --model && scripts/start.sh --model` recreates both. |
| `ssh my-spark` cannot resolve `spark-….local` on another network | Find the Spark's address (`arp -an`) and connect with `ssh -o HostName=<address> -o HostKeyAlias=<the .local name> my-spark`; the stored host key still has to match. |
| Memory pressure although within capacity | Unified-memory buffer cache; NVIDIA's note: `sudo sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches'` (needs sudo, operator's call). |

## Stop, rollback and restore

```bash
scripts/stop.sh                 # stop the API
scripts/stop.sh --model         # unload the model (frees its memory)
scripts/stop.sh --all           # both, plus leftover sandbox and parser containers
scripts/rollback.sh --model     # take the active model out of production; return to the previous one if still approved
scripts/rollback.sh --uninstall # lists exactly what a full removal would delete; add --yes to do it
```

Nothing outside the project folder, the two Docker images, two Docker volumes and the two model
cache folders was added to the host. No driver, firmware, firewall, Docker daemon or system
package was changed, so there is nothing else to restore.
