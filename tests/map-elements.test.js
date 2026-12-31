import test from "node:test";
import assert from "node:assert/strict";
import {addMapElement,updateMapElement,removeMapElement,validateMapElements,duplicateMapElement} from "../src/maps/map-elements.js";
const map={id:"m",dimensions:{width:1000,height:800},elements:[]};
test("creates notes and objects with bounded coordinates and layer ownership",()=>{
 const next=addMapElement(map,{type:"note",name:"Pista",content:"Uma pista",position:{x:2000,y:-5},layerId:"layer_objects"});
 assert.equal(next.elements[0].position.x,1000); assert.equal(next.elements[0].position.y,0);
 assert.equal(next.elements[0].layerId,"layer_objects"); assert.equal(validateMapElements(next).valid,true);
});
test("creates freehand terrain strokes and rejects incomplete strokes",()=>{
 assert.throws(()=>addMapElement(map,{type:"terrain",points:[{x:1,y:2},{x:4,y:5}]}),/três pontos/);
 const next=addMapElement(map,{type:"terrain",points:[{x:-4,y:10},{x:40,y:50},{x:30,y:60}]});
 assert.deepEqual(next.elements[0].points,[{x:0,y:10},{x:40,y:50},{x:30,y:60}]);
});
test("updates and deletes elements immutably",()=>{
 const next=addMapElement(map,{type:"note",content:"A"});
 const changed=updateMapElement(next,next.elements[0].id,{content:"B"});
 assert.equal(next.elements[0].content,"A"); assert.equal(changed.elements[0].content,"B");
 assert.equal(removeMapElement(changed,next.elements[0].id).elements.length,0);
});
test("duplicates elements with independent identities",()=>{
 const next=addMapElement(map,{type:"object",name:"Baú"});
 const copy=duplicateMapElement(next,next.elements[0].id);
 assert.equal(copy.elements.length,2); assert.notEqual(copy.elements[0].id,copy.elements[1].id);
});
test("rejects duplicate identifiers and oversized content",()=>{
 const item={id:"same",type:"note",position:{x:0,y:0}};
 const invalid={...map,elements:[item,item]};
 assert.equal(validateMapElements(invalid).valid,false);
 assert.throws(()=>addMapElement(map,{type:"note",content:"x".repeat(2100)}),/long/);
});
