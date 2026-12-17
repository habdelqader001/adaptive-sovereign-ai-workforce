# What changed

Each version's points are shown in the dashboard under Versions. They are written for the person who
runs a Spark, not for the one who wrote the code.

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
