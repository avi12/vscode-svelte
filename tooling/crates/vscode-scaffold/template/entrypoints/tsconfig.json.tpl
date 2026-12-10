{
  "extends": "../tsconfig.json",
  "compilerOptions": {
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "types": ["vscode-webview"]
  },
  "include": ["*/**/*.ts", "*/**/*.svelte"],
  "exclude": ["*/index.ts"]
}
