/**
 * One sound at a time, app-wide.
 *
 * Every source of audio — the podcast player, a Preach Clip, the recorder, a recording preview,
 * a past-live recording — claims focus right before it starts. The previous owner is paused at
 * once, so two things never play together, and nothing plays into the microphone while recording.
 *
 * Owners call `claimMediaFocus` when they START (not on every render) and `releaseMediaFocus`
 * when they stop or unmount. Pausing never throws back into the claimer.
 */
type Owner = { id: string; pause: () => void };

let current: Owner | null = null;

export const claimMediaFocus = (id: string, pause: () => void) => {
  const previous = current;
  current = { id, pause };
  if (previous && previous.id !== id) {
    try {
      previous.pause();
    } catch {
      /* an unmounted owner: nothing to pause */
    }
  }
};

/** Give up focus (only if we still hold it — a newer owner keeps it). */
export const releaseMediaFocus = (id: string) => {
  if (current?.id === id) current = null;
};

export const hasMediaFocus = (id: string) => current?.id === id;
