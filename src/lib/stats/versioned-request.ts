// A shared request keyed by a version, for data that every component on a page
// wants but that changes from one build to the next (the tools' data file).
// Framework-free, so it can be tested without React or a browser.

export type VersionedRequest<T> = {
  /** The data for `version`: one request per version, shared by everyone who asks while it is the newest. */
  load: (version: string) => Promise<T>;
};

/**
 * Wraps `fetchVersion` so that callers asking for the same version share one
 * request, a different version always fetches again, and a failure is
 * forgotten so the next call retries.
 *
 * Only the most recently requested version is kept: a tab normally moves
 * forward from one build's data to the next, so older versions would only
 * hold memory.
 */
export function createVersionedRequest<T>(fetchVersion: (version: string) => Promise<T>): VersionedRequest<T> {
  let current: { version: string; promise: Promise<T> } | undefined;

  return {
    load(version) {
      if (current?.version === version) return current.promise;
      const entry = {
        version,
        promise: fetchVersion(version).catch((error: unknown) => {
          // Forget the failure so a retry fetches again, but only if a newer
          // version hasn't taken the slot since: a late failure of an old
          // request must not throw away the newer one.
          if (current === entry) current = undefined;
          throw error;
        }),
      };
      current = entry;
      return entry.promise;
    },
  };
}

/** A result with the version it was requested for. */
export type Versioned<S> = { version: string; state: S };

/**
 * What to show for `version`: the stored result when it was requested for that
 * version, otherwise `fallback` (loading). This is what stops one version's
 * data from showing, even for a moment, on a page built from another.
 */
export const stateForVersion = <S>(stored: Versioned<S> | undefined, version: string, fallback: S): S =>
  stored?.version === version ? stored.state : fallback;
