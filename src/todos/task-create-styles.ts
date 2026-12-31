import {timeFieldCss} from './time-fields.ts';

export const createFieldStyles=(root:string)=>`
${root}{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;margin:0;min-width:0;container:task-create / inline-size}
${root} [hidden]{display:none!important}
${root} .plan-pair{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap}
${root} [data-add-schedule]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px 10px}
${root} :is(label,[data-create-owner]){display:grid;grid-template-columns:minmax(0,1fr);flex:1;min-width:0;gap:4px;overflow-wrap:anywhere;color:var(--hwb-label);font-size:13px}
${root} [data-create-owner]>span{padding:7px 0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--hwb-ink)}
${root} .plan-check{display:flex;align-items:center;flex:none;min-height:34px}
${root} :is(input:not([type=checkbox]),select,textarea){box-sizing:border-box;width:100%;min-width:0;min-height:34px;margin:0;
 border:0;border-radius:8px;color:var(--hwb-ink);background:var(--hwb-wash);font:inherit;font-size:14px;padding:6px 8px;font-variant-numeric:tabular-nums}
${root} textarea{max-height:120px;resize:vertical}
${root} [data-midnight]{grid-column:1/-1}
${root} :is(input,select,textarea):focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
@container task-create (max-width:318px){
  ${root} [data-assignment]>*{flex-basis:100%}
  ${root} [data-add-schedule]>label:has([type=date]){grid-column:1/-1}
}
@container task-create (max-width:255px){${root} [data-add-schedule]{grid-template-columns:minmax(0,1fr)}}
${timeFieldCss(root)}
`;
