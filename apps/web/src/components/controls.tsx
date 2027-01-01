"use client";
import { useId, useMemo, useState, type ReactNode, type InputHTMLAttributes, type ButtonHTMLAttributes } from "react";

export function ActionButton({ busy=false, tone="primary", children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & {busy?:boolean; tone?:"primary"|"outline"|"danger"}) {
  return <button {...p} type={p.type??"button"} disabled={busy || p.disabled} aria-busy={busy} className={tone==="primary"?"primary-button":tone==="danger"?"danger-button":"outline-button"}>{busy?"Please wait…":children}</button>;
}
export function Field({label,error, ...p}:InputHTMLAttributes<HTMLInputElement>&{label:string;error?:string}) {
  const id=useId();return <label className="form-field" htmlFor={id}><span>{label}{p.required?" *":""}</span><input {...p} id={id} className="control w-full" aria-invalid={!!error} aria-describedby={error?id+"-error":undefined}/>{error&&<span id={id+"-error"} className="theme-error">{error}</span>}</label>;
}
export function SelectField({label,value,onChange,options}:{label:string; value:string;onChange:(v:string)=>void;options:readonly {value:string;label:string}[]}) {
  return <label className="form-field">{label}<select className="control w-full" value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
export function Alert({children,tone="info"}:{children:ReactNode;tone?:"info"|"danger"|"success"}) { return <div className={"ui-alert "+tone} role={tone==="danger"?"alert":"status"}>{children}</div>; }
export function EmptyState({title,children}:{title:string;children?:ReactNode}) {return <div className="empty-state"><h3 className="font-semibold">{title}</h3>{children&&<p className="text-muted">{children}</p>}</div>;}
export function Skeleton({label="Loading"}:{label?:string}) {return <div role="status" aria-label={label} className="skeleton-block"/>;}
export type Column<T>={key:string;label:string;value:(row:T)=>string;render?:(row:T)=>ReactNode};
export function DataTable<T>({rows,columns,rowId}:{rows:readonly T[]; columns:readonly Column<T>[];rowId:(r:T)=>string}) {
  const [query,setQuery]=useState("");const [sort,setSort]=useState({key:"",asc:true});const [page,setPage]=useState(0);const [limit,setLimit]=useState("5");
  const filtered=useMemo(()=>{const q=query.trim().toLowerCase();const result=rows.filter(r=>columns.some(c=>c.value(r).toLowerCase().includes(q)));const col=columns.find(c=>c.key===sort.key);return col?result.sort((a,b)=>col.value(a).localeCompare(col.value(b),undefined,{numeric:true})*(sort.asc?1:-1)):result;},[rows,columns,query,sort]);
  const size=Number(limit), pages=Math.max(1,Math.ceil(filtered.length/size)), current=Math.min(page,pages-1);
  return <div className="grid gap-3"><div className="flex flex-wrap gap-3 items-end"><Field label="Search" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}}/><SelectField label="Rows per page" value={limit} onChange={v=>{setLimit(v);setPage(0);}} options={[5,10,20].map(n=>({value:String(n),label:String(n)}))}/></div>
  <div className="table-scroll" role="region" aria-label="Sortable table" tabIndex={0}><table><thead><tr>{columns.map(c=><th key={c.key} scope="col" aria-sort={c.key===sort.key?(sort.asc?"ascending":"descending"):"none"}><button type="button" onClick={()=>{setSort(s=>({key:c.key,asc:s.key===c.key?!s.asc:true}));setPage(0);}}>{c.label} {sort.key===c.key?(sort.asc?"↑":"↓"):"↕"}</button></th>)}</tr></thead><tbody>{filtered.slice(current*size,(current+1)*size).map(r=><tr key={rowId(r)}>{columns.map(c=><td key={c.key}>{c.render?c.render(r):c.value(r)}</td>)}</tr>)}{!filtered.length&&<tr><td colSpan={columns.length}><EmptyState title="No matching records"/></td></tr>}</tbody></table></div>
  <div className="flex items-center justify-between flex-wrap gap-2"><span role="status">{filtered.length} records · page {current+1} of {pages}</span><div className="flex gap-2"><ActionButton tone="outline" disabled={current===0} onClick={()=>setPage(current-1)}>Previous</ActionButton><ActionButton tone="outline" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>Next</ActionButton></div></div></div>;
}

export function TextAreaField({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void}) {
 return <label className="form-field">{label}<textarea className="control" rows={3} value={value} onChange={e=>onChange(e.target.value)}/></label>;
}
export function SearchSelect({label,options,value,onChange}:{label:string;options:readonly {value:string;label:string}[];value:string;onChange:(v:string)=>void}) {
 const [query,setQuery]=useState(""); const visible=options.filter(o=>o.value===value||o.label.toLowerCase().includes(query.trim().toLowerCase()));
 return <div className="grid gap-1"><Field label={"Filter "+label} value={query} onChange={e=>setQuery(e.target.value)}/><SelectField label={label} options={[{value:"",label:"Choose an option"},...visible]} value={value} onChange={onChange}/></div>;
}
export function ChoiceGroup({label,options,value,onChange,multiple=false}:{label:string;options:readonly {value:string;label:string}[];value:readonly string[];onChange:(v:string[])=>void;multiple?:boolean}) {
 const id=useId();return <fieldset className="grid gap-2"><legend className="font-semibold">{label}</legend>{options.map(o=><label key={o.value} className="flex gap-2 items-center"><input name={id} type={multiple?"checkbox":"radio"} checked={value.includes(o.value)} onChange={e=>onChange(multiple?(e.target.checked?[...value,o.value]:value.filter(x=>x!==o.value)):[o.value])}/>{o.label}</label>)}</fieldset>;
}
export function DateRange({start,end,onChange}:{start:string;end:string;onChange:(start:string,end:string)=>void}) {
 return <div className="grid gap-2 sm:grid-cols-2"><Field type="date" label="From" value={start} max={end||undefined} onChange={e=>onChange(e.target.value,end)}/><Field type="date" label="To" value={end} min={start||undefined} onChange={e=>onChange(start,e.target.value)}/></div>;
}
export function Progress({value,label}:{value:number;label:string}) { const n=Math.max(0,Math.min(100,Number.isFinite(value)?value:0));return <label className="grid gap-1">{label} · {n}%<progress className="ui-progress w-full" max={100} value={n}/></label>; }
export function FilePicker({label,onSelect}:{label:string;onSelect:(files:File[])=>void}) {
 return <label className="form-field">{label}<input type="file" className="control" multiple onChange={e=>onSelect(Array.from(e.target.files??[]))}/><small className="text-muted">Local selection only; no upload or storage.</small></label>;
}
export function Disclosure({title,children}:{title:string;children:ReactNode}) {return <details className="ui-disclosure"><summary>{title}</summary><div className="pt-2">{children}</div></details>;}
export function Segments({options,value,onChange,label}:{options:readonly {value:string;label:string}[];value:string;onChange:(v:string)=>void;label:string}) {
 return <div role="group" aria-label={label} className="flex gap-2 flex-wrap">{options.map(o=><button type="button" className="outline-button" key={o.value} aria-pressed={value===o.value} onClick={()=>onChange(o.value)}>{o.label}</button>)}</div>;
}
export function Breadcrumb({items}:{items:readonly {label:string;href?:string}[]}) {
 return <nav aria-label="Breadcrumb"><ol className="flex flex-wrap gap-2">{items.map((item,i)=><li key={item.label} className="flex gap-2">{i>0&&<span aria-hidden>/</span>}{item.href?<a href={item.href} className="text-primary">{item.label}</a>:<span aria-current="page">{item.label}</span>}</li>)}</ol></nav>;
}
export function StepIndicator({steps,current}:{steps:readonly string[];current:number}) {return <ol className="grid gap-2">{steps.map((label,i)=><li key={label} aria-current={i===current?"step":undefined} className="flex items-center gap-2"><span className="step-dot">{i+1}</span>{label}{i<current?" ✓":""}</li>)}</ol>;}
export function Avatar({name}:{name:string}){return <span className="ui-avatar" role="img" aria-label={name}>{name.trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join("")}</span>;}
export function StatCard({label,value,note}:{label:string;value:string;note?:string}){return <section className="panel"><p className="text-muted">{label}</p><p className="text-2xl font-bold">{value}</p>{note&&<p className="text-muted">{note}</p>}</section>;}
