import test from "node:test";
import assert from "node:assert/strict";
import {
  addJourneyEvent,
  advanceJourney,
  calculateResourceYield,
  calculateTravelLeg,
  createJourney,
  failJourney,
  rollWeightedEncounter,
  startJourney
} from "../src/exploration/exploration-engine.js";

function plannedJourney() {
  return createJourney({
    id:"journey-1",
    campaignId:"campaign-1",
    ownerId:"owner-1",
    createdBy:"gm-1",
    title:"Road to the Old City",
    baseSpeed:20,
    travelHoursPerDay:8,
    suppliesPerDay:2,
    waypoints:[
      {id:"start",name:"Village",distanceFromPrevious:0,terrain:"road"},
      {id:"forest",name:"Forest",distanceFromPrevious:100,terrain:"forest"},
      {id:"city",name:"Old City",distanceFromPrevious:60,terrain:"road"}
    ]
  });
}

test("travel calculations account for pace, terrain, weather, fatigue and supplies",()=>{
 const fast=calculateTravelLeg({
  distance:100,baseSpeed:20,pace:"fast",terrain:"road",weather:"clear",
  travelHoursPerDay:8,suppliesPerDay:2
 });
 const slow=calculateTravelLeg({
  distance:100,baseSpeed:20,pace:"slow",terrain:"mountain",weather:"storm",
  travelHoursPerDay:8,fatigue:0.2,suppliesPerDay:2
 });
 assert.ok(fast.totalDays<slow.totalDays);
 assert.ok(fast.suppliesRequired>=1);
 assert.ok(slow.factors.weather>1);
});

test("journey creation validates route points and calculates totals",()=>{
 const journey=plannedJourney();
 assert.equal(journey.status,"planned");
 assert.equal(journey.waypoints.length,3);
 assert.equal(journey.totalDistance,160);
 assert.ok(journey.estimatedDays>0);
 assert.throws(()=>createJourney({
  id:"bad",campaignId:"campaign-1",ownerId:"owner-1",createdBy:"gm-1",
  title:"Bad route",waypoints:[{id:"only",name:"Only"}]
 }));
});

test("journey lifecycle requires start and tracks distance, time and supplies",()=>{
 const journey=startJourney(plannedJourney(),"start-time");
 assert.equal(journey.status,"travelling");
 const advanced=advanceJourney(journey,{
  distance:100,days:2,suppliesConsumed:4,now:"advance-time"
 });
 assert.equal(advanced.distanceTravelled,100);
 assert.equal(advanced.elapsedDays,2);
 assert.equal(advanced.suppliesConsumed,4);
 assert.equal(advanced.currentWaypointIndex,1);
 const completed=advanceJourney(advanced,{
  distance:60,days:1,suppliesConsumed:2,now:"complete-time"
 });
 assert.equal(completed.status,"completed");
 assert.equal(completed.currentWaypointIndex,2);
 assert.throws(()=>advanceJourney(plannedJourney(),{distance:5}));
});

test("journey event log and failure state are bounded and validated",()=>{
 const journey=startJourney(plannedJourney(),0);
 const withEvent=addJourneyEvent(journey,{
  id:"event-1",type:"encounter",title:"Bandits",description:"A group blocks the road."
 });
 assert.equal(withEvent.events.length,1);
 assert.throws(()=>addJourneyEvent(journey,{id:"bad",title:"",description:"No title"}));
 const failed=failJourney(journey,"The party turned back.",100);
 assert.equal(failed.status,"failed");
 assert.equal(failed.failureReason,"The party turned back.");
});

test("weighted encounters honor weights and reject invalid random sources",()=>{
 const table=[{id:"common",weight:9},{id:"rare",weight:1}];
 assert.equal(rollWeightedEncounter(table,()=>0.1).id,"common");
 assert.equal(rollWeightedEncounter(table,()=>0.95).id,"rare");
 assert.throws(()=>rollWeightedEncounter(table,()=>1));
 assert.throws(()=>rollWeightedEncounter([{id:"bad",weight:0}]));
});

test("resource gathering calculates failure, basic, good and excellent yields",()=>{
 assert.deepEqual(calculateResourceYield({
  baseYield:4,roll:5,skillBonus:0,difficulty:10
 }),{success:false,yield:0,quality:"none",margin:-5});
 assert.equal(calculateResourceYield({
  baseYield:4,roll:10,difficulty:10
 }).quality,"basic");
 assert.equal(calculateResourceYield({
  baseYield:4,roll:20,difficulty:10
 }).quality,"good");
 assert.equal(calculateResourceYield({
  baseYield:4,roll:30,difficulty:10
 }).quality,"excellent");
});
