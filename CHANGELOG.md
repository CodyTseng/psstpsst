# Changelog

## [26.12.2]

- Sync skips duplicate copies of messages sent from this device.
- History sync stops looking further back after a long run of messages this device can’t decrypt.
- Profiles refresh when you open them.
- Made the verification status of NIP-05 addresses clearer.
- Improved how web page titles are displayed.
- Multi-step menus now transition smoothly within the same panel.
- Fixed the month label jumping as you scroll through shared media.

### Android

- Add mini apps and web pages to your home screen.
- Fixed a crash when opening permissions in a separate browser window.
- Fixed navigation controls sometimes failing to respond in new windows.

## [26.12.1]

- Redesigned PsstPsst on mobile and desktop.
- Sync pinned chats across your devices.
- Deleting a chat clears local history. Undo within five seconds.
- Edit and preview chat wallpapers.
- Choose when to request key sync.
- Improved message delivery and tracking.
- Improved encryption key rotation and recovery.
- Chats reopen faster and scroll more smoothly.
- Fixed outdated chat previews.

### iOS

- Added support for iPhone Duo.

### Android

- Fixed keyboard overlap in split screen.
- Fixed chat animations freezing.

### Desktop

- Fixed camera controls hidden by the title bar.

## [26.11.4]

- Fixed missing translations on retry buttons.
- Delete messages and set them to expire in private and Nearby chats.
- See reactions in the chat list, get notified, and remove your own reactions.
- Type `/` in private chats for command suggestions.
- Download attachments more reliably and save relay and media server settings offline.
- Find Media faster in conversation profiles.

### Android and iOS

- Smoother keyboard transitions and more reliable message menus.

## [26.11.2]

- Improved file upload reliability across media servers.
- Fixed the width and close-button alignment of quoted replies in the message input.

### Android

- Fixed the message input staying hidden behind the keyboard after returning from apps.
- Fixed long-press message menus closing the keyboard and misaligning the highlighted message.

## [26.11.1]

- Added apps and mini apps with My Apps, permission controls, and separate app windows.
- Added app actions and default handlers for opening shared content.
- Added chat wallpapers and custom colors for light and dark themes.
- Added date and time format preferences.
- Added discovery relay settings and website history suggestions.
- Added options to view app publishers' profiles and contact them.
- Improved message history sync and recovery after reconnecting.
- Improved message request counts and arrival alerts, with a quiet option for requests.
- Improved app downloads, navigation, and permission management.
- Improved private-key protection and backup confirmation.
- Improved remote signer connections with saved app names and icons.
- Fixed quoted message navigation, preview alignment, and attachment actions.
- Fixed video playback and covers disappearing before playback starts.
- Fixed unsupported apps appearing in discovery.

### Android and iOS

- Added long-press menus for conversations.

### Android

- Added smaller downloads for individual device architectures.
- Improved navigation between apps with a side drawer and back gestures.

### Desktop

- Improved the update window with download progress, release history, and reminder controls.
- Fixed Linux dock icons and media viewer controls.

## [26.10.6]

- Improved message history sync to resume after interruptions.
- Improved new message banners and arrival feedback.
- Changed the unread message request badge in Contacts from a count to a dot.
- Fixed banners appearing for muted chats and message requests.

### iOS

- Fixed a crash when the app moves to the background.

### Desktop

- Added media navigation arrows and keyboard paging.
- Fixed cached images disappearing when browsing media.

## [26.10.5]

- Added brief feedback for common actions.
- Reduced unnecessary Android permissions.
- Improved relay address handling.
- Fixed missing group chats when syncing message history.
- Fixed relay and media server settings not saving reliably.
- Fixed quiet-hours time selection and display.
- Fixed image flicker when browsing photos.
- Fixed input alignment and search boxes staying pinned while scrolling.

## [26.10.4]

- Added download progress with pause and resume for attachments.
- Added resending for any of your messages.
- Improved background sync of contacts and private lists.
- Improved mobile video controls and rotation.
- Improved forwarding and attachment sharing.
- Improved emoji display.
- Fixed missing messages during history sync.
- Fixed cropped attachment placeholders.

## [26.10.3]

- Added attachment copying and media viewer menus.
- Improved video previews and playback controls, with seek previews and drag-to-close on mobile.
- Fixed desktop copying.
- Fixed jumping to original messages from reply quotes.
- Fixed image and video sizing in chats.
- Fixed standalone emoji layout.
- Fixed the missing date separator before the first message.
- Fixed back navigation.

## [26.10.2]

- Added separate options to start a private chat or create a group.
- Improved contact list scrolling and group warnings.
- Fixed missing messages when syncing chat history.
- Fixed chat ordering and timestamps.

## [26.10.1]

- Added support for small private group chats.
- Fixed standalone emoji display.
- Improved messaging reliability.

## [26.9.1]

- Pay Lightning requests with any compatible wallet app, without connecting one first.
- More reliable message delivery after network interruptions.
- Scan a wallet QR code to connect and switch wallets instantly.
- Other small fixes and improvements.

## [0.2.4]

- Browse long chats more smoothly.
- Report abusive accounts directly from their profile.
- Resize split panes on touch devices.
- Refined the emoji picker on mobile and desktop.
- Reduced accidental conversation swipes.
- Improved avatar loading consistency across the app.
- Improved Back/Escape behavior for menus and replies.

## [0.2.3]

- Improved message list scrolling performance.

## [0.2.2]

- Swipe either way on a message to reply.
- On desktop, start typing to jump straight into the message box.
- Choose whether unread message counts appear in Settings.
- Enjoy a media gallery that adapts better to the available space.
- Stay in place more reliably while scrolling quickly or replying in long chats.
- See conversation times update while the app remains open.
- Fixed occasional message ordering issues when messages share the same timestamp.

## [0.2.1]

- Save photos, videos, and other attachments to your device on mobile and desktop.
- See in-app banners for new messages while PsstPsst is open.
- Send and retry messages more reliably, with clearer feedback when delivery fails.
- Fixed crashes affecting Android, app startup, voice recording, and navigation.
- Fixed Android back navigation in the media viewer and chat composer.
- Polished video playback and message action menus.

## [0.2.0]

First public release of PsstPsst.

- End-to-end encrypted, one-to-one messaging over Nostr
- Nearby messaging over Bluetooth without internet access
- Photos, voice messages, files, replies, and reactions
- Light and dark themes with selectable accent colors
- Identity transfer and chat-history export/import

Back up your identity and chat history before moving devices. Background delivery depends on device and battery settings.
