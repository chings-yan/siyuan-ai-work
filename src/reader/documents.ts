import { isValidDocumentRootId } from '../core.ts';
import { supportsReaderVersion } from './host.ts';
import { READER_ATTRS as A, READER_ROLES, type ReaderIdentityIssue, type ReaderInspection, type ReaderNativeDocument, type ReaderReadHost, type ReaderRole } from './types.ts';

const singletonRoles: ReaderRole[] = ['reader-container', 'reader-notes', 'reader-attachment', 'reader-outline-map'];

/** 只报告已观察到的身份；缺失、失败和冲突均不会创建、改写或删除文档。 */
export async function inspectReaderSource(host: Pick<ReaderReadHost,'version'|'readDocument'|'findRoleDocuments'>, sourceId: string): Promise<ReaderInspection> {
  const scope = { sourceDocumentId: sourceId, inventoryScope: 'open-notebooks' as const };
  const issues: ReaderIdentityIssue[] = [];
  const issue = (code: ReaderIdentityIssue['code'], ...documentIds: string[]) => { issues.push({ code, documentIds }); };
  if (!isValidDocumentRootId(sourceId)) return { ...scope, state: 'conflict', issues: [{ code: 'invalid_identity', documentIds: [sourceId] }] };
  try {
    const version = await host.version();
    if (!supportsReaderVersion(version)) return { ...scope, state: 'unsupported', version, minimumVersion: '3.8.10' };
    const source = await host.readDocument(sourceId);
    if (!source) return { ...scope, state: 'missing', missingRoles: ['source'] };
    if (source.id !== sourceId || source.attrs.id !== sourceId || source.attrs.type !== 'doc') issue('invalid_identity', sourceId);
    if (Object.hasOwn(source.attrs, A.role)) issue('source_is_reader_document', sourceId);
    if (issues.length) return { ...scope, state: 'conflict', issues };

    const documents = await host.findRoleDocuments(sourceId);
    const seen = new Set<string>();
    const groups = new Map<ReaderRole, ReaderNativeDocument[]>(READER_ROLES.map(role => [role, []]));
    for (const doc of documents) {
      if (seen.has(doc.id)) issue('duplicate_id', doc.id);
      seen.add(doc.id);
      if (!isValidDocumentRootId(doc.id) || doc.id === sourceId || doc.attrs.id !== doc.id || doc.attrs.type !== 'doc') issue('invalid_identity', doc.id);
      const attrs = doc.attrs, role = attrs[A.role] as ReaderRole;
      if (attrs[A.schema] !== '1') issue('unknown_schema', doc.id);
      if (!groups.has(role)) { issue('unknown_role', doc.id); continue; }
      groups.get(role)!.push(doc);
      if (attrs[A.source] !== sourceId) issue('wrong_source', doc.id);
      if (!attrs[A.operation]?.trim()) issue('missing_operation', doc.id);
      if (role === 'reader-workspace') {
        if (attrs[A.workspace] !== doc.id) issue('wrong_workspace', doc.id);
      } else if (role === 'reader-ai-map') {
        if (!isValidDocumentRootId(attrs[A.workspace])) issue('wrong_workspace', doc.id);
      } else if (Object.hasOwn(attrs, A.workspace)) issue('wrong_workspace', doc.id);
    }
    for (const role of singletonRoles) {
      const candidates = groups.get(role)!;
      if (candidates.length > 1) issue('duplicate_role', ...candidates.map(doc => doc.id));
    }
    const workspaceIds = new Set(groups.get('reader-workspace')!.map(doc => doc.id));
    for (const map of groups.get('reader-ai-map')!) if (!workspaceIds.has(map.attrs[A.workspace])) issue('missing_workspace', map.id);
    if (issues.length) return { ...scope, state: 'conflict', issues };
    const missingRoles = (['reader-container', 'reader-notes'] as const).filter(role => !groups.get(role)!.length);
    if (missingRoles.length) return { ...scope, state: 'missing', missingRoles };
    const first = (role: ReaderRole) => groups.get(role)![0]?.id ?? null;
    return { ...scope, state: 'resolved', source: {
      sourceDocumentId: sourceId,
      containerId: first('reader-container')!, notesDocumentId: first('reader-notes')!,
      attachmentDocumentId: first('reader-attachment'), outlineMapDocumentId: first('reader-outline-map'),
      workspaces: [...workspaceIds].sort().map(workspaceId => ({ workspaceId, aiMapDocumentIds: groups.get('reader-ai-map')!.filter(doc => doc.attrs[A.workspace] === workspaceId).map(doc => doc.id).sort() })),
    } };
  } catch {
    return { ...scope, state: 'unavailable', message: 'Reader 身份暂不可完整核实；未创建或修改文档' };
  }
}
