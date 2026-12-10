// What is known of one custom document VS Code holds

import type {
  CustomDocument,
  CustomDocumentContentChangeEvent,
  CustomDocumentEditEvent,
  CustomDocumentOpenContext,
  CustomReadonlyEditorProvider,
  EventEmitter
} from "vscode";

import type { Handles, OwningModule } from "#runtime/live/handles/registry.ts";

/** What keeps the things a document's code starts. */
export type Owners = Pick<Handles, "keep" | "endOwner">;

/** What a provider reports a change of its document with. */
export type ChangeEvent = CustomDocumentEditEvent | CustomDocumentContentChangeEvent;
/** What an editable stand-in reports edits on: an edit event has all a content change has. */
export type ChangeEmitter = EventEmitter<CustomDocumentContentChangeEvent>;

/** One document VS Code holds, and the extension's documents behind it. */
export interface DocumentRecord {
  /** What VS Code holds */
  handle: CustomDocument;
  /** How VS Code asked to open it */
  openContext: CustomDocumentOpenContext;
  /** The provider that opened `real` */
  openedBy: CustomReadonlyEditorProvider | undefined;
  /** The extension's own document */
  real: Promise<CustomDocument> | undefined;
  /** Whether it holds changes no new generation can read back from the file */
  isEdited: boolean;
  /** Whether every edit VS Code can undo is data another provider can apply */
  isPortable: boolean;
  /** Whether a handoff is under way */
  isAdopting: boolean;
  /** Whether `real` was made from another document's handoff */
  isAdopted: boolean;
  /** The provider the document was already found not to move to */
  refusedBy: CustomReadonlyEditorProvider | undefined;
  /** Own what the document's code starts; the last one is the newest code's */
  owners: OwningModule[];
  /** The provider of each document opened */
  openers: Map<CustomDocument, CustomReadonlyEditorProvider>;
  /** The documents the undo history runs */
  authored: Set<CustomDocument>;
  /** Replaced documents kept open for the history */
  shadows: Set<CustomDocument>;
}
