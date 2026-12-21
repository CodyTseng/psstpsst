# Relay Message Delivery Implementation

Outgoing relay messages use an account-scoped durable FIFO. The message rumor
and an unsigned job are committed together; signing and network delivery happen
later for the active account. Foreground entry and network recovery wake the
queue. Backgrounding lets the current job finish but prevents the next job from
starting. Account changes and internal cancellation preserve unfinished work.

Each job owns a fixed set of recipient/relay targets once preparation succeeds.
It persists one gift wrap per recipient and reuses that wrap for every relay and
after interruption. A new user retry is a new job and therefore creates a fresh
gift wrap. Multiple jobs may reference one message; before publishing, each job
skips targets whose durable result is already `ok`, except for an explicit
`resend_all` job. That job republishes even acknowledged targets while preserving
the original rumor and prior successful delivery results. Repeated requests
coalesce while a resend job for that account and message remains unfinished.

The sending device records the outer event ID of its own sync copy as processed
in the same transaction that saves the signed payload. The rumor is already
local, so the first relay echo can skip decryption. Other devices still process
the copy normally. The marker has no effect on delivery status or retries.

A target row means unfinished work. Recipient metadata is prepared with bounded
parallelism and committed as one complete result: successful recipients gain
targets, while a missing key or relay list becomes a copy-level error without
blocking other recipients. Wrapping is likewise isolated per recipient and
yields between copies. Session invalidation pauses unfinished work rather than
turning cancellation into delivery failure.

A relay's boolean `OK` value decides success. A refusal settles the target as
failed. A rate limit keeps the target and its signed gift wrap pending. The
target retries up to three times, with minimum waits of 30, 60, and 120 seconds.
A longer NIP-01 wait from the relay takes precedence. Deadlines survive restart
and later ready jobs can proceed while a target waits.

Settling a target updates the long-lived recipient copy and removes the target
atomically. When no targets remain, the queue deletes the payloads and the job.

Each recipient needs one acknowledgement for one to three distinct relay
targets and two for four or more. Zero targets cannot satisfy delivery. The message
status and recipient count exclude the sender's sync copy unless it is the
only copy. Its relay results remain visible and retryable in message details.

While any counted recipient is below threshold with pending targets, the
message stays `queued`. Once all recipients reach threshold it becomes `sent`
immediately, even as other targets continue in the background. If only some
recipients reach threshold after the rest settle, the status is `partial`.
If none do, it is `failed`. Optional retries do not retract a settled success.

If wrapping fails, pending targets for that attempt become failed and remain
in the count. A retry cannot reach threshold by losing targets. Manual retry
selects one recipient copy, including self. It retries failed URLs or resolves
recipient metadata again when no targets could be prepared.
Every manual retry creates a fresh gift wrap. Whole-message resend works for any
own stored rumor, including messages received from another device with no local
delivery records. It resolves current relay metadata for the rumor's original
recipients, including self; it never creates a new timeline entry.
Fresh wraps still follow the [envelope timestamp rule](../protocols/nip17-extensions.md#split-key-envelope).
A sufficiently old resend can therefore have a wrap timestamp outside a
recipient's recent-history query window.

The UI reads the coarse status from `messages` and reads compact recipient copies
only while message details are open. Detail rows remain in recipient-pubkey
order and expose per-copy relay results with a persistent summary resend action.
The UI never derives display
state from queue rows. Whole-message failures before copy materialization live
on the message; pre-relay failures live on the copy; relay failure strings live
with the corresponding relay result.

## Message deletion and chat archives

Local deletion commits the visibility flag, the kind `5` rumor, and the
outbox job in one transaction. A multi-selection commits all eligible targets
together and queues one kind `5` rumor per message, with each message’s original
recipient set for shared deletion. A selection containing a received message
is scoped to the requesting account. Receive and archive replay both use the
[author validation rule](../protocols/nip17-extensions.md#message-deletion).
Authenticated relay requests can arrive before the target. When the original
is accepted for storage, its insert transaction resolves matching pending
requests. A target hidden on arrival skips timeline and notification updates.
The database retains the original rumor for history export and reply
resolution. Timeline reads exclude deleted rows using the existing chronology
index. FTS excludes their searchable text.

The Relay stream in a version 2 chat archive merges stored message and
validated deletion rumors in ascending message time, with descending ID for
equal times. Each record remains a single unsigned rumor. Locally authored
deletions use a timestamp at least one millisecond later than the target so
they replay after it, including when another device's clock was ahead. The
importer derives the local visibility flag when it encounters a deletion whose
target is already present, and discards archive requests with missing targets.
Older importers may store the deletion as an ordinary rumor and restore the
original message as visible.

## Message expiration

A per-account global setting and per-conversation overrides apply to newly
authored one-to-one Relay and Nearby chat, file, and reaction rumors. A positive
duration becomes an absolute NIP-40 deadline based on the rumor's creation time.
Conversation overrides can inherit the global default or turn expiration off.
Group conversations have no expiration setting and ignore expiration tags.
The existing legacy direct-text settings are used until a synced settings
document exists.

Inbound expired rumors are dropped. The account bootstrap sweeps overdue rows
before opening chat state. The foreground sweep runs at the earliest known
deadline or at the next periodic wake. Loaded chat rows apply deadlines
directly, so they hide at expiry even before the cleanup transaction commits.
Relays and Nearby recheck the deadline before dispatching queued messages.

Cleanup scrubs the local body and rumor payload, updates the preview and unread
count, clears reaction previews, and removes local notification, media index,
and outbox work for the expired message. It leaves a scrubbed row for local
deduplication. Expiry does not enqueue or publish a deletion event.

Expiring message bodies stay out of chat archives and full-text search.
Messages with an absolute deadline appear in conversation previews until expiry.
Legacy read-triggered messages remain hidden in previews. Expiring text stays
out of notification previews, quoted excerpts, and the media gallery.
Explicit deletion handling is unchanged.
