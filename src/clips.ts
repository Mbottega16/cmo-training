/**
 * Where a video clip plays from, shared by the film studio and the template library.
 * A clip is either the site's own sample (`videoUrl`) or a file in the media store (`videoKey`).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MediaStore } from './backend/types';
import { pageUrl } from './router';

/** Sample clips are stored relative to the site root; pages live in sub-folders (/coach/, /athlete/). */
export const resolveClip = (u: string) => (/^(https?:|blob:|data:)/.test(u) ? u : pageUrl('') + u.replace(/^\.\//, ''));

export interface ClipRef {
  id: string;
  videoUrl?: string;
  videoKey?: string;
}

export interface ClipSource {
  /** The address to give the <video>, or undefined while it loads. */
  src?: string;
  /** A message to show over the video, or null. */
  error: string | null;
  /** Show a playback problem over the video. */
  report: (message: string) => void;
  /** Call from the video's error event. */
  onError: (video: HTMLVideoElement) => void;
  /** Call from the video's loadedmetadata event. */
  onLoaded: (video: HTMLVideoElement) => void;
}

/**
 * Loads a clip: the sample from this site, a signed link from the backend (it streams), or a file kept in this
 * browser. Signed links last 2 hours, so after a load error the hook gets a fresh link once and resumes there.
 */
export function useClipSource(media: MediaStore, clip: ClipRef | undefined): ClipSource {
  const [src, setSrc] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** The clip whose link was refreshed after an error and has not loaded since, so a broken clip refreshes once. */
  const refreshedKey = useRef<string | null>(null);
  /** Where to carry on after a refreshed link loads. */
  const resumeAt = useRef(0);
  const id = clip?.id;
  const url = clip?.videoUrl;
  const key = clip?.videoKey;

  useEffect(() => {
    setError(null);
    setSrc(undefined);
    if (url) {
      setSrc(resolveClip(url));
      return;
    }
    if (!key) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    (async () => {
      try {
        const direct = media.getUrl ? await media.getUrl(key) : undefined;
        if (cancelled) return;
        if (direct) {
          setSrc(direct);
          return;
        }
        const blob = await media.get(key);
        if (cancelled) return;
        if (!blob) {
          setError('This clip was saved in a different browser, or the browser cleared it. Load the file again.');
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      } catch {
        if (!cancelled) setError('This browser could not open its saved clips.');
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [media, id, url, key, attempt]);

  const onError = useCallback(
    (video: HTMLVideoElement) => {
      if (!src) return;
      // A streamed clip's signed link has probably run out: get a fresh one once, then carry on from the same spot.
      if (key && !url && /^https?:/.test(src) && refreshedKey.current !== key) {
        refreshedKey.current = key;
        resumeAt.current = video.currentTime;
        setAttempt(n => n + 1);
        return;
      }
      setError('This video could not load. Check the connection, or load a clip from this device.');
    },
    [src, key, url]
  );

  const onLoaded = useCallback((video: HTMLVideoElement) => {
    refreshedKey.current = null;
    if (resumeAt.current > 0) {
      video.currentTime = Math.min(resumeAt.current, video.duration || resumeAt.current);
      resumeAt.current = 0;
    }
  }, []);

  return { src, error, report: setError, onError, onLoaded };
}
