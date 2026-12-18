# What changed

Each version's points are shown in the dashboard under Versions. They are written for the person who
runs a Spark, not for the one who wrote the code.

## 0.5.2

- Tailscale has its own page, under System in the sidebar (also a button on Spark health).
- A Spark whose last system update was cut off could not install Tailscale ("dpkg was interrupted"). The page now says so,
  and Connect offers to finish that update first. Only when you tick it: it can take several minutes and restarts Docker,
  so a loaded model stops; a new kernel or driver in it needs a restart of the Spark.

## 0.5.1

- The connect screen has one Search again button. It also tries every address on the network, which takes a few seconds,
  so "Scan this network" is gone.
- A Spark added by its address is shown by its own name (for example spark-047d) instead of that address, and is looked
  for by that name when its address changes.

## 0.5.0

- The Mac app updates itself. When a new version is published, it downloads it and checks it: signed by the publisher,
  made by the same developer, accepted by Apple. It then restarts as that version once the dashboard has not been used for
  ten minutes, or right away when you choose Update in its menu or under Versions. You can turn this off under Versions.
- If a new version does not start, the app goes back to the one before by itself and does not try that version again.
- Spark health: connect the Spark to Tailscale with just an auth key. The password is needed only the first time, to
  install Tailscale and start its service. An option, off by default, lets the robotic-sim team's SSH key log in without a
  password; Disconnect always removes that key first and checks that Tailscale really stopped.
- Coming from 0.4.0: choose "Update the dashboard to 0.5.0" under Versions once. After that the app keeps itself up to date.

## 0.4.0

- The dashboard can be a Mac app: double-click it and the dashboard opens, without Terminal and with Python included. Its
  icon in the menu bar shows which Spark is connected, opens the dashboard again and quits it.

## 0.3.0

- A model without an NVIDIA recipe is no longer a dead end. The Spark looks in vLLM's own recipes next, which covers
  models such as openai/gpt-oss-20b.
- If neither has a recipe, you can approve a search of Hugging Face, GitHub and two forums. You get a list of sources
  from lowest to highest risk, choose one, and the evaluation goes on from there.
- Settings from such sources are filtered, run in an official container without network access, and are marked as not from
  NVIDIA until you approve the model.
- Models that keep their weights in several formats are downloaded once: 14 GB instead of 41 GB for gpt-oss-20b.

## 0.2.0

- New Versions panel: the dashboard finds published versions on GitHub, checks that they are signed by the app's
  publisher, and installs the one you choose on the connected Spark. You can go back to an earlier version the same way.
- The dashboard on your computer moves to the new version together with the Spark.
- Uploading documents no longer fails during the first ten minutes after a Spark was restarted.
