import test from 'node:test';
import assert from 'node:assert/strict';
import { START, SOURCES, TYPES, STUDIO_VERSION, emptyLevel, sampleLevel, sampleStudioLevel, triggers, objects, upgradeToStudio, motionBaseline, moveDestinations, objectKey, addClip, removeSelection, paintObject, paintTrigger, nextId } from '../src/level.js';
import { encodeLevel, decodeLevel, toWire, fromWire } from '../src/format.js';
import { startGame, stepGame } from '../src/engine.js';

test('studio format round-trips without changing classic levels', async () => {
  const classic = sampleLevel(), snapshot = structuredClone(classic), studio = upgradeToStudio(classic);
  assert.deepEqual(classic, snapshot);
  assert.equal(studio.version, 2); assert.equal(studio.rules, 2);
  assert.deepEqual(triggers(studio).map(t => t.clips[0].targets), triggers(classic).map(t => t.targets));
  assert.deepEqual(await decodeLevel(await encodeLevel(classic)), classic);
  const example = sampleStudioLevel();
  assert.deepEqual(await decodeLevel(await encodeLevel(example)), example);
  const malformed = toWire(example);
  malformed.l.find(l => l[3].length)[3][0][4][0][1] = START.WITH;
  assert.throws(() => fromWire(malformed), /Invalid animation start/);
});

test('later animation paths start from previous completed destinations while parallel paths share a baseline', () => {
  const level = sampleStudioLevel(), [first, second] = triggers(level), [move, lower] = first.clips;
  const prior = motionBaseline(first, lower.id);
  assert.deepEqual([...prior.values()], move.targets);
  assert.equal(motionBaseline(second, second.clips[1].id).size, 0);
  const group = objects(level).find(o => o.id === move.targets[0].id).group;
  const added = addClip(level, first);
  assert.ok(moveDestinations(level, added, new Set([objectKey(group)]), 2, -1, motionBaseline(first, added.id)));
  assert.deepEqual(added.targets.map(t => [t.x,t.y]), [[19,7],[20,7]]);
  removeSelection(level, new Set([objectKey(group)]));
  assert.ok(first.clips.every(c => c.targets.length === 0));
});

function play(jumps) {
  const game = startGame(sampleStudioLevel()), events = []; let held = 0, index = 0;
  for (let frame=0;frame<1500&&game.status==='playing';frame++) {
    if (index<jumps.length&&held<0&&game.player.x+game.player.w/2>=jumps[index]) { held=85; index++; }
    stepGame(game,{right:true,jump:held-->0});
    for (const event of game.events) events.push({...event,frame});
  }
  return {game, events};
}

test('player movement starts a sequence, a moving block crosses another trigger, parallel clips start together and later clips wait', () => {
  const {game,events} = play([]), [first, second] = triggers(game.level);
  assert.equal(game.status,'dead'); assert.equal(game.reason,'Point taken.');
  const activations = events.filter(e => e.type==='trigger');
  assert.deepEqual(activations.map(e => [e.id,e.source]), [[first.id,SOURCES.PLAYER],[second.id,SOURCES.OBJECT]]);
  assert.equal(game.objects.get(activations[1].actorId).type,TYPES.BLOCK);
  const start = id => events.find(e => e.type==='motion-start'&&e.clipId===id).frame;
  assert.equal(start(second.clips[0].id),start(second.clips[1].id));
  assert.ok(start(second.clips[2].id)>start(second.clips[1].id));
  assert.ok(start(first.clips[1].id)>start(first.clips[0].id));
  assert.equal(play([17,24]).game.status,'won');
});

test('a repeatable sequence can be retriggered after completing without restarting mid-sequence', () => {
  const level = emptyLevel(24,14,'Repeatable',STUDIO_VERSION), [terrain, events] = level.layers;
  const group = nextId(level); for(let x=0;x<24;x++) paintObject(level,terrain.id,TYPES.BLOCK,x,10,group);
  paintObject(level,terrain.id,TYPES.SPAWN,2,9); paintObject(level,terrain.id,TYPES.EXIT,22,9);
  const mover = paintObject(level,terrain.id,TYPES.BLOCK,10,4);
  const trigger = paintTrigger(level,events.id,4,9); paintTrigger(level,events.id,5,9,trigger.id);
  trigger.repeat=true; trigger.clips[0].speed=2; trigger.clips[0].targets=[{id:mover.id,x:12,y:4}];
  const back=addClip(level,trigger); back.speed=2; back.targets=[{id:mover.id,x:10,y:4}];
  const game=startGame(level); let count=0;
  const tick=input=>{stepGame(game,input);count+=game.events.filter(e=>e.type==='trigger').length};
  while(game.player.x<6.7)tick({right:true});
  assert.equal(count,1);
  for(let i=0;i<350;i++)tick({});
  assert.equal(game.objects.get(mover.id).x,10);
  while(game.player.x>3)tick({left:true});
  assert.equal(count,2);
});
