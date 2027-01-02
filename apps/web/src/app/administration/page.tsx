"use client";
import {useEffect,useRef,useState,type FormEvent,type ReactNode} from "react";
import {ActionButton,Alert,Field,EmptyState,StatCard,DataTable, type Column} from "../../components/controls";
import {Drawer} from "../../components/drawer";
import {AdministrationShell} from "../../components/administration-shell";
import {sessionRequest,readContext,SessionError,type SchoolContext} from "../../lib/session-client";
import {obj,rows,txt,num,masterNames,slabs,slabLabel,formatDate,formatPrice,rupeesToPaise,memberLabel,nameFor,parentName,masterRows,onboarding,navigationGroups,type Row,type MasterKind} from "../../lib/administration-view";

const options=(list:string[])=>list.map(x=>({value:x,label:slabs.includes(x)?slabLabel(x):x.replaceAll("_"," ")}));
const tiers=["BASIC","STANDARD","PREMIUM"],cycles=["MONTHLY","ANNUAL"];
const featureNames=["students","attendance","academics","fees","communication","transport","ai","workforce","payroll","ai_marking","hostel","white_label","dedicated_support"];
const roles=["TEACHER","RECEPTIONIST","ACCOUNTANT","HR_ADMIN","PARENT","STUDENT","TRANSPORT_MANAGER","LIBRARIAN","HOSTEL_WARDEN"];
const choices=(list:Row[],value:string,label:string)=>list.map(r=>({value:txt(r[value]),label:txt(r[label])}));

function Select({label,name,list,initial,required=true,onChange,disabled=false}:{label:string;name:string;list:{value:string;label:string}[];initial?:string;required?:boolean;onChange?:(v:string)=>void;disabled?:boolean}){
 return <label className="form-field">{label}<select name={name} className="control w-full" defaultValue={initial??list[0]?.value??""} required={required} disabled={disabled} onChange={e=>onChange?.(e.target.value)}>{list.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
function Form({title,children,submit,busy,button="Save"}:{title:string;children:ReactNode;submit:(v:FormData)=>void;busy:boolean;button?:string}){
 function onSubmit(e:FormEvent<HTMLFormElement>){e.preventDefault();if(!busy)submit(new FormData(e.currentTarget));}
 return <form className="panel admin-form grid gap-3" onSubmit={onSubmit}><h2 className="font-bold">{title}</h2><fieldset disabled={busy} className="admin-form-grid">{children}</fieldset><div><ActionButton type="submit" busy={busy}>{button}</ActionButton></div></form>;
}
const get=(f:FormData,k:string)=>txt(f.get(k)).trim();
const api=(request:Row,schoolId?:string)=>sessionRequest({action:"administration",request,...(schoolId?{schoolId}:{})});
function cellText(key:string,v:unknown){
 if(key==="monthly_paise")return formatPrice(v);
 if(key==="slab")return slabLabel(txt(v));
 if(key==="starts_on"||key==="ends_on"||key.endsWith("_at"))return formatDate(v);
 if(key==="archived")return v===true?"Archived":"Active";
 if(key==="enabled")return v===true?"Enabled":"Disabled";
 if(key==="status"||key==="role_code")return txt(v).replaceAll("_"," ");
 if(Array.isArray(v))return v.map(txt).join(", ").replaceAll("_"," ");
 return txt(v)||"—";
}
function cell(key:string,v:unknown){
 const label=cellText(key,v);
 if(key!=="status"&&key!=="archived"&&key!=="enabled")return label;
 const tone=["ACTIVE","Active","Enabled"].includes(label)?"success":["SUSPENDED","PAUSED","CANCELLED","Disabled"].includes(label)?"danger":["PENDING","TRIAL"].includes(label)?"warning":"info";
 return <span className="badge" data-tone={tone}>{label}</span>;
}
function Table({data,columns,action}:{data:Row[];columns:{key:string;label:string}[];action?:((r:Row)=>ReactNode)|undefined}){
 const cols:Column<Row>[]=columns.map(c=>({...c,value:r=>cellText(c.key,r[c.key]),render:r=>cell(c.key,r[c.key])}));
 if(action)cols.push({key:"actions",label:"Actions",value:()=>"",render:action});
 return <DataTable rows={data} columns={cols} rowId={r=>[r.school_id,r.item_id,r.invitation_id,r.event_id,r.user_id,r.role_id,r.tier,r.slab,r.feature,r.label,r.actor_id,r.name].map(txt).join("|")}/>;
}
function Pager({offset,count,limit,busy,go}:{offset:number;count:number;limit:number;busy:boolean;go:(v:number)=>void}){
 return <div className="flex gap-2 items-center flex-wrap"><ActionButton tone="outline" disabled={!offset||busy} onClick={()=>go(Math.max(0,offset-limit))}>Previous batch</ActionButton><span>Server batch {Math.floor(offset/limit)+1}</span><ActionButton tone="outline" disabled={count<limit||busy} onClick={()=>go(offset+limit)}>Next batch</ActionButton></div>;
}
export default function AdministrationPage(){
 const [context,setContext]=useState<SchoolContext|null>(null),[access,setAccess]=useState<Row>({}),[data,setData]=useState<Row>({}),[details,setDetails]=useState<Row>({}),[view,setView]=useState("invitations"),[error,setError]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(true);
 const [school,setSchool]=useState(""),[target,setTarget]=useState(""),[query,setQuery]=useState(""),[status,setStatus]=useState(""),[offset,setOffset]=useState(0),[memberOffset,setMemberOffset]=useState(0),[edit,setEdit]=useState<Row|null>(null),[priceKey,setPriceKey]=useState(""),[audit,setAudit]=useState<Row[]>([]),[auditOffset,setAuditOffset]=useState(0),[admins,setAdmins]=useState<Row[]>([]),[adminOffset,setAdminOffset]=useState(0),[formVersion,setFormVersion]=useState(0),[dialog,setDialog]=useState(false),[detailTab,setDetailTab]=useState("registry");
 const lock=useRef(false);
 const mode=view.startsWith("platform:")?"platform":view.startsWith("school:")?"school":"invitations";
 const panel=view.split(":").at(-1)??"invitations";
 const kind=panel as MasterKind, isMaster=Object.hasOwn(masterNames,kind);
 const grants=access.mfa===true&&Array.isArray(access.platform)?access.platform.map(txt):[];
 const has=(permission:string)=>grants.includes(permission);
 const selected=rows(data.schools).find(r=>r.school_id===target);
 const prices=rows(data.prices),price=prices.find(r=>txt(r.tier)+":"+txt(r.slab)===priceKey);
 const items=rows(data.items),members=rows(data.members),profile=obj(data.profile),subscription=obj(details.subscription);
 const [schoolAccess,setSchoolAccess]=useState<"none"|"read"|"manage">("none");
 const [schoolLabel,setSchoolLabel]=useState("");
 function clearView(){setData({});setDetails({});setTarget("");setEdit(null);setPriceKey("");setAudit([]);setAdmins([]);setDialog(false);setOffset(0);setMemberOffset(0);setAuditOffset(0);setAdminOffset(0);}
 async function refreshIdentity(){const c=readContext(await sessionRequest({action:"context"}));const a=await api({action:"access"});setContext(c);setAccess(a);return {c,a};}
 async function getSchoolData(id:string,mp=0,limit=100):Promise<Row>{
  const first=await api({action:"school.details",offset:0,memberOffset:mp},id);
  const all=rows(first.items);const expectedSchool=obj(first.school).school_id;
  // Bounded existing endpoint. No direct database access; load additional batches explicitly.
  for(let p=100;p<Math.min(num(first.totalItems),limit);p+=100){
   const next=await api({action:"school.details",offset:p,memberOffset:mp},id);
   if(obj(next.school).school_id!==expectedSchool||next.manage!==first.manage)throw new Error("School access changed. Select the school again.");
   all.push(...rows(next.items));
  }
  return {...first,items:[...new Map(all.map(r=>[r.item_id,r])).values()]};
 }
 function applySchool(d:Row,mp:number){setData(d);setMemberOffset(mp);setSchoolAccess(d.manage===true?"manage":"read");setSchoolLabel(txt(obj(d.school).name));}
 useEffect(()=>{let alive=true;async function initial(){try{
  const c=readContext(await sessionRequest({action:"context"}));const a=await api({action:"access"});
  if(!alive)return;setContext(c);setAccess(a);setSchool(c.schoolId??"");
  if(a.mfa===true&&Array.isArray(a.platform)&&a.platform.includes("directory.read")){
   const d=await api({action:"platform.list",offset:0,query:"",status:""});if(alive){setData(d);setView("platform:dashboard");}return;
  }
  const d=await api({action:"invitations.mine"});if(alive)setData(d);
 }catch(e){if(alive){if(e instanceof SessionError&&e.status===401)window.location.replace("/sign-in");else setError(e instanceof Error?e.message:"Service unavailable.");}}
 finally{if(alive)setBusy(false);}}
 const timer=setTimeout(()=>void initial(),0);return()=>{alive=false;clearTimeout(timer);};},[]);
 async function run(operation:()=>Promise<void>){if(lock.current)return;lock.current=true;setBusy(true);setError("");setNotice("");try{await operation();}catch(e){
  if(e instanceof SessionError&&e.status===401){clearView();window.location.replace("/sign-in");}
  else{setError(e instanceof Error?e.message:"Service unavailable.");if(e instanceof SessionError&&e.status===403){clearView();setSchoolAccess("none");setSchoolLabel("");setAccess({});setView("invitations");}}
 }finally{lock.current=false;setBusy(false);}}
 async function loadPlatform(page=0,q=query,s=status){const d=await api({action:"platform.list",offset:page,query:q,status:s});setData(d);setOffset(page);return d;}
 async function loadDetail(id:string,tab="registry"){const d=await api({action:"platform.details",schoolId:id});setTarget(id);setDetails(d);setDetailTab(tab);setView("platform:detail");}
 async function loadSchool(mp=0,limit=100){const id=context?.schoolId;if(!id)throw new Error("Select a school first.");const d=await getSchoolData(id,mp,limit);if(obj(d.school).school_id!==context.schoolId){clearView();setSchoolAccess("none");setSchoolLabel("");setView("invitations");throw new Error("School context changed. Select your school again.");}applySchool(d,mp);}
 async function loadAudit(scope:string,p=0){setAudit(rows((await api({action:scope+".audit",offset:p},scope==="school"?context?.schoolId??undefined:undefined)).events));setAuditOffset(p);}
 async function loadAdmins(p=0){setAdmins(rows((await api({action:"platform.admins",offset:p})).administrators));setAdminOffset(p);}
 async function listInvites(){setData(await api({action:"invitations.mine"}));setView("invitations");}
 async function selectSchool(id:string){
  clearView();setSchoolAccess("none");setSchoolLabel("");setView("invitations");
  const c=readContext(await sessionRequest({action:"select",schoolId:id}));setContext(c);setSchool(id);
  const d=await getSchoolData(id);if(obj(d.school).school_id!==id)throw new Error("School context mismatch.");
  applySchool(d,0);setView("school:dashboard");
 }
 function navigate(next:string){void run(async()=>{
  if(next===view)return;
  // Never reuse the last school's data when changing context.
  setDialog(false);setEdit(null);setPriceKey("");setAudit([]);setDetails({});setTarget("");
  if(next==="invitations"){clearView();await listInvites();}
  else if(next.startsWith("platform:")){
   clearView();setView(next);
   if(next==="platform:audit"){await loadAudit("platform");if(has("administrators.manage"))await loadAdmins();}
   else if(next==="platform:admins")await loadAdmins();
   else {const directory=["platform:schools","platform:subscription","platform:features","platform:schoolinvites"].includes(next);await loadPlatform(0,directory?query:"",directory?status:"");}
  }else if(next.startsWith("school:")){
   if(mode!=="school"){clearView();await loadSchool();}
   else await loadSchool(memberOffset,Math.max(100,items.length));
   setView(next);
   if(next==="school:audit")await loadAudit("school");
  }
  document.getElementById("admin-main")?.focus();
 });}
 async function mutation(request:Row){
  const result=await api(request,txt(request.action).startsWith("school.")?context?.schoolId??undefined:undefined);
  if(result.changed!==true)throw new Error("Change was not confirmed.");
  setDialog(false);setEdit(null);setPriceKey("");setFormVersion(v=>v+1);
  try{
   if(request.action==="platform.grant"){await loadAdmins(adminOffset);}
   else if(mode==="platform"){
    if(request.action==="platform.create"){setQuery("");setStatus("");setTarget("");setDetails({});await loadPlatform(0,"","");setView("platform:schools");}
    else {const fresh=await loadPlatform(offset);if(target){if(rows(fresh.schools).some(r=>r.school_id===target)){const d=await api({action:"platform.details",schoolId:target});setDetails(d);}else{setTarget("");setDetails({});setView("platform:schools");}}}
   }else if(mode==="school"){await loadSchool(memberOffset,Math.max(100,items.length));}
   else {await refreshIdentity();await listInvites();}
   setNotice("Saved and verified by the API.");
  }catch(e){clearView();setSchoolAccess("none");setSchoolLabel("");setView("invitations");setNotice("The API confirmed the save. Refresh before retrying; do not submit the mutation again.");throw e;}
 }
 const change=(request:Row)=>void run(()=>mutation(request));
 function platformForm(f:FormData,action:string){return {action,tier:get(f,"tier"),slab:get(f,"slab"),cycle:get(f,"cycle")};}
 const inviteTable=(list:Row[],platform:boolean)=><Table data={list} columns={[{key:"email",label:"Synthetic email"},{key:"role_code",label:"Role"},{key:"expires_at",label:"Expires"},{key:"accepted_at",label:"Accepted"},{key:"cancelled_at",label:"Cancelled"}]} action={r=>!r.accepted_at&&!r.cancelled_at&&(platform||r.role_code!=="SCHOOL_ADMIN")?<ActionButton tone="outline" disabled={busy} onClick={()=>{if(window.confirm("Cancel this invitation?"))change({action:platform?"platform.cancel_invite":"school.cancel_invite",...(platform?{schoolId:target}:{}),id:r.invitation_id});}}>Cancel</ActionButton>:null}/>;
 const groups=navigationGroups(access,schoolAccess);
 const heading=panel==="detail"?txt(selected?.name)||"School details":groups.flatMap(g=>g.items).find(i=>i.id===view)?.label??"Administration";
 const schoolControl=<div className="admin-school-select"><label className="form-field"><span>Authorized school</span><select aria-label="Authorized school" className="control w-full" value={school} disabled={busy} onChange={e=>setSchool(e.target.value)}><option value="">Choose school</option>{context?.schools.map(s=><option key={s.schoolId} value={s.schoolId}>{txt(rows(access.schools).find(r=>r.school_id===s.schoolId)?.name)||s.schoolId}</option>)}</select></label><ActionButton tone="outline" disabled={!school||busy} onClick={()=>void run(()=>selectSchool(school))}>Open school</ActionButton></div>;
 return <AdministrationShell groups={groups} active={view==="platform:detail"?"platform:schools":view} busy={busy} onNavigate={navigate} schoolControl={schoolControl} heading={heading} scope={mode==="platform"?"Platform":mode==="school"?schoolLabel||"School":"Account"} onLogout={()=>void run(async()=>{await sessionRequest({action:"logout"});clearView();window.location.replace("/sign-in");})}>
 <Alert>Local schoolnest_test only · Synthetic accounts and records. Never enter real school, staff or student information.</Alert>
 {access.mfa===false&&<Alert tone="danger">Administration requires a password session with confirmed MFA. Sign out and use the provisioned test account.</Alert>}
 {error&&<Alert tone="danger">{error} <button className="underline" type="button" onClick={()=>window.location.reload()}>Reload workspace</button></Alert>}{notice&&<Alert tone="success">{notice}</Alert>}{busy&&<span role="status">Working…</span>}
 <div key={view} className="admin-content" aria-busy={busy}>

 {view==="invitations"&&context&&(!busy||data.invitations!==undefined)&&<section className="panel grid gap-2"><h2 className="font-bold">Pending invitations</h2><Table data={rows(data.invitations)} columns={[{key:"name",label:"School"},{key:"role_code",label:"Role"},{key:"expires_at",label:"Expires"}]} action={access.mfa===true?r=><ActionButton disabled={busy} onClick={()=>change({action:"invitations.accept",id:r.invitation_id})}>Accept</ActionButton>:undefined}/><ActionButton tone="outline" disabled={busy} onClick={()=>void run(async()=>{await refreshIdentity();await listInvites();})}>Refresh</ActionButton></section>}
 {mode==="platform"&&access.mfa===true&&<>
 {panel==="dashboard"&&has("directory.read")&&data.counts!==undefined&&<><div className="welcome-banner admin-welcome"><h2>Platform overview</h2><p>Manage schools, subscriptions and authorized administrators.</p></div>
<div className="card-grid">{["PENDING","ACTIVE","SUSPENDED","ARCHIVED"].map(s=><StatCard key={s} label={s.toLowerCase()+" schools"} value={txt(obj(data.counts)[s]??0)}/>)}</div>
<section className="panel grid gap-3"><h2 className="font-bold">School directory</h2><ActionButton onClick={()=>navigate("platform:schools")} disabled={busy}>Open school directory</ActionButton>{has("directory.write")&&<ActionButton tone="outline" onClick={()=>navigate("platform:create")} disabled={busy}>Register school</ActionButton>}</section></>}
{panel==="create"&&has("directory.read")&&has("directory.write")&&<div key={formVersion}>
{has("directory.write")&&<Form title="Create school and start 30-day trial" busy={busy} button="Create school" submit={f=>change({...platformForm(f,"platform.create"),code:get(f,"code"),name:get(f,"name"),region:get(f,"region")})}><Field name="code" label="School code (lowercase)" maxLength={48} pattern="[a-z0-9]+(-[a-z0-9]+)*" minLength={3} required/><Field name="name" label="School name" maxLength={200} required/><Field name="region" label="Region" maxLength={100}/><Select name="tier" label="Selected plan" list={options(tiers)}/><Select name="slab" label="Student slab" list={options(slabs)}/><Select name="cycle" label="Billing cycle" list={options(cycles)}/></Form>}</div>}
{["schools","subscription","features","schoolinvites"].includes(panel)&&has("directory.read")&&<>
    <section className="panel grid gap-3"><h2 className="font-bold">{panel==="schools"?"School directory":"Select a school to manage "+(panel==="schoolinvites"?"invitations":panel)}</h2><p className="text-muted">Search the full school directory here; table filters apply to the current server batch.</p><div className="admin-form-grid"><Field label="Search school or code" value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/><Select name="statusFilter" label="Status filter" list={[{value:"",label:"All statuses"},...options(["PENDING","ACTIVE","SUSPENDED","ARCHIVED"])]} initial={status} onChange={setStatus} required={false}/><div className="self-end"><ActionButton disabled={busy} onClick={()=>void run(async()=>{setTarget("");setDetails({});await loadPlatform(0);})}>Search</ActionButton></div></div>
    <Table data={rows(data.schools)} columns={[{key:"school_code",label:"Code"},{key:"name",label:"School"},{key:"region",label:"Region"},{key:"status",label:"Status"}]} action={r=><ActionButton tone="outline" disabled={busy} onClick={()=>void run(()=>loadDetail(txt(r.school_id),panel==="schoolinvites"?"users":panel==="schools"?"registry":panel))}>Open</ActionButton>}/>
    <Pager offset={offset} count={rows(data.schools).length} limit={25} busy={busy} go={page=>void run(async()=>{setTarget("");setDetails({});await loadPlatform(page);})}/></section></>}
{panel==="detail"&&selected&&<section className="grid gap-3"><div className="panel admin-detail-heading"><ActionButton tone="outline" disabled={busy} onClick={()=>navigate("platform:schools")}>Back to schools</ActionButton><span className="badge" data-tone={selected.status==="ACTIVE"?"success":"info"}>{txt(selected.status)}</span><span>{txt(selected.school_code)}</span></div><div className="admin-tabs" role="group" aria-label="School details">{[["registry","Registry & lifecycle"],["subscription","Subscription"],["features","Features"],...(has("invitations.write")?[["users","Administrators & invitations"]]:[])].map(([id,label])=><button key={id} type="button" aria-pressed={detailTab===id} disabled={busy} className="outline-button" onClick={()=>setDetailTab(id??"registry")}>{label}</button>)}</div>
{detailTab==="registry"&&<><section className="panel"><h2 className="font-bold">Registry</h2><p>{txt(selected.name)} · {txt(selected.region)||"Region not set"}</p></section>
{has("directory.write")&&selected.status!=="ARCHIVED"&&<Form key={"edit"+target+txt(selected.version)} title="School registry details" busy={busy} submit={f=>change({action:"platform.edit",schoolId:target,name:get(f,"name"),region:get(f,"region"),version:num(selected.version)})}><Field label="School name" name="name" maxLength={200} required defaultValue={txt(selected.name)}/><Field name="region" label="Region" maxLength={100} defaultValue={txt(selected.region)}/></Form>}
{has("directory.write")&&selected.status!=="ARCHIVED"&&<Form key={txt(selected.version)} title="School lifecycle" busy={busy} submit={f=>{if(window.confirm("Change school status to "+get(f,"status")+"?"))change({action:"platform.status",schoolId:target,status:get(f,"status"),version:num(selected.version)});}}><Select name="status" label="New status" list={[{value:"",label:"Choose new status"},...options(txt(selected.status)==="PENDING"?["ACTIVE","ARCHIVED"]:txt(selected.status)==="ACTIVE"?["SUSPENDED","ARCHIVED"]:txt(selected.status)==="SUSPENDED"?["ACTIVE","ARCHIVED"]:[])]} required/></Form>}</>}
{detailTab==="subscription"&&<><section className="panel grid gap-2"><h2 className="font-bold">Current subscription</h2><p>{txt(subscription.tier)||"Not assigned"} · {slabLabel(txt(subscription.slab))} · {txt(subscription.status)}</p><p>Trial ends: {formatDate(subscription.trial_ends_at)}</p></section>
{has("plans.write")&&selected.status!=="ARCHIVED"&&subscription.status!=="CANCELLED"&&Boolean(subscription.version)&&<Form key={target+txt(subscription.version)} title="Subscription and student capacity" busy={busy} submit={f=>{if(get(f,"status")!=="CANCELLED"||window.confirm("Cancel this subscription? This cannot be reversed in this interface."))change({...platformForm(f,"platform.subscription"),schoolId:target,status:get(f,"status"),version:num(subscription.version)});}}><Select name="tier" label="Plan" list={options(tiers)} initial={txt(subscription.tier)}/><Select name="slab" label="Slab" list={options(slabs)} initial={txt(subscription.slab)}/><Select name="cycle" label="Billing cycle" list={options(cycles)} initial={txt(subscription.billing_cycle)}/><Select name="status" label="Subscription status" list={options(["TRIAL","ACTIVE","PAUSED","CANCELLED"])} initial={txt(subscription.status)}/><p>Trial ends: {formatDate(subscription.trial_ends_at)}</p></Form>}</>}
{detailTab==="features"&&<>
{has("plans.write")&&selected.status!=="ARCHIVED"&&<Form title="Module overrides" busy={busy} submit={f=>change({action:"platform.feature",schoolId:target,feature:get(f,"feature"),enabled:get(f,"enabled")==="true"})}><Select name="feature" label="Module" list={options(featureNames)}/><Select name="enabled" label="Setting" list={[{value:"true",label:"Enabled"},{value:"false",label:"Disabled"}]}/></Form>}
<section className="panel"><h2 className="font-bold">Effective entitlements</h2><Table data={Object.entries(obj(details.entitlements)).map(([feature,enabled])=>({feature,enabled}))} columns={[{key:"feature",label:"Module"},{key:"enabled",label:"Entitled"}]}/><h2 className="font-bold mt-3">Recorded feature overrides</h2><Table data={rows(details.features)} columns={[{key:"feature",label:"Module"},{key:"enabled",label:"Enabled"}]}/></section></>}
{detailTab==="users"&&has("invitations.write")&&<div className="grid gap-3" key={formVersion}>
     {has("invitations.write")&&["ACTIVE","PENDING"].includes(txt(selected.status))&&<Form title="Invite school administrator" busy={busy} button="Create invitation" submit={f=>change({action:"platform.invite",schoolId:target,email:get(f,"email").toLowerCase()})}><Field name="email" label="Provisioned synthetic member email" type="email" maxLength={254} required/></Form>}
     {has("invitations.write")&&<section className="panel"><h2 className="font-bold">School administrators</h2><Table data={rows(details.administrators)} columns={[{key:"display_name",label:"Name"},{key:"status",label:"Membership status"}]} action={r=>["ACTIVE","SUSPENDED"].includes(txt(r.status))?<ActionButton tone="outline" disabled={busy} onClick={()=>{if(window.confirm("Change this school's administrator membership?"))change({action:"platform.admin_member_status",schoolId:target,id:r.user_id,status:r.status==="ACTIVE"?"SUSPENDED":"ACTIVE",version:num(r.version)});}}>{r.status==="ACTIVE"?"Suspend":"Reactivate"}</ActionButton>:null}/></section>}
     {has("invitations.write")&&<section className="panel"><h2 className="font-bold">Invitations</h2>{inviteTable(rows(details.invitations),true)}</section>}</div>}</section>}
{panel==="admins"&&has("administrators.manage")&&<>
{has("administrators.manage")&&<section className="panel grid gap-2"><h2 className="font-bold">Platform administrators</h2><ActionButton tone="outline" disabled={busy} onClick={()=>void run(()=>loadAdmins(adminOffset))}>Refresh administrators</ActionButton><Table data={admins} columns={[{key:"display_name",label:"Name"},{key:"status",label:"Status"},{key:"permissions",label:"Permissions"}]}/>
{admins.length>0&&<Form title="Grant or revoke permission" busy={busy} submit={f=>change({action:"platform.grant",id:get(f,"id"),permission:get(f,"permission"),enabled:get(f,"enabled")==="true"})}><Select name="id" label="Administrator" list={choices(admins.filter(a=>a.status==="ACTIVE"),"user_id","display_name")}/><Select name="permission" label="Permission" list={options(["directory.read","directory.write","plans.write","invitations.write","audit.read","administrators.manage"])}/><Select name="enabled" label="Operation" list={[{value:"true",label:"Grant"},{value:"false",label:"Revoke"}]}/></Form>}<Pager offset={adminOffset} count={admins.length} limit={100} busy={busy} go={p=>void run(()=>loadAdmins(p))}/></section>}</>}
{panel==="pricing"&&has("directory.read")&&<>
<section className="panel grid gap-2"><h2 className="font-bold">Plan pricing catalogue</h2><p className="text-muted">Prices are unapproved until entered. This records configuration only; no charge, invoice or payment is generated.</p><Table data={prices} columns={[{key:"tier",label:"Plan"},{key:"slab",label:"Slab"},{key:"student_cap",label:"Student capacity"},{key:"monthly_paise",label:"Monthly price (INR)"}]} action={has("plans.write")?r=><ActionButton tone="outline" disabled={busy} onClick={()=>{setPriceKey(txt(r.tier)+":"+txt(r.slab));setDialog(true);}}>Edit</ActionButton>:undefined}/></section>
<Drawer id="admin-price" edge="right" title="Edit monthly price" open={dialog&&Boolean(price)} onClose={()=>{setDialog(false);setPriceKey("");}}>{price&&has("plans.write")&&<Form key={priceKey+txt(price.version)} title={priceKey} busy={busy} submit={f=>void run(async()=>mutation({action:"platform.price",tier:price.tier,slab:price.slab,monthlyPaise:rupeesToPaise(get(f,"price")),version:num(price.version)}))}><Field type="number" name="price" label="Monthly price in INR (blank = not set)" min={0} max={21474836.47} step={0.01} defaultValue={price.monthly_paise===null?"":(num(price.monthly_paise)/100).toFixed(2)}/>{error&&<Alert tone="danger">{error}</Alert>}</Form>}</Drawer></>}
</>}
{mode==="school"&&access.mfa===true&&schoolAccess!=="none"&&Boolean(data.school)&&<>
{panel==="dashboard"&&<>
<div className="card-grid"><StatCard label="School" value={txt(obj(data.school).name)}/><StatCard label="Setup records" value={txt(data.totalItems)}/><StatCard label="Plan" value={txt(obj(data.subscription).tier)||"Not assigned"}/><StatCard label="Subscription status" value={txt(obj(data.subscription).status)||"Not assigned"}/></div>
 <section className="panel grid gap-3"><h2 className="font-bold">Onboarding checklist</h2>{onboarding(data).filter((_,i)=>schoolAccess==="manage"||i!==3).map(step=><div className="admin-check" key={step.label}><span>{step.label}</span><span className="badge" data-tone={step.done?"success":"warning"}>{step.done?"Complete":"Not yet confirmed"}</span></div>)}{items.length<num(data.totalItems)&&<p className="text-muted">Academic progress is based on loaded master records. Open a master page to load more.</p>}{schoolAccess==="manage"&&members.length===100&&<p className="text-muted">Staff completion reflects the loaded member batch.</p>}</section></>}
 {panel==="profile"&&<><section className="panel grid gap-2"><h2 className="font-bold">School profile</h2><p>{txt(obj(data.school).name)}</p><p>{txt(profile.board)||"Board not set"} · {txt(profile.udise_code)||"UDISE not set"}</p><p>{txt(profile.address)||"Address not set"}</p><p>Brand accent: {txt(profile.primary_color)||"Default"}</p></section>
{data.manage===true&&<Form key={txt(profile.version)} title="School profile and branding" busy={busy} submit={f=>change({action:"school.profile",board:get(f,"board"),udise:get(f,"udise"),address:get(f,"address"),color:get(f,"color"),version:num(profile.version)})}><Field name="board" label="Board" defaultValue={txt(profile.board)} maxLength={80}/><Field name="udise" label="UDISE code (synthetic)" defaultValue={txt(profile.udise_code)} maxLength={32}/><Field name="address" label="School address (synthetic)" defaultValue={txt(profile.address)} maxLength={400}/><Field name="color" label="Brand accent" type="color" defaultValue={txt(profile.primary_color)||"#3D5EE1"}/></Form>}</>}

 {panel==="subscription"&&<><section className="panel grid gap-3"><h2 className="font-bold">Current subscription</h2><p>{txt(obj(data.subscription).tier)||"Not assigned"} · {slabLabel(txt(obj(data.subscription).slab))} · {txt(obj(data.subscription).status)}</p><p>Billing cycle: {txt(obj(data.subscription).billing_cycle)||"—"} · Trial ends: {formatDate(obj(data.subscription).trial_ends_at)}</p><p className="text-muted">Configuration only; no payment or invoice processing.</p></section><section className="panel"><h2 className="font-bold">Effective entitlements</h2><Table data={Object.entries(obj(data.entitlements)).map(([feature,enabled])=>({feature,enabled}))} columns={[{key:"feature",label:"Module"},{key:"enabled",label:"Entitled"}]}/></section></>}
 {isMaster&&<section className="panel grid gap-3"><div className="admin-section-heading"><h2 className="font-bold">{masterNames[kind]}</h2>{data.manage===true&&<ActionButton disabled={busy} onClick={()=>{setEdit(null);setDialog(true);}}>Add record</ActionButton>}</div>
 {items.length<num(data.totalItems)&&<Alert>Showing {items.length} of {num(data.totalItems)} master records. Search and sorting apply to loaded records. <ActionButton tone="outline" disabled={busy||items.length>=1000} onClick={()=>void run(()=>loadSchool(memberOffset,Math.min(1000,Math.ceil(items.length/100)*100+100)))}>Load more masters</ActionButton>{items.length>=1000&&" Pilot view limit reached; server-side master filtering is a pending scale enhancement."}</Alert>}
 <Table data={masterRows(items,kind)} columns={[{key:"label",label:"Name"},...(kind==="SECTION"||kind==="TERM"?[{key:"parent_name",label:kind==="SECTION"?"Class":"Academic year"}]:[]),...(kind==="BRANCH"?[{key:"address",label:"Branch address"}]:[]),...(kind==="YEAR"||kind==="TERM"?[{key:"starts_on",label:"Start date"},{key:"ends_on",label:"End date"}]:[]),{key:"archived",label:"Status"}]} action={data.manage===true?r=>!r.archived?<div className="flex gap-1 flex-wrap"><ActionButton tone="outline" disabled={busy} onClick={()=>{setEdit(r);setDialog(true);}}>Edit</ActionButton><ActionButton tone="outline" disabled={busy} onClick={()=>{if(window.confirm("Archive "+txt(r.label)+"?"))change({action:"school.archive_item",id:r.item_id,version:num(r.version)});}}>Archive</ActionButton></div>:null:undefined}/>
 <Drawer id="admin-master" edge="right" title={edit?"Edit record":"Add record"} open={dialog} onClose={()=>{setDialog(false);setEdit(null);}}>
 {dialog&&data.manage===true&&<Form key={txt(edit?.item_id)+kind+formVersion} title={masterNames[kind]} busy={busy} submit={f=>change({action:"school.item",id:edit?.item_id??null,version:num(edit?.version),kind,parentId:edit?.parent_id??(get(f,"parent")||null),label:get(f,"label"),address:kind==="BRANCH"?get(f,"address"):"",startsOn:get(f,"start")||null,endsOn:get(f,"end")||null})}>
 <Field name="label" label="Name" maxLength={120} defaultValue={txt(edit?.label)} required/>
 {kind==="BRANCH"&&<Field name="address" label="Branch address" maxLength={400} defaultValue={txt(edit?.address)}/>}
 {(kind==="TERM"||kind==="SECTION")&&(edit?<p>Parent: {parentName(edit,items)} (cannot be changed)</p>:<Select name="parent" label={kind==="TERM"?"Academic year":"Class"} list={[{value:"",label:"Choose existing parent"},...choices(items.filter(x=>x.kind===(kind==="TERM"?"YEAR":"CLASS")&&!x.archived),"item_id","label")]}/>)}
 {(kind==="YEAR"||kind==="TERM")&&<><Field name="start" type="date" label="Start date" required defaultValue={txt(edit?.starts_on)}/><Field name="end" type="date" label="End date" required defaultValue={txt(edit?.ends_on)}/></>}
 {error&&<Alert tone="danger">{error}</Alert>}
 </Form>}</Drawer></section>}
 {panel==="members"&&data.manage===true&&<div className="grid gap-3" key={formVersion}>
     <Form title="Invite school user" busy={busy} button="Create invitation" submit={f=>change({action:"school.invite",email:get(f,"email").toLowerCase(),role:get(f,"role")})}><Field name="email" type="email" label="Provisioned synthetic member email" required maxLength={254}/><Select name="role" label="Role" list={options(roles)}/></Form>
     <section className="panel"><h2 className="font-bold">School invitations</h2>{inviteTable(rows(data.invitations),false)}</section>
     <section className="panel grid gap-2"><h2 className="font-bold">School membership directory</h2><Table data={members} columns={[{key:"display_name",label:"Name"},{key:"status",label:"Status"},{key:"roles",label:"Roles"}]} action={r=>Array.isArray(r.roles)&&!r.roles.includes("SCHOOL_ADMIN")&&!r.roles.includes("MANAGEMENT")&&["ACTIVE","SUSPENDED"].includes(txt(r.status))?<ActionButton tone="outline" disabled={busy} onClick={()=>{if(window.confirm("Change this member’s school access?"))change({action:"school.member_status",id:r.user_id,status:r.status==="ACTIVE"?"SUSPENDED":"ACTIVE",version:num(r.version)});}}>{r.status==="ACTIVE"?"Suspend":"Reactivate"}</ActionButton>:null}/><Pager offset={memberOffset} count={members.length} limit={100} busy={busy} go={p=>void run(()=>loadSchool(p,Math.max(100,items.length)))}/></section></div>}
{panel==="roles"&&data.manage===true&&<div className="grid gap-3" key={formVersion}>
<Form title="Custom setup viewer role" busy={busy} submit={f=>change({action:"school.custom_role",label:get(f,"label")})}><Field name="label" label="Role name" required maxLength={80}/><p>Reviewed permission: setup.read only.</p></Form>
<Form title="Assign or revoke custom role" busy={busy} submit={f=>change({action:"school.assign_role",roleId:get(f,"roleId"),id:get(f,"id"),enabled:get(f,"enabled")==="true"})}><Select name="roleId" label="Role" list={[{value:"",label:"Choose role"},...choices(rows(data.roles),"role_id","label")]}/><Select name="id" label="Member" list={[{value:"",label:"Choose member"},...members.filter(r=>r.status==="ACTIVE").map(r=>({value:txt(r.user_id),label:memberLabel(r)}))]}/><Select name="enabled" label="Operation" list={[{value:"true",label:"Assign"},{value:"false",label:"Revoke"}]}/></Form>
<section className="panel grid gap-2"><h2 className="font-bold">Custom roles and assignments</h2><Table data={rows(data.roles)} columns={[{key:"label",label:"Role"},{key:"permission",label:"Permission"}]}/><Table data={rows(data.assignments).map(r=>({...r,role_name:nameFor(rows(data.roles),"role_id",r.role_id,"label"),member_name:nameFor(members,"user_id",r.user_id,"display_name")}))} columns={[{key:"role_name",label:"Role"},{key:"member_name",label:"Member"}]}/><Pager offset={memberOffset} count={members.length} limit={100} busy={busy} go={p=>void run(()=>loadSchool(p,Math.max(100,items.length)))}/></section></div>}
</>}
{panel==="audit"&&((mode==="platform"&&has("audit.read"))||(mode==="school"&&data.manage===true))&&<section className="panel grid gap-2"><div className="admin-section-heading"><h2 className="font-bold">Administration audit</h2><ActionButton tone="outline" disabled={busy} onClick={()=>void run(()=>loadAudit(mode,0))}>Refresh audit</ActionButton></div><Table data={audit.map(r=>({...r,actor_name:nameFor(mode==="school"?members:admins,"user_id",r.actor_id,"display_name"),target_name:mode==="school"?(txt(items.find(x=>x.item_id===r.target_id)?.label)||txt(members.find(x=>x.user_id===r.target_id)?.display_name)||txt(rows(data.roles).find(x=>x.role_id===r.target_id)?.label)||txt(r.target_id)||"—"):txt(r.target_id)||"—"}))} columns={[{key:"created_at",label:"Date"},{key:"actor_name",label:"Actor"},{key:"action",label:"Action"},{key:"target_name",label:"Target"}]}/><Pager offset={auditOffset} count={audit.length} limit={50} busy={busy} go={p=>void run(()=>loadAudit(mode,p))}/></section>}
 {mode==="school"&&!data.school&&!busy&&!error&&<EmptyState title="Select an authorized school"/>}
 </div></AdministrationShell>;
}
