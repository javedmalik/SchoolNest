import { test } from "node:test";
import assert from "node:assert/strict";
import { readContext,canManage } from "../src/lib/session-client.ts";
test("workspace access only uses server-confirmed scoped permissions",()=>{
 const ctx=readContext({signedIn:true,schools:[{schoolId:"test"}],schoolId:"test",permissions:["school.read"]});
 assert.equal(canManage(ctx),false);
 assert.equal(canManage({...ctx,permissions:["school.read","school.manage"]}),true);
 assert.equal(canManage({...ctx,schoolId:null,permissions:["school.read","school.manage"]}),false);
});
test("workspace rejects malformed context",()=>{
 assert.throws(()=>readContext({signedIn:false,schools:[],schoolId:null,permissions:[]}));
 assert.throws(()=>readContext({signedIn:true,schools:[],schoolId:1,permissions:[]}));
 assert.throws(()=>readContext({signedIn:true,schools:[{}],schoolId:null,permissions:[]}));
});
