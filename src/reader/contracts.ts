import type {ReaderPdfAttachment} from './pdf-attachment.ts';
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
export interface ReaderNoteSelection {
  documentId:string;
  title:string;
  defaultTitle:string;
  linked:boolean;
  unavailable?:string;
}
export interface ReaderChapterAnswer { workId:string; chatId:string; sessionId:string; messageId:string; content:string }
export interface ReaderHeading { id: string; parentId: string | null; level: number; text: string }
export interface ReaderNotesHeading { id: string; text: string; sourceHeadingId: string | null }
export type MapReadingRole='topic'|'claim'|'caveat'|'inference';
export type MapReviewHint='causality'|'numbers'|'thin-evidence';
export interface MapEvidencePassage {id:string;section:string;sectionIndex:number;context:string;quoteOffset:number}
export interface ReaderTreeNode {
  readingRole?:MapReadingRole;reviewHints?:MapReviewHint[];
  id: string; text: string;
  sourceRefs: {kind: 'document' | 'block'; documentId: string; blockId?: string; digest: string; quote?: string; passage?:MapEvidencePassage}[];
  children: ReaderTreeNode[];
}
export interface ReaderOutlineMap {
  schemaVersion: 1; mapDocumentId: string; kind: 'outline'; sourceDocumentId: string;
  workspaceId: null; title: string; scope: {kind: 'full-document'};
  sourceSnapshotDigest: string; tree: ReaderTreeNode; generatedBy: null;
}
export interface ReaderAiMap extends Omit<ReaderOutlineMap,'kind'|'workspaceId'|'generatedBy'> {
  kind:'ai';workspaceId:string;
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
  loadWorkspace(workspaceId: string, expectedOperationId?:string): Promise<ReaderWorkspace>;
  sourceOutline(sourceId: string): Promise<ReaderHeading[]>;
  readPdfAttachment?(sourceId:string):Promise<ReaderPdfAttachment|null>;
  bindPdfAttachment?(workspace:ReaderWorkspace,file:File,isCurrent?:()=>boolean,verifyScope?:()=>Promise<void>):Promise<ReaderPdfAttachment>;
  notesOutline(workspace: ReaderWorkspace): Promise<ReaderNotesHeading[]>;
  noteSelection?(workspace:ReaderWorkspace):Promise<ReaderNoteSelection>;
  setNoteSelection?(workspace:ReaderWorkspace,targetId:string|null,isCurrent?:()=>boolean):Promise<ReaderWorkspace>;
  saveAnswerToChapter?(workspace:ReaderWorkspace, headingId:string, answer:ReaderChapterAnswer, isCurrent:()=>boolean):Promise<void>;
  reviewNotes?(workspace: ReaderWorkspace, document: Document): Promise<string>;
  insertTemplate(workspace: ReaderWorkspace, headingId: string, isCurrent?:()=>boolean): Promise<void>;
  loadOutlineMap(workspace: ReaderWorkspace): Promise<ReaderOutlineMap>;
  inspectOutlineMap(workspace:ReaderWorkspace):Promise<ReaderOutlineStatus>;
  refreshOutlineMap(workspace:ReaderWorkspace,request:ReaderOutlineRefreshRequest):Promise<ReaderOutlineMap>;
  listAiMaps(workspace:ReaderWorkspace):Promise<ReaderAiMapSummary[]>;
  loadAiMap(workspace:ReaderWorkspace,mapDocumentId:string):Promise<ReaderAiMap>;
  verifySourceBlock(sourceId:string,blockId:string):Promise<void>;
  verifySaved(workspace: ReaderWorkspace): Promise<{source: string; notes: string}>;
}
