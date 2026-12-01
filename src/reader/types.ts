export const READER_ROLES = ['reader-container', 'reader-notes', 'reader-attachment', 'reader-outline-map', 'reader-workspace', 'reader-ai-map'] as const;
export type ReaderRole = typeof READER_ROLES[number];

// A primary PDF is an ordinary Work material. Only its generated children have Reader roles.
export const PRIMARY_PDF_SOURCE_ATTR = 'custom-hermes-reader-pdf-primary';

export const READER_ATTRS = {
  schema: 'custom-hermes-reader-schema',
  role: 'custom-hermes-reader-role',
  source: 'custom-hermes-reader-source-id',
  workspace: 'custom-hermes-reader-workspace-id',
  work: 'custom-hermes-reader-work-id',
  operation: 'custom-hermes-reader-create-op',
  payloadBlock: 'custom-hermes-reader-payload-block-id',
} as const;

export interface ReaderNativeDocument {
  id: string;
  notebookId: string;
  path: string;
  attrs: Record<string, string>;
}

export interface ReaderReadHost {
  version(): Promise<string>;
  readDocument(id: string): Promise<ReaderNativeDocument | null>;
  findRoleDocuments(sourceId: string): Promise<ReaderNativeDocument[]>;
  listDirectDocuments(parentId: string): Promise<ReaderNativeDocument[]>;
}

export interface ReaderSourceIdentity {
  sourceDocumentId: string;
  containerId: string;
  notesDocumentId: string;
  attachmentDocumentId: string | null;
  outlineMapDocumentId: string | null;
  workspaces: { workspaceId: string; aiMapDocumentIds: string[] }[];
}

export interface ReaderIdentityIssue {
  code: 'invalid_identity' | 'source_is_reader_document' | 'unknown_schema' | 'unknown_role' | 'wrong_source' | 'missing_operation' | 'wrong_workspace' | 'duplicate_role' | 'duplicate_id' | 'missing_workspace';
  documentIds: string[];
}

// 只读诊断不是创建许可；已关闭笔记本与其他客户端不在本次索引枚举范围内。
type InspectionScope = { sourceDocumentId: string; inventoryScope: 'open-notebooks' };
export type ReaderInspection = InspectionScope & (
  | { state: 'resolved'; source: ReaderSourceIdentity }
  | { state: 'missing'; missingRoles: ('source' | 'reader-container' | 'reader-notes')[] }
  | { state: 'conflict'; issues: ReaderIdentityIssue[] }
  | { state: 'unsupported'; version: string; minimumVersion: '3.8.10' }
  | { state: 'unavailable'; message: string }
);
