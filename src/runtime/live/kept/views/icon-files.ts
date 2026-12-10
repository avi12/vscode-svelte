// The files VS Code shows as icons, which it caches by their URL

const IMAGE_FILE = /\.(?:svg|png|jpe?g|gif|webp|bmp)$/iu;

/** Whether the file is an image VS Code may show as an icon. */
export function isImageFile(file: string) {
  return IMAGE_FILE.test(file);
}
