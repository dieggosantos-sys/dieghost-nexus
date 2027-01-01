import test from "node:test";
import assert from "node:assert/strict";
import {
  createTimelineEntry,
  filterTimelineEntries,
  getTimelineChapters,
  sortTimelineEntries,
  updateTimelineEntry
} from "../src/timeline/timeline-engine.js";

function entry(overrides={}) {
  return createTimelineEntry({
    id:"event-1",
    campaignId:"campaign-1",
    ownerId:"owner-1",
    createdBy:"gm-1",
    title:"The hidden gate",
    summary:"The party discovers a hidden gate.",
    sequence:10,
    ...overrides
  });
}

test("timeline entry normalizes dates, tags, participants and visibility",()=>{
 const value=entry({
  realTime:"2026-12-31T12:00:00Z",
  tags:["Mystery","mystery","Ancient"],
  participants:["player-1","player-1"],
  visibility:"gm",
  type:"discovery"
 });
 assert.equal(value.realTime,"2026-12-31T12:00:00.000Z");
 assert.deepEqual(value.tags,["mystery","ancient"]);
 assert.deepEqual(value.participants,["player-1"]);
 assert.equal(value.visibility,"gm");
 assert.equal(value.type,"discovery");
});

test("timeline rejects unsafe ids, missing content and invalid order",()=>{
 assert.throws(()=>entry({id:"../secret"}));
 assert.throws(()=>entry({title:"   "}));
 assert.throws(()=>entry({summary:""}));
 assert.throws(()=>entry({sequence:-1}));
 assert.throws(()=>entry({sessionId:"bad/id"}));
});

test("timeline updates preserve immutable ownership and campaign identity",()=>{
 const original=entry();
 const changed=updateTimelineEntry(original,{
  title:"A new title",
  ownerId:"attacker",
  campaignId:"other",
  createdBy:"attacker"
 });
 assert.equal(changed.title,"A new title");
 assert.equal(changed.ownerId,"owner-1");
 assert.equal(changed.campaignId,"campaign-1");
 assert.equal(changed.createdBy,"gm-1");
});

test("timeline sorting and filters are stable and composable",()=>{
 const values=[
  entry({id:"b",sequence:20,type:"battle",chapter:"Chapter 1",tags:["combat"]}),
  entry({id:"a",sequence:10,type:"discovery",chapter:"Chapter 1",tags:["secret"]}),
  entry({id:"c",sequence:30,type:"story",chapter:"Chapter 2",tags:["travel"]})
 ];
 assert.deepEqual(sortTimelineEntries(values).map(item=>item.id),["a","b","c"]);
 assert.deepEqual(sortTimelineEntries(values,{direction:"desc"}).map(item=>item.id),["c","b","a"]);
 assert.deepEqual(filterTimelineEntries(values,{type:"battle"}).map(item=>item.id),["b"]);
 assert.deepEqual(filterTimelineEntries(values,{chapter:"Chapter 1",tag:"secret",query:"hidden"}).map(item=>item.id),["a"]);
});

test("timeline chapter grouping collects entries and preserves pinned state",()=>{
 const values=[
  entry({id:"chapter-1",type:"chapter",title:"Prologue",sequence:1}),
  entry({id:"event-1",type:"battle",title:"First battle",chapter:"Prologue",sequence:2}),
  entry({id:"event-2",type:"discovery",title:"Hidden door",chapter:"Act I",sequence:10,pinned:true})
 ];
 const chapters=getTimelineChapters(values);
 assert.deepEqual(chapters.map(item=>item.title),["Prologue","Act I"]);
 assert.equal(chapters[0].entries.length,2);
 assert.equal(chapters[1].pinned,true);
});
