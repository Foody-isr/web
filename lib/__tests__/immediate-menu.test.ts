import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preparedLineChanged, preparedMenus, scopeWebsiteMenus, IMMEDIATE_GROUP_ID } from '../immediate-menu';
import type { MenuResponse, MenuData, MenuItem } from '../types';

test('available-now section survives a website selecting the second carte without changing catalogue inputs',()=>{
  const ready={id:'10',name:'Prepared cake',price:15,groupId:IMMEDIATE_GROUP_ID,immediateSaleMode:'standalone' as const};
  const group={id:IMMEDIATE_GROUP_ID,name:'Available now'};
  const menu={restaurantId:'1',currency:'EUR',categories:[group],items:[ready],menus:[
    {entryKey:'menu-1',id:1,name:'First',groups:[group],categories:[group],items:[ready]},
    {entryKey:'menu-2',id:2,name:'Second',groups:[],categories:[],items:[]},
  ]} as MenuResponse;
  const selected=scopeWebsiteMenus(menu,[2]);
  assert.deepEqual(selected.menus.map(entry=>entry.id),[2]);
  assert.deepEqual(selected.menus[0].groups,[group]);
  assert.deepEqual(selected.menus[0].items,[ready]);
  assert.deepEqual(menu.menus[1].groups,[]);
  assert.deepEqual(scopeWebsiteMenus(selected,[2]),selected,'selection is idempotent');
  assert.deepEqual(scopeWebsiteMenus(menu,[]).menus,[],'no unselected carte entry is invented; legacy flat lookup is preserved');
  assert.deepEqual(scopeWebsiteMenus(menu,[999]).menus,[],'a hidden or absent carte is never invented');
  assert.equal(scopeWebsiteMenus(menu,[2,1]).menus.reduce((n,entry)=>n+entry.groups.filter(g=>g.id===IMMEDIATE_GROUP_ID).length,0),1);
});

test('restaurants without immediate items retain the selected cartes unchanged',()=>{
  const entry={entryKey:'menu-2',id:2,name:'Second',groups:[],categories:[],items:[]};
  const menu={restaurantId:'1',currency:'EUR',categories:[],items:[],menus:[entry]} as MenuResponse;
  assert.deepEqual(scopeWebsiteMenus(menu,[2]),menu);
});


const friday = '2026-12-18';
const thursday = '2026-12-17';
const offer = {group_name:'Vendredi', today:thursday, dates:[friday], pickup:true, delivery:true};
const cake: MenuItem = {id:'42',name:'Cake',price:20,groupId:'3',preparedOffer:offer};
const carte: MenuData = {entryKey:'menu-9',id:9,name:'Cakes',groups:[{id:'3',name:'Regular'}],categories:[],items:[cake]};
const pickup = {service:'pickup' as const, scheduledFor:friday, immediate:false,deliveryAllowed:false};
const slots = {[friday]:[{start:'14:00',end:'15:00'}]};

test('prepared menus collect one copy per item and name within the published carte, preserving the regular production path',()=>{
  const other = {...cake,id:'43'};
  const [entry] = preparedMenus([{...carte,items:[cake,cake,other]}],pickup);
  assert.equal(entry.id,9);
  assert.equal(entry.groups[0].name,'Vendredi');
  assert.deepEqual(entry.items.filter(i=>i.preparedFor).map(i=>i.id),['42','43']);
  assert.equal(entry.items[0].preparedFor,friday);
  assert.equal(entry.items[0].groupId,entry.groups[0].id);
  assert.equal(entry.items[2],cake);
  assert.equal(cake.preparedFor,undefined);
  assert.equal(preparedMenus([carte],{...pickup,scheduledFor:thursday})[0],carte);
  assert.equal(preparedMenus([carte],{...pickup,scheduledFor:undefined,slots})[0].groups[0].preparedFor,friday);
  assert.equal(preparedMenus([carte],{...pickup,scheduledFor:undefined,immediate:true})[0],carte);
  const today = {...cake,preparedOffer:{...offer,today:friday}};
  assert.equal(preparedMenus([{...carte,items:[today]}],{...pickup,scheduledFor:undefined,immediate:true})[0].items[0].preparedFor,friday);
});

test('delivery respects coverage, returned dates, channel and sold out state',()=>{
  const delivery = {...pickup,service:'delivery' as const,deliveryAllowed:true,slots};
  assert.equal(preparedMenus([carte],delivery)[0].items[0].preparedFor,friday);
  assert.equal(preparedMenus([carte],{...delivery,deliveryAllowed:false})[0],carte);
  assert.equal(preparedMenus([carte],{...delivery,slots:{}})[0],carte);
  assert.equal(preparedMenus([carte],{...delivery,service:'dine_in'})[0],carte);
  const blocked: MenuItem[] = [
    {...cake,preparedOffer:{...offer,delivery:false}}, {...cake,availabilityState:'sold_out'},
    {...cake,groupId:'unpublished'}, {...cake,preparedOffer:undefined}, {...cake,comboOnly:true}
  ];
  assert.equal(preparedMenus([{...carte,items:blocked}],delivery)[0].groups.length,1);
});

test('stale ready lines cannot silently turn into ordinary production orders',()=>{
  const line={item:{...cake,preparedFor:friday},quantity:1,id:'line'};
  assert.equal(preparedLineChanged(line,cake,'pickup',friday),false);
  assert.equal(preparedLineChanged(line,cake,'delivery',thursday),true);
  assert.equal(preparedLineChanged(line,undefined,'delivery',friday),true);
  assert.equal(preparedLineChanged(line,{...cake,preparedOffer:{...offer,delivery:false}},'delivery',friday),true);
  assert.equal(preparedLineChanged({...line,item:cake},undefined,'delivery',friday),false);
});
