import test from 'node:test';
import assert from 'node:assert/strict';
import { isOldCode, openOldCode } from '../src/old-codes.js';

// Made by the versions of the game that shared codes, so don't replace these with new ones.
const MAP = 'MOE:TU9FMR-LCAAAAAAAABM9kcFqwzAMhl_F6LBdRIlsKUvyAtsOgx0KOxgfAgmtaZuUJIzB2LsPqW4PNvp-Ccn6_Qvf0BHCYvcEHXzkaXDbcXSXfjnkCRA26OCrP5_cNltimOdl5_bHfnteXd527nOZL3kdd4CwQheDR2oSwhm6GAPCWx6GcXLrNZ_GFTBGCgEJuW5TwqiHEF6X_nrM26h5wQqZGxSkSrPGTXVnryzk7xyMme_MVi-NhrWFLbIovSi1VaHGiAq12sT7G0llFAqRknAhbySFgnapK5SAXqe_mND6h9AG68UPgcgUqYtSTPAI-yUfDuOiJiXzSZ_vBSP7WgXbTLBJZlrQdajByEFSsdUTUkjJChjhfTq5Jzf-5O3mO2ONrJ8TKQgKMsttfEK4Qkd__73wYDwQAgAA';
// The first kind of replay holds positions, and the second holds key presses.
const REPLAYS = [
  'MOE-REPLAY:TU9SMR-LCAAAAAAAABOlVE1zGzcM_S88QxwSBEFANytSpp5YyowapWk6Pmwl2VatXdn6tOrxf-8slcT9kKydKS572AfiPb5HPJuyeDBt0__Ya38a6fv-sHX17uJbdfqTWbf3YXd_MeoU8vOXLX64GW72_NPXX76suhvZbTu9i8Fdd7geXGqcDFaj_i7sny5ps7jbrfZXj5_T1a-tzc3t42V3Uo4eP3Z7t-WupPlyy2HQ-oM7X_903fejMNiXq9ifXxTV0_hdZ1YuHmbzq-2nct2j-e9VMVwuO-vFU_V5NtSbVXf72Nc7kpqhAbPcVCvT_u3ZLDbr8aKcmraZTIuJAXOzLMpp_c9BsJ6cc847Ukc-RUgWg6pqSt578UzgwYEDgmCdJPXMHhmjRzyCbdXgFtoIAmg1Ynz77AM-gkdAm8g78swuOJEgJ-FsUwTPgDZ6zidHToyspyfkFnSAFjUPOavh0EGA1nEe4pIqxhjSmRYBb-WgRMhHxxrflnINZr0sxve1I9dgptVkVt2a9rNZz2rXnMXwzyIwT6aNFt3hvg4lYPamnSwjmHGxWdWGrx5m91PzAmY5Lcbr2aIy7Wozn7_A31OxW1T_JxRe0UkIURITk9AJ8CETwQZMZzJRo3Migo1BNErw3onTgHwC_T0QwSYOGgV9TD5E59_CYy1UJQ84R_57GMiizwM4BE3oj2XhFS9AlrICz-JQk5ySm_EBgSxnAZGUVKM_Fs9XPANZyQIokg_ojuXsB5wcROsz_R9638QTRBsy_UZySSDamOk3khsRok2ZfiO5kYGty_ybyOX6i0GaymUCtsSN3WUBtiyN3U0IbNU3djfVYfehqbviINnAjd3NUY_S2F2pTxPf2F1FEOtCY3eVQSzW_JOmhEp6dDe_vnbnQCxJY3-9IxCbsoJEDgOFk9vnW4OAWG38fs-ucc1rWy1qJn0oDv9d24cV_e-dff3yF3HkJleUCAAA',
  'MOE-REPLAY:TU9SMh-LCAAAAAAAABM9kUloFEEUhq3qTnVNUEREvTYl6MFnnFddNfbMRUTBBQTB7dAMGMmQtEkmYWYQiSiC24AoCu4R9SJqFNGDQjQRETG4JWr0IIhGRRA9aFxAowepmo6Hbur7X9Vb_kcO9wy8ZMPuFrFJ5BBEyf6LIidWxMUmv9JS8NsbS81xUYCoiJxY19jW6lc6bKCpo6PU4K9uaazMLvtxpcFfWepoj8uFBgGi3eYpi1wUSMAwD6JN5KIoALE0bmoqFP1yZ9xaKAuIIgwCQFCZbB4iDEKQaQgyGObzEJkPQSwpNXa2xJWCua0hDUqFoAHTJmo5TI-zNKxRjnNgWalxVva-Ds0xY49ZUNrQfEPZdEKhJUwoa5JIWSOdthQkhIa0Skha0gkFJksmDToAaarPt0JW_heygc2l_guIVtGZRElMkCBWl-Lm5kLJWJa3rpn2pYZIyYwR7GQawrw1LTDjYAiRCnQ-MVkiYJCEzUQoIVJK1sIa5pqECFKP70HVrpsHCsSyYqs_yy9sjiu1pSnIgDKbtY81KKVr3eZBdIqc3Or3rifV1NeTjrvdO8v5wnMvCammXk_zxtjvOjxFcG2vd_gZJdXUo_1k-kc26uBzgoMEwzmV0xQ3YBe2YLGbrp-846FDqqkbe-jEV-yph8tPUxwhuJt8IJ3F0UWkmjq_3XHfsfuc6zd9psiR3477g31gfB99fI2yMfbH4-9dfpHuLJFq6uZlx73LvnM-49sn4p7y_nh81YXZdMQddUbeU7fH-8z4F3L0DKm_y7o9XI4bhig-cIadwVemj13HKbtlij1mfF7fGlJNfT9o9J5B4l5iu1J85tt6d4x1e_wLOTZA2SF2lfOhOv6TDO0wze2-7dRfYm853-tgFy7udxr6_xr9Rzj9Ud01hgcodvVTvEx76cZBgtcJbpvTR7079ARdcPGn8WvClCfsoYeLX1C8QqbeI_iLeLco3qaTntB_mhujqdEDAAA',
];

test('old codes still open, even when a chat app has split them up', async () => {
  const { level, runs } = await openOldCode(` ${MAP.slice(0, 60)}\n${MAP.slice(60)} `);
  assert.equal(level.name, 'Mind the margin');
  assert.equal(runs, undefined);
  const replays = await Promise.all(REPLAYS.map(openOldCode));
  assert.deepEqual(replays.map(({ level, runs }) => [level.name, runs.length, runs.at(-1).outcome]), [['An old run', 2, 'won'], ['Mind the margin', 32, 'won']]);
});

test('only map and replay codes count as old codes', async () => {
  assert.deepEqual([MAP, ` ${REPLAYS[0]}`, 'MOE-SELECTION:{}', 'https://example.com/maps/abc', ''].map(isOldCode), [true, true, false, false, false]);
  await assert.rejects(openOldCode('MOE:broken!'), /Map code is invalid/);
  await assert.rejects(openOldCode('MOE-REPLAY:broken!'), /Replay code is invalid/);
  await assert.rejects(openOldCode('hello'), /code/);
});
