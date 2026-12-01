# Platform APIs

One small domain, `*.checks` files of lines such as `2 + 3 = 5`, seen through VS Code's platform APIs; none needs an
external service or program

## Try it

Open the `samples` folder in the window, then `arithmetic.checks`; its last check fails

| API            | What to try                                                                                           |
| -------------- | ----------------------------------------------------------------------------------------------------- |
| Tasks          | **Tasks: Run Task** > Checks > **Run checks**                                                         |
| Terminals      | `Platform APIs: Open Check Terminal`, then type a check                                               |
| Testing        | Open the Testing view and run the checks                                                              |
| Source control | In the Source Control view, take a snapshot of **Check Snapshots**, then edit the file                |
| Comments       | Select the + beside a line and add a note                                                             |
| Chat           | `@checks 2 * 4 = 8` or `@checks /run` in the chat view (the view needs a chat setup, such as Copilot) |
| Language tools | `Platform APIs: Try the Check Tool`; agents reach it as `#evaluateCheck`                              |
| Secrets        | Select **No token** in the status bar                                                                 |

## Hot swap

In `utils/checks/checks.ts`, change `pass  ` in `describeCheck` to `ok    ` and save: the swap disposes and registers
every provider again, and the next task, terminal line, chat answer and tool call say `ok`
Notes, snapshots and the token survive, since they are kept in the workspace state and secret storage; open check
terminals close

| File             | Holds                                                |
| ---------------- | ---------------------------------------------------- |
| `utils/checks/`  | The checks: evaluating a line, and the files' report |
| `utils/run/`     | The task provider, the terminal and the tests        |
| `utils/review/`  | Source control and comments                          |
| `utils/ai/`      | The chat participant and the language model tool     |
| `utils/token.ts` | The secret and its status bar item                   |

`../README.md` explains how to run it
