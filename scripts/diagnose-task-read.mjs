// Independent, offline diagnostic of an explicitly captured task tools/call
// JSON-RPC response. No imports, network, storage, logging, or application code.
// This mirrors only reader.ts at AI Work 0.3.25 (blob d2a26b1d3fb727a97d37c2fd3b1b3e8c1dc00751).
// It is NOT a parser replacement, a task repair, or proof of the installed provider version.
const MAX_BYTES = 8 * 1024 * 1024;
const SCAN_LIMIT = 1001;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const base = () => ({schemaVersion:1,scope:'offline-task-read-shape',readerContract:'ai-work-0.3.25',networkRequests:0,writes:0});
const unavailable = failureCode => ({...base(),status:'unavailable',failureCode});
const fieldType = (value,key) => !Object.hasOwn(value,key) ? 'missing' : value[key] === null ? 'null' : Array.isArray(value[key]) ? 'array' : typeof value[key];
const types = () => ({missing:0,null:0,string:0,number:0,boolean:0,array:0,object:0});

export function summarizeTaskReadResponse(jsonText) {
  if (typeof jsonText !== 'string') return unavailable('input_invalid');
  if (jsonText.length > MAX_BYTES || new TextEncoder().encode(jsonText).byteLength > MAX_BYTES) return unavailable('input_limit');
  let envelope;
  try { envelope = JSON.parse(jsonText); } catch { return unavailable('json_invalid'); }
  if (!record(envelope)) return unavailable('envelope_invalid');
  if (envelope.error) return unavailable('rpc_error');
  const result = envelope.result;
  if (!record(result)) return unavailable('result_invalid');
  if (result.isError === true) return unavailable('tool_error');
  let value = result.structuredContent;
  let source = 'structured-content';
  if (value === undefined || value === null) {
    source = 'text-content';
    let first;
    if (Array.isArray(result.content)) for (const item of result.content) {
      // reader.ts accesses .type before selecting the first text. A preceding
      // null makes that actual read fail; do not skip it and report success.
      if (item === null) return unavailable('content_item_invalid');
      if (item.type === 'text') { first = item; break; }
    }
    if (typeof first?.text !== 'string') return unavailable('text_missing');
    try { value = JSON.parse(first.text); } catch { return unavailable('text_json_invalid'); }
  }
  if (!record(value) || value.success !== true) return unavailable('task_response_unsuccessful');
  if (!Array.isArray(value.data)) return unavailable('list_invalid');
  if (value.data.length > SCAN_LIMIT) return unavailable('row_limit');

  const summary = {
    ...base(),status:'complete',source,rows:value.data.length,
    acceptedOpenRows:0,acceptedCompletedRows:0,rejectedRows:0,
    invalidFields:{row:0,id:0,title:0,completed:0,blockId:0},
    idTypes:{...types(),empty:0},titleTypes:types(),
    completedTypes:{missing:0,null:0,false:0,true:0,string:0,number:0,array:0,object:0},
    blockIdTypes:{missing:0,null:0,empty:0,valid:0,invalidString:0,number:0,boolean:0,array:0,object:0},
    scanLimitReached:value.data.length >= SCAN_LIMIT,readerWouldRejectList:false,
  };
  for (const item of value.data) {
    if (!record(item)) { summary.invalidFields.row++; summary.rejectedRows++; continue; }
    const idType = typeof item.id === 'string' && !item.id.trim() ? 'empty' : fieldType(item,'id');
    const completedType = typeof item.completed === 'boolean' ? String(item.completed) : fieldType(item,'completed');
    const blockType = typeof item.blockId === 'string'
      ? item.blockId === '' ? 'empty' : /^\d{14}-[a-z0-9]{7}$/.test(item.blockId) ? 'valid' : 'invalidString'
      : fieldType(item,'blockId');
    summary.idTypes[idType]++;
    summary.titleTypes[fieldType(item,'title')]++;
    summary.completedTypes[completedType]++;
    summary.blockIdTypes[blockType]++;
    const invalid = {
      id:typeof item.id !== 'string' || !item.id.trim(),
      title:typeof item.title !== 'string',
      completed:typeof item.completed !== 'boolean',
      blockId:!['missing','null','empty','valid'].includes(blockType),
    };
    for (const key of ['id','title','completed','blockId']) if (invalid[key]) summary.invalidFields[key]++;
    if (Object.values(invalid).some(Boolean)) summary.rejectedRows++;
    else if (item.completed) summary.acceptedCompletedRows++;
    else summary.acceptedOpenRows++;
  }
  summary.readerWouldRejectList = summary.rejectedRows > 0 || summary.scanLimitReached;
  return summary;
}
