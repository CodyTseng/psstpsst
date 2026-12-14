import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium, expect } from '@playwright/test';

const root = process.cwd();
// Exercise the shipping composer, keyboard handler, feedback geometry and button primitives.
// Replace data subscriptions, OS capabilities and unrelated attachment/emoji panels only.
const mocks = {
  '@/lib/platform': `export const IS_ELECTRON=true, IS_ANDROID=false, IS_IOS=false, DESKTOP_OS='darwin';`,
  'react-i18next': `export const useTranslation=()=>({t:(key, options)=>options?.command?key+' '+options.command:key,i18n:{language:'en'}});`,
  '@/i18n/direction': `export const getLanguageDirection=()=> 'ltr',useIsRTL=()=>false,useDirectionalIconStyle=()=>({});`,
  '@/hooks/use-commands': `export const useCommands=peer=>window.commands[peer]??[];`,
  '@/hooks/use-custom-emojis': `const collection={standalone:[{shortcode:'party',url:'https://example.test/party.png'}],packs:[]};export const useCustomEmojis=()=>collection;`,
  '@/hooks/use-electron-composer-file-paste': `export const useElectronComposerFilePaste=()=>{};`,
  '@/stores/active-account.store': `export const useActiveAccount=fn=>fn({activePubkey:'account'});`,
  '@/stores/chat-prefs.store': `export const useChatPrefsStore=fn=>fn({enterToSend:window.enterToSend});`,
  '@/stores/drafts.store': `const state={drafts:{},setDraft:(key,text)=>state.drafts[key]=text,clearDraft:key=>delete state.drafts[key],flush:()=>{}};export const useDraftsStore=fn=>fn(state);useDraftsStore.getState=()=>state;`,
  '@/stores/toast.store': `export const showToast=()=>{};`,
  '@/lib/haptics': `export const impact=()=>{};`,
  '@/lib/perf/chat-open': `export const markChatComposerMounted=()=>{},markChatInputFocus=()=>{},markChatInputPress=()=>{},markChatKeyboardEvent=()=>{},markChatPanelCommit=()=>{},markChatPanelRequest=()=>{};`,
  'expo-blur': `export const BlurView=()=>null;`,
  './SearchRowLayout': `export const SearchRowLayout=()=>null;`,
  '@/components/emoji/CustomEmojiImage': `export const CustomEmojiImage=()=>null;`,
  './AttachmentPanel': `export const AttachmentPanel=()=>null,attachmentPanelHeight=()=>0;`,
  './ComposerAttachmentMenu': `export const ComposerAttachmentMenu=()=>null;`,
  './ComposerEmojiPickerPanel': `export const ComposerEmojiPickerPanel=()=>null;`,
  './EmojiPickerSheet': `export const EmojiPickerSheet=()=>null;`,
  './UnicodeEmojiPickerPanel': `export const UnicodeEmojiPickerPanel=()=>null;`,
  './VoiceRecorderBar': `export const VoiceRecorderBar=()=>null;`,
  './chat-composer-panel-context': `import {useState} from 'react';export const useChatComposerPanel=()=>{const [open,setOpen]=useState(false);return {open,setOpen};};`,
  'react-native-safe-area-context': `export const useSafeAreaInsets=()=>({top:0,bottom:0,left:0,right:0});`,
  'react-native-keyboard-controller': `export const KeyboardController={isVisible:()=>false,setFocusTo:()=>{}},useKeyboardHandler=()=>{};`,
  'react-native-reanimated': `import {View} from 'react-native';import {useRef} from 'react';export default {View};const animation={duration:()=>animation,delay:()=>animation,withInitialValues:()=>animation,reduceMotion:()=>animation};export const FadeIn=animation,FadeOut=animation,ZoomIn=animation,ZoomOut=animation,ReduceMotion={System:'system'},Easing={out:fn=>fn,cubic:x=>x};export const useSharedValue=value=>useRef({value}).current,useAnimatedStyle=fn=>fn(),useAnimatedReaction=()=>{},useDerivedValue=fn=>({value:fn()}),cancelAnimation=()=>{},withTiming=value=>value,runOnJS=fn=>fn;`,
  'react-native-worklets': `export const scheduleOnUI=fn=>fn(),scheduleOnRN=(fn,...args)=>fn(...args);`,
  '@/theme': `
    import {createThemePalettes} from ${JSON.stringify(path.join(root, 'src/theme/palette.ts'))};
    import {density} from ${JSON.stringify(path.join(root, 'src/theme/layout.ts'))};
    const palettes=createThemePalettes('blue');export const useThemeColors=()=>palettes[window.scheme];
    export const useEffectiveColorScheme=()=>window.scheme;
    export const useSurfaceShadow=()=>({});
    export {spacing} from ${JSON.stringify(path.join(root, 'src/theme/spacing.ts'))};
    export * from ${JSON.stringify(path.join(root, 'src/theme/typography.ts'))};
    export const sheetCornerRadius=28,uiDensity=density.desktop,bottomBarHeight=density.desktop.bottomBarHeight;
    export const radius={xs:4,sm:8,md:12,lg:16,xl:20,'2xl':24,full:9999},emojiSize={composerSuggestionImage:40},shadow={float:{}};`,
};
const entry = `
  import React from 'react';import {createRoot} from 'react-dom/client';import {View} from 'react-native';
  import {ChatInput} from './src/components/chat/ChatInput';
  import {createThemePalettes} from './src/theme/palette';
  const app=createRoot(document.getElementById('root'));
  const palettes=createThemePalettes('blue');
  const reply={senderName:'Cody Bot',contentPreview:'Ask me about open-source apps.'};
  window.commands={alice:['echo','help','ping'].map(command=>({command,title:command+' title',description:'Editable '+command+' command',args:command==='echo'?[['arg','text','text','optional','Text']]:[],scopes:[],event:{id:command}})),bob:[]};
  window.sent=[];window.scheme='light';window.enterToSend=true;window.attach=true;
  window.draw=(peer='alice',scheme='light',enterToSend=true)=>{
    window.scheme=scheme;window.enterToSend=enterToSend;
    document.body.style.backgroundColor=palettes[scheme].background;
    app.render(<>
      <div style={{position:'absolute',inset:0}} onContextMenu={event=>{event.preventDefault();window.openedMessageMenu=true;}}/>
      <View pointerEvents="box-none" style={{position:'absolute',bottom:0,start:0,end:0}}><ChatInput key={peer} draftKey={peer} commandPeer={peer} commandContext={{pubkey:'account',kind:14,tags:[['p',peer]]}} onPickAttachment={window.attach?()=>{}:undefined} attachmentSources={['file']} replyTo={window.replying?reply:null} onPressReply={()=>{window.replyOpened=true;}} onCancelReply={()=>{window.replying=false;window.draw(peer,scheme,enterToSend);}} onSend={text=>{if(window.failSend)throw new Error("test send failed");window.sent.push(text);}}/></View>
    </>);
  };window.draw();
`;

test(
  'shipping composer supports keyboard, IME, late results, chat switches, touch selection, and sticker hit testing',
  { timeout: 60000 },
  async () => {
    const bundle = await build({
      stdin: { contents: entry, resolveDir: root, loader: 'tsx' },
      bundle: true,
      format: 'iife',
      write: false,
      jsx: 'automatic',
      loader: { '.png': 'dataurl' },
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [
        {
          name: 'composer-fixture',
          setup(builder) {
            builder.onResolve({ filter: /.*/ }, (args) => {
              if (mocks[args.path]) return { path: args.path, namespace: 'fixture' };
              if (args.path === 'react-native')
                return { path: path.join(root, 'node_modules/react-native-web/dist/index.js') };
              if (args.path.startsWith('@/')) {
                const resolved = ['.tsx', '.ts', '/index.ts']
                  .map((ext) => path.join(root, 'src', args.path.slice(2) + ext))
                  .find(existsSync);
                if (resolved) return { path: resolved };
              }
            });
            builder.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({
              contents: mocks[args.path],
              loader: 'tsx',
              resolveDir: root,
            }));
          },
        },
      ],
      resolveExtensions: ['.web.tsx', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.css', '.json'],
    });
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    const browser = await chromium.launch({
      headless: true,
      ...(existsSync(chrome) ? { executablePath: chrome } : {}),
    });
    try {
      const page = await browser.newPage({ viewport: { width: 480, height: 800 }, hasTouch: true });
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setContent(
        '<style>body{margin:0}*{box-sizing:border-box}</style><div id="root"></div>',
      );
      await page.evaluate(() => {
        document.documentElement.dataset.psstpsstElectron = '';
      });
      const rendererStyles = readFileSync(path.join(root, 'src/global.css'), 'utf8').replace(
        /^@import.*$/gm,
        '',
      );
      await page.addStyleTag({ content: rendererStyles });
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const input = page.getByRole('textbox');
      await expect(input).toBeVisible();
      const restingField = await page.getByTestId('composer-text-field').boundingBox();
      const occlusion = page.locator('[data-psstpsst-scrollbar-occlusion="bottom"]');
      const tint = occlusion.locator('svg');
      const blur = occlusion.locator('[style*="backdrop-filter"]');
      const restingFade = await tint.boundingBox();
      assert.equal(restingFade.y, restingField.y);
      async function expectFixedFade() {
        await expect(async () => {
          assert.ok((await occlusion.boundingBox()).height > restingFade.height);
          assert.deepEqual(await tint.boundingBox(), restingFade);
          assert.deepEqual(await blur.boundingBox(), restingFade);
        }).toPass({ timeout: 2000 });
      }
      // A static textarea paints below its positioned material even when it still accepts clicks.
      await expect(input).toHaveCSS('position', 'relative');
      await input.focus();
      await input.press('/');
      const echo = page.getByRole('button', {
        name: '/echo. echo title. Editable echo command',
        exact: true,
      });
      const help = page.getByRole('button', {
        name: '/help. help title. Editable help command',
        exact: true,
      });
      await expect(echo).toBeVisible();
      await expectFixedFade();
      await expect(input).toBeFocused();
      const send = page.getByRole('button', { name: 'attach.send', exact: true });
      const sendWithSuggestions = await send.boundingBox();
      assert.ok(sendWithSuggestions);
      await input.press('x');
      await expect(echo).toHaveCount(0);
      await expect(input).toBeFocused();
      await expect(input).toHaveValue('/x');
      assert.deepEqual(await send.boundingBox(), sendWithSuggestions);
      await input.press('Backspace');
      await expect(echo).toBeVisible();
      await expect(input).toBeFocused();
      assert.deepEqual(await send.boundingBox(), sendWithSuggestions);
      await input.press('ArrowDown');
      await expect(input).toBeFocused();
      await input.press('Enter');
      await expect(input).toHaveValue('');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help']);
      await input.fill('/h');
      const insertHelp = page.getByRole('button', {
        name: 'composer.insert_command /help',
        exact: true,
      });
      const helpHighlight = await help.locator(':scope > div').first().boundingBox();
      const insertBounds = await insertHelp.boundingBox();
      assert.ok(insertBounds.x >= helpHighlight.x);
      assert.ok(insertBounds.x + insertBounds.width <= helpHighlight.x + helpHighlight.width);
      assert.ok(insertBounds.y >= helpHighlight.y);
      assert.ok(insertBounds.y + insertBounds.height <= helpHighlight.y + helpHighlight.height);
      await insertHelp.tap();
      await expect(input).toHaveValue('/help ');
      await expect(input).toBeFocused();
      await input.press('a');
      await expect(input).toHaveValue('/help a');
      await input.fill('/h');
      await insertHelp.focus();
      await insertHelp.press('Enter');
      await expect(input).toHaveValue('/help ');
      await expect(input).toBeFocused();
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help']);
      await input.fill('/');
      await input.press('Shift+Enter');
      await expect(input).toHaveValue('/\n');
      await expectFixedFade();
      await input.fill('/');
      await input.press('Tab');
      await expect(input).toHaveValue('/echo ');
      await input.fill('/');
      await input.press('Meta+Enter');
      await expect(input).toHaveValue('/');
      await input.dispatchEvent('keydown', {
        key: 'Enter',
        code: 'Enter',
        keyCode: 229,
        isComposing: true,
        bubbles: true,
      });
      await expect(input).toHaveValue('/');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help']);
      await input.press('Escape');
      await expect(echo).toHaveCount(0);
      await input.fill('//');
      await expect(echo).toHaveCount(0);
      await input.press('Backspace');
      await expect(echo).toBeVisible();
      async function expectInputAlignment(selected = echo, command = '/echo') {
        await expect(async () => {
          const field = await page.getByTestId('composer-text-field').boundingBox();
          const surfaceElement = page.getByTestId('composer-input-surface');
          const surface = await surfaceElement.boundingBox();
          const list = await page.getByTestId('command-suggestions').boundingBox();
          const divider = await page.getByTestId('command-suggestions-divider').boundingBox();
          const label = await selected.getByText(command, { exact: true }).boundingBox();
          const textBox = await input.boundingBox();
          assert.equal(field.x, list.x);
          assert.equal(field.width, list.width);
          assert.equal(list.y, surface.y);
          assert.equal(list.y + list.height, divider.y);
          assert.equal(divider.y + divider.height, field.y);
          assert.equal(divider.x, textBox.x);
          assert.equal(divider.width, surface.width - 2 * (divider.x - surface.x));
          assert.equal(label.x, textBox.x);
          const row = await selected.boundingBox();
          const highlightElement = selected.locator(':scope > div').first();
          const highlight = await highlightElement.boundingBox();
          const inset = highlight.x - row.x;
          assert.equal(inset, 4);
          assert.equal(highlight.y - row.y, inset);
          assert.equal(row.width - highlight.width, inset * 2);
          assert.equal(row.height - highlight.height, inset * 2);
          const corner = await surfaceElement.evaluate((node) =>
            parseFloat(getComputedStyle(node).borderRadius),
          );
          await expect(highlightElement).toHaveCSS('border-radius', `${corner - inset}px`, {
            timeout: 500,
          });
          assert.equal(field.y + field.height, surface.y + surface.height);
          assert.equal(field.y + field.height, restingField.y + restingField.height);
        }).toPass({ timeout: 2000 });
      }
      await expectInputAlignment();
      await input.fill('/h');
      await expectInputAlignment(help, '/help');
      const screenshotClip = { x: 0, y: 640, width: 480, height: 160 };
      await page.screenshot({ path: '/tmp/psst-command-light.png', clip: screenshotClip });
      await page.evaluate(() => window.draw('alice', 'dark'));
      await expectInputAlignment(help, '/help');
      await page.screenshot({ path: '/tmp/psst-command-dark.png', clip: screenshotClip });

      await page.evaluate(() => {
        window.replying = true;
        window.draw('alice', 'dark');
      });
      const cancelReply = page.getByRole('button', { name: 'comments.cancel_reply' });
      const emojiButton = page.getByRole('button', { name: 'chat.emoji.open_stickers' });
      for (const button of [insertHelp, cancelReply, emojiButton]) {
        const glyph = button.locator('svg');
        await expect(glyph).toHaveCSS('width', '18px');
        await expect(glyph).toHaveCSS('height', '18px');
      }
      const quoteName = page.getByText('Cody Bot', { exact: true });
      const quoteRow = quoteName.locator('xpath=../..');
      const quoteHighlight = quoteRow.locator(':scope > div').first();
      const commandHighlight = help.locator(':scope > div').first();
      await quoteName.hover();
      await expect(quoteHighlight).toHaveCSS('border-radius', '14px');
      const replyBounds = await quoteRow.boundingBox();
      const highlightBounds = await quoteHighlight.boundingBox();
      const commandBoundsWithReply = await commandHighlight.boundingBox();
      assert.equal(highlightBounds.x, commandBoundsWithReply.x);
      assert.equal(highlightBounds.width, commandBoundsWithReply.width);
      assert.equal(highlightBounds.y - replyBounds.y, 4);
      assert.equal(replyBounds.height - highlightBounds.height, 8);
      const quotePreview = page.getByText('Ask me about open-source apps.', { exact: true });
      const nameBounds = await quoteName.boundingBox();
      const previewBounds = await quotePreview.boundingBox();
      assert.ok(nameBounds.y - highlightBounds.y >= 8);
      assert.ok(
        highlightBounds.y + highlightBounds.height - previewBounds.y - previewBounds.height >= 8,
      );
      const dividerBounds = await page.getByTestId('command-suggestions-divider').boundingBox();
      assert.equal(
        highlightBounds.y - dividerBounds.y - dividerBounds.height,
        dividerBounds.y - commandBoundsWithReply.y - commandBoundsWithReply.height,
      );
      assert.ok((await input.boundingBox()).y - highlightBounds.y - highlightBounds.height >= 8);
      await page.screenshot({ path: '/tmp/psst-command-reply-dark.png', clip: screenshotClip });
      await page.evaluate(() => window.draw('alice', 'light'));
      await expect(quoteHighlight).toHaveCSS('border-radius', '14px');
      await page.screenshot({ path: '/tmp/psst-command-reply-light.png', clip: screenshotClip });
      await quoteName.click();
      assert.equal(await page.evaluate(() => window.replyOpened), true);
      await input.fill('');
      await expect(help).toHaveCount(0);
      await quoteName.hover();
      await expect(quoteHighlight).toHaveCSS('border-radius', '14px');
      await expectFixedFade();
      const quoteOnlySurface = await page.getByTestId('composer-input-surface').boundingBox();
      const quoteOnlyHighlight = await quoteHighlight.boundingBox();
      assert.equal(
        quoteOnlyHighlight.y - quoteOnlySurface.y,
        quoteOnlyHighlight.x - quoteOnlySurface.x,
      );
      assert.equal(quoteOnlyHighlight.height, highlightBounds.height);
      await page.evaluate(() => window.draw('alice', 'dark'));
      await expect(quoteHighlight).toHaveCSS('border-radius', '14px');
      await page.screenshot({
        path: '/tmp/psst-command-reply-only-dark.png',
        clip: screenshotClip,
      });
      const cancelBounds = await cancelReply.boundingBox();
      const emojiBounds = await emojiButton.boundingBox();
      assert.equal(cancelBounds.x + cancelBounds.width / 2, emojiBounds.x + emojiBounds.width / 2);
      await cancelReply.hover();
      await expect(quoteHighlight).toHaveCSS('border-radius', '1px');
      await expect(cancelReply.locator(':scope > div')).toHaveCount(1);
      await page.screenshot({
        path: '/tmp/psst-command-reply-close-dark.png',
        clip: screenshotClip,
      });
      await page.evaluate(() => {
        window.replyOpened = false;
      });
      await cancelReply.click();
      await expect(quoteName).toHaveCount(0);
      assert.equal(await page.evaluate(() => window.replyOpened), false);

      await input.fill('/');
      await expectInputAlignment();
      await page.evaluate(() => {
        window.attach = false;
        window.draw('alice', 'dark');
      });
      await expectInputAlignment();
      await page.setViewportSize({ width: 960, height: 800 });
      await expectInputAlignment();
      await page.setViewportSize({ width: 480, height: 800 });
      await page.evaluate(() => {
        window.attach = true;
        window.draw('alice', 'dark');
      });
      await expectInputAlignment();
      await help.tap();
      await expect(input).toHaveValue('');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help', '/help']);
      await input.press('Enter');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help', '/help']);
      await input.fill('/');
      await page.evaluate(() => window.draw('bob'));
      await expect(input).toHaveValue('');
      await expect(echo).toHaveCount(0);
      await input.fill('/');
      await input.press('Escape');
      await page.evaluate(() => {
        window.commands.bob = window.commands.alice;
        window.draw('bob');
      });
      await expect(echo).toHaveCount(0);
      await input.fill('');
      await input.fill('/');
      await expect(echo).toBeVisible();
      // With Enter-to-send disabled, completion still inserts; ordinary Enter remains newline.
      await page.evaluate(() => window.draw('bob', 'dark', false));
      await input.press('Enter');
      await expect(input).toHaveValue('/echo ');
      await input.press('Enter');
      await expect(input).toHaveValue('/echo \n');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help', '/help']);
      await page.evaluate(() => {
        window.commands.bob = Array.from({ length: 8 }, (_, index) => ({
          command: 'command' + index,
          title: 'Command ' + index,
          description:
            'A long command description that should stay on one line and truncate within the suggestion panel. '.repeat(
              4,
            ),
          args: [],
          event: { id: 'command' + index },
        }));
        window.draw('bob', 'dark', false);
      });
      await input.fill('/');
      const first = page.getByRole('button', { name: /^\/command0\./ });
      const bounds = await first.boundingBox();
      assert.ok(bounds.width <= 480);
      const description = first.getByText(/^A long command description/);
      const command = first.getByText('/command0', { exact: true });
      const descriptionBounds = await description.boundingBox();
      const commandBounds = await command.boundingBox();
      assert.ok(Math.abs(descriptionBounds.x - commandBounds.x - commandBounds.width - 8) < 1);
      assert.ok(Math.abs(descriptionBounds.y - commandBounds.y) < 8);
      assert.ok(descriptionBounds.x + descriptionBounds.width <= bounds.x + bounds.width);
      for (let index = 0; index < 6; index++) await input.press('ArrowDown');
      const selected = await page.getByRole('button', { name: /^\/command6\./ }).boundingBox();
      const viewport = await page.getByTestId('command-suggestions').boundingBox();
      assert.ok(
        selected.y >= viewport.y && selected.y + selected.height <= viewport.y + viewport.height,
      );
      await input.press('Enter');
      await expect(input).toHaveValue('');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help', '/help', '/command6']);
      await page.evaluate(() => {
        window.failSend = true;
      });
      await input.fill('/command6');
      await input.press('Enter');
      await expect(input).toHaveValue('/command6');
      assert.deepEqual(await page.evaluate(() => window.sent), ['/help', '/help', '/command6']);
      await page.evaluate(() => {
        window.failSend = false;
      });
      await input.fill(':par');
      const sticker = page.getByRole('button', { name: 'party', exact: true });
      await expect(sticker).toBeVisible();
      const stickerBounds = await sticker.boundingBox();
      const rightOfCard = stickerBounds.x + stickerBounds.width + 24;
      const stickerCenterY = stickerBounds.y + stickerBounds.height / 2;
      await page.mouse.click(rightOfCard, stickerCenterY, { button: 'right' });
      assert.equal(await page.evaluate(() => window.openedMessageMenu), true);
      await sticker.click();
      await expect(input).toHaveValue('');
      assert.equal(await page.evaluate(() => window.sent.at(-1)), ':party:');
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
  },
);
