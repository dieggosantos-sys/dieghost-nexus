import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

function pathResolve(...parts) {
  return path.resolve(...parts);
}

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
const read=relative=>fs.readFileSync(path.join(root,relative),"utf8");

test("Firebase and Firestore deployment configuration references real project files",()=>{
 const firebase=JSON.parse(read("firebase.json"));
 const firestore=firebase.firestore;
 assert.ok(firestore);
 assert.ok(fs.existsSync(path.join(root,firestore.rules||"firestore.rules")));
 assert.ok(fs.existsSync(path.join(root,firestore.indexes||"firestore.indexes.json")));
 assert.ok(fs.existsSync(path.join(root,firebase.storage?.rules||"storage.rules")));
 const functions=Array.isArray(firebase.functions)?firebase.functions:[firebase.functions];
 for(const entry of functions.filter(Boolean)){
  assert.ok(fs.existsSync(path.join(root,entry.source,"package.json")));
 }
 assert.ok(firebase.emulators?.firestore?.port);
});

test("Firestore composite indexes are valid and do not contain duplicate definitions",()=>{
 const config=JSON.parse(read("firestore.indexes.json"));
 assert.ok(Array.isArray(config.indexes));
 const keys=config.indexes.map(index=>[
  index.collectionGroup,
  index.queryScope,
  index.fields.map(field=>`${field.fieldPath}:${field.order||field.arrayConfig||""}`).join(",")
 ].join("|"));
 assert.equal(new Set(keys).size,keys.length,"Duplicate Firestore index definition found.");
 const campaignFilesIndex=config.indexes.find(index=>
  index.collectionGroup==="files"
  && index.queryScope==="COLLECTION"
  && index.fields.map(field=>field.fieldPath).join(",")==="visibility,status"
 );
 assert.ok(campaignFilesIndex,"Campaign file visibility/status index is missing.");
 for(const index of config.indexes){
  assert.ok(index.collectionGroup);
  assert.ok(index.fields.length>=2);
  for(const field of index.fields){
   assert.ok(field.fieldPath);
   assert.ok(field.order||field.arrayConfig);
  }
 }
});

test("Dashboard routes point to existing modules and exported mount functions",()=>{
 const dashboard=read("src/dashboard/dashboard.js");
 const routes=[...dashboard.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9_]*):\{path:"([^"]+)",exportName:"([^"]+)"/gm)];
 assert.ok(routes.length>0,"No dashboard routes were detected.");
 const keys=routes.map(match=>match[1]);
 assert.equal(new Set(keys).size,keys.length,"Duplicate dashboard route key detected.");
 for(const [,key,relative,exportName] of routes){
  const absolute=path.resolve(root,"src/dashboard",relative);
  assert.ok(fs.existsSync(absolute),`Route ${key} points to missing file ${relative}.`);
  const module=fs.readFileSync(absolute,"utf8");
  const exported=new RegExp(`export\\s+(?:async\\s+)?(?:function|const|class)\\s+${exportName}\\b`);
  assert.match(module,exported,`Module ${relative} does not export ${exportName}.`);
 }
});

test("Market auction controls are connected to exported transactional callables",()=>{
 const market=read("src/economy/market.js");
 const functions=read("functions/src/index.js");
 for(const [variable,name] of [
  ["createAuctionCall","createCampaignAuction"],
  ["placeBidCall","placeCampaignAuctionBid"],
  ["settleAuctionCall","settleCampaignAuction"]
 ]){
  assert.ok(
   market.includes('const '+variable+'=functions?httpsCallable(functions,"'+name+'")'),
   `Market UI is missing the ${name} callable binding.`
  );
  assert.match(functions,new RegExp("export const "+name+" = onCall"));
 }
 assert.match(market,/offers=\[\],auctions=\[\]/);
});

test("Shop, trade and auction navigation uses the secured market module",()=>{
 const dashboard=read("src/dashboard/dashboard.js");
 const market=read("src/economy/market.js");
 for(const [route,mount] of [
  ["shops","mountMarketShops"],
  ["trading","mountMarketTrading"],
  ["auctions","mountMarketAuctions"]
 ]){
  assert.match(
   dashboard,
   new RegExp(route+':\\{path:"\\.\\./economy/market\\.js",exportName:"'+mount+'"')
  );
  assert.match(market,new RegExp("export const "+mount+"\\s*="));
 }
 for(const section of ["shops","trading","auctions"]){
  assert.ok(
   market.includes('data-market-section="'+section+'"'),
   `Market view ${section} is missing its section marker.`
  );
 }
});

test("Dashboard navigation IDs remain unique",()=>{
 const dashboard=read("src/dashboard/dashboard.js");
 const ids=[...dashboard.matchAll(/\bid:"([^"]+)"\s*,\s*label:/g)].map(match=>match[1]);
 assert.ok(ids.length>0,"No dashboard navigation entries found.");
 assert.equal(new Set(ids).size,ids.length,"Duplicate dashboard navigation ID found.");
});

test("Every dynamic dashboard module exports the configured mount function",()=>{
 const dashboard=read("src/dashboard/dashboard.js");
 const block=dashboard.match(/const MODULES\s*=\s*\{([\s\S]*?)\n\};/);
 assert.ok(block,"Dynamic module configuration is missing.");
 const entries=[...block[1].matchAll(
  /^\s*([A-Za-z][A-Za-z0-9_]*):\s*\{\s*path:\s*"([^"]+)"\s*,\s*exportName:\s*"([^"]+)"/gm
 )];
 assert.ok(entries.length>0,"No dynamic dashboard modules were found.");
 for(const [,id,relativePath,exportName] of entries){
  const absolute=pathResolve(root,"src/dashboard",relativePath);
  assert.ok(fs.existsSync(absolute),`Module file for route "${id}" does not exist: ${relativePath}`);
  const source=fs.readFileSync(absolute,"utf8");
  const escaped=exportName.replace(/[.*+?^{}()|[\]\\]/g,"\\$&");
  const exportPattern=new RegExp(
   "\\bexport\\s+(?:(?:async\\s+)?function|(?:const|let|class))\\s+"+escaped+"\\b"
  );
  assert.match(source,exportPattern,`Route "${id}" is missing export "${exportName}".`);
 }
});

test("Every dashboard destination has a working direct or dynamic mount path",()=>{test("Every dashboard destination has a working direct or dynamic mount path",()=>{
 const dashboard=read("src/dashboard/dashboard.js");
 const navigation=dashboard.match(/const NAVIGATION = \[([\s\S]*?)\n\];/);
 const moduleMap=dashboard.match(/const MODULES = \{([\s\S]*?)\n\};/);
 const directMap=dashboard.match(/const directModules\s*=\s*\{([^}]+)\}/);
 assert.ok(navigation&&moduleMap&&directMap,"Dashboard route declarations are incomplete.");
 const ids=[...navigation[1].matchAll(/id:"([^"]+)"/g)].map(match=>match[1]);
 const dynamic=new Set([...moduleMap[1].matchAll(/^\s*([A-Za-z][A-Za-z0-9_]*):\{/gm)].map(match=>match[1]));
 const direct=new Set([...directMap[1].matchAll(/([A-Za-z][A-Za-z0-9_]*):mount[A-Za-z0-9_]+/g)].map(match=>match[1]));
 const noModule=new Set(["overview"]);
 for(const id of ids){
  assert.ok(noModule.has(id)||dynamic.has(id)||direct.has(id),`Dashboard destination "${id}" has no mount handler.`);
 }
 for(const id of direct){
  assert.ok(ids.includes(id),`Direct dashboard module "${id}" is not navigable.`);
 }
});


test("Sensitive root collections are guarded by explicit Firestore rules",()=>{
 const rules=read("firestore.rules");
 const start=rules.indexOf("match /{collection}/{document=**}");
 const end=rules.indexOf("\n    }\n  }\n}",start);
 assert.ok(start>=0&&end>start,"Generic Firestore catch-all rule was not found.");
 const generic=rules.slice(start,end);
 const helper=generic.match(
  /function dedicatedCollection\(\)\s*\{\s*return collection in \[([\s\S]*?)\];/
 );
 assert.ok(helper,"Generic catch-all is missing the dedicated-collection guard.");
 const excluded=new Set([...helper[1].matchAll(/'([^']+)'/g)].map(match=>match[1]));
 const protectedCollections=[
  "campaigns","campaignInviteLookups","campaignTimeline","campaignJourneys",
  "campaignMaps","campaignTokens","campaignDice","characters","questRewardClaims",
  "auctions","nexusCommunityCatalog","nexusCommunityLibrary","nexusCommunityReports",
  "shops","tradeOffers","factionNetworks","relationshipNetworks","tokens"
 ];
 for(const collectionName of protectedCollections){
  assert.ok(
   excluded.has(collectionName),
   `Generic catch-all is missing the dedicated-rule guard for ${collectionName}.`
  );
 }
});

 
test("Landing page inline module script parses and entry buttons open the correct auth mode",()=>{
 const html=read("index.html");
 const opening='<script type="module">';
 const start=html.indexOf(opening);
 const end=html.indexOf("</script>",start+opening.length);
 assert.ok(start>=0&&end>start,"Inline module script is missing or unclosed.");
 const temporary=path.join(root,".index-inline-check.mjs");
 try{
  fs.writeFileSync(temporary,html.slice(start+opening.length,end));
  const check=spawnSync(process.execPath,["--check",temporary],{encoding:"utf8"});
  assert.equal(check.status,0,check.stderr||check.stdout);
 }finally{
  fs.rmSync(temporary,{force:true});
 }

 const script=html.slice(start+opening.length,end);
 assert.match(script,/openLogin[\s\S]*?openModal\(false\)/);
 assert.match(script,/startButton[\s\S]*?openModal\(true\)/);
 assert.match(script,/showLogin[\s\S]*?openModal\(true\)/);
 assert.match(script,/bottomStart[\s\S]*?openModal\(false\)/);
});
