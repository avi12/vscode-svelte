import { createContext } from "svelte";

/** What a `Menu` hands its items. */
interface MenuContext {
  close(): void;
}

export const [useMenu, provideMenu] = createContext<MenuContext>();
