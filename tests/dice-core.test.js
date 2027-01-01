import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeCampaignDiePreset,
  rollCampaignDiceResult
} from "../functions/src/dice-core.js";

const context={id:"die-1",campaignId:"campaign-1",ownerId:"owner-1",createdBy:"gm-1"};
const preset={
 name:"Fortune Die",
 description:"A weighted campaign die.",
 faces:[
  {id:"low",label:"Low",result:1,weight:5,type:"normal",effect:""},
  {id:"high",label:"High",result:10,weight:1,type:"critical",effect:"Gain a bonus."}
 ]
};

test("custom campaign dice normalize bounded weighted faces and campaign ownership",()=>{
 const die=normalizeCampaignDiePreset(preset,context);
 assert.equal(die.name,"Fortune Die");
 assert.equal(die.totalWeight,6);
 assert.equal(die.faces.length,2);
 assert.equal(die.campaignId,"campaign-1");
 assert.throws(()=>normalizeCampaignDiePreset({...preset,faces:[{result:1,weight:0},{result:2,weight:1}]},context));
 assert.throws(()=>normalizeCampaignDiePreset({...preset,faces:[{result:1,weight:1}]},context));
 assert.throws(()=>normalizeCampaignDiePreset({...preset,faces:[{result:1,weight:1000000},{result:2,weight:1}]},context));
});

test("weighted campaign die uses a server-injected random source and applies modifiers",()=>{
 const die=normalizeCampaignDiePreset(preset,context);
 const result=rollCampaignDiceResult({
  count:2,modifier:3,preset:die
 },{randomInt:limit=>limit-1});
 assert.deepEqual(result.faces,[10,10]);
 assert.equal(result.rawTotal,20);
 assert.equal(result.total,23);
 assert.equal(result.details[0].effect,"Gain a bonus.");
 assert.equal(result.formula,"2×Fortune Die+3");
});

test("standard dice preserve ordinary uniform ranges and d20 critical counters",()=>{
 const result=rollCampaignDiceResult({
  count:3,sides:20,modifier:-2
 },{randomInt:limit=>limit-1});
 assert.deepEqual(result.faces,[20,20,20]);
 assert.equal(result.total,58);
 assert.equal(result.criticalCount,3);
 assert.equal(result.failureCount,0);
 assert.equal(result.formula,"3d20-2");
});

test("dice roll input limits and invalid randomness are rejected",()=>{
 assert.throws(()=>rollCampaignDiceResult({count:101,sides:6},{randomInt:()=>0}));
 assert.throws(()=>rollCampaignDiceResult({count:1,sides:501},{randomInt:()=>0}));
 assert.throws(()=>rollCampaignDiceResult({count:1,sides:6},{randomInt:()=>6}));
 assert.throws(()=>rollCampaignDiceResult({count:1,sides:6},{randomInt:()=>0.5}));
 assert.throws(()=>rollCampaignDiceResult({count:1,sides:6}));
});
