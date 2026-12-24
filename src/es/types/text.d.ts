// What `import text from "./note.md" with { type: "text" }` gives. TypeScript types an import by its file's name alone,
// so a file that it knows itself (`.ts`, `.js`, `.json`) keeps its own type when it is imported as text
declare module "*.csv" {
  const text: string;
  export default text;
}

declare module "*.glsl" {
  const text: string;
  export default text;
}

declare module "*.gql" {
  const text: string;
  export default text;
}

declare module "*.graphql" {
  const text: string;
  export default text;
}

declare module "*.html" {
  const text: string;
  export default text;
}

declare module "*.ini" {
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

declare module "*.toml" {
  const text: string;
  export default text;
}

declare module "*.tsv" {
  const text: string;
  export default text;
}

declare module "*.txt" {
  const text: string;
  export default text;
}

declare module "*.wgsl" {
  const text: string;
  export default text;
}

declare module "*.xml" {
  const text: string;
  export default text;
}

declare module "*.yaml" {
  const text: string;
  export default text;
}

declare module "*.yml" {
  const text: string;
  export default text;
}
