"use client";
import { useRef, useState, type FormEvent } from "react";
import { IconSchool, IconMoon, IconSun } from "@tabler/icons-react";
import { usePreviewTheme } from "../../components/theme-controls";
import { ActionButton, Alert, Field, SelectField } from "../../components/controls";
import { sessionRequest } from "../../lib/session-client";

type Step="password"|"phone"|"reset"|"mfa"|"otp"|"resetCode";
export default function SignIn(){
  const [step,setStep]=useState<Step>("password"),[kind,setKind]=useState("EMAIL"),[value,setValue]=useState(""),[password,setPassword]=useState(""),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const lock=useRef(false);
  const {effectiveMode,update}=usePreviewTheme();
  function change(next:Step){setStep(next);setError("");setNotice("");setPassword("");setCode("");setValue("");}
  async function submit(e:FormEvent){e.preventDefault();if(lock.current)return; lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      const normalized=kind==="EMAIL"?value.trim().toLowerCase():value.trim();
      let result:Record<string,unknown>;
      if(step==="password") result=await sessionRequest({action:"login",kind,value:normalized,password});
      else if(step==="phone") result=await sessionRequest({action:"otpRequest",phone:value.trim()});
      else if(step==="reset") result=await sessionRequest({action:"resetRequest",kind,value:normalized});
      else result=await sessionRequest({action:"verify",code,...(step==="resetCode"?{password}:{})});
      setPassword("");setCode("");
      if(result.signedIn===true){window.location.replace("/workspace");return;}
      if(result.verification==="mfa")setStep("mfa");
      else if(result.verification==="otp")setStep("otp");
      else if(result.verification==="reset")setStep("resetCode");
      else if(result.changed===true){change("password");setNotice("Password changed. Sign in again.");}
      else throw new Error("Unexpected response.");
    }catch(e){setError(e instanceof Error?e.message:"Request failed.");}
    finally{lock.current=false;setBusy(false);}
  }
  async function cancel(){if(lock.current)return;lock.current=true;setBusy(true);try{await sessionRequest({action:"cancel"});change("password");}catch(e){setError(e instanceof Error?e.message:"Retry cancellation.");}finally{lock.current=false;setBusy(false);}}
  const verify=step==="otp"||step==="mfa"||step==="resetCode";
  const titles:Record<Step,string>={password:"Sign in",phone:"Sign in with phone OTP",reset:"Forgot password",otp:"Verify phone code",mfa:"Two-factor verification",resetCode:"Reset password"};
  return <div className="auth-layout"><div className="auth-brand-side"><div className="brand"><span className="brand-mark"><IconSchool size={26}/></span>School Nest</div><div><h1>School operations, connected.</h1><p>One secure workspace for schools and their people.</p></div><span>School Nest · Test environment</span></div>
  <div className="auth-main"><button type="button" className="icon-button auth-mode" aria-label="Toggle day or night mode" onClick={()=>update({mode:effectiveMode==="dark"?"light":"dark"})}>{effectiveMode==="dark"?<IconSun/>:<IconMoon/>}</button>
    <section className="auth-card panel"><h1 className="text-2xl font-bold">{titles[step]}</h1><p className="text-muted mb-3">Synthetic schoolnest_test accounts only. Never use real student or staff details.</p>
    {error&&<Alert tone="danger">{error}</Alert>}{notice&&<Alert tone="success">{notice}</Alert>}
    <form className="grid gap-3" onSubmit={submit}>
      {!verify&&step!=="phone"&&<SelectField label="Sign-in identity" value={kind} onChange={v=>{setKind(v);setValue("");}} options={[{value:"EMAIL",label:"Email"},{value:"PHONE",label:"Phone (E.164)"}]}/>}
      {!verify&&<Field label={step==="phone"||kind==="PHONE"?"Phone number (+country code)":"Email address"} type={step==="phone"||kind==="PHONE"?"tel":"email"} value={value} onChange={e=>setValue(e.target.value)} required autoComplete="username" maxLength={254}/>}
      {verify&&<Field label={step==="mfa"?"Authenticator or recovery code":"Six-digit verification code"} value={code} onChange={e=>setCode(e.target.value)} required autoComplete="one-time-code" inputMode={step==="mfa"?"text":"numeric"} maxLength={step==="mfa"?43:6}/>}
      {(step==="password"||step==="resetCode")&&<Field label={step==="resetCode"?"New password (at least 15 characters)":"Password"} type="password" required value={password} onChange={e=>setPassword(e.target.value)} autoComplete={step==="resetCode"?"new-password":"current-password"} minLength={step==="resetCode"?15:1} maxLength={512}/>}
      <ActionButton type="submit" busy={busy}>{step==="password"?"Sign in":step==="resetCode"?"Change password":verify?"Verify":"Request code"}</ActionButton>
    </form>
    <div className="auth-links">{step==="password"?<><button disabled={busy} onClick={()=>change("phone")}>Use phone OTP</button><button disabled={busy} onClick={()=>change("reset")}>Forgot password?</button></>:<button disabled={busy} onClick={()=>verify?void cancel():change("password")}>Back to sign in</button>}</div>
    <a className="text-primary" href="/">Return to synthetic design preview</a></section></div></div>;
}
