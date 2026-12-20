import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
const source = fs.readFileSync(new URL("../../cloud.html", import.meta.url), "utf8");
const start=source.indexOf("let reminderSaving=false;");
const end=source.indexOf("function today(){",start);
assert.ok(start>=0 && end>start);
const fragment=source.slice(start,end);
const id="aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function setup({rows=[],loadError=false,saveError=false}={}){
  class Element {
    constructor(){this.textContent="";this.value="";this.disabled=false;this.children=[];this.hidden=true;this.classList={
      add:n=>{if(n==="hidden")this.hidden=true},remove:n=>{if(n==="hidden")this.hidden=false}};}
    replaceChildren(){this.children=[];}
    appendChild(child){this.children.push(child);}
  }
  const els=new Map();
  const $=key=>{if(!els.has(key))els.set(key,new Element());return els.get(key);};
  const calls=[];
  const api=async (method,path,body)=>{
    calls.push({method,path,body});
    if(method==="GET"){if(loadError)throw Error("missing table");return rows}
    if(saveError)throw Error("connection failed");
    return [{enabled:body.p_enabled,time_zone:body.p_time_zone}];
  };
  const context=vm.createContext({$,api,auth:{user:{id}},document:{createElement:()=>new Element()},Intl});
  vm.runInContext(fragment,context);
  return {$,calls,load:()=>vm.runInContext("loadReminderSettings()",context),save:()=>$("reminder-form").onsubmit({preventDefault(){}})};
}
test("missing database leaves optional panel hidden",async()=>{
  const x=setup({loadError:true});await x.load();assert.equal(x.$("daily-reminders").hidden,true);
});
test("first visit starts off and saves on only after user action",async()=>{
  const x=setup();await x.load();assert.equal(x.$("daily-reminders").hidden,false);
  assert.equal(x.$("reminder-enabled").value,"off");assert.equal(x.calls.length,1);
  x.$("reminder-enabled").value="on";x.$("reminder-zone").value="America/Chicago";await x.save();
  assert.equal(x.calls[1].method,"POST");assert.equal(x.calls[1].body.p_enabled,true);
  assert.match(x.$("reminder-result").textContent,/Saved: daily reminders on/);
});
test("existing preference is shown and can be disabled",async()=>{
  const x=setup({rows:[{enabled:true,time_zone:"America/New_York"}]});await x.load();
  assert.equal(x.$("reminder-enabled").value,"on");assert.equal(x.$("reminder-zone").value,"America/New_York");
  x.$("reminder-enabled").value="off";await x.save();
  assert.equal(x.calls[1].body.p_enabled,false);assert.match(x.$("reminder-result").textContent,/Saved: daily reminders off/);
});
test("failed save not reported as done",async()=>{
  const x=setup({saveError:true});await x.load();await x.save();
  assert.match(x.$("reminder-result").textContent,/Could not confirm the save/);
  assert.equal(x.$("reminder-save").disabled,false);
});
