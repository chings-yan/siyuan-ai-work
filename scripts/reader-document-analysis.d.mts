export interface DocumentPage {page:number;text:string}
export type DocumentPassage = {id:string;text:string}&({page:number}|{section:string;sectionIndex:number});
export interface ReadingQuestion {question:string;reflection?:string;answer:string;support:{id:string;quote:string}[]}
export interface ReadingGuide {unit:number;questions:ReadingQuestion[]}
export interface AnalysisResult {guides?:ReadingGuide[];version:1;summary:string;claims:{text:string;kind:'claim'|'caveat';support:{id:string;quote:string}[]}[];unresolved:string[]}
export interface AnalysisBatch<T extends DocumentPassage=DocumentPassage> {passages:T[];outline?:readonly {unit:number;depth:number;title:string}[];before?:T;after?:T}
export type AnalysisPlan = 'balanced-v2'|'guided-v3'|'learning-v4'|'outline-v5';
export const analysisPlans:readonly AnalysisPlan[];
export function guidedPlan(plan?:AnalysisPlan):plan is 'guided-v3'|'learning-v4'|'outline-v5';
export function mergeWidth(plan?:AnalysisPlan):number;
export type Discussion = {lens:'explain'}|{lens:'challenge';view:string};
export type SectionInput = AnalysisBatch & {plan?:AnalysisPlan;discussion?:Discussion}& {kind:'section';documentDigest:string}&({version:1;totalPages:number}|{version:2;totalSections:number});
export type MergeInput = {plan?:AnalysisPlan;kind:'merge';documentDigest:string;children:AnalysisResult[]}&({version:1;totalPages:number}|{version:2;totalSections:number});
export function documentPassages(pages:readonly DocumentPage[]):({id:string;page:number;text:string})[];
export function analysisBatches<T extends DocumentPassage>(passages:readonly T[],plan?:AnalysisPlan):AnalysisBatch<T>[];
export function checkedAnalysisResult(output:unknown,passages:readonly DocumentPassage[],input?:SectionInput|MergeInput):AnalysisResult;
export function checkedAnalysisInput(raw:string,stage:'section'|'merge'):SectionInput|MergeInput;
export function mergeAnalysisInput(documentDigest:string,totalPages:number,children:AnalysisResult[],version?:1|2,plan?:AnalysisPlan):MergeInput;
export function documentAnalysisPrompt(body:{sourceTitle:string;text:string;documentStage:'section'|'merge'}):{instructions:string;material:string};
export function documentEvidencePacket(pages:readonly DocumentPage[],passages:readonly DocumentPassage[],analysis:AnalysisResult,query?:string):{text:string;pages:{page:number;text:string;start:number;end:number}[];documentContext:string};

export function articlePassages(source:string):({id:string;section:string;sectionIndex:number;text:string})[];
export function articleEvidencePacket(source:string,passages:readonly DocumentPassage[],analysis:AnalysisResult,query?:string):{text:string;documentContext:string};
export function checkedWholeContext(raw:string):Record<string,unknown>;

export function checkedSectionGuides(result:AnalysisResult,input:SectionInput):AnalysisResult;
