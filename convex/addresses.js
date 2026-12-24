// Finds and hands out the keys in addresses. A table that has them needs an `addressKey` field and a `by_addressKey` index.
import { keyIn, randomKey } from '../src/addresses.js';

const findKey = (ctx, table, key) => ctx.db.query(table).withIndex('by_addressKey', q => q.eq('addressKey', key)).unique();

// A key that nothing in the table has. A mutation that saves it can't clash with another one doing the same.
export async function newKey(ctx, table, pick = randomKey) {
  let key;
  do key = pick(); while (await findKey(ctx, table, key));
  return key;
}

// What an address such as `7WHD2XQ-ada` leads to, or null.
export async function findByAddress(ctx, table, address) {
  const key = keyIn(address);
  return key ? findKey(ctx, table, key) : null;
}
