{
  "name": "__NAME__",
  "displayName": "__TITLE__",
  "version": "0.0.1",
  "private": true,
  "description": "A vscode-svelte extension: a command and a sidebar webview view with a Svelte page",
  "categories": [
    "Other"
  ],
  "license": "Apache-2.0",
  "publisher": "your-publisher",
  "type": "module",
  "main": "./out/extension.cjs",
  "scripts": {
    "dev": "vscode-svelte dev",
    "build": "vscode-svelte build",
    "install:dev": "vscode-svelte install",
    "check": "tsc -p tsconfig.json && svelte-check --tsconfig entrypoints/tsconfig.json --fail-on-warnings --diagnostic-sources \"js,svelte\"",
    "zip": "vscode-svelte zip -- --no-dependencies --skip-license --allow-missing-repository"
  },
  "devDependencies": {
    "@sveltejs/vite-plugin-svelte": "^7.3.3",
    "@types/node": "^22.20.8",
    "@types/vscode": "~1.105.0",
    "@types/vscode-webview": "^1.57.5",
    "svelte": "^5.61.0",
    "svelte-check": "^4.8.0",
    "typescript": "^6.0.3",
    "vite": "^8.4.3",
    "vscode-svelte": "__VERSION__",
    "zod": "4.6.7"
  },
  "contributes": {
    "viewsContainers": {
      "activitybar": [
        {
          "id": "__ID__",
          "title": "__TITLE__",
          "icon": "$(smiley)"
        }
      ]
    },
    "views": {
      "__ID__": [
        {
          "type": "webview",
          "id": "__ID__.main",
          "name": "__TITLE__"
        }
      ]
    },
    "commands": [
      {
        "command": "__ID__.hello",
        "title": "Say Hello",
        "category": "__TITLE__"
      }
    ]
  },
  "activationEvents": [
    "onView:__ID__.main"
  ],
  "engines": {
    "vscode": "^1.105.0"
  }
}
