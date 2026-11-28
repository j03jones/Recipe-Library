// Companion to tests/test_par.py: runs web/js/par.js on cases given as JSON on stdin and prints what it makes of them.
import { readFileSync } from 'node:fs';
import { fromRow } from '../web/js/model.js';
import * as par from '../web/js/par.js';

const input = JSON.parse(readFileSync(0, 'utf8'));
const items = input.items.map(par.cleanItem);
const out = {};
out.cleaned = items;
out.days = input.dates.map((d) => [par.dayOfWeek(d), par.addDays(d, 1), par.addDays(d, -1), par.isDate(d)]);
out.bad = input.badDates.map(par.isDate);
out.countDate = input.clock.map(([y, mo, d, hr]) => par.countDate(new Date(y, mo - 1, d, hr, 30)));
out.toMake = input.makes.map(([p, o]) => par.toMake(p, o));
const good = items.filter(Boolean);
const list = par.dayList(good, input.rows, input.day);
out.list = list.map((x) => [x.item.name, x.par, x.onHand, x.counted, x.toMake, x.made, x.left, x.done, x.log.length]);
out.summary = par.summary(list);
out.stations = par.byStations(list).map(([s, g]) => [s, g.map((x) => x.item.name)]);
const recipe = fromRow(input.recipe);
const byId = new Map([[recipe.id, recipe]]);
out.unit = par.unitCost(good[0], recipe, input.prices);
out.noRecipe = par.unitCost(good[1], undefined, input.prices);
out.cost = par.dayCost(list, byId, input.prices);
out.payload = par.countPayload(good, input.typed);
out.fmt = [1.5, 2, 0.333333, null, NaN].map(par.fmtQty);
const month = {};
month.counts = input.months.map(par.weekdayCounts);
month.plan = par.monthPlan(good, input.months[0]).map((x) => [x.item.name, x.units, x.batches]);
month.add = par.itemsForRecipes(input.pick, good, [1, 1, 1, 1, 1, 2, 2], 'Line').map((x) => [x.name, x.recipe_id, x.unit, x.per_batch, x.pars, x.station, x.sort]);
month.copy = par.copyDay([2, 4, 5, 6, 7, 8, 9], 1, par.WEEKDAYS);
month.set = par.setDays([2, 4, 5, 6, 7, 8, 9], par.WEEKEND, 3);
month.isMonth = ['2026-11', '2026-13', '2026-1', 'x'].map(par.isMonth);
month.next = [par.addMonths('2026-12', 1), par.addMonths('2026-01', -1)];
out.month = month;
out.yields = input.yields.map(([yq, yu]) => par.yieldUnit({ yq, yu }));
const yrec = fromRow(['g9', 'Salsa', [], '4', 'quarts', '', [], '', []]);
out.yieldFrac = par.yieldUnit(yrec);
const batchItem = par.cleanItem({ id: 'z', recipe_id: 'g9', name: 'Salsa', unit: 'batch', pars: [1, 1, 1.5, 1, 1, 2, 2] });
out.convert = par.inYieldUnit(batchItem, yrec);
out.noConvert = [par.inYieldUnit({ ...batchItem, unit: 'qt' }, yrec), par.inYieldUnit(batchItem, fromRow(['g9', 'Salsa', [], '4', 'servings', '', [], '', []])),
  par.inYieldUnit({ ...batchItem, recipe_id: 'other' }, yrec), par.inYieldUnit(batchItem, undefined)];
out.addByYield = par.itemsForRecipes([yrec, fromRow(['g8', 'Brisket', [], '10', 'servings', '', [], '', []])], [], [2, 2, 2, 2, 2, 2, 2])
  .map((x) => [x.name, x.unit, x.per_batch, x.pars[0]]);
out.monthByYield = par.monthPlan([par.cleanItem({ id: 'y', recipe_id: 'g9', name: 'Salsa', unit: out.convert.unit, per_batch: out.convert.per_batch, pars: out.convert.pars })], '2026-11')
  .map((x) => [x.units, x.batches]);
console.log(JSON.stringify(out));
