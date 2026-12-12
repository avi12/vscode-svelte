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
  "sideEffects": false,
  "main": "./out/extension.cjs",
  "scripts": {
    "dev": "vscode-svelte dev",
    "build": "vscode-svelte build",
    "install:dev": "vscode-svelte install",
    "check": "tsc -p tsconfig.json && svelte-check --tsconfig entrypoints/tsconfig.json --fail-on-warnings",
    "package": "vscode-svelte package -- --no-dependencies --skip-license --allow-missing-repository"
  },
  "devDependencies": {
    "@sveltejs/vite-plugin-svelte": "^7.3.2",
    "@types/node": "^24",
    "@types/vscode": "^1.105.0",
    "@types/vscode-webview": "^1.57.5",
    "svelte": "^5.59.2",
    "svelte-check": "^4.7.8",
    "typescript": "^5.9.0",
    "vite": "^8.4.0",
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
