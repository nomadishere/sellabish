alter table tina_private.indra_today_previews
    drop constraint indra_today_previews_cutoff_key_check,
    add constraint indra_today_previews_cutoff_key_check
        check (cutoff_key in ('midnight', 'late', 'working')),
    drop constraint indra_today_previews_ladder_check,
    add constraint indra_today_previews_ladder_check
        check (jsonb_typeof(ladder) = 'array' and jsonb_array_length(ladder) >= 2);

alter table tina_private.indra_today_preview_history
    drop constraint indra_today_previews_cutoff_key_check,
    add constraint indra_today_previews_cutoff_key_check
        check (cutoff_key in ('midnight', 'late', 'working')),
    drop constraint indra_today_previews_ladder_check,
    add constraint indra_today_previews_ladder_check
        check (jsonb_typeof(ladder) = 'array' and jsonb_array_length(ladder) >= 2);
