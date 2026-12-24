// The levels that come with the game, as ordinary map data.
import { fromWire } from './format.js';
import mindTheMargin from './levels/mind-the-margin.json' with { type: 'json' };

// The example page. It uses every kind of tile.
export const sampleLevel = () => fromWire(mindTheMargin);
