export const readerAnswerAttribution: string;
export interface MapPassage {id:string;text:string;start:number;section:string;sectionIndex:number}
export function mapPassages(text:string):MapPassage[];
