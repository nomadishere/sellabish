# Compare two approved Taskmaster approaches

The private Talk to Tina room reads matching comparison assignments through Work drafts. Each assignment still uses the existing Taskmaster draft, exact owner approval, and linked dispatcher successor. Give the two approaches distinct worker threads and order the lanes as `A` and `B`. Give an optional review assignment a third worker thread.

For each approach, the exact draft text starts with `tina-compare-v1 ` followed by one JSON object with these fields.

- `comparisonId` is the shared comparison UUID. Reserve a new UUID for a revised brief or replacement assignment.
- `slot` is `A` or `B`. `strategy` describes that approach in up to 72 characters.
- `brief` carries the same `{id,version,prompt,references,checklist}` in both assignments. Each reference has `{id,version,label}`. Each criterion has `{id,version,text}`.

For a verified approach, the assigned verifier returns one JSON object under the existing 900-character result limit. It includes the exact `comparisonId`, `slot`, draft `requestId`, and `briefDigest`, along with a `version` identifier and a short `summary` of the verified output. Compute `briefDigest` as SHA-256 of the UTF-8 JSON for the normalized brief in the field order above. Each rendered result shows its version and verification source.

The optional review draft uses the same prefix followed by `{comparisonId,slot:"review",briefDigest,inputs}`. Copy the two displayed `{versionId,sourceId}` pairs in A/B order. The review's verified result includes those exact comparison, brief and input identifiers, its own draft `requestId`, and one `{id,text}` finding for each shared criterion in checklist order.

Wait for the exact signed work-draft read before interpreting a comparison. A regular release check remains an ordinary Taskmaster result. Both comparison outputs remain visible after an independent review, with the shared brief and evidence IDs available for inspection.

## Prepare and recover an exact handoff

Run `node scripts/tina_taskmaster_comparison_handoff.mjs < handoff.json` locally. The input object contains `manifest` and `snapshots`. Use only local copies of the current signed owner reads. The planner has no network or dispatcher credentials.

- `manifest` carries `ownerId`, `roomId`, `comparisonId`, `runId`, the shared `brief`, and the `A`, `B`, and `review` assignments. Each assignment names a stable `requestId`, the exact roster `workerId`, and its completed manager's integer `layer` and `managerSlot`. A and B also have a `strategy`. Keep this manifest for retries.
- In `snapshots`, use the `drafts` array from `gm_tina_voice_work_drafts` for this signed room and the `successors` array from `gm_project_successors`'s `items` response. Keep any bigints that exceed JavaScript's safe integer range as decimal strings.
- Use the `saveDraft` arguments with `gm_tina_voice_save_work_draft`. Refresh the exact draft before requesting approval for that assignment. Reuse the request UUID after an interrupted save. The draft save is idempotent for the same contents.
- `owner-approval-required` provides the exact prospective `gm_project_successors` arguments. Submit them only after the assignment's approval has been established. After any interrupted registration, refresh the signed reads. The planner recovers the exact registered successor by its draft-bound approval, scope, and dispatcher coordinates.
- Use `link` with `gm_tina_voice_taskmaster_link` only for `link-registered`. A linked successor can be reconciled through its existing turn and verification. A blocked or failed assignment needs its original approval and recovery checks. A new brief or replacement assignment takes a new comparison UUID.

The planner includes the draft request UUID and brief digest in the worker's exact scope so the worker and verifier can return the bound structured receipt. It prepares the reviewer only when both signed approach results pass the existing reader. The review scope includes the two verified summaries, exact evidence IDs, and the same checklist. Keep the brief within the 2,000-character draft limit. Manager verification uses a final `VERIFIED: <compact JSON>` line with up to 840 characters of JSON. The existing verification worker appends ` Review chat: <UUID>` before applying the 900-character receipt limit. The comparison reader accepts that exact suffix or a bare JSON result.

Before an exact worker claim, check the current dispatcher, its available subscription or cost allowance, and the approved scope. Preserve the actual provider and worker, execution turn, verification turn, and displayed version for each assignment. Distinct Taskmaster thread IDs identify independent assignments. Provider identity comes from the worker evidence.
