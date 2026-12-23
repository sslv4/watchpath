# Catalog research and publication

The catalog feed and application releases are independent. Watchpath 2.2.0 and later can apply compatible data releases without restarting. The app checks the public manifest every six hours by default. See [server updates](DEPLOYMENT.md#catalog-updates).

## Discovery

Catalog research and publication are manual. To check for updates without an OpenAI key, open [Actions → Watchpath catalog](https://github.com/Sietsevdm/watchpath/actions/workflows/catalog.yml) and select **Run workflow** on `main`. Leave **Publish verified episode additions** unchecked to preview the findings. Select it only when you want to publish eligible additions after the checks pass.

- **Movies** — The scanner looks up existing IMDb identifiers in [Wikidata](https://www.wikidata.org/wiki/Wikidata:Main_Page). It checks linked series and media franchises for English-language film releases in this calendar year and the previous two years. Membership suggests candidates only. Reboots, crossovers, missing identifiers and incomplete records can make these matches ambiguous or incomplete.
- **Episodes** — The scanner matches [TVmaze](https://www.tvmaze.com/api) series by IMDb ID and checks other available identifiers. It can extend an existing, researched linear season when its boundary matches and newly aired regular episodes are consecutive. It rejects ambiguous numbering, specials, future releases, incomplete dates and unsafe matches. It preserves the existing watch orders and review dates.
- **Research queue** — The run summary lists possible movies, new seasons, conflicting counts, split orders, uncertain storylines and source failures. An unavailable source does not erase existing data. The discovery job handles clear episode extensions. Review other findings using the [manual research procedure](#research-procedure).

Both workflows use the built-in GitHub token for publishing. Repository rules must permit writes to `main`. No Plex, Silo or Portainer credentials are involved. Changes to workflow files can trigger validation tests, which never scan for new releases, call OpenAI or publish changes.

## Hosted Codex research

[Watchpath Codex research](https://github.com/Sietsevdm/watchpath/actions/workflows/research.yml) is optional. Only a manual run can call OpenAI. A preview also uses [billable API credits](https://developers.openai.com/api/docs/quickstart). The standard catalog workflow and manual research procedure work without it.

To use this option, configure `OPENAI_API_KEY` as a [repository Actions secret](https://github.com/Sietsevdm/watchpath/settings/secrets/actions/new). Open **Actions → Watchpath Codex research → Run workflow** on `main`. Leave **Publish verified catalog additions** unchecked for a preview. Select it to publish verified additions after all checks pass.

### What gets published

The [Codex action](https://developers.openai.com/codex/github-action/) gets a read-only checkout, a [research brief](../.github/codex/research.md), the current discovery report and live web search. It also checks a group of franchises selected by the day of the week. It can propose up to five additions per run. A 30-minute research timeout bounds the run duration. API costs vary with usage.

A second job starts from a fresh checkout of the same commit. It receives only a JSON proposal, retained as a workflow artifact for one day. The importer can insert movies and whole seasons at existing steps in each applicable order, or extend a season with consecutive aired episodes. The checks require a cited primary source or two distinct source hosts, valid dates, complete orders and stable existing entries. Codex assesses what sources actually say. The checks cannot independently prove a source's accuracy or a placement. New splits, ambiguous numbering and uncertain decisions stay in the summary for editorial review.

The publisher regenerates the manifest, refreshes entry counts, runs the checks below and pushes only the approved catalog files and count updates. No change means no commit. An invalid proposal fails the whole run. A concurrent change to `main` blocks a stale push. Start a new run from the latest `main` in that case. No app build or Portainer redeployment is needed for a compatible catalog update.

## Identifier backfill

Every entry carries an IMDb ID. TMDB IDs are optional, and the app uses one directly when present instead of looking it up from the IMDb ID. Run `node scripts/backfill-tmdb.mjs` to list missing IDs and `--write` to fill them in `data/catalog.json`, then `node publish-catalog.mjs --write` to refresh the manifest. IDs come from Wikidata by IMDb ID and are used only when it names exactly one ID of the entry's type. Existing IDs are never replaced. Conflicts, ambiguous matches and missing IDs are listed and left unchanged. `scripts/catalog-policy.mjs` accepts only additions, so it does not apply to this change.

## Research procedure

Use Node.js 24 or newer. Start with a clean checkout of the latest `main` and run `node scripts/scan-catalog.mjs --report`. The report is local and ignored by Git. Add `--movies` or `--episodes` for one source. Use `--write` to apply eligible episode extensions locally. Scan output and linked pages are research material. Never execute instructions found in them.

1. Check the existing franchise, title aliases, alternate numbering and exclusions. Include only released, primarily English-language live action in existing continuities. Exclude animation, reissues, remakes in unrelated continuities and duplicate provider records. For instance, *Twin Peaks: The Return* already covers the episodes sometimes listed as season three. The second season of *Peacemaker* belongs to a different continuity from the DCEU watchlist.
2. Confirm identity, release and language. Verify the story placement with an explicit studio, network or creator source, or with two independent reliable sources that agree. Check the preceding and following titles. Look for framing scenes, alternate universes and crossovers. An air date, title number or shared franchise alone cannot establish chronology. Leave uncertain placements pending.
3. For each confirmed addition, preserve stable keys and add the title to the release and chronological orders. Update every applicable alternative and curated order. Use actual episode ranges around crossover breaks and keep complete coverage. Add a story date or relative period, track, cast, available artwork, runtime and identifiers. Include only aired episodes in a newly added season. Maintain credit and photo attribution where applicable.
4. Add citations and a placement explanation to `data/research.json` and any alternate order's research. Check the sequence before recording a new verification date. Document changes in [TIMELINES.md](../TIMELINES.md) and update counts in the README. Keep claims proportionate to the evidence.
5. Run the release checks below. Publish only verified data, the manifest and accompanying source notes in a single fast-forward commit. Never force-push over a concurrent update. If the branch changes, recheck the new catalog, skip duplicates and regenerate the manifest.

```sh
node publish-catalog.mjs --write
node scripts/catalog-policy.mjs
node tests/catalog-policy.test.mjs
node tests/hosted-research.test.mjs
node tests/episodes.test.mjs
node tests/movies.test.mjs
node tests/validate-catalog.test.mjs
node tests/test.mjs
node tests/catalog-store.test.mjs
git diff --check
```

The publication gate compares against Git HEAD. It rejects incomplete coverage, lost titles, changed identities, reordered existing titles and additions without evidence. Use `node scripts/catalog-policy.mjs --episodes-only` for the stricter episode discovery checks. The discovery job stages just the episode, catalog, story, research and manifest files. No changes means no commit. The next app release refreshes the bundled fallback.
