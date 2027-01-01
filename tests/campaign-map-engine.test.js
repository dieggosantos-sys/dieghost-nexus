import test from "node:test";
import assert from "node:assert/strict";
import {
  canMoveCampaignToken,
  mergeCampaignMapCollections,
  moveCampaignToken,
  normalizeCampaignMap,
  normalizeCampaignToken,
  validateCampaignMapPayload
} from "../src/maps/campaign-map-engine.js";

const context={campaignId:"campaign-1",ownerId:"owner-1",createdBy:"gm-1"};

test("campaign map normalizer preserves virtual-table layers, annotations, elements and tokens",()=>{
 const result=normalizeCampaignMap({
  id:"map-1",name:"Old Ruins",width:2400,height:1600,
  layers:[{id:"terrain",name:"Terrain",type:"terrain",visible:true,opacity:0.5,zIndex:1}],
  regions:[{id:"region-1",x:100,y:120,width:400,height:300}],
  points:[{id:"point-1",x:200,y:250,label:"Entrance"}],
  elements:[{id:"element-1",type:"note",x:20,y:30,text:"Hidden clue"}],
  tokens:[{id:"token-1",name:"Aria",x:300,y:400,width:64,height:64}],
  settings:{showGrid:true},grid:{type:"hex"},visibility:"campaign"
 },{...context,id:"map-1"});
 assert.equal(result.map.title,"Old Ruins");
 assert.equal(result.map.layers[0].opacity,0.5);
 assert.equal(result.map.regions.length,1);
 assert.equal(result.map.points.length,1);
 assert.equal(result.map.elements.length,1);
 assert.equal(result.tokens[0].mapId,"map-1");
 assert.equal(result.tokens[0].id,"token-1");
});

test("campaign map payload enforces identity, dimensions, allowed nesting and payload size",()=>{
 assert.equal(validateCampaignMapPayload({
  id:"map-1",name:"Map",width:1000,height:1000
 },{...context,id:"map-1"}).valid,true);
 assert.equal(validateCampaignMapPayload({
  id:"map-1",name:"Map",width:-1,height:1000
 },{...context,id:"map-1"}).valid,false);
 assert.throws(()=>normalizeCampaignMap({
  id:"map-1",name:"Map",width:1000,height:1000,
  settings:JSON.parse('{"__proto__":{"polluted":true}}')
 },{...context,id:"map-1"}));
});

test("token normalization binds the token to an explicit map and campaign",()=>{
 const token=normalizeCampaignToken({
  name:"Goblin",x:60,y:70,width:55,height:55,visibility:"gm"
 },{
  id:"token-1",campaignId:"campaign-1",mapId:"map-1",
  ownerId:"owner-1",createdBy:"gm-1"
 });
 assert.equal(token.campaignId,"campaign-1");
 assert.equal(token.mapId,"map-1");
 assert.equal(token.visibility,"gm");
 assert.equal(token.x,60);
});

test("campaign map merge retains the highest version without mutating input",()=>{
 const old=[{id:"map-1",version:2},{id:"map-2",version:1}];
 const next=[{id:"map-1",version:3},{id:"map-3",version:1}];
 const merged=mergeCampaignMapCollections(old,next);
 assert.deepEqual(merged.map(item=>[item.id,item.version]),[
  ["map-1",3],["map-2",1],["map-3",1]
 ]);
 assert.equal(old[0].version,2);
});


test("shared token movement requires an unlocked token and owner, GM or its creator",()=>{
 const token=normalizeCampaignToken({
  name:"Aria",x:60,y:70,width:55,height:55,locked:false
 },{
  id:"token-1",campaignId:"campaign-1",mapId:"map-1",
  ownerId:"owner-1",createdBy:"player-1"
 });
 assert.equal(canMoveCampaignToken(token,{uid:"player-1",role:"player"}),true);
 assert.equal(canMoveCampaignToken(token,{uid:"player-2",role:"player"}),false);
 assert.equal(canMoveCampaignToken(token,{uid:"gm-1",role:"gm"}),true);
 assert.equal(canMoveCampaignToken(token,{uid:"player-1",role:"spectator"}),false);
 assert.equal(canMoveCampaignToken({...token,locked:true},{uid:"gm-1",role:"gm"}),false);
 assert.deepEqual(
  moveCampaignToken(token,{x:300,y:400},{
   mapWidth:1000,mapHeight:1000,actor:{uid:"gm-1",role:"gm"}
  }).x,
  300
 );
 assert.throws(()=>moveCampaignToken(token,{x:300,y:400},{
  mapWidth:1000,mapHeight:1000,actor:{uid:"player-2",role:"player"}
 }));
 assert.throws(()=>moveCampaignToken(token,{x:1200,y:400},{
  mapWidth:1000,mapHeight:1000,actor:{uid:"gm-1",role:"gm"}
 }));
});
