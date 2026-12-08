export const readerAnswerAttribution: string;
export const modelAnswerAttribution: string;
export const reviewVersions: readonly [1, 2, 3, 4, 5, 6, 7];
export type ReviewVersion = typeof reviewVersions[number];
export function isReviewVersion(value: unknown): value is ReviewVersion;
export function reviewUsesNotes(version: unknown): version is 3 | 5 | 7;
export function isShortReview(version: unknown): version is 4 | 5 | 6 | 7;
export const shortReviewTextLimits: Readonly<{question: number; choice: number; answer: number; takeaway: number}>;
export type PdfMapScope = {attachmentDocumentId:string;assetPath:string;fileDigest:string;totalPages:number;fromPage:number;toPage:number}&({kind:'pdf-pages'}|{kind:'pdf-document';analysisDigest:string});
export interface PdfPageSpan {page:number;start:number;end:number}
export interface MapPassage {id:string;text:string;start:number;section:string;sectionIndex:number;page?:number;pageStart?:number;pageEnd?:number}
export function checkedPdfMapScope(value:unknown,sourceId:string):PdfMapScope;
export function checkedPdfPageSpans(text:string,pages:unknown,scope?:PdfMapScope):PdfPageSpan[];
export function mapPassages(text:string,pdfPages?:PdfPageSpan[]):MapPassage[];
