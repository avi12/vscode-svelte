/** A public file under a base URL. */
export interface PublicFile {
  /** The URL of the folder that holds the public files, ending in `/`. */
  base: string;
  /** The file's path in the public folder, with or without a leading `/`. */
  file: string;
}

/** The URL of a public file, each part of its path encoded. */
export function publicHref({ base, file }: PublicFile) {
  const parts = file.split("/").filter(part => part !== "");
  return new URL(parts.map(encodeURIComponent).join("/"), base).href;
}
