<script lang="ts">
  import { Button, Link } from "vscode-svelte/components";
  import { commands, env, ProgressLocation, window } from "vscode-svelte/window";

  const DOCS_URL = "https://code.visualstudio.com/api/ux-guidelines/webviews";
  const STEPS = 5;
  const STEP_MILLISECONDS = 400;
  const PERCENT = 100;

  let outcome = $state("Nothing yet");

  /** Runs one call and shows its answer, or why the host refused or failed it. */
  async function show(call: () => PromiseLike<unknown>) {
    try {
      outcome = String((await call()) ?? "Dismissed");
    } catch (error) {
      outcome = String(error);
    }
  }

  function countSteps() {
    return window.withProgress(
      {
        location: ProgressLocation.Notification,
        title: "Counting",
        cancellable: true
      },
      async (progress, token) => {
        for (let step = 1; step <= STEPS && !token.isCancellationRequested; step++) {
          await new Promise(resolve => setTimeout(resolve, STEP_MILLISECONDS));
          progress.report({
            message: `Step ${step}`,
            increment: PERCENT / STEPS
          });
        }

        return token.isCancellationRequested ? "Cancelled" : "Counted";
      }
    );
  }

  async function greet() {
    const name = await window.showInputBox({ prompt: "Your name" });
    return name === undefined ? undefined : commands.executeCommand("uiKit.greet", name);
  }

  async function copy() {
    await env.clipboard.writeText(outcome);
    return "Copied";
  }

  const actions = [
    {
      label: "Quick pick",
      call: () =>
        window.showQuickPick(
          [
            {
              label: "Apple",
              iconId: "circle-filled" 
            },
            {
              label: "Banana",
              iconId: "circle-outline" 
            },
            {
              label: "Cherry",
              iconId: "symbol-color" 
            }
          ],
          { placeHolder: "Pick a fruit" }
        )
    },
    {
      label: "Greet",
      call: greet
    },
    {
      label: "Message",
      call: () => window.showInformationMessage("Do you like it?", "Yes", "No")
    },
    {
      label: "Open file",
      call: () => window.showOpenDialog({ canSelectMany: true })
    },
    {
      label: "Progress",
      call: countSteps
    },
    {
      label: "Copy",
      call: copy
    },
    {
      label: "Open docs",
      call: () => env.openExternal(DOCS_URL)
    },
    // The view's allowance leaves this one out, so the host refuses it
    {
      label: "Read clipboard",
      call: () => env.clipboard.readText()
    }
  ];
</script>

<div class="actions">
  {#each actions as { label, call } (label)}
    <Button onclick={() => show(call)}>{label}</Button>
  {/each}
</div>
<output>{outcome}</output>
<p><Link href={DOCS_URL}>Webview guidelines</Link></p>

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-block: 12px;
  }

  output {
    display: block;
    overflow-wrap: anywhere;
  }
</style>
