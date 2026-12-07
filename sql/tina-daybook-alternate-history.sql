alter table tina_private.indra_today_preview_history
    drop constraint indra_today_previews_cutoff_key_check,
    add constraint indra_today_previews_cutoff_key_check
        check (cutoff_key in ('midnight','late','working','alternate'));
