# PsstPsst design constraints

Shared visual and interaction rules for a consistent app across iOS, Android,
and Electron. Read this charter before changing UI. Theme values live in
[`src/theme/`](../src/theme/) and shared primitives in
[`src/components/common/`](../src/components/common/).

In development builds, open **Me → Design gallery** to try shared components,
inspect theme tokens, and read this charter. Use the header menu to switch
sections or preview a theme without changing app settings. Keep each shared
component in one searchable group and show its real variants together.
Show each visual style once. Make equivalent actions searchable by their
component names and labels without repeating the same control.
Use local sample data for screen combinations. Add a component style when a
screen needs it.

## 1. Visual character

Keep the interface calm, private, and content-first. Use restrained chrome and
decoration. Reserve expressive media and emoji for user content.

## 2. Colour and theme

- Use semantic colours from `useThemeColors()`. Follow the effective app theme,
  including the user's Light or Dark override. Use the shared surface ladder.
- Use accent for primary actions, links, focus, and sent messages. Anything on
  an accent fill uses its paired foreground, including metadata, icons, and QR
  backgrounds. Explicit accent foreground choices apply consistently.
- Keep light and dark custom accent edits in a local preview until confirmed.
  Theme previews and exported QR codes use the same colour pairs as the
  surfaces they represent.
- Reserve danger for destructive actions, errors, and blocking prerequisites.
  Use it for the icon and label on the public profile report entry alongside
  blocking and contact removal.
  Unread indicators use notification colours. Conversation-list metadata and
  secondary status marks use `textMuted` without additional opacity.
  A pending reaction to the user's own message takes precedence over the
  message preview when it is newer, and uses the notification colour and
  ordinary preview weight. Drafts take precedence.
- Chats badges count unread messages. Contacts badges count unread request
  conversations, and each request row counts its unread messages. Quiet
  requests use dots in both places.
- Present Nearby radio availability and connection separately. Use success for
  connected, warning for connecting, and muted for disconnected. Discovery
  alone does not indicate connecting. Report failed attempts as action feedback.
- Embedded app canvases and runtime chrome prefer the validated document
  theme colour, then an opaque page background, then the host theme. Recompute
  the foreground, control surfaces, and glass appearance together when the
  effective colour changes. Loading, errors,
  trusted approvals, and host overlays use the host palette.
- Preserve original artwork colours. Colour-picker artwork may render the
  spectrum and the selected RGB directly.

## 3. Typography and direction

- Use `AppText` with the closed typography scale. Select variants by role.
  Navigation and labels are non-selectable. Enable selection for copyable
  content and keep native editing behaviour in inputs.
- Align text to the logical start. Centre standalone prompts and captions
  under centred actions. Use logical insets and mirror directional icons in
  RTL. Preserve the direction of code, source-language notices, and text
  whose direction is independent of the interface.
- Keep titles and names bounded. Reserve space for status, timestamps, and
  trailing actions so changes in text, state, or selection do not move them.
  Accessibility labels carry the full text when the display truncates it.
- Use semibold body text for conversation names, regular body text for
  previews, and captions for timestamps. Use the same name and preview
  typography for Nearby device rows. Separate inbox and Nearby device rows
  with spacing on every platform. Align the visible bounds of group
  avatar clusters with single avatars in Electron conversation rows.

## 4. Spacing and layout

- Use the shared spacing scale and page gutters. Align persistent chrome and
  content to the same gutter, including the avatar and trailing metadata in
  conversation list rows. Shared screen and navigation primitives own safe
  areas. Embedded content receives only insets the host has yet to reserve.
- Use hairlines to separate fixed chrome and panes. Reveal scroll-driven
  separators without shifting layout. Floating navigation and composer rows
  let content pass behind the controls. Keep
  the timeline visible through the gap below the input and the resting safe area.
  Give the inline attachment and emoji panels their own floating material.
  Round both top corners to match bottom sheets on Android and iOS.
  On Android, keep the panels borderless like bottom sheets. On iOS,
  use the shared glass without a separate tint. In a single pane these trays
  span the screen below the system controls. Keep split layouts within the chat pane.
  Share the category rail, grid and mode switch with the full emoji picker.
  On glass, let transparent section headings scroll with their rows.
  Keep the first and last items clear of the floating controls at rest.
- Use equal-width action slots and fixed selection-indicator slots. Preserve
  control and content geometry as loading, selection, and feedback change.
- Keep chat reactions directly below the bubble at the same logical edge.
  Tap a reaction chip or quick reaction to add it or withdraw your own reaction.
  Mark selected quick reactions with a small dot below the emoji using the
  exact theme accent. Keep the glyph and tap target in place. The full emoji
  picker only adds reactions and ignores repeat selections.
  Keep sender, reply, and delivery metadata legible without shifting bubble
  geometry. Fit wrapped plain text bubbles to their widest laid-out line,
  including any timestamp space, without adding a line break. Settle the width
  before first display and keep shown bubbles visible when the viewport resizes.
  Centre system events at their chronological position and keep
  them visually distinct from message content.
- Avoid nested scroll containers unless a shared primitive owns them. For
  horizontal rails, preserve resting gutters and let partial items signal
  overflow.
- Contact section labels scroll with their rows. The alphabet index provides
  quick jumps between sections. Place Note to Self directly below Group chats
  and above the alphabetical sections.

## 5. Shape and elevation

Use the radius scale. Reserve circular shapes for inherently circular elements,
keep chat bubble corners even, and avoid nested cards. Use the default plain
card for standalone content and empty states. Use muted for secondary or
inset content. Add a hairline only where the card needs a distinct boundary.
In light appearance, app-drawn floating surfaces share
one low-opacity shadow. Use borders and surface contrast for extra separation
and let native controls draw their own system shadow. Preserve contrast shadows
for text over media. Frosted chrome must stay opaque enough for clear text.

Floating material is the shared treatment for floating controls. Use native
Liquid Glass on supported iOS versions. On Android and Electron, use a smooth,
opaque neutral fill and a thin single-color border from the first visible frame.
Apply the material once to
the shared contour of form fields, searches, toolbar actions, the bottom tab
bar, segmented tracks, the chat composer, menus, desktop quick reactions, tappable
incoming-message banners, and bottom toasts. Use the
native switch on iOS and a floating track on
Android and Electron. Give
independently interactive switches a localized accessible name. When the row
owns the interaction, expose the row as the switch. Keep
selection, hover, and press fills smooth. Reserve backdrop sampling for the
shared screen-edge chrome. In the mobile attachment tray, use a single
floating surface with flat, borderless inset buttons. Match the top and side
padding around the grid. Keep fallback surfaces
and Android and Electron accent fills opaque.
Use the shared floating separator for internal dividers in menus, sheets,
and floating controls. Follow the material's appearance, including local
overrides. Use the translucent system separator on iOS and the neutral
material separator on Android and Electron. Keep outlines, interaction
feedback and page dividers independent.
Let native glass draw the iOS search field's contour. Use the custom search
focus ring on Android and Electron.
Encapsulate material and platform-specific controls in app components so
screens share the same state and actions across runtimes.

Use an opaque page background for headers that sit above the scroll viewport.
In Relay settings, keep the title on that opaque background and let the form
scroll behind the fixed tabs with the shared progressive blur. Use a progressive
blur behind floating chrome only where content extends under it. On Android
and Electron, reserve bottom-edge blur and its fallback fade for conversation
timelines. Leave the area around tab bars and other page actions clear.
Blur is strongest at the window edge and tapers toward clear scrolling
content. Carry the top blur below the title row without adding layout
clearance. Fade the blur itself at each enabled edge.
Keep vertical scroll indicators inside the clear viewport, one small gap
beyond the full fade and the live composer bounds. Preserve the content's
scroll range and its movement behind the chrome.
Do not overlay a page colour or dimming layer on live
blur. Keep the backdrop mounted while content can scroll behind the Chats
header and conversation chrome, including the resting composer. When blur
is unavailable, use a page fade that is stronger behind the title.
Anchor the composer fade to the top of the resting single-line field.
Quotes, command suggestions, and extra lines expand the composer without
extending the fade.
On Android, use one live blur layer per blurred edge and taper its opacity
with a gradient mask. Sample the opaque page background and scrolling content
from a blur target outside the floating chrome. Keep the blur noise-free.
Keep individual control material within its contour. Compare
the visible outer edges of bordered controls, including the stroke, when
aligning them with the page gutter. Use the opaque theme surface when
transparency is reduced.

Float the add-contact and block actions over the chat timeline. Keep the
wallpaper continuous through the gaps and leave space for both actions
when the timeline is at rest.

Use the iOS tab bar's system scroll edge effect. For custom iOS headers and
the composer, use a masked UIKit blur independent of the scroll view's edge
state. Respect Reduce Transparency by falling back to the page surface.

## 6. Motion and feedback

- Give controls immediate press feedback. On mobile, briefly delay the pressed
  fill of scrollable rows so a scroll can take over without flashing a highlight.
  Keep tap actions immediate on release. Use shared motion tokens for short,
  interruptible state transitions. Keep gesture-driven animation on the UI
  thread. With Reduce Motion, remove displacement while preserving clarity.
- Fade and collapse deleted messages that are visible in the timeline. With
  Reduce Motion enabled, remove them immediately.
- Reuse pressed feedback for pointer hover. Framed surfaces composite one
  shared interaction overlay over the resting fill. Let the frame clip the
  fill so it reaches the inner edge of the border, including rounded corners.
  On Android and Electron, inset feedback by 2 logical units for
  buttons sharing one surface, including toolbar groups and quick reactions.
  Standalone buttons use full-surface feedback. Keep the full button as the
  hit target. Edge-to-edge rows use full-width rectangular feedback. Suppress
  hover and press feedback on conversation rows from the start of a horizontal
  swipe until the row closes. Use opacity for text-only actions. Keep disabled
  controls and media artwork stable.
- Give haptics for committed actions, destructive warnings, meaningful
  thresholds, and arrivals. Routine navigation stays quiet.
- Swipe to reply from logical trailing toward leading. A quoted reply jumps
  to its source. When the first unread message is offscreen, prioritize its
  jump action over the jump to latest. Use the shared circular floating
  button for both actions, one medium spacing step above the visible composer
  controls. On iOS, show the button at full opacity so the
  native glass can sample the content behind it. Leave 12 logical units on
  both sides of inline date labels between message bubbles and eight units
  between the last bubble and the visible composer controls. Reveal a newly
  sent text bubble from the composer text line. Once it reaches the previous
  bubble, its visible row height pushes earlier rows up continuously. Let the
  composer backdrop blur the portion still behind it. Skip the motion when
  Reduce Motion is enabled.
  On Android, keep animated images playing while their rows are visible in
  the active conversation, including during a drag or fling.
- Reveal conversation swipe actions as separate inset capsules with full touch
  slots. Use blue for read status, deep orange for pinning, slate gray for
  muting, and red for deletion. Use white icons and labels with sufficient
  contrast on every fill.
  On the first tap of the trailing Delete action, expand the red capsule to
  show Confirm delete. Closing the swipe actions cancels confirmation.
  Once the user confirms the deletion, hide its row immediately and show a
  bottom toast in the conversation pane. Keep even visual clearance around
  the countdown ring, accounting for the Undo button's minimum touch height.
  Give the trailing edge a little extra space to balance the Undo label's
  visible clearance above and below.
  Keep the ring and action vertically centered when the status wraps.
  Use a leading countdown ring that recedes continuously around the whole-second
  label, a short confirmation that the conversation was deleted, and a trailing accent
  Undo action with a directional arrow and readable contrast. Announce the
  undo window to screen readers when it opens. Clear local history up to the deletion
  request when the countdown expires. Undo restores the pending rows. Messages
  sent after the request can open the conversation again.

## 7. Icons and identity

- Use Lucide for foundational controls and Solar Linear for domain and
  descriptive icons. Use Solar Bold for selected states and muted conversation
  status marks. Keep a fixed slot for NIP-05 verification. Show a muted spinner
  while checking, a solid Solar Bold accent badge with the paired foreground
  check on success, and a solid warning-coloured alert if verification fails.
  Use Solar Bold in the primary foreground colour for attachment
  tray buttons. Match the Lucide outline weight to Solar Linear by default.
  Use shared sizes and semantic colours. App-owned title-bar glyphs use the
  same artwork on every runtime, including the trigger of a native iOS menu.
  Match the existing header when moving an action to the iOS rail, including
  its icon family, optical size and enabled state. Keep the plain plus,
  Lucide search and back chevron. Use filled dots for title-bar overflow triggers.
  Native menu rows can use matching SF Symbols.
  Import individual glyphs from their narrow paths.
- Give icon-only actions a localized accessibility label. Use `IconButton`
  and shared header control sizes for app toolbars and task headers. Use Lucide
  for sheet-header actions.
- Human avatars are circular. App artwork is a rounded square at every size.
  Keep the same silhouette during loading and fallback, and retain usable cached
  artwork during refresh failures.

## 8. Shared primitives

- Start routes with `AppScreen`. Use the common text, input, card, header,
  settings row, and action components. Extend a shared primitive when a new
  reusable pattern is needed.
- Use `AppButton` and `IconButton` for buttons. Use capsules for regular text
  buttons and `ActionRow` for grouped actions. Keep the smaller corners on
  keypads and compact desktop utility actions. Use the floating material for
  standalone navigation actions and quiet toolbar controls. A screen has one primary action, with
  independent launch and review actions on app details.
  A glass emphasis button uses its semantic fill as the tint on supported iOS
  versions. In `ActionRow`, use neutral floating material for dismissal and
  auxiliary actions, and the semantic tint for confirmation. On Android and
  Electron, keep the opaque semantic fill on colored
  controls and add the shared thin border. Keep neutral floating material
  visible while loading or disabled. On iOS, retain Liquid Glass and its tint
  in both states. Dim only the button content over glass.
  Give standard page, sheet, and dialog actions the single-line input height
  and shared vertical padding for their runtime. Allow long or enlarged text
  to grow, and match side-by-side actions to the tallest control. Let
  full-width buttons fill their container. Keep paired actions in their
  equal-width slots. Standard
  framed buttons, toolbar actions, single-line fields, search fields, segmented
  controls, and resting composer actions use 44 logical units on iOS and
  Android and 36 on Electron. The desktop conversation list uses 56-unit rows
  with 36-unit avatars, and the desktop tab surface is 48 units high.
  The composer variants share the same resting bottom inset. Keep the regular
  composer visible while reading local chat data. While loading group membership
  from local storage, keep the action buttons' resting appearance and defer
  their interaction until membership is confirmed. Show Checking only while
  waiting for a required relay lookup. On iOS,
  use eight logical units above the controls. At rest, allow the lower edge
  to extend six units into the bottom safe area while preserving the minimum
  bottom inset. In a two-pane window with vertical iOS tabs, align the
  resting composer to the bottom edge of the native tab capsule instead.
  On iOS and Android, leave eight units between the composer and
  the software keyboard, attachment tray, or emoji panel. Animate the
  adjustment with the keyboard.
  When the emoji picker replaces the keyboard, match the composer's keyboard-open
  position. Use the text composer material for recording and
  preview.
  Use floating material for
  recorder actions. Use the accent material for text and voice send buttons
  and the recording stop button. On iOS and Android, swap the microphone and
  text send button in place and fade in the new glyph as the draft changes.
  Place preview playback in a
  separate leading control that separates from the waveform capsule as recording
  ends. On iOS, group those two native glass surfaces for the transition. Centre the waveform
  in the capsule alongside the timer. On Android and Electron, align the
  vertical centres of the tab surface and resting composer controls. During
  an availability check, keep the draft measured in place and show a single-line
  status over the inactive controls so the timeline does not shift when editing
  becomes available. Use the same glyph size for inline actions within the
  composer on each platform. Inline field accessories, dense reaction slots,
  and dedicated keypad and capture controls keep their own sizing.
  In the single-line Android and Electron
  composers, give the emoji button equal clearance at the top, bottom, and
  trailing edge.
- Put peer destinations in one tab bar with short labels. Use the system tab
  controller on iOS with native labels, count badges, and scroll behaviour.
  Quiet requests use the compact notification dot on the contact glyph.
  Use the same Solar glyphs and account avatar on all platforms. Show Me
  selection through the tab indicator, with no ring on the avatar.
  Let the system draw the material and handle selection gestures and insets. On
  Android and Electron use equal slots, a rounded selection indicator, and
  the account avatar. Match the gap between adjacent highlights to the
  inset around the bar. Slide the indicator with the segmented control timing
  and respect reduced motion. On Electron, use the same inset capsule geometry
  for hover and selection. Show hover only on unselected tabs and clear it
  immediately on press. Cap the bar's width and centre
  it within the tab pane's safe gutters. Share bottom clearance with every
  tab's scrollable content.
- Open page search from a magnifier in the title row. Fade the resting
  page while preserving its scroll position. On Electron, replace the title
  row with the search field and a separate labelled close button. Keep the
  bottom tab bar visible and allow the last result to scroll clear of it. On mobile,
  place both at the bottom and follow the keyboard as it moves. Keep the
  active surface empty until the query has text. Let results scroll behind the
  search row, with enough clearance to reach every result. Dedicated search
  routes open with the field in place; filters in
  pickers use the same field and close control within their own sheet.
- Use `ScreenHeader` for route chrome. Put primary tab titles at the leading
  edge and toolbar actions at the trailing edge. Centre pushed-page titles
  with symmetric clearance for actions. Use the same progressive background blur
  for primary tabs, pushed pages, and chat, including selection chrome.
  Use the effect at rest and while scrolling, without a bottom divider.
  Mount route headers in the AppScreen header slot so supported Android
  devices can blur the content behind them. Resting content and focused
  search clear the header.
  Align side actions by their visible contours.
  Use the same outlined back control in regular,
  floating, chat, and stepped sheet headers. Keep the unread count beside
  the arrow inside the Back button. Use plain text in the same foreground
  colour as the arrow on all platforms. Announce the full count on the Back
  control. Keep Back on floating material over artwork as well. Onboarding
  uses tinted primary actions and neutral floating secondary actions.
  Center the chat title as plain text with connection status on the second
  line. Use the localized Note to Self title followed by a solid accent
  Solar Bold verification glyph. Fill the original check cutout with the
  accent foreground. The avatar pairs a fixed outline notebook with a
  borderless accent circle.
  The conversation details for Note to Self show the account's profile
  name, avatar, and identifiers.
  Place the avatar in a tightly inset floating
  surface at the trailing edge as an entry to conversation details. Use the available unread summary from the
  first render while leaving out the open conversation.
- Group adjacent toolbar actions in a shared floating capsule when they offer
  related ways to complete the same user task. Keep a separate hit target and
  accessibility label for each action. Use standalone buttons for different
  tasks, even when they act on the same list. Group search with an alternative
  way to find or open the same item. Keep creation, settings, and destructive
  commands separate from lookup.
- Keep search separate in Chats. Group radar and add as ways to start a
  conversation. On supported iOS versions, let the native menu expand from
  the full capsule when add is pressed. Keep contact search
  separate from adding contacts and reviewing requests. Group search and scan
  in Apps for finding or opening applications
  and keep settings standalone. Use a leading compact segmented control
  in place of the Apps title to switch between
  My Apps and Discover. Search follows the selected segment. Capability discovery
  requests select Discover in the Apps tab.
- In embedded application chrome, pair Close and Back in one capsule, with
  distinct targets. On Electron and for embedded Android web pages, keep Back
  visible and disabled when there is no history or parent surface. Other mobile
  runtimes show Close alone at the root. For eligible Electron and Android web
  pages, group Open in New Window with More in the trailing capsule. Use More
  for app details and settings. Use the system close control in independent
  desktop windows. Match the host title-bar
  height and use compact, unframed controls for Back and More with circular
  hover and press feedback. Centre the title and app buttons vertically in
  the title-bar layout. Use the shared host position for system controls.
- Use `OptionGroup` for persistent exclusive choices. Use a stable indicator
  slot and radio semantics, including when a choice opens an editor.
  Single-choice and multi-select rows share the same circular marker.
  Use a muted ring when unselected and an accent ring with a matching
  centre dot when selected. Adjust both together when the accent has low
  contrast against the row. Keep selection behaviour on the owning row.
- Use `SegmentedControl` for short sibling views or modes. On supported iOS
  builds, let UIKit draw the segmented track, selected capsule, and
  refracting lens on hold and drag. Keep the standard control height and
  content-sized compact layout. Use the system segmented picker when glass
  is unavailable or Reduce Transparency is on. Bounded title controls use
  the compact opaque fallback in those cases so they can fit their content.
  On Android and Electron, use the floating button fill and outline
  for the track. Use a subtle neutral inset fill, normal foreground for the
  selected label, and muted foreground for the other labels. Give unselected
  tabs a lower-opacity version of the selection fill on pointer hover.
  Use tighter horizontal label spacing for compact Electron controls.
  Compact controls fit their labels up to the available width.
  Selection preserves the track geometry. Give the floating emoji and sticker
  switch a theme surface beneath the iOS track to retain label contrast
  over the scrolling grid.
- Give each `ListGroup` one outline around the outer rounded panel, including
  option groups. Use inset separators between rows.
- Use the same outer shape, height, and content alignment for resting and
  focused search, including the emoji picker. Use capsule outlines for
  single-line fields and generous fixed corners for multiline fields. Give
  compound fields one floating surface and keep their editable segments clear.
  Use an accent focus ring on Android, Electron, and Web. On iOS, let the caret
  indicate focus. Use a danger ring for invalid values. Put labels above their
  fields and replace supporting text
  with validation feedback in the same slot. Match the chat composer's gap
  between a field and its adjacent action. Centre single-line placeholders
  in the field using the same font metrics as the editable text.

## 9. Density and responsive layout

Choose density from the runtime. Mobile is touch-first. Electron uses compact
tokens, pointer feedback, and keyboard shortcuts. Provide equivalent essential
actions for touch and pointer, including an alternative to multi-touch gestures.

Use a single stack in narrow layouts and a persistent primary pane with a detail
pane in wide layouts. Preserve navigation, drafts, selections, and scroll
position during resizing. Keep the primary pane usable while detail is open.
Fit media to available space, preserve aspect ratio, and reserve geometry before
loading so actions and metadata stay accessible.

On iOS, let the system position native tabs and toolbar items. In a vertical
rail, put the focused page's Back action first, with unread counts as a
native badge. Follow it with the focused page's toolbar actions, including
on nested pages. Keep primary actions in the list header in a two-pane layout.
Leave custom avatars, text without an equivalent icon and segmented controls
in the header. Keep sheet controls inside the sheet.
Extend the tab controller to the window edge but keep its content in the
primary pane. Reserve the rail only once. With vertical bars, match the
top margin of controls and first search results to the page gutter, counting
row padding and respecting the window safe area. On the cover display, extend
chat wallpaper, its edge fades and welcome artwork beneath the system rail.
Keep controls and messages in the safe area. Let the system provide the
status bar backdrop without adding a separate tint behind the clock.

Use one column in portrait on iPhone, even on a wide inner display. When
UIKit reserves just one top corner, share its row with the header controls,
and start content below the full row. Align foreground controls and row
contents to the top margin. Keep backgrounds, row fills and artwork edge to
edge. Center titles on the screen when they
fit, or between the actions when a long label crowds the center. In a
two-column window with a vertical fold, center the divider on UIKit's division
region before subtracting the rail. Keep controls outside the region and
restore the user's preferred width when the display flattens.

## 10. Overlays and focus

- Use the shared `BottomSheet` for tasks and the platform confirmation dialog
  for short decisions. On Electron use `InputDialog` for small value-entry
  tasks and sheets or pages for larger pickers and forms. Use fixed task-sheet
  chrome with close at logical start, a centred title, and at most one task
  action. Keep related steps in one sheet. Fade the header, content and
  actions in place as the height adjusts smoothly. Back returns to the
  previous step. Keep searches and list refreshes in place.
  Use a shared circular button for fixed header actions. Apply floating
  material to neutral controls and the semantic tint to the primary action.
  On iOS, let the system page sheet own its material, shape, placement, safe
  area and dismissal. Size short tasks to content and give long lists the
  available height. Keep a single vertical scroller so UIKit can take over
  a downward pull at the top. Respect tasks that require an explicit choice.
  On Android and Electron, use a smooth opaque floating surface, full width
  in single-pane layouts with a shared centred width cap in split layouts.
  Share the header, fixed actions and content spacing. Use quiet inset fills
  for grouped rows and fields, keeping media and primary actions distinct.
  For destructive desktop confirmations, a bare Enter invokes Cancel and
  focused controls keep their own keyboard activation.
  Short action sheets may use handle-only chrome. In its bottom-sheet form, the
  full emoji picker uses the shared `BottomSheet` with its search and category
  rail in place of the standard header. Use the same
  28-unit radius on the top two corners of every app-drawn bottom sheet. On
  Electron, the anchored emoji picker popover uses the same corner radius as
  the pointer action menu. When opening the full reaction picker from the
  message menu, show the surface, search, category rail, and mode switch
  first. Show loading feedback in the grid area until the emoji are ready.
- Use circular floating buttons with matching theme foregrounds for camera
  and scanner actions, viewer toolbars, navigation and playback. Use capsules
  for text such as playback speed. Keep captions over the preview high-contrast
  with a text shadow. The viewer takes over the vertical system rail until
  dismissal. Replace Back with Close and put related actions below it.
  Show known actions immediately and disable them until ready. In a
  camera modal, align Close and Photos below the reserved clock region.
  Keep the outlined dark surface for thumbnail overlays. Keep platform
  camera and player controls when those interfaces own the interaction.
- On Electron, keep the window title and controls visible while a camera is
  open. Place the camera surface below the draggable title bar and keep the
  camera surface itself outside the window drag region.
- Let onboarding artwork extend behind the system window controls on Electron,
  with no window title text on artwork screens. Keep Back directly below the
  window controls.
- A drag that starts in scrolled sheet content remains a scroll until release.
  A new downward drag at the top or on fixed chrome can dismiss the sheet.
- Menus and transient selection consume Back or Escape before page navigation.
  A primary tap outside an open menu dismisses it without activating the
  underlying control.
  Host overlays cover embedded apps and retain input ownership through
  dismissal. Keep closing sheets and their content stable until dismissal
  finishes. Bottom toasts use the same rounded neutral floating surface for
  confirmations, errors, and Undo. Use the bottom chrome layout for the gap
  above the tab bar and lift the toast with the keyboard. Centre each toast
  in its target pane or window. Match the usable width of the app-rendered
  tab bar on Android and Electron. On iOS, use the same layout as a reference
  for width and position because the system tab bar's visible bounds are
  unavailable to the toast host. Let longer feedback wrap. Keep the error icon
  and label legible on the shared surface. Toasts appear above active overlays.
- Use menus for commands tied to a trigger, and a sheet for longer tasks or
  choices that need supporting information. Prefer the native iOS menu for
  standard trigger-owned actions when it preserves selection and dismissal.
  Use `HeaderActionMenuButton` for toolbar command menus, including the
  Chats add button and both conversation and app details overflow buttons.
  On a vertical system rail, use native menu items. Custom triggers stay
  in the horizontal header. Ignore a selection if its command has expired,
  even when another command now occupies the same position.
  On iOS 26 and later, standalone native menu triggers use a UIKit glass
  button as the animation source. Grouped triggers share their group's
  surface and still use the guarded native menu. Older builds or systems use
  the shared floating trigger or anchored modal as available. An outside tap
  or click only dismisses a toolbar menu. Keep the
  underlying surface blocked through dismissal, then run the selected command.
  Anchored and gesture-driven custom menus use one contoured panel. Use an
  inset capsule for hovered and pressed rows, with enough clearance from the
  panel corners. Keep the full row as the hit target. Group related commands
  with separators only between groups, leaving 4 logical units above and
  below each separator. Keep destructive actions distinct.
  Use floating material for the menu panel, with smooth
  row highlights. Give the panel 4 logical units of padding on all
  sides, with row highlights starting at that inset. Within a highlighted row,
  match the horizontal padding to the space above and below the icon box. On
  iOS use regular Liquid Glass where supported, with the opaque theme surface
  as fallback.
  Fit the menu inside the safe viewport and allow long menus to scroll.
- On Electron, use floating material for the quick reaction bar and match the four-unit
  clearance between the menu edge and its highlight. Include the grouped
  button feedback inset in that clearance. Match the gap between buttons to
  the bar's container padding. Keep equal button and icon sizes
  on Android and Electron. Fit the bar inside the safe viewport and use a
  filled ellipsis glyph for More.
  Keep both surfaces clear of the right-click point and stack
  them with a small gap when space allows. Scroll the action panel when room
  is limited.
- On iOS and Android, long-pressing a message opens a handle-only bottom sheet.
  Dismiss the keyboard. Spread quick reactions evenly across a fixed row on the
  sheet background, without a separate capsule or shadow. Keep the scrollable
  commands in a compact list group and destructive actions in their own group.
  Leave the original message in the timeline without a floating preview.
- Inline filters preserve their task and selection context.
  Exclude fading, non-interactive surfaces from keyboard navigation and
  assistive technology.
- Focus pushed inputs with `useFocusAfterTransition`. Use presentation-aware
  focus for sheet inputs and bring up the keyboard only when the task calls
  for text entry. Use `AppFormScrollView` for full-page form keyboard handling.
- Identify the requesting source and review scope in trusted prompts. Keep
  consequential decisions explicit and visually distinct from embedded content.

## 11. States, copy, and accessibility

- Distinguish loading, empty, failed, and disabled states. Wait for resolved
  data before showing an empty state. Use quiet stable placeholders for brief
  local reads and layout-matched loading feedback for slower remote reads.
  Retain settled content while it refreshes.
- Keep errors beside affected form controls. Use the shared error toast for
  action failures and a persistent recovery state when content cannot open.
  Acknowledge success only after the operation succeeds.
- Use plain localized copy. Use “public key”, “private key”, “message relay”,
  “media server”, and “personal identifier” in ordinary flows. Keep exact
  protocol language where it helps the user identify a source or action.
- Pair status colour with a label, shape, or glyph. Provide accessible names
  and state on controls and preserve usable targets and layouts with larger
  text, RTL, and both colour schemes.

## 12. Hard Rules

Pinned compatibility UI kits may retain their upstream visual tokens inside an
embedded application document. Only validated document appearance hints may color
runtime chrome as defined in §2; trusted approval surfaces retain the host theme.
Their exposed surface and text colors follow the effective host theme.

Breaking a rule requires explicit approval and a reason in the PR or commit
message.

1. **No raw colours.** Use theme tokens; embedded safe-area canvases may use
   validated document colours and colour-space picker artwork as defined in §2.
2. **No raw font metrics.** Use `AppText` variants and typography tokens.
3. **No raw spacing.** Use the spacing scale.
4. **Use shared primitives.** Every route starts with `AppScreen`; text, inputs,
   cards, and actions use their shared components.
5. **No new UI library without approval.** The registered exceptions are
   `@expo/ui` for native controls, `lucide-react-native` for foundational
   functional icons, and `@solar-icons/react-native` for descriptive and domain
   icons.
6. **No arbitrary page-specific theme.** Read the effective app theme; runtime
   chrome may follow validated document appearance as defined in §2.
7. **Verify light and dark mode.** New UI must support both.
8. **Empty states are complete.** Use icon, title, and optional guidance/action.
9. **Only one primary action per screen**, except the independent launch and
   review contexts on application details.
10. **No emoji decoration in chrome.** Emoji belongs to user content.
11. **Reuse first.** Extend a shared component instead of duplicating it.
12. **Only two button primitives.** Use `AppButton` or `IconButton`, never a raw
    `Pressable` styled as a button.
13. **Typography is closed.** New levels or exceptions require a design-system
    change first.
14. **Use logical direction.** No hard-coded left/right text alignment.
15. **Record new conventions here.** Keep implementation narratives out.
16. **Use plain-language UI copy.** Protocol terminology stays out of ordinary
    product surfaces, except exact action and intent identifiers in application
    handoff choosers and default-application settings.
17. **Never flash an empty state while loading.** Gate on resolved state.
18. **Do not use `autoFocus` on pushed screens.** Use
    `useFocusAfterTransition`.
19. **Do not use em dashes in UI strings.**
