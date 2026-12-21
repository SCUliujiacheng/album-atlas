# When should a photo go to the review tray?

Album Atlas uses example photos to rank personal albums. The first question is whether the closest album is correct. The second is whether a photo from an entirely different album gets filed anyway. We tested both on a fixed sample of outdoor scenes.

## Android filing and preview

### Android 1.11 · larger reference albums

With full access, 4–6 destinations and at least 16 eligible photos in **every** destination, the app now samples 16 evenly spaced examples per album. This keeps the existing ceiling of 96 reference photos. All other scopes keep the earlier rules. A larger scope can be slower on its first batch. Newly filed copies are excluded from future reference scans while tracked.

The pooled decision needs agreement of visual and semantic evidence, a score of at least 0.94 and the existing duplicate safeguards. Each album’s 16 examples then form four disjoint groups. Group `i` uses positions `4*j + ((i+j) % 4)` for j = 0–3. At least three groups must rank the same album first, at least two must also independently pass the four-example gate, and no group may auto-file to a competing album. A close call stays available for manual review. Scores are decision criteria, not probabilities.

**Paired Android 15 measurements.** Both builds saw exactly the same files in identical MediaStore order, in airplane mode, using copy mode with no manual decisions. Version 1.10.1 saw the same albums of 16 but sampled only positions 0, 5, 10 and 15. Actual destination copies were checked against anonymous source file hashes. Each run processed 192 photos in seven pages. The app only creates a backup for a page with writes. After a process restart and undo, all 1,536 paths and file digests matched in both runs.

| Trials | Version | Filed | Correct | Wrong album | No destination but filed | Review | Precision | Coverage |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1–4, 768 queries | 1.10.1 | 241 | 233 | 3 | 5 | 527 | 96.7% | 31.4% |
| 1–4, same queries | 1.11.0 | 258 | 254 | 1 | 3 | 510 | 98.4% | 33.6% |
| 5–6, 384 new queries | 1.10.1 | 136 | 129 | 0 | 7 | 248 | 94.9% | 35.4% |
| 5–6, same new queries | 1.11.0 | 123 | 122 | 0 | 1 | 261 | 99.2% | 32.0% |

The original trials reuse the earlier 768 queries and share 64 reference images across the four runs. Only the order of the references changes between those runs. Candidate approaches have been compared on this set before. The two new trials use 512 distinct JPEGs disjoint by SHA-256 from 1,816 prior images, with 128 new reference images total. They use highway, open country, street and tall building as destinations and coast, mountain and forest as distractors. All six trials use four destinations, 128 known queries and 64 distractors per trial. They come from one outdoor-scene collection. This gives no estimate for personal libraries, screenshots, faces or events, or for five or six destinations.

In two additional **functional checks** on the emulator, trial 5 gained a coast destination and trial 6 gained both coast and forest. Of 192 queries in each check, 73 and 72 were filed respectively. The written files matched the labels, and undo restored the original paths and digests. These checks reuse the queries above and change the set of valid answers. There is no matched older build for these two configurations. They are excluded from the comparison.

In trial order the automatic counts changed from 63, 51, 69, 58, 61, 75 to 63, 69, 61, 65, 65, 58. Errors changed from 6, 1, 1, 0, 0, 7 to 2, 0, 1, 1, 1, 0. Precision improved in both aggregate comparisons, but there were new errors, and seven fewer correct automatic filings on the new set. Keep originals and review uncertain photos.

**Reproduce locally.** Prepare the earlier manifests and pinned ZIP as described below. Use a new output directory. Run the two last commands for each N from 1 through 6, preserving manifest order within each album. Each paired evaluation uses identical queries for both scorers. The default four-example and `--mixed` evaluations still require four examples per destination.

```sh
python scripts/prepare-scene-blind.py ../atlas-scene-data ../expanded --expanded
python scripts/prepare-scene-blind.py ../atlas-scene-data ../expanded --expanded --verify
python scripts/extract-phone-descriptors.py ../expanded/trial-1.json ../desc-1.json
node scripts/evaluate-phone-dual.mjs ../desc-1.json test ../report-1.json --expanded
```

Desktop decoding produced 228 correct out of 234 automatic filings with the old rule and 251 out of 257 with the new rule on trials 1–4. On trials 5–6 it produced 125/136 and 124/125 respectively. Android reads system thumbnails and has a separate inference runtime. Do not pool these measurements or publish the trial photos.

### Android 1.10 · albums with few examples

In 1.9.1 a single album with fewer than three photos switched the entire scan to MobileNet. With full access, 1.10 keeps the dual comparison when two destination albums each have at least three examples. **All selected albums still compete.** One example can win the ranking or veto another album but cannot authorize an automatic write. A pair needs both examples and must pass the existing duplicate and agreement checks. The stricter 0.92 threshold still applies when any album has fewer than four examples.

| Android 15, same 768 queries | Automatic | Correct | Wrong album | No destination but filed | Review | Precision | Coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.9.1, one small album | 132 | 125 | 0 | 7 | 636 | 94.7% | 17.2% |
| 1.10.0, one small album | 161 | 160 | 0 | 1 | 607 | 99.4% | 21.0% |
| 1.9.1 and 1.10.0, four full albums | 241 | 233 | 3 | 5 | 527 | 96.7% | 31.4% |

Use the four device trials below. In trial 1 keep only the first reference from the coast album. In trial 2 keep two from forest, in trial 3 one from insidecity and in trial 4 two from mountain. Use manifest order. Leave other albums intact. For each build, requeue old deferrals and verify the actual copies and subsequent undo by file hashes. On the mixed trials 1.9.1 filed 43, 31, 27 and 31 photos. Version 1.10.0 filed 35, 40, 48 and 38. The first trial lost coverage, and the number correctly filed into the small albums themselves fell from 13 to 6. The overall gain came from other albums. The full-album control used the same queries and reproduced the earlier destinations exactly. These are repeated comparisons on outdoor scenes. They are not independent samples or evidence of accuracy on personal libraries.

For a desktop sensitivity check, run the command below on each descriptor file from trials 1–4 and the six additional trials. It repeats the test with each of the four destinations reduced to one or two references in turn. The 768 primary queries appear four times per condition. The 288 additional queries are also reused four times. Counts represent decisions across these repetitions.

```sh
node scripts/evaluate-phone-dual.mjs descriptors.json test --mixed
```

| Desktop replay | Decisions | Automatic | Correct | Precision |
| --- | ---: | ---: | ---: | ---: |
| Primary, one example | 3072 | 538 | 528 | 98.1% |
| Primary, two examples | 3072 | 596 | 586 | 98.3% |
| Additional, one example | 1152 | 193 | 187 | 96.9% |
| Additional, two examples | 1152 | 225 | 218 | 96.9% |

### Android 1.8

With full photo access, two or more destinations and at least three photos per destination, the app uses two quantized offline vision encoders. The old MobileNet gate below still applies to smaller or partially visible scopes. An encoder failure stops the page before any write. The preview and filing queue use the same decision. The app only preselects strong matches. Explicitly selecting a group of similar suggestions is a manual edit and is excluded from every automatic count below.

| Matched test conditions | Version | Queries | Automatically filed | Correct | Wrong album | No destination but filed | Review | Precision | Coverage |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Android 15 emulator, actual copies | 1.7 | 768 | 154 | 146 | 0 | 8 | 614 | 94.8% | 20.1% |
| Android 15 emulator, actual copies | 1.8 | 768 | 241 | 233 | 3 | 5 | 527 | 96.7% | 31.4% |
| Desktop, original JPEGs | 1.7 | 768 | 148 | 140 | 1 | 7 | 620 | 94.6% | 19.3% |
| Desktop, original JPEGs | 1.8 | 768 | 234 | 228 | 2 | 4 | 534 | 97.4% | 30.5% |
| Additional disjoint JPEGs | 1.7 | 288 | 50 | 46 | 0 | 4 | 238 | 92.0% | 17.4% |
| Additional disjoint JPEGs | 1.8 | 288 | 85 | 81 | 0 | 4 | 203 | 95.3% | 29.5% |

Precision is correct / filed. Coverage is filed / queries. The Android comparison saved 87 manual decisions at the same total error count, but introduced three wrong destinations among known photos. Of 527 deferred in 1.8, 251 have no correct album in the trial and 276 have a destination. A conservative system should leave all 256 unseen images alone. Results on these outdoor scenes cannot guarantee accuracy for people, events, screenshots or arbitrary personal albums. One of six additional trials had lower coverage. The four primary trials have been used for comparisons before, so the six additional trials use fresh images.

**On-device protocol.** On an isolated Android 15 x86_64 AVD in airplane mode, import the same 64 references and 768 queries from trials 1–4, giving files anonymous names. For each trial enable exactly four folders of four examples and one source of 192 queries. Ignore every other directory. Scan again, keep originals and process all pages, with no manual choices. Check each actual destination by the SHA-256 of its source. Undo each written batch, verify all original names and bytes, and requeue the deferred photos before comparing builds. The four 1.7 filed/error counts were 51/3, 32/1, 36/4 and 35/0. In 1.8 they were 63/6, 51/1, 69/1 and 58/0. The emulator feeds MediaStore thumbnails into the app. The desktop reference uses decoded JPEGs. Different resampling and inference runtimes can change borderline decisions.

**Decision.** The two DINOv2 views are the mean patch vector and the class token. For ranking, combine their cosine similarities with weights 0.75 and 0.25. An album's score weights the top two similarities equally for 75% and its normalized centroid for 25%. For the winning album compute separate support, runner-up leads, album cohesion and background scores for the two views and CLIP. The [decision function](../src/dual.js) uses rounded linear coefficients calibrated on the 400-image development pool with resampled references and rotated album roles. The calibration and exploratory halves both contributed to development. The score is not a probability. Require positive leads from both patch and CLIP views, two supporting examples, no near-duplicate references in the winning album and no near-copy in another album. The threshold is 0.88, rising to 0.92 with fewer than four albums or fewer than four samples per album. No image in the queue becomes a new reference during the run.

**Desktop reproduction.** Create the base manifest and phone manifests through trial 4 using the commands below. Install NumPy, Pillow and ONNX Runtime (tested with 2.3.4, 12.1.1 and 1.24.4). Use a new directory for descriptors and keep them outside the repository.

```sh
python scripts/prepare-android-model.py
python scripts/prepare-scene-blind.py ../atlas-scene-data ../blind
python scripts/prepare-scene-blind.py ../atlas-scene-data ../blind --verify
python scripts/extract-phone-descriptors.py ../atlas-scene-data/phone-1.json ../features-1.json
node scripts/evaluate-phone-dual.mjs ../features-1.json test
node scripts/evaluate-scenes.mjs ../atlas-scene-data test --phone-1
```

Repeat with phone-2 through phone-4. For the extra 288 queries run the same commands with directory `../blind` and names phone-5 through phone-8, swap-1 and swap-2. The final two swap the known and unseen classes. Each extra trial uses 16 references, 32 known queries and 16 unseen queries. SHA-256 verification found no exact image reuse among these 384 files or with the previous 1,432. The development and additional trials share scene categories and the same original dataset.

### MobileNet baseline for Android 1.6 and 1.7

The Android app writes to a real library, with up to **four** examples per album. The original browser experiment below used eight examples and fewer unknown classes. For Android 1.6 we added a separate stress test with streets and tall buildings. Both can look quite like the inner-city album. In this test they count as unknown, even when a person might reasonably group them with the city.

Phone filing requires the existing classifier to accept the album, an individual example with cosine similarity at least 0.65 and a lead of at least 0.12 over the runner-up. Preview preselects only these matches. A weaker match (existing classifier accepts, closest example at least 0.58, margin at least 0.10) gets a selectable suggestion. It never files automatically. Neither number is a probability. The single-album minimum score is still 0.78.

We compared the two thresholds on a separate development set of 16 reference images, 192 calibration and 192 exploratory queries. The less strict rule still filed 17 wrong out of 80 in the exploratory split. We chose the stricter rule for both copying and moving, then checked it with four new sets of examples. Each trial includes 4 reference images per known class, 32 queries per known class, and 16 queries each for highway, open country, street and tall building, which have no destination. The trials below use 768 queries and 64 references in total. After checking the archive for files with different names and identical bytes, we replaced two repeats with unused examples of the same class. All 1,432 files across the original, development and replication samples had distinct SHA-256 digests after replacement.

| Trial | Original filed | Original wrong | Phone filed | Phone wrong | Phone sent to review |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 117 | 18 | 46 | 2 | 146 |
| 2 | 114 | 24 | 34 | 1 | 158 |
| 3 | 118 | 27 | 35 | 5 | 157 |
| 4 | 101 | 11 | 33 | 0 | 159 |
| Total | 450 | 80 | 148 | 8 | 620 |

The nearest suggestion was correct for 499 of 512 known queries. Of the 148 automatic assignments, 140 were correct (94.6%). Automatic coverage fell from 58.6% to 19.3%. One forest photo went to mountain, and seven of the 256 unknown photos were filed. This is a deliberate trade-off for a phone library. The preview lets users decide whether to file the other photos. These measurements used the bundled model in Chrome, on the original JPEGs. Android thumbnails can differ. The results do not estimate accuracy on private albums, faces, screenshots, events or arbitrary themes.

To reproduce, use the prerequisites and data directory below. Run the first two commands for the development set. For the four trials, run the last two commands with the same number in both places, from 1 through 4. In each output, `baseline` is the original classifier, `candidate` includes both strong and optional similar suggestions, and `auto` is the MobileNet filing decision.

```sh
python scripts/prepare-scene-eval.py ../atlas-scene-data --phone
node scripts/evaluate-scenes.mjs ../atlas-scene-data calibration --phone
python scripts/prepare-scene-eval.py ../atlas-scene-data --phone --trial 1
node scripts/evaluate-scenes.mjs ../atlas-scene-data test ../atlas-scene-data/trial-1.json --phone-1
```

## Original browser held-out results

The browser ranked **76 of 80** known-album photos correctly. With the review gate enabled, it filed **69 of 104** photos. Of these, **67** went into the correct album and **2** came from categories with no reference album. The remaining **35** went to review. Automatic assignment precision was **67/69 (97.1%)**, with coverage of **69/104 (66.3%)**. Two of 24 unseen-category photos slipped through (**8.3%**).

| Held-out scene | Photos | Correct nearest suggestion | Correctly filed | Wrongly filed | Left for review |
| --- | ---: | ---: | ---: | ---: | ---: |
| Coast | 20 | 20 | 18 | 0 | 2 |
| Forest | 20 | 17 | 14 | 0 | 6 |
| Inner city | 20 | 20 | 19 | 0 | 1 |
| Mountain | 20 | 19 | 16 | 0 | 4 |
| Highway, absent from albums | 12 | — | — | 1 | 11 |
| Open country, absent from albums | 12 | — | — | 1 | 11 |

The two false assignments were a highway scene filed under inner city and an open-country scene filed under mountain. Users can inspect and move any assigned photo before export. Small samples, four known outdoor labels and eight reference photos per label limit what this result can tell us about everyday phone libraries. People's identities, event dates, subjective themes, visual-only fallback and single-album acceptance were outside this evaluation.

## Data and model selection

The source was the Oliva–Torralba Spatial Envelope outdoor scene collection. We selected images by sorting a salted SHA-256 of each filename within its original class. All 200 selected JPEGs had distinct file hashes. The app's demonstration photos were outside this dataset. The preparation script fetches the original archive into a directory you choose. [Author's dataset page](https://people.csail.mit.edu/torralba/code/spatialenvelope/) · [Deterministic preparation](../scripts/prepare-scene-eval.py)

| Split | Reference labels | Known queries | Unseen queries |
| --- | ---: | ---: | ---: |
| Reference | 4 × 8 images | — | — |
| Calibration | Same 32 references | 4 × 12 | 2 × 8 |
| Test | Same 32 references | 4 × 20 | 2 × 12 |

We compared Google MobileNet feature-vector models on the calibration split, keeping the full frame to retain edge content. The input is RGB scaled to 224 × 224. A normalized learned embedding contributes 86% of cosine similarity and an 81-value descriptor of color, spatial layout, luminance and edge direction contributes 14%. An album receives 75% of its score from its two nearest examples and 25% from its centroid. Ranking is independent of filenames, EXIF, and album names.

For each model, we searched score cutoffs from 0.30 to 0.80 in steps of 0.05 and runner-up margins of 0.015, 0.03, 0.045, 0.06, 0.08, 0.10, 0.12 and 0.15. We maximized correct automatic assignments with at least 90% precision and at most two accepted unseen queries on calibration. Ties favored fewer errors, then a higher score cutoff. All three models returned the correct nearest label for all 48 known calibration scenes.

| Candidate | Correctly filed on calibration | Unseen filed | Score / margin at operating point |
| --- | ---: | ---: | --- |
| MobileNet V1, width 0.25 | 41 | 1 | 0.70 / 0.06 |
| MobileNet V2, width 0.50 | 38 | 1 | 0.50 / 0.12 |
| **MobileNet V2, width 1.00** | **45** | **2** | **0.50 / 0.10** |

The full-width model and the 0.50 / 0.10 thresholds were frozen before the held-out run. The release-bundle evaluation reproduced 45 correct and 2 erroneous automatic assignments on calibration. On the Windows Chrome test machine, the held-out run averaged 57 ms per photo across 136 photos, including image decoding, model initialization and classification. Hardware, browser and photo size affect this timing. The model assets total 8,912,168 bytes, with another 1,105,894 bytes for the runtime. [Model source and asset hashes](../THIRD_PARTY.md)

## Reproduce

With Node.js 22+ and Python 3 available, run from the repository root. Choose a data directory outside the repository. `BROWSER_CHANNEL=chrome` selects installed Google Chrome if desired.

```sh
npm ci
npx playwright install chromium
python scripts/prepare-scene-eval.py ../atlas-scene-data
node scripts/evaluate-scenes.mjs ../atlas-scene-data calibration
node scripts/evaluate-scenes.mjs ../atlas-scene-data test ../atlas-scene-data/predictions.json
```

The runner loads the bundled model in a real browser and exits if semantic inference fails. The optional JSON output contains the prediction, similarity, margin and review decision for every query. The source archive used for this run had SHA-256 `e6157352dd9aeb055519be6afe1744bd20be9b2270bcb987f9dd06afb787f460`.
