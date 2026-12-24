// The levels that come with the game, as ordinary map data. The file name is the level's ID, which zones, addresses
// and saved progress all use, so it stays the same even when the level's title changes.
import { fromWire } from './format.js';
import babySteps from './levels/baby-steps.json' with { type: 'json' };
import buzzOff from './levels/buzz-off.json' with { type: 'json' };
import freeRide from './levels/free-ride.json' with { type: 'json' };
import looseChange from './levels/loose-change.json' with { type: 'json' };
import mindTheMargin from './levels/mind-the-margin.json' with { type: 'json' };
import paperweight from './levels/paperweight.json' with { type: 'json' };
import sharpPencils from './levels/sharp-pencils.json' with { type: 'json' };
import solidGround from './levels/solid-ground.json' with { type: 'json' };
import springFever from './levels/spring-fever.json' with { type: 'json' };
import thinLines from './levels/thin-lines.json' with { type: 'json' };

const LEVELS = {
  'baby-steps': babySteps, 'solid-ground': solidGround, 'sharp-pencils': sharpPencils, 'thin-lines': thinLines, 'loose-change': looseChange,
  'spring-fever': springFever, 'buzz-off': buzzOff, 'free-ride': freeRide, paperweight, 'mind-the-margin': mindTheMargin,
};

export const starterLevel = id => fromWire(LEVELS[id]);
// The example page. It uses every kind of tile.
export const sampleLevel = () => starterLevel('mind-the-margin');
