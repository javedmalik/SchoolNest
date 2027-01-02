import {test} from "node:test";
import assert from "node:assert/strict";
import {formatDate,formatPrice,rupeesToPaise,masterRows,onboarding,memberLabel,parentName,slabLabel,navigationGroups} from "../src/lib/administration-view.ts";

const item=(kind,item_id,label,parent_id=null,archived=false)=>({kind,item_id,label,parent_id,archived});
test("academic class order and section labels use actual parent IDs",()=>{
 const items=[item("CLASS","nine","Class IX"),item("CLASS","six","Class VI"),item("CLASS","ten","Class X"),item("SECTION","b","A","nine"),item("SECTION","a","A","six"),item("SECTION","c","B","six")];
 assert.deepEqual(masterRows(items,"CLASS").map(r=>r.label),["Class VI","Class IX","Class X"]);
 assert.deepEqual(masterRows(items,"SECTION").map(r=>[r.parent_name,r.label]),[["Class VI","A"],["Class VI","B"],["Class IX","A"]]);
 assert.match(parentName({parent_id:"unknown"},items),/Parent not loaded/);
 assert.equal(parentName({},items),"—");
});
test("academic term dates use calendar value and timestamps are displayed in Indian time",()=>{
 assert.match(formatDate("2027-04-01"),/01 Apr 2027/);
 assert.match(formatDate("2027-01-01T20:00:00Z"),/02 Jan 2027/);
 assert.equal(formatDate(null),"—");
});
test("rupees convert to exact integer paise with maximum, null and invalid checks",()=>{
 assert.equal(rupeesToPaise("1200.05"),120005);
 assert.equal(rupeesToPaise("0.1"),10);
 assert.equal(rupeesToPaise(""),null);
 assert.equal(rupeesToPaise("21474836.47"),2147483647);
 for(const v of ["-1","1e2","0.001","21474836.48","NaN","1."])assert.throws(()=>rupeesToPaise(v));
 assert.match(formatPrice(120005),/1,200.05/);
 assert.equal(formatPrice(null),"Not set");assert.match(slabLabel("S1"),/200 students/);
});
test("onboarding never treats branches or school administrator invite as academic or staff completion",()=>{
 const base={school:{school_id:"school"},profile:{version:1,board:"CBSE",address:"Demo"},items:[item("BRANCH","branch","Campus")],members:[{status:"ACTIVE",roles:["SCHOOL_ADMIN"]}],invitations:[{role_code:"SCHOOL_ADMIN",accepted_at:"date"}]};
 assert.deepEqual(onboarding(base).map(x=>x.done),[true,true,false,false]);
 const all=[...base.items,item("YEAR","year","2027"),item("TERM","term","Term 1","year"),item("CLASS","class","Class VI"),item("SECTION","section","A","class"),item("SUBJECT","subject","Hindi")];
 assert.deepEqual(onboarding({...base,items:all,members:[...base.members,{status:"ACTIVE",roles:["TEACHER"]}]}).map(x=>x.done),[true,true,true,true]);
 assert.equal(onboarding({...base,items:all.map(r=>r.kind==="TERM"?{...r,archived:true}:r)})[2].done,false);
 assert.equal(onboarding({...base,items:all,members:[{status:"SUSPENDED",roles:["TEACHER"]}]})[3].done,false);
});
test("member selectors show the supplied built-in role without inventing identity",()=>assert.equal(memberLabel({display_name:"Synthetic member",roles:["TEACHER","SCHOOL_ADMIN"]}),"Synthetic member — TEACHER, SCHOOL ADMIN"));

test("navigation is MFA gated and school viewer cannot see privileged menus",()=>{
 const ids=(access,school)=>navigationGroups(access,school).flatMap(g=>g.items.map(i=>i.id));
 assert.deepEqual(ids({mfa:false,platform:["directory.read","directory.write"]},"manage"),["invitations"]);
 const viewer=ids({mfa:true,platform:[]},"read");
 assert.ok(viewer.includes("school:SECTION"));assert.ok(!viewer.includes("school:roles"));assert.ok(!viewer.includes("school:audit"));
 const admin=ids({mfa:true,platform:[]},"manage");
 assert.ok(admin.includes("school:roles"));assert.ok(!admin.includes("platform:create"));
 const platform=ids({mfa:true,platform:["directory.read","directory.write","audit.read"]},"none");
 assert.ok(platform.includes("platform:create"));assert.ok(platform.includes("platform:audit"));assert.ok(!platform.includes("school:dashboard"));assert.ok(!platform.includes("platform:admins"));
});
