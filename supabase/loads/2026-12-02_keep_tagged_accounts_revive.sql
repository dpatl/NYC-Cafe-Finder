-- Task 68 (factory run 383): revive mention 100, Salt Bread Ko on TikTok doc 89.
--
-- Task 66 superseded it (supabase/loads/2026-11-29_tiktok_byparts_supersede.sql)
-- because the venue's words were scrubbed as a tagged person's name. Since task 68
-- (owner decision 2026-12-02) tagged accounts stay visible, doc 89 was re-prepared
-- (content_hash f185b271...) and re-extracted under guide v2 with the same key
-- "salt bread ko|koreatown". The extraction upsert refreshed row 100 in place but
-- does not clear superseded_at, so this statement brings it back.
--
-- Re-runnable: it only matches while row 100 is still superseded, carries the v2
-- extraction and doc 89 holds the task 68 body. A second run updates 0 rows.
-- No row is deleted.
update cafe_mentions m
set superseded_at = null,
    superseded_by = null,
    updated_at = now()
where m.id = 100
  and m.document_id = 89
  and m.mention_key = 'salt bread ko|koreatown'
  and m.extractor_version = 'agent-claude-opus-5-5-v2'
  and m.superseded_at is not null
  and exists (
    select 1
    from documents d
    where d.id = 89
      and d.content_hash = 'f185b2716cf07b85c2d6deafa812366417af7e55bf558839e31093fd83b00d8e'
  );
