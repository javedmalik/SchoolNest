"use client";
import { useEffect, useRef, useState } from "react";
import { IconSchool, IconMoon, IconSun, IconAdjustments } from "@tabler/icons-react";
import { usePreviewTheme, ThemeControls } from "../../components/theme-controls";
import { Drawer } from "../../components/drawer";
import { ActionButton, Alert, EmptyState, SelectField, Skeleton } from "../../components/controls";
import { sessionRequest, readContext, canManage, SessionError, type SchoolContext } from "../../lib/session-client";
export default function Workspace(){
  const [context,setContext]=useState<SchoolContext|null>(null),[school,setSchool]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(true),[drawer,setDrawer]=useState(false),[visible,setVisible]=useState("overview");
  const lock=useRef(false); const {theme,update,effectiveMode}=usePreviewTheme();
  useEffect(()=>{const c=new AbortController();sessionRequest({action:"context"},c.signal).then(r=>{if(!c.signal.aborted)setContext(readContext(r));}).catch(e=>{if(c.signal.aborted)return;if(e instanceof SessionError&&e.status===401)window.location.replace("/sign-in");else setError(e instanceof Error?e.message:"Service unavailable.");}).finally(()=>{if(!c.signal.aborted)setBusy(false);});return()=>c.abort();},[]);
  async function request(action:string,extra:Record<string,unknown>={}){
    if(lock.current)return;lock.current=true;setBusy(true);setError("");
    try{const result=await sessionRequest({action,...extra});if(action==="logout"){window.location.replace("/sign-in");return;}setContext(readContext(result));setVisible("overview");}
    catch(e){setContext(null);if(e instanceof SessionError&&e.status===401)window.location.replace("/sign-in");else if(action==="logout"){setError("Signed out locally. Server revocation not confirmed. Return to sign in.");}else setError(e instanceof Error?e.message:"Service unavailable.");}
    finally{lock.current=false;setBusy(false);}
  }
  const scoped=context?.schoolId&&context.permissions.includes("school.read");
  return <div className="workspace-test">
    <header className="topbar"><div className="brand"><span className="brand-mark"><IconSchool size={23}/></span>School Nest</div><div className="flex gap-2 items-center"><button className="icon-button" aria-label="Toggle dark mode" onClick={()=>update({mode:effectiveMode==="dark"?"light":"dark"})}>{effectiveMode==="dark"?<IconSun/>:<IconMoon/>}</button><button className="icon-button" aria-label="Theme settings" onClick={()=>setDrawer(true)}><IconAdjustments/></button><ActionButton tone="outline" busy={busy} onClick={()=>void request("logout")}>Sign out</ActionButton></div></header>
    <div className="workspace-grid"><aside className="workspace-sidebar panel"><h2 className="font-bold mb-3">Workspace</h2>
      {scoped&&<><button className="nav-link" aria-current={visible==="overview"?"page":undefined} onClick={()=>setVisible("overview")}>Overview</button>{context&&canManage(context)&&<button className="nav-link" aria-current={visible==="manage"?"page":undefined} onClick={()=>setVisible("manage")}>School management access</button>}<ActionButton tone="outline" busy={busy} onClick={()=>void request("clearSchool")}>Change school</ActionButton></>}
      <a className="nav-link" href="/administration">Administration and invitations</a>
      <a className="nav-link" href="/components">Component library (synthetic)</a>
    </aside><main>
      <h1 className="text-xl font-bold mb-3">{scoped?"Authenticated workspace":"Select a school"}</h1>
      <Alert>Isolated test environment · No live data or business transactions.</Alert>
      {error&&<Alert tone="danger">{error} <a href="/sign-in">Return to sign in</a></Alert>}
      {busy?<Skeleton label="Checking session"/>:context?scoped?<section className="panel mt-4 grid gap-3"><h2 className="font-semibold">{visible==="manage"?"School management permission":"School context verified"}</h2><p className="text-muted">Current school ID</p><p className="break-all font-medium">{context.schoolId}</p><p className="text-muted">Permissions confirmed by the API</p><ul className="grid gap-1">{context.permissions.map(p=><li key={p}>{p}</li>)}</ul><p>No business modules or analytics endpoints are connected yet.</p><ActionButton tone="outline" onClick={()=>void request("context")}>Recheck access</ActionButton></section>:
      <section className="panel mt-4 grid gap-3">{context.schools.length?<><SelectField label="Available authorized school" value={school} onChange={setSchool} options={[{value:"",label:"Choose school"},...context.schools.map(s=>({value:s.schoolId,label:s.schoolId}))]}/><ActionButton disabled={!context.schools.some(s=>s.schoolId===school)} onClick={()=>void request("select",{schoolId:school})}>Continue</ActionButton></>:<EmptyState title="No active school membership">Contact your administrator.</EmptyState>}</section>:<ActionButton onClick={()=>void request("context")}>Retry session check</ActionButton>}
    </main></div>
    <Drawer id="workspace-theme" title="Theme settings" edge="right" open={drawer} onClose={()=>setDrawer(false)}><ThemeControls theme={theme} update={update}/></Drawer>
  </div>;
}
