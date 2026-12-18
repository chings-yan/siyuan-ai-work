import type {NotebookKind,NotebookSummary,NotebookPlan} from './notebook.ts';
import type {NoteStructurePlan} from './note-structure.ts';
import type {ReaderPdfAttachment, ReaderPdfPageReference, StoredPdf} from './pdf-attachment.ts';
export interface ReaderWorkspace {
  schemaVersion: 1;
  workspaceId: string;
  sourceDocumentId: string;
  containerId: string;
  notesDocumentId: string;
  linkedNotesDocumentId?: string;
  outlineMapDocumentId: string;
  title: string;
  sourceTitle: string;
  defaultAgent: null;
  state: 'ready';
}
export function readerNoteId(workspace:ReaderWorkspace):string {
  return workspace.linkedNotesDocumentId ?? workspace.notesDocumentId;
}
export interface ReaderOpening {
  workspace:ReaderWorkspace;
  note:ReaderNoteSelection;
  noPdf:boolean;
  anchorRoots?:ReadonlyMap<string,string>;
  initialSourceOutline?:()=>Promise<ReaderHeading[]>;
  initialOutline?:()=>Promise<ReaderNotesHeading[]>;
}
export interface ReaderNoteSelection {
  notebookKind?:NotebookKind;
  documentId:string;
  title:string;
  defaultTitle:string;
  linked:boolean;
  unavailable?:string;
}
export interface ReaderChapterAnswer { workId:string; chatId:string; sessionId:string; messageId:string; content:string; origin?:'model' }
export interface ReaderReviewResponse { workId:string; operationId:string; cardIndex:number; content:string }
export interface ReaderHeading { id: string; parentId: string | null; level: number; text: string }
export interface ReaderNotesHeading { excerpt?:string; emptySection?:boolean; onDemand?:boolean; level?:number; id: string; text: string; sourceHeadingId: string | null }
export type MapReadingRole='topic'|'claim'|'caveat'|'inference';
export type MapReviewHint='causality'|'numbers'|'thin-evidence';
export interface MapEvidencePassage {id:string;section:string;sectionIndex:number;context:string;quoteOffset:number}
export type ReaderPdfMapScope = import('../../scripts/reader-map-passages.mjs').PdfMapScope;
export type ReaderPdfMapSourceRef = {kind:'pdf-page';documentId:string;digest:string;attachmentDocumentId:string;assetPath:string;fileDigest:string;totalPages:number;page:number;quote:string;passage:MapEvidencePassage;blockId?:never};
export interface ReaderTreeNode {
  readingRole?:MapReadingRole;reviewHints?:MapReviewHint[];
  id: string; text: string;
  sourceRefs: ({kind: 'document' | 'block'; documentId: string; blockId?: string; digest: string; quote?: string; passage?:MapEvidencePassage} | ReaderPdfMapSourceRef)[];
  children: ReaderTreeNode[];
}
export interface ReaderOutlineMap {
  schemaVersion: 1; mapDocumentId: string; kind: 'outline'; sourceDocumentId: string;
  workspaceId: null; title: string; scope: {kind: 'full-document'};
  sourceSnapshotDigest: string; tree: ReaderTreeNode; generatedBy: null;
}
export type ReaderMapScope = import('./article-whole.ts').ArticleMapScope | {kind:'full-document'} |
  {kind:'chapter';headingId:string;headingTitle:string} |
  {kind:'selection';blockId:string;offset:number;length:number} | ReaderPdfMapScope;
export interface ReaderAiMap extends Omit<ReaderOutlineMap,'kind'|'workspaceId'|'generatedBy'|'scope'> {
  kind:'ai';workspaceId:string;
  scope:ReaderMapScope;
  generatedBy:{agent:{connectionId:string;profile:string;installId:string|null;agentId:string};originChatId:string;runId:string;generatedAt:string};
}
export type ReaderMap=ReaderOutlineMap|ReaderAiMap;
/** Reader-owned contracts, not native SiYuan or Hermes APIs. */
export interface ReaderOutlineRefreshRequest {operationId:string;expectedPayloadDigest:string;expectedSourceDigest:string}
export interface ReaderOutlineStatus {
  map:ReaderOutlineMap;payloadDigest:string;currentSnapshotDigest:string;
  headings:ReaderHeading[];stale:boolean;pendingRequest:ReaderOutlineRefreshRequest|null;
}
export interface ReaderSourceCandidate {documentId:string;title:string;path:string}
export interface ReaderAiMapSummary {mapDocumentId:string;title:string}
export interface ReaderLibraryPort {
  version(): Promise<string>;
  source(id: string): Promise<{sourceDocumentId: string; title: string; workspaces: ReaderWorkspace[]}>;
  recent(): Promise<ReaderWorkspace[]>;
  searchSources(query:string):Promise<{items:ReaderSourceCandidate[];hasMore:boolean}>;
  searchNotes?(workspace:ReaderWorkspace,query:string):Promise<{items:ReaderSourceCandidate[];hasMore:boolean}>;
  /** Caller persists the same operationId before creation and reuses it for every retry. */
  createWorkspace(sourceId: string, title: string, operationId: string, options?: {remember?:boolean}): Promise<ReaderWorkspace>;
  openSnapshot?(workspaceId:string,operationId:string,sourceId:string,anchors?:string[]):Promise<ReaderOpening>;
  loadWorkspace(workspaceId: string, expectedOperationId?:string, sourceId?:string): Promise<ReaderWorkspace>;
  sourceOutline(sourceId: string): Promise<ReaderHeading[]>;
  readPdfAttachment?(sourceId:string):Promise<ReaderPdfAttachment|null>;
  readPdfForAi?(sourceId:string):Promise<StoredPdf>;
  bindPdfAttachment?(workspace:ReaderWorkspace,file:File,isCurrent?:()=>boolean,verifyScope?:()=>Promise<void>):Promise<ReaderPdfAttachment>;
  savePdfPageReference?(workspace:ReaderWorkspace,headingId:string|null,reference:ReaderPdfPageReference,isCurrent:()=>boolean,verifyScope?:()=>Promise<void>):Promise<void>;
  readPdfPageReference?(workspace:ReaderWorkspace,blockId:string,href:string):Promise<ReaderPdfPageReference>;
  notesOutline(workspace: ReaderWorkspace): Promise<ReaderNotesHeading[]>;
  ensureSectionNote?(workspace:ReaderWorkspace,source:ReaderHeading,isCurrent:()=>boolean):Promise<string>;
  previewNoteStructure?(workspace:ReaderWorkspace,document:Document):Promise<NoteStructurePlan>;
  applyNoteStructure?(workspace:ReaderWorkspace,document:Document,plan:NoteStructurePlan,isCurrent:()=>boolean):Promise<void>;
  noteSelection?(workspace:ReaderWorkspace):Promise<ReaderNoteSelection>;
  listNotebooks?(workspace:ReaderWorkspace):Promise<NotebookSummary[]>;
  createNotebook?(workspace:ReaderWorkspace,plan:NotebookPlan,isCurrent:()=>boolean):Promise<NotebookSummary>;
  setNoteSelection?(workspace:ReaderWorkspace,targetId:string|null,isCurrent?:()=>boolean):Promise<ReaderWorkspace>;
  saveAnswerToChapter?(workspace:ReaderWorkspace, headingId:string, answer:ReaderChapterAnswer, isCurrent:()=>boolean, verifyOrigin?:()=>Promise<void>):Promise<void>;
  saveReviewResponse?(workspace:ReaderWorkspace, headingId:string, response:ReaderReviewResponse, isCurrent:()=>boolean, verifyOrigin?:()=>Promise<void>):Promise<void>;
  saveGuideNote?(workspace:ReaderWorkspace, headingId:string, response:ReaderReviewResponse, isCurrent:()=>boolean, verifyOrigin:()=>Promise<void>):Promise<void>;
  reviewNotes?(workspace: ReaderWorkspace, document: Document): Promise<string>;
  locateReviewQuote?(workspace:ReaderWorkspace,side:'source'|'notes',quote:string,document:Document):Promise<string>;
  insertTemplate(workspace: ReaderWorkspace, headingId: string, isCurrent?:()=>boolean): Promise<void>;
  loadOutlineMap(workspace: ReaderWorkspace): Promise<ReaderOutlineMap>;
  inspectOutlineMap(workspace:ReaderWorkspace):Promise<ReaderOutlineStatus>;
  refreshOutlineMap(workspace:ReaderWorkspace,request:ReaderOutlineRefreshRequest):Promise<ReaderOutlineMap>;
  listAiMaps(workspace:ReaderWorkspace):Promise<ReaderAiMapSummary[]>;
  loadAiMap(workspace:ReaderWorkspace,mapDocumentId:string):Promise<ReaderAiMap>;
  verifyEditorAnchor?(root:string,blockId:string):Promise<void>;
  verifySourceBlock(sourceId:string,blockId:string):Promise<void>;
  verifySaved(workspace: ReaderWorkspace): Promise<{source: string; notes: string}>;
}
