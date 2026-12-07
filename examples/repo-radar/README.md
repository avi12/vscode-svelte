# Repo Radar

A view of a GitHub repository, which the host polls

## Try it

1. Open Repo Radar in the activity bar: the template shows first, then the repository
2. Edit `entrypoints/poll.ts` and save a few times: there is still one interval, since `dev` ends the old version's
   timers
3. Run "Repo Radar: Refresh" and save `entrypoints/repo-request.ts` while it is in flight: the new `onResponse` gets the
   response, and nothing is sent twice. `dev` sends through your `http.proxy` settings
4. Edit `templates/loading.html`, then close and reopen the view: the host reads the new file
5. Edit `entrypoints/radar/App.svelte`: the open page updates in place
6. `csp` and `options` in `utils/radar-view.ts` need a new document, so an edit of either applies when you close and
   reopen the view, and `dev` says so

`../README.md` explains how to run it
