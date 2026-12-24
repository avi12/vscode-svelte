// What `import text from "./note.md" with { type: "text" }` gives. TypeScript types an import by its file's name alone,
// so a file that it knows itself (`.ts`, `.js`, `.json`) keeps its own type when it is imported as text
declare module "*.html" {
  const text: string;
  export default text;
}

declare module "*.md" {
  const text: string;
  export default text;
}

declare module "*.sql" {
  const text: string;
  export default text;
}

declare module "*.txt" {
  const text: string;
  export default text;
}
