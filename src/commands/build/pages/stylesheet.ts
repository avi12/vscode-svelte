/** The id of a stylesheet's module: a file Vite's preprocessors and PostCSS compile, or a component's `<style>`. */
export const STYLESHEET = /\.(?:css|less|sass|scss|styl|stylus|pcss|postcss|sss)(?:$|\?)/u;

/** The file a module was made from, without what its id asks of it. */
export function fileOfModule(id: string) {
  const [file = ""] = id.split("?");
  return file;
}
