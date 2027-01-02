export type Row = Record<string, unknown>;
export const obj = (x: unknown): Row => x && typeof x === "object" && !Array.isArray(x) ? x as Row : {};
export const rows = (x: unknown): Row[] => Array.isArray(x) ? x.map(obj) : [];
export const txt = (x: unknown) => x === null || x === undefined ? "" : String(x);
export const num = (x: unknown) => Number(x) || 0;
export const masterNames = {BRANCH:"Branches",YEAR:"Academic years",TERM:"Academic terms",CLASS:"Classes",SECTION:"Sections",SUBJECT:"Subjects"} as const;
export type MasterKind = keyof typeof masterNames;
export const slabs = ["S1","S2","S3","S4","S5","S6","S7","ENTERPRISE"];
const capacities = [200,300,400,500,1000,2000,5000,10000];
export function slabLabel(s:string) { const i=slabs.indexOf(s);return i<0?s:s+" — Up to "+(capacities[i]??0).toLocaleString("en-IN")+" students"; }
export function formatDate(value:unknown) {
 const s=txt(value);if(!s)return "—";
 // SQL date-only values are calendar dates, never local timestamps.
 const dateOnly=/^\d{4}-\d{2}-\d{2}$/.test(s);
 const date=new Date(dateOnly?s+"T00:00:00Z":s);
 if(Number.isNaN(date.getTime()))return s;
 return new Intl.DateTimeFormat("en-IN",{day:"2-digit",month:"short",year:"numeric",timeZone:dateOnly?"UTC":"Asia/Kolkata",...(!dateOnly?{hour:"2-digit",minute:"2-digit",hour12:true}:{})}).format(date);
}
export function formatPrice(value:unknown) {
 if(value===null||value===undefined||value==="")return "Not set";
 return new Intl.NumberFormat("en-IN",{style:"currency",currency:"INR"}).format(num(value)/100);
}
export function rupeesToPaise(value:string):number|null {
 if(value==="")return null;
 if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(value))throw new Error("Enter rupees with at most two decimal places.");
 const [whole,fraction=""]=value.split(".");
 const paise=Number(whole)*100+Number(fraction.padEnd(2,"0"));
 if(paise>2147483647)throw new Error("Price exceeds the supported maximum.");
 return paise;
}
export function memberLabel(r:Row) {return txt(r.display_name)+(Array.isArray(r.roles)&&r.roles.length?" — "+r.roles.map(txt).join(", ").replaceAll("_"," "):"");}
export function nameFor(list:Row[],key:string,id:unknown,label:string) {return txt(list.find(r=>r[key]===id)?.[label])||txt(id)||"—";}
export function parentName(r:Row, items:Row[]) { if(!r.parent_id)return "—";const p=items.find(x=>x.item_id===r.parent_id);return p?txt(p.label):"Parent not loaded ("+txt(r.parent_id)+")"; }
function classRank(label:string) {
 const n=label.trim().match(/^(?:class\s+)?(XII|XI|IX|VIII|VII|VI|IV|III|II|X|V|I|\d+)$/i)?.[1]?.toUpperCase();
 const roman=["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];
 return n?(roman.includes(n)?roman.indexOf(n)+1:Number(n)):Infinity;
}
export function masterRows(items:Row[],kind:MasterKind) {
 return items.filter(r=>r.kind===kind).map((r):Row&{parent_name:string}=>({...r,parent_name:parentName(r,items)})).sort((a,b)=>{
  if(kind==="CLASS"){const diff=classRank(txt(a.label))-classRank(txt(b.label));if(diff&&!Number.isNaN(diff))return diff;}
  if(kind==="SECTION"){const diff=classRank(a.parent_name)-classRank(b.parent_name);if(diff&&!Number.isNaN(diff))return diff;}
  if(kind==="TERM"){const diff=a.parent_name.localeCompare(b.parent_name)||txt(a.starts_on).localeCompare(txt(b.starts_on));if(diff)return diff;}
  return txt(a.label).localeCompare(txt(b.label),undefined,{numeric:true});
 });
}
export function onboarding(data:Row) {
 const profile=obj(data.profile),items=rows(data.items).filter(r=>r.archived===false),members=rows(data.members);
 const has=(kind:string)=>items.some(r=>r.kind===kind);
 const yearIds=new Set(items.filter(r=>r.kind==="YEAR").map(r=>r.item_id));
 const classIds=new Set(items.filter(r=>r.kind==="CLASS").map(r=>r.item_id));
 const academic=has("BRANCH")&&has("SUBJECT")&&items.some(r=>r.kind==="TERM"&&yearIds.has(r.parent_id))&&items.some(r=>r.kind==="SECTION"&&classIds.has(r.parent_id));
 const staff=members.some(r=>r.status==="ACTIVE"&&Array.isArray(r.roles)&&r.roles.some(role=>["TEACHER","ACCOUNTANT","HR_ADMIN","RECEPTIONIST","TRANSPORT_MANAGER","LIBRARIAN","HOSTEL_WARDEN"].includes(txt(role))));
 return [
  {label:"School activated and membership accepted",done:Boolean(obj(data.school).school_id)},
  {label:"Profile and branding",done:Boolean(profile.version&&txt(profile.board).trim()&&txt(profile.address).trim())},
  {label:"Core academic masters",done:academic},
  {label:"Staff member joined",done:staff},
 ];
}

export type AdminNavGroup={label:string;items:{id:string;label:string}[]};
export function navigationGroups(access:Row, schoolAccess:"none"|"read"|"manage"):AdminNavGroup[]{
 const grants=access.mfa===true&&Array.isArray(access.platform)?access.platform.map(txt):[];
 const has=(permission:string)=>grants.includes(permission);
 const school=access.mfa===true?schoolAccess:"none";
 const platformItems=[...(has("directory.read")?[{id:"platform:dashboard",label:"Dashboard"},{id:"platform:schools",label:"School directory"},...(has("directory.write")?[{id:"platform:create",label:"School onboarding"}]:[]),{id:"platform:subscription",label:"Subscriptions"},{id:"platform:features",label:"Feature management"},...(has("invitations.write")?[{id:"platform:schoolinvites",label:"School invitations"}]:[]),{id:"platform:pricing",label:"Plans & pricing"}]:[]),...(has("administrators.manage")?[{id:"platform:admins",label:"Platform administrators"}]:[]),...(has("audit.read")?[{id:"platform:audit",label:"Audit logs"}]:[])];
 const schoolItems=school==="none"?[]:[{id:"school:dashboard",label:"Dashboard"},{id:"school:profile",label:"School profile"},{id:"school:BRANCH",label:"Branches"},{id:"school:subscription",label:"Subscription"},...(school==="manage"?[{id:"school:members",label:"Users & invitations"},{id:"school:roles",label:"Roles & permissions"},{id:"school:audit",label:"Audit logs"}]:[])];
 return [...(platformItems.length?[{label:"Platform",items:platformItems}]:[]),{label:"School workspace",items:schoolItems},...(school!=="none"?[{label:"Academic masters",items:(["YEAR","TERM","CLASS","SECTION","SUBJECT"] as MasterKind[]).map(k=>({id:"school:"+k,label:masterNames[k]}))}]:[]),{label:"Account",items:[{id:"invitations",label:"My invitations"}]}];
}
