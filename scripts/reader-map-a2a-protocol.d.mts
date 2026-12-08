import type {ReviewVersion,PdfPageSpan} from './reader-map-passages.mjs';
export const mapSourceKinds: readonly ['chapter','selection','pdf-pages'];
interface PromptOptions {qualityVersion?:number;focus?:string;sourceKind?:typeof mapSourceKinds[number]|'pdf-document'|'article-document';documentContext?:string;pdfPages?:PdfPageSpan[]}
interface ReadingGenerationBody extends PromptOptions {
  sourceTitle: string;
  text: string;
  reviewVersion?: ReviewVersion;
  notesText?: string;
}
export function readingGenerationPrompt(body: ReadingGenerationBody): { instructions: string; material: string };
export function mapInput(title:string,text:string,options?:PromptOptions):{title:string;text:string}|{title:string;focus?:string;passages:{id:string;text:string;page?:number}[]};
export function mapPrompt(title:string,text:string,options?:PromptOptions):string;
export function reviewPrompt(title:string,text:string,reviewVersion?:ReviewVersion,notesText?:string,documentContext?:string):string;
