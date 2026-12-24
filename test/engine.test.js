import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, emptyLevel, paintObject, paintTrigger, addLayer, nextId } from '../src/level.js';
import { sampleLevel } from '../src/starters.js';
import { DEATH_CAUSE, PLAYER, startGame, stepGame } from '../src/engine.js';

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
  const spikes = walkSample([9.45]);
  assert.equal(spikes.status,'dead'); assert.equal(spikes.reason,'Point taken.');
  const pit = walkSample([9.45,18.9]);
  assert.equal(pit.status,'dead'); assert.equal(pit.reason,'Point taken.');
  const win = walkSample([9.45,18.9,24.6]);
  assert.equal(win.status,'won'); assert.equal(win.fired.size,4); assert.equal(win.coinsRemaining.size,0);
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

test('a trigger can pull a door onto the page during play', () => {
  const level = emptyLevel(12, 8), [terrain, events] = level.layers;
  for (let x = 0; x < level.width; x++) paintObject(level, terrain.id, TYPES.BLOCK, x, 6);
  paintObject(level, terrain.id, TYPES.SPAWN, 2, 5);
  const door = paintObject(level, terrain.id, TYPES.EXIT, 14, 5);
  paintTrigger(level, events.id, 4, 5).targets = [{ id: door.id, x: 8, y: 5 }];
  const state = startGame(level);
  assert.equal(state.objects.get(door.id).x, 14);
  for (let frame = 0; frame < 240 && state.status === 'playing'; frame++) stepGame(state, { right: true });
  assert.equal(state.objects.get(door.id).x, 8);
  assert.equal(state.status, 'won');
});

test('the door requires 90 percent of the ink blob inside its cell', () => {
  const level = emptyLevel(12, 8), [{ id }] = level.layers;
  paintObject(level, id, TYPES.SPAWN, 2, 5);
  const door = paintObject(level, id, TYPES.EXIT, 7, 5);
  paintObject(level, id, TYPES.BLOCK, 6, 6);
  paintObject(level, id, TYPES.BLOCK, 7, 6);
  const game = startGame(level), p = game.player, floor = door.y + 1;

  Object.assign(p, { x: door.x - .11 * p.w, y: floor - p.h });
  stepGame(game);
  assert.equal(game.status, 'playing');

  Object.assign(p, { x: door.x - .05 * p.w, y: door.y - .07 * p.h });
  stepGame(game);
  assert.equal(game.status, 'playing');

  Object.assign(p, { x: door.x - .1 * p.w, y: floor - p.h });
  stepGame(game);
  assert.equal(game.status, 'won');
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

test('the leading edge activates a trigger before the player center enters', () => {
  const { level } = triggerTestLevel();
  const game = startGame(level);
  for (let tick = 0; tick < 100; tick++) {
    stepGame(game, { right: true });
    const { x, w } = game.player;
    const fired = game.events.some(event => event.type === 'trigger');
    if (x + w > 4) {
      assert.ok(fired);
      assert.ok(x + w / 2 < 4);
      return;
    }
    assert.equal(fired, false);
  }
  assert.fail('The player never activated the trigger.');
});

test('connections move independently and can override speed at the same destination', () => {
  const { level, door, trigger, events } = triggerTestLevel();
  const ledge = paintObject(level, level.layers[0].id, TYPES.ONE_WAY, 10, 7);
  trigger.targets.push({ id: ledge.id, x: 20, y: 7, speed: 10 });
  const override = paintTrigger(level, events.id, 7, 9);
  override.targets = [{ ...trigger.targets[0], speed: 27 }];
  const game = startGame(level);
  walkTo(game, 4, 1);
  assert.equal(game.objects.get(door.id).motion.speed, 3);
  assert.equal(game.objects.get(ledge.id).motion.speed, 10);
  walkTo(game, 7, 1);
  assert.equal(game.objects.get(door.id).motion.speed, 27);
  assert.equal(game.objects.get(ledge.id).motion.speed, 10);
});

function practiceSurface(type) {
  const level = emptyLevel(40, 20), [floor, extras] = level.layers;
  for (let x = 0; x < level.width; x++) paintObject(level, floor.id, TYPES.BLOCK, x, 15);
  paintObject(level, floor.id, TYPES.SPAWN, 5, 14);
  paintObject(level, floor.id, TYPES.EXIT, 37, 14);
  if (type === TYPES.ONE_WAY) paintObject(level, extras.id, type, 5, 14);
  if (type === TYPES.SPRING) paintObject(level, extras.id, type, 7, 14);
  return level;
}

test('a locked door opens after every coin is collected and coins reset on retry', () => {
  const level = practiceSurface(), [terrain, extras] = level.layers;
  const door = terrain.objects.find(object => object.type === TYPES.EXIT);
  door.x = 8;
  const first = paintObject(level, extras.id, TYPES.COIN, 6, 14);
  const last = paintObject(level, extras.id, TYPES.COIN, 10, 14);
  const game = startGame(level);

  walkTo(game, 8.5, 1);
  assert.equal(game.status, 'playing');
  assert.deepEqual([...game.coinsRemaining], [last.id]);
  walkTo(game, 10.5, 1);
  assert.equal(game.coinsRemaining.size, 0);
  walkTo(game, 8.5, -1);
  assert.equal(game.status, 'won');
  assert.deepEqual([...startGame(level).coinsRemaining], [first.id, last.id]);
});

test('a tap and a hold give the same short running jump', () => {
  function jump(hold) {
    const game = startGame(practiceSurface());
    for (let i = 0; i < 24; i++) stepGame(game, { right: true });
    const { x, y } = game.player;
    let apex = y, tick = 0;
    do {
      stepGame(game, { right: true, jump: tick++ < hold });
      apex = Math.min(apex, game.player.y);
    } while (!game.player.grounded && tick < 120);
    return { rise: y - apex, distance: game.player.x - x };
  }
  const tap = jump(1);
  assert.deepEqual(tap, jump(120));
  assert.ok(tap.rise > 1.1 && tap.rise < 1.2);
  assert.ok(tap.distance > 2.9 && tap.distance < 3.05);
});

test('one-way platforms let the player pass upward and catch them on top', () => {
  const game = startGame(practiceSurface(TYPES.ONE_WAY));
  stepGame(game);
  stepGame(game, { jump: true });
  assert.ok(game.player.vy < 0);
  for (let i = 0; i < 80 && !game.player.grounded; i++) stepGame(game, { down: true });
  assert.ok(game.player.grounded);
  assert.equal(game.player.y + game.player.h, 14);
  stepGame(game, { down: true });
  assert.equal(game.player.y + game.player.h, 14);
});

test('landing on a spring launches the player about 3.8 cells above it', () => {
  const game = startGame(practiceSurface(TYPES.SPRING));
  for (let i = 0; i < 4; i++) stepGame(game, { right: true });
  let bounced = false, start, apex;
  for (let tick = 0; tick < 180; tick++) {
    stepGame(game, { right: true, jump: tick === 0 });
    if (game.events.some(event => event.type === 'bounce')) {
      bounced = true;
      start = apex = game.player.y;
    }
    if (bounced) {
      apex = Math.min(apex, game.player.y);
      if (game.player.vy >= 0) break;
    }
  }
  assert.ok(bounced);
  assert.ok(Math.abs(start - apex - 3.8) < .03);
});

test('a spring turned right launches the player away from its right edge', () => {
  const level = practiceSurface();
  paintObject(level, level.layers[1].id, TYPES.SPRING_RIGHT, 3, 14);
  const game = startGame(level);
  for (let tick = 0; tick < 70; tick++) {
    stepGame(game, { left: true });
    if (game.events.some(event => event.type === 'bounce')) {
      assert.ok(game.player.vx > 0);
      assert.ok(Math.abs(game.player.x - 3.35) < .001);
      return;
    }
  }
  assert.fail('The player never hit the spring.');
});

test('a spring blocks walking into its side and jumping into its base', () => {
  const level = practiceSurface(TYPES.SPRING), layer = level.layers[1];
  const walking = startGame(level);
  for (let tick = 0; tick < 80; tick++) stepGame(walking, { right: true });
  assert.ok(Math.abs(walking.player.x + walking.player.w - 7) < .001);
  assert.equal(walking.player.vx, 0);

  const spring = paintObject(level, layer.id, TYPES.SPRING, 10, 10);
  const jumping = startGame(level);
  Object.assign(jumping.player, { x: 10.14, y: 11.05, vy: -8 });
  stepGame(jumping);
  assert.equal(jumping.player.y, spring.y + 1);
  assert.equal(jumping.player.vy, 0);
  assert.ok(!jumping.events.some(event => event.type === 'bounce'));
});

test('a buzzsaw is deadly from every side', () => {
  const level = practiceSurface();
  paintObject(level, level.layers[1].id, TYPES.BUZZSAW, 8, 8);
  const sides = [[7.5, 8.14], [8.8, 8.14], [8.14, 7.4], [8.14, 8.8]];
  for (const [x, y] of sides) {
    const game = startGame(level);
    Object.assign(game.player, { x, y });
    stepGame(game);
    assert.equal(game.deathCause, DEATH_CAUSE.BUZZSAW);
  }
  const corner = startGame(level);
  Object.assign(corner.player, { x: 8.04 - PLAYER.w, y: 8.04 - PLAYER.h });
  stepGame(corner);
  assert.equal(corner.status, 'playing');
});

test('the flat side of a spike line can be walked on while the point and slopes are deadly', () => {
  const level = practiceSurface(), layer = level.layers[1];
  const spike = paintObject(level, layer.id, TYPES.SPIKE_LINE_DOWN, 5, 14);
  const spawn = level.layers[0].objects.find(tile => tile.type === TYPES.SPAWN);
  spawn.y = 12;
  const walking = startGame(level);
  for (let tick = 0; tick < 120 && !walking.player.grounded; tick++) stepGame(walking);
  assert.equal(walking.status, 'playing');
  assert.equal(walking.player.y + walking.player.h, 14);
  for (let tick = 0; tick < 10; tick++) stepGame(walking, { right: true });
  assert.ok(walking.player.x > 5.35 && walking.player.grounded);

  spike.type = TYPES.SPIKE_LINE_UP;
  const landing = startGame(level);
  for (let tick = 0; tick < 120 && landing.status === 'playing'; tick++) stepGame(landing);
  assert.equal(landing.deathCause, 'spike');

  spike.type = TYPES.SMALL_SPIKE_UP;
  spawn.x = 3; spawn.y = 14;
  const running = startGame(level);
  for (let tick = 0; tick < 100 && running.status === 'playing'; tick++) stepGame(running, { right: true });
  assert.equal(running.deathCause, 'spike');
  const jumping = startGame(level);
  for (let tick = 0; tick < 70 && jumping.status === 'playing'; tick++) stepGame(jumping, { right: true, jump: tick === 18 });
  assert.equal(jumping.status, 'playing');
  assert.ok(jumping.player.x > 6);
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
  assert.equal(walkTo(state,6.7,1),1);
  assert.deepEqual(state.objects.get(door.id).motion,{x:20,y:8,speed:12});
  for(let i=0;i<300;i++)stepGame(state,{});
  assert.deepEqual([state.objects.get(door.id).x,state.objects.get(door.id).y],[20,8]);
});
