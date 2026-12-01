interface PromptOptions {qualityVersion?:number;focus?:string}
interface ReadingGenerationBody extends PromptOptions {
  sourceTitle: string;
  text: string;
  reviewVersion?: 1 | 2 | 3;
  notesText?: string;
}
export function readingGenerationPrompt(body: ReadingGenerationBody): { instructions: string; material: string };
export function mapInput(title:string,text:string,options?:PromptOptions):{title:string;text:string}|{title:string;focus:string;passages:{id:string;text:string}[]};
export function mapPrompt(title:string,text:string,options?:PromptOptions):string;
export function reviewPrompt(title:string,text:string,reviewVersion?:1|2|3,notesText?:string):string;
