{
  "extends": "../tsconfig.json",
  "compilerOptions": {
    "allowJs": true,
    "lib": ["ESNext", "DOM", "DOM.Iterable"],
    "types": ["vscode-webview", "vite/client", "vscode-svelte/es"]
  },
  "include": ["*/**/*.ts", "*/**/*.svelte"],
  "exclude": ["*/index.ts"]
}
