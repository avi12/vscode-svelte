// The fixture extension's package.json: one contribution of each kind the cases change
import { COMMAND, FIXTURE } from "./ids.ts";

function command(id: string) {
  return {
    command: id,
    title: id,
    category: "Hot"
  };
}

/** The contributions as the fixture starts. */
const contributes = {
  commands: Object.values(COMMAND).map(id => command(id)),
  menus: {
    "view/title": [
      {
        command: COMMAND.HELLO,
        when: `view == ${FIXTURE.PAGE_VIEW}`,
        group: "navigation"
      }
    ]
  },
  keybindings: [
    {
      command: COMMAND.HELLO,
      key: "ctrl+alt+h"
    }
  ],
  configuration: {
    title: "Hot",
    properties: {
      "hot.greeting": {
        type: "string",
        default: "default-v1",
        description: "%greeting.description%"
      },
      "hot.probe": {
        type: "string",
        default: "",
        description: "What the page bridge probe writes"
      }
    }
  },
  viewsContainers: {
    activitybar: [
      {
        id: FIXTURE.CONTAINER,
        title: "Box v1",
        icon: "assets/box.svg"
      }
    ]
  },
  views: {
    [FIXTURE.CONTAINER]: [
      {
        type: "webview",
        id: FIXTURE.PAGE_VIEW,
        name: "Page v1"
      },
      {
        id: FIXTURE.TREE_VIEW,
        name: "Tree v1"
      }
    ]
  },
  viewsWelcome: [
    {
      view: FIXTURE.TREE_VIEW,
      contents: "welcome-v1"
    }
  ],
  customEditors: [
    {
      viewType: FIXTURE.EDITOR_VIEW,
      displayName: "Hot editor v1",
      selector: [{ filenamePattern: "*.hotx" }]
    }
  ],
  notebooks: [
    {
      type: FIXTURE.NOTEBOOK,
      displayName: "Hot notebook",
      selector: [{ filenamePattern: "*.hotnb" }]
    }
  ],
  notebookRenderer: [
    {
      id: FIXTURE.RENDERER,
      displayName: "Hot renderer",
      mimeTypes: ["application/x-hot"],
      entrypoint: "./out/renderers/hot.js"
    }
  ],
  languages: [
    {
      id: FIXTURE.LANGUAGE,
      extensions: [".hot"]
    }
  ],
  grammars: [
    {
      language: FIXTURE.LANGUAGE,
      scopeName: "source.hot",
      path: "./assets/grammar.json"
    }
  ],
  snippets: [
    {
      language: FIXTURE.LANGUAGE,
      path: "./assets/snippets.json"
    }
  ],
  colors: [
    {
      id: FIXTURE.COLOR,
      description: "Accent",
      defaults: {
        dark: "#ff0000",
        light: "#ff0000",
        highContrast: "#ff0000"
      }
    }
  ],
  taskDefinitions: [{ type: "hot-task" }],
  jsonValidation: [
    {
      fileMatch: "hot.json",
      url: "./assets/schema.json"
    }
  ],
  walkthroughs: [
    {
      id: "hot-walk",
      title: "Walk v1",
      description: "walk",
      steps: [
        {
          id: "step",
          title: "Step",
          description: "step",
          media: {
            markdown: "./assets/walk.md"
          }
        }
      ]
    }
  ],
  "markdown.previewScripts": ["./out/preview/hot.js"],
  authentication: [
    {
      id: "hot-auth",
      label: "Hot auth"
    }
  ]
};

export const fixtureManifest = {
  publisher: FIXTURE.PUBLISHER,
  name: FIXTURE.NAME,
  displayName: "Hot fixture",
  version: FIXTURE.VERSION,
  type: "module",
  main: "./out/extension.cjs",
  engines: {
    vscode: "^1.105.0"
  },
  contributes,
  devDependencies: {
    svelte: "*",
    vite: "*",
    "vscode-svelte": "*"
  }
};
