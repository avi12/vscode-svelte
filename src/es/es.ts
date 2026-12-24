// `vscode-svelte/es`: importing it adds every small API of ES2025 to ES2027 that the engine lacks and replaces none.
// `Temporal` and `Float16Array` are not here: they are large, and a host shares its globals with every extension in it,
// so a bundle takes those two by import, as `polyfills.ts` says
import { install as installBase64 } from "./binary/base64.ts";
import { install as installHex } from "./binary/hex.ts";
import { install as installUpsert } from "./collections/upsert.ts";
import { install as installAsyncDisposableStack } from "./disposal/async-disposable-stack.ts";
import { install as installAsyncIteratorDisposal } from "./disposal/async-iterators.ts";
import { install as installDisposableStack } from "./disposal/disposable-stack.ts";
import { install as installIteratorDisposal } from "./disposal/iterators.ts";
import { install as installSuppressedError } from "./disposal/suppressed-error.ts";
import { install as installDisposalSymbols } from "./disposal/symbols.ts";
import { install as installPause } from "./functions/atomics-pause.ts";
import { install as installIsError } from "./functions/is-error.ts";
import { install as installPromiseTry } from "./functions/promise-try.ts";
import { install as installEscape } from "./functions/regexp-escape.ts";
import { install as installChunks } from "./iterators/chunks.ts";
import { install as installConcat } from "./iterators/concat.ts";
import { install as installIncludes } from "./iterators/includes.ts";
import { install as installJoin } from "./iterators/join.ts";
import { install as installZip } from "./iterators/zip.ts";
import { install as installFloat16 } from "./numbers/float16.ts";
import { install as installSumPrecise } from "./numbers/sum-precise.ts";

installUpsert();
installConcat();
installZip();
installJoin();
installIncludes();
installChunks();
installSumPrecise();
installFloat16();
installBase64();
installHex();
installEscape();
installPromiseTry();
installIsError();
installPause();
installDisposalSymbols();
installIteratorDisposal();
installAsyncIteratorDisposal();
installSuppressedError();
installDisposableStack();
installAsyncDisposableStack();
