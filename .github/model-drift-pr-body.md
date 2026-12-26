## What this pull request does

The weekly Model Drift workflow drafted new releases of known model
families from [OpenRouter](https://openrouter.ai) into
`packages/core/src/model-profiles.ts` and regenerated
`docs/reference/models.md`; the list is visible at
[getpromptscript.dev/reference/models](https://getpromptscript.dev/reference/models/)
once this merges and the docs deploy. The drafted entries carry the id,
the display name, and the OpenRouter listing date; the id doubles as the
API id. The pull request merges itself as soon as every
check passes; when a floating alias moved, the catalog tests fail on
purpose and it waits for a human.

## Checklist before merging

Only needed when the checks do not pass: the core catalog tests fail on
purpose until the hardcoded expectations match the values you verified.

- [ ] Verify release dates against the provider pages; OpenRouter reports
      the day it listed the model, not the release day.
- [ ] Verify retirement dates and statuses; OpenRouter rarely carries them.
- [ ] Verify the drafted `pricing` against the provider pricing page; the
      draft carries OpenRouter's list price dated with the day of the run.
      When OpenRouter lists a different price for an existing entry, update
      it by hand with a new `checkedOn`; the workflow never rewrites a price.
- [ ] Check the API id on the provider page; set `apiId` when it differs
      from the drafted id.
- [ ] Verify `rejectsSampling` on the provider page; the draft copies it from
      the release before the new one, and a new model can differ.
- [ ] Check successors across families and floating aliases
      (`opus`, `sonnet`, `haiku`, `fable`), then sweep the docs, run
      `pnpm docs:validate --update-outputs`, `./scripts/sync-skill.sh`, and
      `pnpm prs compile` when an alias moved.
- [ ] Check target-specific names against the tool pages; set targets in
      `MODEL_TARGET_SCHEMES` or `promptscript.yaml` when they differ.
- [ ] Update the hardcoded core catalog expectations (floating aliases,
      replacements, pinned snapshots) with the values you verified.
- [ ] Run the model catalog pipeline:
      `pnpm nx run-many -t test -p core,formatters,validator` and
      `pnpm docs:models`.

See [Updating the Model Catalog](../blob/main/CONTRIBUTING.md#updating-the-model-catalog)
in CONTRIBUTING for the full manual process.
