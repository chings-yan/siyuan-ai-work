type Types = Record<'missing'|'null'|'string'|'number'|'boolean'|'array'|'object',number>;
type Base = {schemaVersion:1;scope:'offline-task-read-shape';readerContract:'ai-work-0.3.25';networkRequests:0;writes:0};
type Complete = Base & {
 status:'complete';source:'structured-content'|'text-content';rows:number;
 acceptedOpenRows:number;acceptedCompletedRows:number;rejectedRows:number;
 invalidFields:Record<'row'|'id'|'title'|'completed'|'blockId',number>;
 idTypes:Types & {empty:number};titleTypes:Types;
 completedTypes:Record<'missing'|'null'|'false'|'true'|'string'|'number'|'array'|'object',number>;
 blockIdTypes:Record<'missing'|'null'|'empty'|'valid'|'invalidString'|'number'|'boolean'|'array'|'object',number>;
 scanLimitReached:boolean;readerWouldRejectList:boolean;
};
type Unavailable = Base & {status:'unavailable';failureCode:string};
export function summarizeTaskReadResponse(jsonText:unknown):Complete|Unavailable;
