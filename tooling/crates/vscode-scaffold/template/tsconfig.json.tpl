{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "isolatedModules": true,
    "noEmit": true,
    "strict": true,
    "exactOptionalPropertyTypes": true,
    "noUncheckedIndexedAccess": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "skipLibCheck": true,
    "lib": ["ESNext"],
    "types": ["node", "vscode", "vscode-svelte/es"],
    "paths": { "@/*": ["./*"] }
  },
  "include": ["entrypoints/*.ts", "entrypoints/*/index.ts", "vscode-svelte.config.ts", "vite.config.ts"]
}
