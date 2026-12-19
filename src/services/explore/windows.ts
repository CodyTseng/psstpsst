import { resolveFavoriteMetadata } from './favorite-metadata';
import { platform } from '@/platform';
import { canReceiveForAccount } from '@/services/account/account-receive-guard';
import { registerNappletLifecycle } from '@/services/napplet/lifecycle';
import { parseManifest, publicUrl } from '@/services/napplet/protocol';
import { fromNapplet, parseSite, websiteEntry, type ExploreEntry } from './model';
import type { ApplicationWindowLaunch } from '@/platform/ports/application-window';
import { applicationTasks } from './application-tasks';
import { shouldOpenApplicationWindow } from './open-preferences';
import { applicationEntryFromAddress } from './application-address';

/** False leaves navigation with the caller's existing inline container flow. */
export async function tryOpenApplicationWindow(
  entry: ExploreEntry,
  accountPubkey: string,
  reviewedRequired?: readonly string[],
): Promise<boolean> {
  if (!(await shouldOpenApplicationWindow(entry, accountPubkey))) return false;
  return openApplicationWindow(entry, accountPubkey, reviewedRequired);
}

export async function openApplicationWindow(
  entry: ExploreEntry,
  accountPubkey: string,
  reviewedRequired?: readonly string[],
  isCurrent?: () => boolean,
): Promise<boolean> {
  try {
    if (!platform.napplet.windows && !platform.napplet.tasks)
      throw new Error('applications.rebuild_required');
    const accountAvailable = await canReceiveForAccount(accountPubkey);
    // Account validation can outlast the inline runtime that requested the launch.
    if (isCurrent && !isCurrent()) return false;
    if (!accountAvailable) throw new Error('account-unavailable');
    if (platform.napplet.tasks)
      return await applicationTasks.open(
        entry,
        accountPubkey,
        reviewedRequired,
        undefined,
        isCurrent,
      );
    await platform.napplet.windows!.open({
      accountPubkey,
      address: entry.address,
      websiteTitle: entry.kind === 'website' ? entry.title : undefined,
      manifest: entry.manifest,
      servers: entry.servers,
      reviewedRequired: reviewedRequired ? [...reviewedRequired] : undefined,
    });
    return true;
  } catch (error) {
    console.warn('[explore] Application host could not open', error);
    throw error;
  }
}

/** Re-verify launch data; the runtime validates reviewed requirements against the manifest. */
export async function readApplicationWindowLaunch(): Promise<{
  entry: ExploreEntry;
  accountPubkey: string;
  reviewedRequired?: readonly string[];
}> {
  const launch: ApplicationWindowLaunch | null | undefined =
    await platform.napplet.windows?.launch();
  if (!launch || !(await canReceiveForAccount(launch.accountPubkey)))
    throw new Error('account-unavailable');
  let entry: ExploreEntry;
  if (launch.address.startsWith('local~')) {
    const { readLocalApplication } = await import('./local-applications');
    const local = await readLocalApplication(launch.accountPubkey, launch.address);
    if (!local) throw new Error('applications.not_found');
    entry = local;
  } else if (/^https?:\/\//i.test(launch.address))
    entry = websiteEntry(
      launch.address,
      typeof launch.websiteTitle === 'string' ? launch.websiteTitle : undefined,
    );
  else if (launch.manifest)
    entry = [5129, 15129, 35129].includes(launch.manifest.kind)
      ? fromNapplet(parseManifest(launch.manifest))
      : parseSite(launch.manifest);
  else {
    const reference = applicationEntryFromAddress(launch.address);
    if (!reference) throw new Error('applications.invalid_manifest');
    entry = reference;
  }
  if (!entry.servers.length && launch.servers) {
    entry = {
      ...entry,
      servers: [...new Set(launch.servers.slice(0, 8).map((server) => publicUrl(server)))],
    };
    if (entry.release) entry.release = { ...entry.release, servers: entry.servers };
  }
  const reviewedRequired =
    Array.isArray(launch.reviewedRequired) &&
    launch.reviewedRequired.every((domain) => typeof domain === 'string')
      ? launch.reviewedRequired
      : undefined;
  entry = await resolveFavoriteMetadata(launch.accountPubkey, entry, new AbortController().signal);
  if (entry.manifest && !(await platform.napplet.windows!.resolveIdentity(entry.manifest)))
    throw new Error('session-closed');
  return { entry, accountPubkey: launch.accountPubkey, reviewedRequired };
}

registerNappletLifecycle((account) => {
  const windows = platform.napplet.windows;
  if (windows && !windows.isHost) void windows.closeAll(account).catch(() => {});
});
