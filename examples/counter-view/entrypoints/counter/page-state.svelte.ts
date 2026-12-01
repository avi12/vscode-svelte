import { MAX_STEP } from "@/utils/messages.ts";

/**
 * The page's state. It lives in a module rather than in `App.svelte` because Svelte's hot update re-runs an edited
 * component with fresh state, while a module nobody edited keeps its instance: a component edit, like a host swap,
 * leaves the step and the swap count as they were.
 */
class PageState {
  /** The host's count, `undefined` until the host first answers. */
  count = $state<number>();
  /** Page-only state, which neither a host swap nor a component edit reloads. */
  step = $state(1);
  /** How many host swaps this page has lived through. */
  swaps = $state(0);
  readonly isStepValid = $derived(Number.isInteger(this.step) && this.step >= 1 && this.step <= MAX_STEP);
}

/** The one page state, shared by every component of the page. */
export const pageState = new PageState();
