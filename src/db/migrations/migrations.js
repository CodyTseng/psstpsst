// Clear legacy conversation history and index signed attachment hashes.
import m0097 from './0097_conversation-history-deletion.sql';
import m0096 from './0096_disable-group-message-expiry.sql';
import m0095 from './0095_repair-relay-settings.sql';
import m0094 from './0094_reaction-retractions.sql';
import m0093 from './0093_reaction-previews.sql';
import m0092 from './0092_disappearing-messages.sql';
import m0091 from './0091_pending-message-deletions.sql';
import m0090 from './0090_message-deletions.sql';
import m0089 from './0089_routing-settings-edit-time.sql';
import m0088 from './0088_message-relay-rate-limits.sql';
import m0087 from './0087_relay-publish-retries.sql';
import m0086 from './0086_routing-settings-edits.sql';
import m0085 from './0085_authorization-presets.sql';
import m0084 from './0084_app-authorization.sql';
import m0083 from './0083_signing-levels.sql';
import m0082 from './0082_signing-authorization-scope.sql';
import m0081 from './0081_website-visit-suggestions.sql';
import m0080 from './0080_explore-search-history.sql';
import m0079 from './0079_notification-events.sql';
import m0078 from './0078_group-arrival-eligibility.sql';
import m0076 from './0076_local-applications.sql';
import m0077 from './0077_event-keys.sql';
import m0075 from './0075_webln-payments.sql';
import m0073 from './0073_crypto-operation-permissions.sql';
import m0074 from './0074_application-cache-retention.sql';
import m0072 from './0072_event-relay-sources.sql';
import m0071 from './0071_event-backed-applications.sql';
import m0070 from './0070_private-favorites.sql';
import m0068 from './0068_signing-scope-key.sql';
import m0067 from './0067_application-relay-auth.sql';
import m0066 from './0066_signer-access-kind.sql';
import m0065 from './0065_authorization-destinations.sql';
import m0064 from './0064_signer-access.sql';
import m0063 from './0063_local-relay.sql';
// This file is required for Expo/React Native SQLite migrations - https://orm.drizzle.team/quick-sqlite/expo

import m0062 from './0062_explore.sql';
import m0061 from './0061_signing-authorizations.sql';
import m0060 from './0060_napplet-desktop.sql';
import m0059 from './0059_napplets.sql';
import journal from './meta/_journal.json';
import m0000 from './0000_init.sql';
import m0001 from './0001_tricky_shard.sql';
import m0002 from './0002_bored_randall.sql';
import m0003 from './0003_known_slapstick.sql';
import m0004 from './0004_magenta_malcolm_colcord.sql';
import m0005 from './0005_real_earthquake.sql';
import m0006 from './0006_favorite_flag.sql';
import m0007 from './0007_media_server_lists.sql';
import m0008 from './0008_delivery_copies.sql';
import m0009 from './0009_message_attachments.sql';
import m0010 from './0010_blocked_users.sql';
import m0011 from './0011_message_fts.sql';
import m0012 from './0012_last_read_cursor.sql';
import m0013 from './0013_rename_favorite_to_pinned.sql';
import m0014 from './0014_peer_dm_info.sql';
import m0015 from './0015_message_drafts.sql';
import m0016 from './0016_media_gallery_index.sql';
import m0017 from './0017_account_scoped_messages.sql';
import m0018 from './0018_attachment_downloaded_at.sql';
import m0019 from './0019_account_sort_order.sql';
import m0020 from './0020_collapse_conversation_key.sql';
import m0021 from './0021_wallets.sql';
import m0022 from './0022_wallet_balance.sql';
import m0023 from './0023_wallet_sort_order.sql';
import m0024 from './0024_wallet_transaction_invoice_index.sql';
import m0025 from './0025_profile_lightning_fields.sql';
import m0026 from './0026_device_preferences.sql';
import m0027 from './0027_pending_attachments.sql';
import m0028 from './0028_message_millisecond_order.sql';
import m0029 from './0029_referenced_events.sql';
import m0030 from './0030_direct_media_attachments.sql';
import m0031 from './0031_normalize_attachment_storage.sql';
import m0032 from './0032_colorful_famine.sql';
import m0033 from './0033_proximity-messaging.sql';
import m0034 from './0034_proximity-peer-nickname.sql';
import m0035 from './0035_proximity-connections.sql';
import m0036 from './0036_proximity-connection-failure.sql';
import m0037 from './0037_restore_proximity_conversations.sql';
import m0038 from './0038_peer_relay_metadata.sql';
import m0039 from './0039_good_mole_man.sql';
import m0040 from './0040_demonic_marauders.sql';
import m0041 from './0041_proximity-conversation-owner.sql';
import m0042 from './0042_proximity-file-transfer.sql';
import m0043 from './0043_attachment-send-options.sql';
import m0044 from './0044_contact-sync-state.sql';
import m0045 from './0045_configuration-outbox.sql';
import m0046 from './0046_local-account-setup.sql';
import m0047 from './0047_message-order-tiebreak.sql';
import m0048 from './0048_message_delivery_status.sql';
import m0049 from './0049_relay_message_outbox.sql';
import m0050 from './0050_group_messaging.sql';
import m0051 from './0051_saved_groups.sql';
import m0052 from './0052_observed-peer-encryption-keys.sql';
import m0053 from './0053_peer-key-announcement-checked-at.sql';
import m0054 from './0054_conversation-updated-time.sql';
import m0055 from './0055_conversation-list-index.sql';
import m0056 from './0056_private-list-sync-state.sql';
import m0057 from './0057_per-relay-sync-cursors.sql';
import m0058 from './0058_forward-sync-checkpoints.sql';

  import m0069 from './0069_browser-authorizations.sql';

export default {
    journal,
    migrations: {
      m0000,
m0001,
m0002,
m0003,
m0004,
m0005,
m0006,
m0007,
m0008,
m0009,
m0010,
m0011,
m0012,
m0013,
m0014,
m0015,
m0016,
m0017,
m0018,
m0019,
m0020,
m0021,
m0022,
m0023,
m0024,
m0025,
m0026,
m0027,
m0028,
m0029,
m0030,
m0031,
m0032,
m0033,
m0034,
m0035,
m0036,
m0037,
m0038,
m0039,
m0040,
m0041,
m0042,
m0043,
m0044,
m0045,
m0046,
m0047,
m0048,
m0049,
m0050,
m0051,
m0052,
m0053,
m0054,
m0055,
m0056,
m0057,
m0058,
m0059,
m0060,
m0061,
m0062,
m0063,
m0064,
m0065,
m0066,
m0067,
m0068,
m0069,
m0070,
m0071,
m0072,
m0073,
m0074,
m0075,
m0076,
m0077,
m0078,
m0079,
m0080,
m0081,
m0082,
m0083,
m0084,
m0085,
m0086,
m0087,
m0088,
m0089,
m0090,
m0091,
m0092,
m0093,
m0094,
m0095,
m0096,
m0097,
    }
  }
