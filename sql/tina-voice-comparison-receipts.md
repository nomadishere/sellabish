# Compare two approved Taskmaster approaches

The private Talk to Tina room reads matching comparison assignments through Work drafts. Each assignment still uses the existing Taskmaster draft, exact owner approval, and linked dispatcher successor. Give the two approaches distinct worker threads and order the lanes as `A` and `B`. Give an optional review assignment a third worker thread.

For each approach, the exact draft text starts with `tina-compare-v1 ` followed by one JSON object with these fields.

- `comparisonId` is the shared comparison UUID. Reserve a new UUID for a revised brief or replacement assignment.
- `slot` is `A` or `B`. `strategy` describes that approach in up to 72 characters.
- `brief` carries the same `{id,version,prompt,references,checklist}` in both assignments. Each reference has `{id,version,label}`. Each criterion has `{id,version,text}`.

For a verified approach, the assigned verifier returns one JSON object under the existing 900-character result limit. It includes the exact `comparisonId`, `slot`, draft `requestId`, and `briefDigest`, along with a `version` identifier and a short `summary` of the verified output. Compute `briefDigest` as SHA-256 of the UTF-8 JSON for the normalized brief in the field order above. Each rendered result shows its version and verification source.

The optional review draft uses the same prefix followed by `{comparisonId,slot:"review",briefDigest,inputs}`. Copy the two displayed `{versionId,sourceId}` pairs in A/B order. The review's verified result includes those exact comparison, brief and input identifiers, its own draft `requestId`, and one `{id,text}` finding for each shared criterion in checklist order.

Wait for the exact signed work-draft read before interpreting a comparison. A regular release check remains an ordinary Taskmaster result. Both comparison outputs remain visible after an independent review, with the shared brief and evidence IDs available for inspection.
