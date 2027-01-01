import assert from "node:assert/strict";
import { test } from "node:test";
import { mobileTheme } from "../src/theme.ts";
test("mobile appearance resolves system and explicit mode",()=>{
 assert.equal(mobileTheme("system","dark").dark,true);
 assert.equal(mobileTheme("light","dark").dark,false);
 assert.equal(mobileTheme("dark","light").dark,true);
 assert.equal(mobileTheme("light",null).body,14);
});

test("Expo child environment never receives backend credentials",async()=>{
 const {cleanExpoEnvironment}=await import("../scripts/isolated-expo.mjs");
 const clean=cleanExpoEnvironment({PATH:"/bin",SCHOOLNEST_DB_PASSWORD:"test",EXPO_PUBLIC_SECRET:"test",NODE_ENV:"development"});
 assert.equal(clean.PATH,"/bin");
 assert.equal(clean.EXPO_NO_DOTENV,"1");
 assert.equal(clean.SCHOOLNEST_DB_PASSWORD,undefined);
 assert.equal(clean.EXPO_PUBLIC_SECRET,undefined);
});
