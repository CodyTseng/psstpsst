import { base64 } from '@scure/base';

import { platform } from '@/platform';
import { createAbortError, isAbortError, throwIfAborted } from '@/lib/async/abort';
import { resolveVoiceMime } from '@/lib/audio/voice';
import { DEFAULT_IMAGE_SEND_QUALITY, type ImageSendQuality } from '@/lib/attachments/image-quality';
import {
  attachmentHttpBlobName,
  buildFileTags,
  type FileAttachmentMeta,
} from '@/lib/nostr/file-tags';
import { blossomDownloadUrls, parseBlossomUri } from '@/lib/nostr/blossom-uri';

import type { Signer } from '../signer/signer.interface';
import { readAttachmentMediaMetadata } from './attachment-media-metadata';
import { copyVideoPoster } from './video-poster.service';
import {
  commitMessageAttachment,
  listOrphanBlobsForAccount,
  markDownloaded,
  removeStoredFilesByOx,
  resolveDownloaded,
} from './attachment-index.service';
import {
  attachmentName,
  attachmentPath,
  ensureAttachmentDir,
  extFromName,
  mimeToExt,
  resolveAttachmentPath,
  sniffMime,
} from './attachment-store';
import { uploadEncryptedBlob } from './blossom.service';
import { decryptBytes, encryptBytes, sha256Hex } from './file-crypto';
import { attachmentDownloadTaskKey, runAttachmentDownload } from './attachment-download-task';
import { downloadAttachmentBytes, type DownloadedAttachment } from './attachment-download.service';
import { loadSenderMediaServers } from './media-server.service';
import { stageNearbyUpload } from './nearby-file-upload.service';
import { prepareAttachmentImage } from './strip-metadata';
import { fetchNearbyNetworkFirst } from './nearby-file-source-order';
import {
  fetchNearbyAttachmentFromBlossom,
  NearbyRemoteIntegrityError,
} from './nearby-file-download.service';
import { proximityService } from '../proximity/proximity.service';
import { ProximityFileTransferError } from '../proximity/proximity-file-transfer.service';
import { parseNearbyFileOffer } from '../proximity/proximity-file-offer';
import { ProximityFileCancelReason } from '../proximity/proximity-protocol';
import { attachmentDownloadKey, attachmentTransferStore } from './attachment-transfer-state';

/**
 * Orchestrates the local decrypted-attachment store: encrypt+upload on send,
 * download+decrypt+cache on view. The on-disk pool is content-addressed by the
 * **plaintext** sha256 (`{plainHash}{ext}`, see {@link attachmentName}) so the
 * same file shared across conversations is stored exactly once; the
 * `attachment_urls`, `stored_files`, and `message_media` indexes are the
 * bookkeeping layers for resolving, deduplicating, and deleting those files.
 */

/**
 * Why an attachment fetch failed, so the bubble can react differently:
 * - `download`  — the blob couldn't be fetched or decrypted (network, dead
 *   server, wrong key). Transient/operational → the UI offers a plain retry.
 * - `integrity` — the bytes arrived but their `x`/`ox` content hash didn't
 *   match what the message claimed: corruption, or tampering on the (untrusted)
 *   media server. Do not display or publish unverified bytes.
 */
export type AttachmentErrorKind = 'download' | 'integrity';

export type NearbyAttachmentFetchContext = {
  peerPubkey: string;
  rumorId: string;
  tags: string[][];
};

export class AttachmentError extends Error {
  readonly kind: AttachmentErrorKind;
  constructor(kind: AttachmentErrorKind, message: string) {
    super(message);
    this.name = 'AttachmentError';
    this.kind = kind;
  }
}

/** Classify a caught error for the bubble; anything not from us is operational. */
export function attachmentErrorKind(err: unknown): AttachmentErrorKind {
  return err instanceof AttachmentError ? err.kind : 'download';
}

/**
 * Synchronous lookup of decrypted files seen this session, keyed by the blob's
 * message **URL** (always present, no `x`/Blossom assumption). Lets a freshly
 * sent/received bubble render on the first frame instead of flashing a spinner
 * while the async disk check resolves.
 */
const sessionCache = new Map<string, string>();

function attachmentSessionKey(meta: FileAttachmentMeta): string {
  return meta.plainSha256Hex ? `hash:${meta.plainSha256Hex.toLowerCase()}` : meta.url;
}

// Raw byte I/O via the port's byte reader/writer — read/write the bytes natively
// instead of round-tripping a multi-MB file through a base64 string on the JS
// thread. That base64 encode/decode was a big, avoidable chunk of the send-time
// UI freeze; only the AES-GCM itself now blocks the JS thread.
async function readLocalFileBytes(uri: string): Promise<Uint8Array> {
  // The byte reader only handles real filesystem paths. Some Android pickers
  // hand back a `content://` uri, which only the base64 reader can resolve —
  // fall back to it there.
  if (uri.startsWith('file://') || uri.startsWith('/')) {
    return platform.fileSystem.readBytes(uri);
  }
  const b64 = await platform.fileSystem.readBase64(uri);
  return base64.decode(b64);
}

function writeFileBytes(targetUri: string, bytes: Uint8Array): Promise<void> {
  return platform.fileSystem.writeBytes(targetUri, bytes);
}

/** Content-addressed write: skip it when an identical-content file already
 * exists (dedup) — the same blob shared across chats is stored once. */
async function writeDedup(targetUri: string, bytes: Uint8Array): Promise<void> {
  const info = await platform.fileSystem.stat(targetUri);
  if (!info.exists) await writeFileBytes(targetUri, bytes);
}

function nameForEncodedMime(name: string | undefined, mime: string): string | undefined {
  if (!name) return undefined;
  const extension = mimeToExt(mime);
  if (!extension) return name;
  return name.replace(/\.[a-z0-9]{1,8}$/i, '') + extension;
}

export type UploadAttachmentOpts = {
  signer: Signer;
  /** Local file URI (e.g., from expo-image-picker). */
  localUri: string;
  mime?: string;
  /** Original filename (documents) — carried in the private `name` tag. */
  name?: string;
  /** Legacy caller hint; ignored when deriving outgoing dimensions from the file. */
  dim?: string;
  /** Voice messages: clip length in seconds (`duration` tag). */
  durationSec?: number;
  /** Voice messages: amplitude bars 0–100 (`waveform` tag). */
  waveform?: number[];
  /** Per-send image quality. Non-image attachments ignore this field. */
  imageQuality?: ImageSendQuality;
  /** Account's configured Blossom servers (kind 10063), tried in order. Falls
   * back to the built-in defaults when omitted. */
  servers?: string[];
  /** Invoked as the pipeline transitions; lets the UI update overlays. */
  onStep?: (step: 'encrypting' | 'uploading') => void;
  onUploadProgress?: (sentBytes: number, totalBytes: number) => void;
  /** Real media dimensions for the optimistic bubble, before upload begins. */
  onMediaDimensions?: (dimensions: { width: number; height: number }) => void;
  /** Revalidate destination authorization after local preparation and before transfer. */
  beforeUpload?: () => Promise<void>;
  signal?: AbortSignal;
};

export type UploadAttachmentResult = {
  meta: FileAttachmentMeta;
  /** NIP-17 file-message tags ready to spread into the rumor. */
  tags: string[][];
  /** Blossom URL (also embedded in `tags`). */
  url: string;
  /** Plaintext byte length stored under `meta.plainSha256Hex`. */
  localSize: number;
  /** Whether the best-effort local plaintext mirror was written successfully. */
  storedLocally: boolean;
  /** Permanent plaintext mirror URI, available immediately to the sender UI. */
  localUri?: string;
};

export type StageNearbyAttachmentOpts = Omit<UploadAttachmentOpts, 'signer'> & {
  accountPubkey: string;
  servers: string[];
};

function reportMediaDimensions(
  opts: UploadAttachmentOpts | StageNearbyAttachmentOpts,
  dim?: string,
): void {
  if (!dim || !opts.onMediaDimensions) return;
  const [width, height] = dim.split('x').map(Number);
  try {
    opts.onMediaDimensions({ width, height });
  } catch {
    // Optimistic display updates must not interrupt attachment delivery.
  }
}

async function ensureUploadDir(): Promise<string> {
  const dir = `${await platform.fileSystem.cacheDirectoryUri()}psstpsst-uploads/`;
  const info = await platform.fileSystem.stat(dir);
  if (!info.exists) {
    await platform.fileSystem.makeDirectory(dir, { intermediates: true });
  }
  return dir;
}

/**
 * Read local file → AES-GCM encrypt → write ciphertext to temp → upload to
 * Blossom → return the imeta tag + URL ready to be embedded in a kind-15
 * rumor.
 */
export async function uploadAttachment(
  opts: UploadAttachmentOpts,
): Promise<UploadAttachmentResult> {
  throwIfAborted(opts.signal);
  // Strip EXIF / GPS (and all other metadata) from images by re-encoding before
  // we read the bytes — so neither the uploaded blob nor our local mirror leaks
  // the capture location. Best-effort: on any failure we fall back to the
  // original. Videos can't be stripped without a transcode, so they pass through.
  let sourceUri = opts.localUri;
  let encodedDimensions: { width: number; height: number } | undefined;
  let strippedUri: string | null = null;
  try {
    const stripped = await prepareAttachmentImage(
      opts.localUri,
      opts.mime,
      opts.imageQuality ?? DEFAULT_IMAGE_SEND_QUALITY,
    );
    if (stripped) {
      sourceUri = stripped.uri;
      strippedUri = stripped.uri;
      encodedDimensions = { width: stripped.width, height: stripped.height };
    }
  } catch {
    // keep the original file
  }
  throwIfAborted(opts.signal);

  const plain = await readLocalFileBytes(sourceUri);
  throwIfAborted(opts.signal);
  // The real type, most-trusted first: sniff the bytes, then a specific picker
  // mime, else encode the original suffix as `application/<ext>` so receivers can
  // still name the file (`report.sketch` → `application/sketch`), else opaque.
  const origExt = extFromName(opts.name);
  const detectedMime =
    sniffMime(plain) ??
    (opts.mime && opts.mime !== 'application/octet-stream' ? opts.mime : null) ??
    (origExt ? `application/${origExt}` : 'application/octet-stream');
  const isVoice = opts.durationSec !== undefined || opts.waveform !== undefined;
  // MP4/WebM signatures only identify their container. A voice recording has
  // no video track, so its explicit voice metadata is the authoritative signal
  // for the media category.
  const mime = isVoice ? resolveVoiceMime(opts.mime, detectedMime) : detectedMime;
  // Read once for the live preview while encryption runs; reuse it if the
  // upload descriptor omits metadata. Callers without a preview stay server-first.
  const previewMetadataPromise = opts.onMediaDimensions
    ? readAttachmentMediaMetadata(sourceUri, mime, encodedDimensions)
    : Promise.resolve(undefined);

  opts.onStep?.('encrypting');
  // AES-GCM now runs off the JS thread (expo-crypto, async), so the optimistic
  // "encrypting" bubble paints on its own — no manual macrotask yield needed.
  const { cipher, cipherSha256Hex, plainSha256Hex, keyHex, nonceHex } = await encryptBytes(plain);
  throwIfAborted(opts.signal);

  const uploadDir = await ensureUploadDir();
  const cipherUri = `${uploadDir}${cipherSha256Hex}.bin`;
  try {
    await writeFileBytes(cipherUri, cipher);
    const previewMetadata = await previewMetadataPromise;
    throwIfAborted(opts.signal);
    reportMediaDimensions(opts, previewMetadata?.dim);
    if (opts.beforeUpload) await opts.beforeUpload();
    opts.onStep?.('uploading');
    const uploaded = await uploadEncryptedBlob({
      signer: opts.signer,
      cipherFileUri: cipherUri,
      cipherSha256Hex,
      sizeBytes: cipher.byteLength,
      servers: opts.servers,
      signal: opts.signal,
      onProgress: opts.onUploadProgress,
      beforeUpload: opts.beforeUpload,
    });
    throwIfAborted(opts.signal);
    const { dim, thumbhash } = await readAttachmentMediaMetadata(
      sourceUri,
      mime,
      encodedDimensions,
      uploaded.dim,
      uploaded.thumbhash,
      previewMetadata,
    );
    throwIfAborted(opts.signal);
    reportMediaDimensions(opts, dim);
    const meta: FileAttachmentMeta = {
      url: uploaded.url,
      mime,
      name: nameForEncodedMime(opts.name, mime),
      cipherSha256Hex,
      plainSha256Hex,
      size: cipher.byteLength,
      plainSize: plain.byteLength,
      dim,
      thumbhash,
      durationSec: opts.durationSec,
      waveform: opts.waveform,
      decryptionKeyHex: keyHex,
      decryptionNonceHex: nonceHex,
    };

    // Mirror the plaintext into the local store under its content key, so the
    // sender's bubble renders instantly and stays openable offline forever (no
    // re-download/decrypt on later views). Keyed by plaintext hash → dedup.
    await ensureAttachmentDir();
    let storedLocally = false;
    let localUri: string | undefined;
    try {
      const mirror = await attachmentPath(attachmentName(plainSha256Hex, mime));
      await writeDedup(mirror, plain);
      if (mime.startsWith('video/')) await copyVideoPoster(sourceUri, mirror);
      throwIfAborted(opts.signal);
      sessionCache.set(attachmentSessionKey(meta), mirror);
      storedLocally = true;
      localUri = mirror;
    } catch {
      // Cache write is best-effort; failing here only means we'd re-fetch.
    }

    return {
      meta,
      tags: buildFileTags(meta),
      url: uploaded.url,
      localSize: plain.byteLength,
      storedLocally,
      localUri,
    };
  } finally {
    await platform.fileSystem.delete(cipherUri, { idempotent: true }).catch(() => {});
    // The metadata-stripped re-encode is a throwaway cache file; its bytes are
    // already encrypted + mirrored under the content hash.
    if (strippedUri) {
      await platform.fileSystem.delete(strippedUri, { idempotent: true }).catch(() => {});
    }
  }
}

/** Encrypt and durably stage a Nearby attachment before its kind-15 rumor is authored. */
export async function stageNearbyAttachment(
  opts: StageNearbyAttachmentOpts,
): Promise<UploadAttachmentResult> {
  throwIfAborted(opts.signal);
  let sourceUri = opts.localUri;
  let encodedDimensions: { width: number; height: number } | undefined;
  let strippedUri: string | null = null;
  try {
    const stripped = await prepareAttachmentImage(
      opts.localUri,
      opts.mime,
      opts.imageQuality ?? DEFAULT_IMAGE_SEND_QUALITY,
    ).catch(() => null);
    if (stripped) {
      sourceUri = stripped.uri;
      strippedUri = stripped.uri;
      encodedDimensions = { width: stripped.width, height: stripped.height };
    }
    const plain = await readLocalFileBytes(sourceUri);
    throwIfAborted(opts.signal);
    const origExt = extFromName(opts.name);
    const detectedMime =
      sniffMime(plain) ??
      (opts.mime && opts.mime !== 'application/octet-stream' ? opts.mime : null) ??
      (origExt ? `application/${origExt}` : 'application/octet-stream');
    const isVoice = opts.durationSec !== undefined || opts.waveform !== undefined;
    const mime = isVoice ? resolveVoiceMime(opts.mime, detectedMime) : detectedMime;
    const metadataPromise = readAttachmentMediaMetadata(sourceUri, mime, encodedDimensions);
    opts.onStep?.('encrypting');
    const { cipher, cipherSha256Hex, plainSha256Hex, keyHex, nonceHex } = await encryptBytes(plain);
    throwIfAborted(opts.signal);
    const { dim, thumbhash } = await metadataPromise;
    throwIfAborted(opts.signal);
    reportMediaDimensions(opts, dim);

    await ensureAttachmentDir();
    const mirror = await attachmentPath(attachmentName(plainSha256Hex, mime));
    await writeDedup(mirror, plain);
    if (mime.startsWith('video/')) await copyVideoPoster(sourceUri, mirror);
    if (opts.beforeUpload) await opts.beforeUpload();
    const staged = await stageNearbyUpload({
      accountPubkey: opts.accountPubkey,
      x: cipherSha256Hex,
      ox: plainSha256Hex,
      cipher,
      plainSize: plain.length,
      keyHex,
      nonceHex,
      mime,
      servers: opts.servers,
    });
    const meta: FileAttachmentMeta = {
      url: staged.url,
      mime,
      name: nameForEncodedMime(opts.name, mime),
      cipherSha256Hex,
      plainSha256Hex,
      size: cipher.length,
      plainSize: plain.length,
      dim,
      thumbhash,
      durationSec: opts.durationSec,
      waveform: opts.waveform,
      decryptionKeyHex: keyHex,
      decryptionNonceHex: nonceHex,
    };
    await markDownloaded(staged.url, plainSha256Hex, mime, plain.length);
    sessionCache.set(attachmentSessionKey(meta), mirror);
    return {
      meta,
      tags: buildFileTags(meta),
      url: staged.url,
      localSize: plain.length,
      storedLocally: true,
      localUri: mirror,
    };
  } finally {
    if (strippedUri) {
      await platform.fileSystem.delete(strippedUri, { idempotent: true }).catch(() => {});
    }
  }
}

/** Resolve a downloaded blob's on-disk path from its meta, via the index
 * (`ox` + real `mime` → `{ox}{ext}`). Null when the content isn't on disk yet. */
async function resolvePath(meta: FileAttachmentMeta): Promise<string | null> {
  const ref = await resolveDownloaded(meta);
  if (!ref) return null;
  return resolveAttachmentPath(attachmentName(ref.ox, ref.mime));
}

/**
 * If we've already decrypted this blob, return the cached file URI. Otherwise
 * download → (verify `x`) → decrypt → (verify `ox`) → content-address by the
 * plaintext hash → cache, then return the URI. The `x`/`ox` integrity checks
 * run when the message or its blob locator provides the corresponding hash.
 *
 * Throws an {@link AttachmentError} on failure — `kind: 'download'` for a fetch/
 * decrypt failure (caller offers retry), `kind: 'integrity'` for an `x`/`ox`
 * hash mismatch (the attachment remains unavailable).
 */
export type AttachmentFetchOptions = {
  accountPubkey?: string | null;
  /** The message author, independent of the downloading account. */
  senderPubkey?: string | null;
  signal?: AbortSignal;
  nearby?: NearbyAttachmentFetchContext;
};

const activeDownloadAttempts = new Map<string, symbol>();

export async function fetchAndDecryptAttachment(
  meta: FileAttachmentMeta,
  opts?: AttachmentFetchOptions,
): Promise<string> {
  const key = attachmentDownloadKey(opts?.accountPubkey ?? null, meta.url);
  const taskKey = attachmentDownloadTaskKey(opts?.accountPubkey ?? null, meta);
  return runAttachmentDownload(
    taskKey,
    opts?.signal,
    async (signal) => {
      const attempt = Symbol();
      activeDownloadAttempts.set(key, attempt);
      const paused = () => {
        if (activeDownloadAttempts.get(key) === attempt)
          attachmentTransferStore.getState().pause(key);
      };
      signal.addEventListener('abort', paused, { once: true });
      try {
        return await fetchAndDecryptAttachmentInternal(
          meta,
          { ...opts, signal },
          (source, received, total) => {
            if (!signal.aborted && activeDownloadAttempts.get(key) === attempt) {
              attachmentTransferStore.getState().update(key, source, received, total);
            }
          },
        );
      } finally {
        signal.removeEventListener('abort', paused);
        if (activeDownloadAttempts.get(key) === attempt) {
          activeDownloadAttempts.delete(key);
          if (signal.aborted) attachmentTransferStore.getState().pause(key);
          else attachmentTransferStore.getState().clear(key);
        }
      }
    },
    key,
  );
}

async function fetchAndDecryptAttachmentInternal(
  meta: FileAttachmentMeta,
  opts: AttachmentFetchOptions | undefined,
  onProgress: (source: 'network' | 'bluetooth', received: number, total: number) => void,
): Promise<string> {
  throwIfAborted(opts?.signal);
  await ensureAttachmentDir();

  // Fast path: already downloaded + on disk (resolved by ox, or by url).
  const cached = await resolvePath(meta);
  throwIfAborted(opts?.signal);
  if (cached) {
    sessionCache.set(attachmentSessionKey(meta), cached);
    return cached;
  }

  const nearbyOffer = opts?.nearby ? parseNearbyFileOffer(meta.url, opts.nearby.tags) : null;
  if (nearbyOffer && opts?.accountPubkey && opts.nearby) {
    const accountPubkey = opts.accountPubkey;
    const nearby = opts.nearby;
    throwIfAborted(opts.signal);
    const result = await fetchNearbyNetworkFirst({
      signal: opts.signal,
      network: async () => {
        onProgress('network', 0, nearbyOffer.size);
        return fetchNearbyAttachmentFromBlossom({
          accountPubkey,
          peerPubkey: nearby.peerPubkey,
          rumorId: nearby.rumorId,
          offer: nearbyOffer,
          signal: opts.signal,
          onProgress: (received, total) => onProgress('network', received, total),
        });
      },
      bluetooth: async () => {
        onProgress('bluetooth', 0, nearbyOffer.plainSize);
        return proximityService.fetchAttachmentDirect({
          accountPubkey,
          peerPubkey: nearby.peerPubkey,
          rumorId: nearby.rumorId,
          signal: opts.signal,
          onProgress: (received, total) => onProgress('bluetooth', received, total),
        });
      },
    });
    if (result.ok) {
      sessionCache.set(attachmentSessionKey(meta), result.value);
      return result.value;
    }
    if (
      result.bluetoothError instanceof ProximityFileTransferError &&
      !result.bluetoothError.retryable &&
      result.bluetoothError.reason === ProximityFileCancelReason.IntegrityFailure
    ) {
      throw new AttachmentError('integrity', result.bluetoothError.message);
    }
    if (result.networkError instanceof NearbyRemoteIntegrityError) {
      throw new AttachmentError('integrity', result.networkError.message);
    }
    if (
      result.bluetoothError instanceof ProximityFileTransferError &&
      !result.bluetoothError.retryable
    ) {
      throw new AttachmentError('download', result.bluetoothError.message);
    }
    const errors = [result.networkError, result.bluetoothError]
      .map((error) => (error instanceof Error ? error.message : String(error)))
      .filter(Boolean);
    throw new AttachmentError('download', errors.join('\n') || 'Attachment is unavailable');
  }

  onProgress('network', 0, meta.size ?? 0);
  const blossom = parseBlossomUri(meta.url);
  const cipherHash = /^[0-9a-f]{64}$/i.test(meta.cipherSha256Hex)
    ? meta.cipherSha256Hex.toLowerCase()
    : undefined;
  const seen = new Set<string>();
  let downloadError: AttachmentError | undefined;

  const tryCandidate = async (url: string, discovered = false) => {
    throwIfAborted(opts?.signal);
    const key = (() => {
      try {
        return new URL(url).href;
      } catch {
        return url;
      }
    })();
    if (seen.has(key)) return;
    seen.add(key);
    try {
      const downloaded = await downloadAttachmentBytes({
        url,
        identity: `${meta.cipherSha256Hex}:${meta.decryptionKeyHex}:${meta.decryptionNonceHex}`,
        expectedSize: meta.size,
        immutable: cipherHash !== undefined,
        signal: opts?.signal,
        onProgress: (received, total) => onProgress('network', received, total),
      });
      throwIfAborted(opts?.signal);
      return downloaded;
    } catch (error) {
      if (isAbortError(error)) throw error;
      throwIfAborted(opts?.signal);
      downloadError ??= new AttachmentError(
        'download',
        discovered
          ? 'Could not download attachment from the sender’s media server'
          : error instanceof Error
            ? error.message
            : String(error),
      );
    }
  };
  let download: DownloadedAttachment | undefined;
  for (const url of blossom ? blossomDownloadUrls(blossom) : [meta.url]) {
    download = await tryCandidate(url);
    if (download) break;
  }
  // Only a failed original HTTP(S) URL can trigger a lookup of the sender's
  // signed server list. Never substitute the receiver's own upload settings.
  if (!download && !blossom && cipherHash && opts?.senderPubkey) {
    let original: URL | undefined;
    try {
      original = new URL(meta.url);
    } catch {
      /* not a usable HTTPS URL */
    }
    if (original?.protocol === 'https:' || original?.protocol === 'http:') {
      const name = attachmentHttpBlobName(original);
      const suffix = name?.hash === cipherHash ? name.extension : '';
      const servers = await loadSenderMediaServers(opts.senderPubkey).catch(() => []);
      throwIfAborted(opts?.signal);
      for (const server of servers) {
        const url = `${server.replace(/\/+$/, '')}/${cipherHash}${suffix}`;
        download = await tryCandidate(url, true);
        if (download) break;
      }
    }
  }
  if (!download)
    throw downloadError ?? new AttachmentError('download', 'No media server is available');

  // Once any server delivers the complete ciphertext, verification and
  // decryption are terminal for this attempt. Do not try another server here.
  const downloadedCipher = download;
  let plain: Uint8Array;
  let plainHash: string;
  try {
    if (cipherHash) {
      const actual = await sha256Hex(downloadedCipher.bytes);
      throwIfAborted(opts?.signal);
      if (actual !== cipherHash) throw new AttachmentError('integrity', 'ciphertext hash mismatch');
    }
    plain = await decryptBytes({
      cipher: downloadedCipher.bytes,
      keyHex: meta.decryptionKeyHex,
      nonceHex: meta.decryptionNonceHex,
    });
    throwIfAborted(opts?.signal);
    plainHash = await sha256Hex(plain);
    throwIfAborted(opts?.signal);
    if (meta.plainSha256Hex && meta.plainSha256Hex.toLowerCase() !== plainHash) {
      throw new AttachmentError('integrity', 'plaintext hash mismatch');
    }
  } catch (error) {
    // A paused download keeps its staged ciphertext for the next attempt.
    if (isAbortError(error)) throw error;
    throwIfAborted(opts?.signal);
    await downloadedCipher.discard().catch(() => undefined);
    throwIfAborted(opts?.signal);
    if (error instanceof AttachmentError) throw error;
    throw new AttachmentError('download', error instanceof Error ? error.message : String(error));
  }

  // Real type from the decrypted bytes; fall back to the sender's `file-type`
  // tag (may be our `application/<ext>` form), then opaque. Its extension names
  // the on-disk file.
  const detectedMime = sniffMime(plain) ?? meta.mime ?? 'application/octet-stream';
  const isDeclaredVoice =
    (meta.durationSec !== undefined || meta.waveform !== undefined) &&
    meta.mime?.trim().toLowerCase().startsWith('audio/');
  // Preserve the immutable event's declared media category. Only an event that
  // already declares an audio voice note may override an ambiguous MP4/WebM
  // container sniff; legacy `video/*` declarations remain video.
  const mime = isDeclaredVoice ? resolveVoiceMime(meta.mime, undefined) : detectedMime;
  const target = await commitMessageAttachment(
    meta.url,
    plainHash,
    mime,
    plain.byteLength,
    async (storedMime) => {
      throwIfAborted(opts?.signal);
      const path = await attachmentPath(attachmentName(plainHash, storedMime));
      await writeDedup(path, plain);
      return path;
    },
  );
  await downloadedCipher.discard().catch(() => {});
  if (!target) throw createAbortError('Attachment message was removed');
  sessionCache.set(attachmentSessionKey(meta), target);
  return target;
}

/** Quickly check the local store without network. */
export async function getCachedAttachmentUri(meta: FileAttachmentMeta): Promise<string | null> {
  const path = await resolvePath(meta);
  if (path) sessionCache.set(attachmentSessionKey(meta), path);
  return path;
}

/** Synchronous, session-only cache hit — no filesystem call. */
export function getSessionCachedUri(meta: FileAttachmentMeta): string | null {
  return sessionCache.get(attachmentSessionKey(meta)) ?? null;
}

/**
 * Copy a (content-hash-named) stored file to a temp file under its **original
 * filename**, so the OS share sheet hands the target app a sensibly-named file
 * (`report.sketch`, not `a3f2….sketch`). Lives in the evictable cache. Returns
 * the original uri unchanged on any failure or when there's no name.
 */
export async function copyForShare(uri: string, name?: string): Promise<string> {
  if (!name) return uri;
  try {
    const safe = name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'file';
    const dir = `${await platform.fileSystem.cacheDirectoryUri()}psstpsst-share/`;
    await platform.fileSystem.makeDirectory(dir, { intermediates: true }).catch(() => {});
    const dest = `${dir}${safe}`;
    await platform.fileSystem.delete(dest, { idempotent: true }).catch(() => {});
    await platform.fileSystem.copy(uri, dest);
    return dest;
  } catch {
    return uri;
  }
}

/** Release deleted attachments once their message references have been removed. */
export async function deleteConversationAttachments(attachments: {
  urls: string[];
  hashes: string[];
}): Promise<void> {
  for (const url of attachments.urls) sessionCache.delete(url);
  for (const ox of attachments.hashes) sessionCache.delete(`hash:${ox}`);
  if (attachments.hashes.length === 0) return;
  const { clearUnreferencedConversationAttachment } = await import('./attachment-cleanup.service');
  for (const ox of attachments.hashes) {
    await clearUnreferencedConversationAttachment(ox).catch(() => {});
  }
}

/**
 * Physically delete the on-disk blobs an account owns that no **other** account
 * still references — used when the account is removed. Reference-counted by `ox`
 * (a blob shared with a remaining account stays). Must run **before** the
 * account's `message_media` rows are deleted (the count reads them). Best-effort.
 */
export async function deleteAccountAttachments(accountPubkey: string): Promise<void> {
  const orphans = await listOrphanBlobsForAccount(accountPubkey);
  await Promise.all(
    orphans.map(async (b) =>
      platform.fileSystem
        .delete(await attachmentPath(attachmentName(b.ox, b.mime)), { idempotent: true })
        .catch(() => {}),
    ),
  );
  await removeStoredFilesByOx(orphans.map((blob) => blob.ox));
}
