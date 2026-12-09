# Preview and undo a Teach by doing trial batch

Talk to Tina already opens the owner’s Teach by doing workbench. Its existing recipe runs rename, priority, and reviewed actions on a sample review card. The owner’s private durable trial card uses that same action vocabulary. Each committed batch records the named checkpoint, exact input recipe, and before and after card values.

Use the owner’s signed session to call `gm_tina_recipe_batch` from the workbench.

1. Read the current trial card with `p_action: "read"`. The response includes its revision and the current undoable checkpoint when one exists.
2. After an exact recipe rehearsal, choose a checkpoint name and generate one event UUID. Send `preview_apply` with that UUID, the name, and `{name,version,source_ref,steps}` from the rehearsed recipe. Show all three fields of the returned before and after cards alongside the checkpoint name. On confirmation, send `apply` with the same parameters and the returned `sha256` as `p_preview_sha256`.
3. To restore, select the displayed checkpoint by its event UUID and exact name. Generate a distinct restore UUID. Send `preview_undo` with that UUID, the matching name, and `p_target_checkpoint_id`. Display the current card and the proposed restored card. On confirmation, send `undo` with exactly those parameters and its preview SHA-256.
4. Read the trial card again with the same signed session. Show “Restored” when the read reports the committed revision and the exact previewed after-card. Clear the preview on a stale response, a recipe edit, or a session change. A retry of a lost response keeps the same event UUID and arguments.

The private history records both the original batch and its compensating restore. A newer head makes a previously previewed restore stale even when the visible card fields match. The operation applies to the owner’s practice card in Teach by doing.
