import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, emptyLevel, sampleLevel, paintObject, paintTrigger, addLayer, nextId } from '../src/level.js';
import { PLAYER, startGame, stepGame } from '../src/engine.js';

function walkSample(jumps) {
  const state = startGame(sampleLevel()); let i = 0, held = 0;
  for(let frame=0;frame<1500&&state.status==='playing';frame++) {
    if(i<jumps.length&&state.player.x+state.player.w/2>=jumps[i]) { held=100;i++; }
    stepGame(state,{right:true,jump:held-->0});
  }
  return state;
}

test('the bundled page punishes obvious routes, supports learned jumps, and resets to its authored state', () => {
  const fall = walkSample([]);
  assert.equal(fall.status,'dead'); assert.equal(fall.reason,'Fell off the page.');
  assert.ok(fall.player.y < fall.level.height && fall.player.y + fall.player.h > fall.level.height);
  const spikes = walkSample([9]);
  assert.equal(spikes.status,'dead'); assert.equal(spikes.reason,'Point taken.');
  const win = walkSample([10,19.4]);
  assert.equal(win.status,'won'); assert.equal(win.fired.size,2);
  const retry = startGame(win.level);
  assert.equal(retry.fired.size,0);
  for(const object of retry.objects.values()) assert.equal(object.motion,undefined);
});

test('crossing any page edge ends the attempt on that tick', () => {
  const level = emptyLevel(12, 8);
  const [terrain] = level.layers;
  paintObject(level, terrain.id, TYPES.SPAWN, 4, 3);
  paintObject(level, terrain.id, TYPES.EXIT, 7, 5);

  const cases = [
    { name: 'left', pose: { x: 0, y: 3 }, input: { left: true } },
    { name: 'right', pose: { x: level.width - PLAYER.w, y: 3 }, input: { right: true } },
    { name: 'top', pose: { y: 0, vy: -4 } },
    { name: 'bottom', pose: { y: level.height - PLAYER.h } },
  ];
  for (const { name, pose, input } of cases) {
    const game = startGame(level);
    Object.assign(game.player, pose);
    stepGame(game, input);
    assert.equal(game.status, 'dead', name);
  }
  const touching = startGame(level);
  touching.player.x = 0;
  stepGame(touching);
  assert.equal(touching.status, 'playing');
});

function triggerTestLevel(repeat = false) {
  const level = emptyLevel(24, 14), [terrain, events] = level.layers;
  const group = nextId(level); for(let x=0;x<24;x++)paintObject(level,terrain.id,TYPES.BLOCK,x,10,group);
  paintObject(level,terrain.id,TYPES.SPAWN,2,9);
  const door = paintObject(level,terrain.id,TYPES.EXIT,22,9);
  const trigger = paintTrigger(level,events.id,4,9); paintTrigger(level,events.id,5,9,trigger.id);
  trigger.repeat = repeat; trigger.speed=3; trigger.targets=[{id:door.id,x:18,y:7}];
  return {level,door,trigger,events};
}
function walkTo(state,x,direction) {
  let hits=0;
  for(let i=0;i<1000&&state.status==='playing'&&(direction>0?state.player.x+state.player.w/2<x:state.player.x+state.player.w/2>x);i++) {
    stepGame(state,{right:direction>0,left:direction<0});hits+=state.events.filter(e=>e.type==='trigger').length;
  }
  return hits;
}

test('one-time painted trigger groups share activation; repeatable groups fire on reentry to each cell',()=>{
  for(const [repeat,expected] of [[false,1],[true,2]]) {
    const {level,door}=triggerTestLevel(repeat), state=startGame(level);
    assert.equal(walkTo(state,7,1),expected);
    // Motion continues when another cell assigns the same target.
    assert.ok(state.objects.get(door.id).x<22);
    assert.equal(walkTo(state,3,-1),repeat?2:0);
    for(let i=0;i<500;i++)stepGame(state,{});
    assert.deepEqual([state.objects.get(door.id).x,state.objects.get(door.id).y],[18,7]);
  }
});

test('topmost concurrent trigger wins, and later triggers redirect an already moving object',()=>{
  const {level,door,trigger,events}=triggerTestLevel();
  const top=addLayer(level,'Above'), override=paintTrigger(level,top.id,4,9);
  override.targets=[{id:door.id,x:17,y:6}];override.speed=2;
  const redirect=paintTrigger(level,events.id,7,9);redirect.targets=[{id:door.id,x:20,y:8}];redirect.speed=12;
  const state=startGame(level);
  assert.equal(walkTo(state,4.4,1),2);
  assert.deepEqual(state.objects.get(door.id).motion,{x:17,y:6,speed:2});
  // A lower trigger cell that shares the already-used one-time group does not re-fire.
  assert.equal(walkTo(state,7.4,1),1);
  assert.deepEqual(state.objects.get(door.id).motion,{x:20,y:8,speed:12});
  for(let i=0;i<300;i++)stepGame(state,{});
  assert.deepEqual([state.objects.get(door.id).x,state.objects.get(door.id).y],[20,8]);
});
