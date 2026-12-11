ALTER TABLE conversations ADD COLUMN members_bootstrap_pubkeys text;
--> statement-breakpoint
ALTER TABLE conversations ADD COLUMN cleared_future_messages text;
--> statement-breakpoint
UPDATE conversations AS c
SET members_bootstrap_pubkeys = (
  SELECT json_group_array(pubkey) FROM (
    SELECT m.sender_pubkey AS pubkey
    UNION
    SELECT tag.value ->> 1
    FROM json_each(m.tags) AS tag
    WHERE tag.value ->> 0 = 'p'
      AND length(tag.value ->> 1) = 64
      AND (tag.value ->> 1) NOT GLOB '*[^0-9a-f]*'
    ORDER BY pubkey
  )
)
FROM messages AS m
WHERE m.account_pubkey = c.account_pubkey AND m.id = c.members_bootstrap_event_id;
--> statement-breakpoint
UPDATE conversations
SET deleted_order_at = deleted_at * 1000
WHERE deleted_order_at IS NULL AND deleted_at IS NOT NULL;
--> statement-breakpoint
-- Signed hex tags were previously indexed with their original casing.
-- The local file store names downloaded files by the computed lowercase hash.
UPDATE attachment_urls SET ox = lower(ox)
WHERE length(ox) = 64 AND ox NOT GLOB '*[^0-9a-fA-F]*' AND ox != lower(ox);
--> statement-breakpoint
ALTER TABLE message_media ADD COLUMN plain_hash text;
--> statement-breakpoint
UPDATE message_media AS mm
SET plain_hash = (
  SELECT NULLIF(lower(tag.value ->> 1), '')
  FROM messages AS m, json_each(m.tags) AS tag
  WHERE m.account_pubkey = mm.account_pubkey AND m.id = mm.message_id
    AND tag.value ->> 0 = 'ox'
  ORDER BY tag.key LIMIT 1
)
WHERE mm.source = 'attachment';
--> statement-breakpoint
CREATE INDEX idx_msg_media_plain_hash ON message_media (plain_hash);
--> statement-breakpoint
CREATE TEMP TABLE cleared_conversation_messages AS
SELECT m.account_pubkey, m.id
FROM conversations c
JOIN messages m USING (account_pubkey, conversation_key)
WHERE m.order_at <= c.deleted_order_at;
--> statement-breakpoint
CREATE UNIQUE INDEX cleared_conversation_messages_id ON cleared_conversation_messages(account_pubkey, id);
--> statement-breakpoint
CREATE TABLE conversation_attachment_cleanup (ox text PRIMARY KEY NOT NULL);
--> statement-breakpoint
INSERT OR IGNORE INTO conversation_attachment_cleanup (ox)
SELECT f.ox FROM cleared_conversation_messages AS c
JOIN message_media AS m ON m.account_pubkey = c.account_pubkey AND m.message_id = c.id
LEFT JOIN attachment_urls AS a ON a.url = m.url
JOIN stored_files AS f ON f.ox = COALESCE(m.plain_hash, a.ox)
WHERE m.source = 'attachment';
--> statement-breakpoint
DELETE FROM relay_outbox_jobs
WHERE (account_pubkey, message_id) IN (SELECT account_pubkey, id FROM cleared_conversation_messages);
--> statement-breakpoint
DELETE FROM message_delivery_copies
WHERE (account_pubkey, message_id) IN (SELECT account_pubkey, id FROM cleared_conversation_messages);
--> statement-breakpoint
DELETE FROM outbox
WHERE (account_pubkey, message_id) IN (SELECT account_pubkey, id FROM cleared_conversation_messages);
--> statement-breakpoint
DELETE FROM notification_events
WHERE (account_pubkey, message_id) IN (SELECT account_pubkey, id FROM cleared_conversation_messages);
--> statement-breakpoint
DELETE FROM pending_group_rumors AS p
WHERE p.pending_reason IN ('pre_bootstrap', 'pre_bootstrap_archive') AND EXISTS (
  SELECT 1 FROM conversations c
  WHERE c.account_pubkey = p.account_pubkey AND c.conversation_key = p.conversation_key
    AND p.order_at <= c.deleted_order_at
);
--> statement-breakpoint
DELETE FROM messages
WHERE (account_pubkey, id) IN (SELECT account_pubkey, id FROM cleared_conversation_messages);
--> statement-breakpoint
DROP TABLE cleared_conversation_messages;
--> statement-breakpoint
UPDATE conversations AS c
SET (last_message_id, last_message_at, last_message_order_at) = (
      SELECT id, created_at, order_at FROM messages m
      WHERE m.account_pubkey = c.account_pubkey AND m.conversation_key = c.conversation_key
        AND m.deleted = 0 AND m.kind IN (14, 15)
      ORDER BY order_at DESC, id ASC LIMIT 1
    ),
    (last_read_at, last_read_order_at, last_read_message_id) = (
      CASE WHEN c.last_read_order_at > c.deleted_order_at THEN c.last_read_at ELSE c.deleted_order_at / 1000 END,
      MAX(COALESCE(c.last_read_order_at, 0), c.deleted_order_at),
      CASE WHEN c.last_read_order_at > c.deleted_order_at THEN c.last_read_message_id END
    )
WHERE c.deleted_order_at IS NOT NULL;
--> statement-breakpoint
UPDATE conversations AS c
SET updated_at = COALESCE(c.last_message_at, c.created_at),
    updated_order_at = COALESCE(c.last_message_order_at, c.created_order_at),
    unread_count = CASE WHEN c.deleted = 1 THEN 0 ELSE (
      SELECT COUNT(*) FROM (
        SELECT 1 FROM messages m
        WHERE m.account_pubkey = c.account_pubkey AND m.conversation_key = c.conversation_key
          AND m.sender_pubkey != COALESCE(c.proximity_account_pubkey, c.account_pubkey)
          AND m.deleted = 0 AND m.kind IN (14, 15)
          AND (m.order_at > c.last_read_order_at OR
            (m.order_at = c.last_read_order_at AND m.id < c.last_read_message_id))
        LIMIT 100
      )
    ) END
WHERE c.deleted_order_at IS NOT NULL;
--> statement-breakpoint
UPDATE conversations
SET reaction_preview_event_id = NULL, reaction_preview_order_at = NULL, reaction_preview_pending = 0
WHERE reaction_preview_order_at <= deleted_order_at;
