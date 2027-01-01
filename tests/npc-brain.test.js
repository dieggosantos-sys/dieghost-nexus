import test from "node:test";
import assert from "node:assert/strict";
import {
  advanceNPCBrain,
  buildNPCContext,
  chooseNPCAction,
  createNPCBrain,
  normalizeNPCPersonality,
  normalizeNPCRelationship,
  normalizeNPCGoal,
  recordNPCMemory,
  recallNPCMemories,
  scoreNPCMemory,
  updateNPCRelationship
} from "../src/npcs/npc-brain.js";

function brain(overrides={}) {
 return createNPCBrain({
  npcId:"npc-1",name:"Mira",
  personality:{courage:20,caution:90,empathy:80,curiosity:75,greed:20,loyalty:90,aggression:10},
  goals:[{id:"goal-1",title:"Protect the village",priority:9}],
  relationships:[{id:"rel-1",targetId:"hero-1",trust:80,affection:55,respect:60}],
  memories:[
   {id:"memory-1",text:"The hero saved the village.",tags:["hero-1","rescue"],importance:10,turn:1},
   {id:"memory-2",text:"The secret meeting.",tags:["secret"],importance:9,visibility:"gm",turn:2}
  ],
  ...overrides
 });
}

test("NPC brain normalizes personality, goals, relationships and memories",()=>{
 const result=brain();
 assert.equal(result.personality.traits.courage,20);
 assert.equal(result.goals[0].priority,9);
 assert.equal(result.relationships[0].trust,80);
 assert.equal(result.memories.length,2);
 assert.throws(()=>normalizeNPCPersonality(JSON.parse('{"__proto__":{"polluted":true}}')));
 assert.throws(()=>normalizeNPCGoal({id:"../bad",title:"Bad"}));
 assert.throws(()=>normalizeNPCRelationship({targetId:""}));
});

test("NPC memories decay over time and private memory is hidden from players",()=>{
 const old={id:"old",text:"Old",tags:[],importance:10,turn:0,visibility:"public"};
 const fresh={id:"fresh",text:"Fresh",tags:[],importance:10,turn:40,visibility:"public"};
 assert.ok(scoreNPCMemory(fresh,40)>scoreNPCMemory(old,40));
 const publicMemories=recallNPCMemories(brain(),{viewerRole:"player",turn:2});
 assert.equal(publicMemories.some(item=>item.id==="memory-2"),false);
 const gmMemories=recallNPCMemories(brain(),{viewerRole:"gm",turn:2});
 assert.equal(gmMemories.some(item=>item.id==="memory-2"),true);
});

test("NPC relationship changes are clamped and do not mutate the original brain",()=>{
 const source=brain();
 const updated=updateNPCRelationship(source,{
  targetId:"hero-1",trustDelta:50,fearDelta:-100,suspicionDelta:30
 });
 assert.equal(updated.relationships[0].trust,100);
 assert.equal(updated.relationships[0].fear,-100);
 assert.equal(updated.relationships[0].suspicion,30);
 assert.equal(source.relationships[0].trust,80);
});

test("NPC decision engine selects survival responses under danger and social responses when safe",()=>{
 const fearful=chooseNPCAction(brain(),{threat:95,targetId:"hero-1"},{random:()=>0});
 assert.equal(fearful.action,"flee");
 assert.equal(fearful.emotion,"fearful");
 const friendly=chooseNPCAction(brain(),{threat:0,targetId:"hero-1",tags:["rescue"]},{random:()=>0});
 assert.ok(["help","talk","observe","investigate","negotiate","follow"].includes(friendly.action));
 assert.ok(friendly.memoryIds.includes("memory-1"));
});

test("NPC turn advancement updates stress, alertness and decision trace",()=>{
 const initial=brain();
 const next=advanceNPCBrain(initial,{threat:90,targetId:"hero-1",turn:4});
 assert.equal(next.turn,4);
 assert.ok(next.stress>initial.stress);
 assert.ok(next.alertness>initial.alertness);
 assert.equal(next.lastAction,next.decision.action);
 assert.equal(initial.turn,0);
});

test("NPC context never reveals GM-only memories or secret goals to players",()=>{
 const source=brain({
  goals:[
   {id:"public-goal",title:"Keep peace",secret:false},
   {id:"secret-goal",title:"Hide the artifact",secret:true}
  ]
 });
 const player=buildNPCContext(source,{targetId:"hero-1",viewerRole:"player"});
 const gm=buildNPCContext(source,{targetId:"hero-1",viewerRole:"gm"});
 assert.equal(player.memories.some(item=>item.id==="memory-2"),false);
 assert.equal(player.activeGoals.some(goal=>goal.secret),false);
 assert.equal(gm.memories.some(item=>item.id==="memory-2"),true);
 assert.equal(gm.activeGoals.some(goal=>goal.secret),true);
});
