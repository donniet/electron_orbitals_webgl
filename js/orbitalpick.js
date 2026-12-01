// Which orbitals to show, picked on the view (STYLE.md; prototype of two
// layouts). Pure logic, no DOM: the controls in js/orbitalui.js call it,
// and the result is written to state.visible, which stays the one source of
// truth (the panel legend, print page and URL read it).
//
// A pick is what the viewer chose, kept only to know what "tap again" steps
// out to and which axis fans are open; null means everything is shown.
// Tapping an item shows only it ("solo"); tapping the current selection
// steps out one level; shift-click / long-press adds or removes it.
//
// Two layouts, two models with the same interface:
//   config  configuration chips: [Ar] 3d⁶ 4s², the core unfolding into its
//           subshells, a p/d/f subshell into its orbitals. Keys: 'valence',
//           'core', a subshell id ('3d') or an orbital id ('3dz2').
//   shape   shape × shell: shapes s p d f (keys 'p', or 'p:x' for one axis)
//           and shells 1-6 or valence (keys 'n3', 'val'). An orbital is
//           shown when its shape and its shell are both picked.

import { ORBITALS, SUBSHELLS, SUBSHELL, orbitalsOf } from './orbitals.js';
import { nobleCore } from './elements.js';
import { valenceUnion } from './selection.js';

export const L_LETTER = ['s', 'p', 'd', 'f'];
const ALL = () => ORBITALS.map(() => true);

// ------------------------------------------------------------ configuration

/**
 * The noble-gas core shared by all the atoms (the smallest of their own
 * cores, since cores nest), or null. Periods 1-2 have none: their full
 * configuration is short enough, as in shortConfig.
 */
export function commonCore(atoms) {
  let best = null;
  for (const el of atoms) {
    const c = el.z > 10 ? nobleCore(el.z, el.subshells) : null;
    if (!c) return null;
    if (!best || c.z < best.z) best = c;
  }
  return best;
}

/**
 * The chips for these atoms: { core, subs } where core is null or
 * { label: '[Ar]', subshells: ['1s', ...] } and subs lists the union of the
 * atoms' other subshells in written order, each { id, l, counts } with one
 * electron count per atom (0 where an atom has none).
 */
export function configChips(atoms) {
  const core = commonCore(atoms);
  const inCore = id => !!core && id in core.subshells;
  const chip = sh => ({ id: sh.id, l: sh.l, counts: atoms.map(el => el.subshells[sh.id] || 0) });
  const occupied = SUBSHELLS.filter(sh => atoms.some(el => el.subshells[sh.id]));
  return {
    core: core && {
      label: `[${core.symbol}]`,
      subshells: occupied.filter(sh => inCore(sh.id)).map(chip),
    },
    subs: occupied.filter(sh => !inCore(sh.id)).map(chip),
  };
}

const orbitalByKey = new Map(ORBITALS.map((o, i) => [o.id, i]));

// Orbital indices for one config key.
function configKeyOrbitals(key, atoms) {
  if (key === 'valence') return [...valenceUnion(atoms)];
  if (key === 'core') {
    const core = commonCore(atoms);
    return core ? Object.keys(core.subshells).flatMap(orbitalsOf) : [];
  }
  if (SUBSHELL[key]) return orbitalsOf(key);
  return orbitalByKey.has(key) ? [orbitalByKey.get(key)] : [];
}

// One level up from a config key: orbital -> its subshell; a core subshell
// -> the core; anything else -> everything (null).
function configParent(key, atoms) {
  if (!SUBSHELL[key] && orbitalByKey.has(key)) {
    const sub = ORBITALS[orbitalByKey.get(key)].subshell;
    if (sub !== key) return sub;                 // s orbitals share their subshell's id
  }
  const id = SUBSHELL[key] ? key : null;
  const core = commonCore(atoms);
  if (id && core && id in core.subshells) return 'core';
  return null;
}

const sameSet = (a, keys) => a.size === keys.length && keys.every(k => a.has(k));

export const configModel = {
  name: 'config',
  mask(pick, atoms) {
    if (!pick) return ALL();
    const on = new Set([...pick.keys].flatMap(k => configKeyOrbitals(k, atoms)));
    return ORBITALS.map((o, i) => on.has(i));
  },
  tap(pick, key, atoms) {
    if (pick && sameSet(pick.keys, [key])) {
      const up = configParent(key, atoms);
      return up ? { keys: new Set([up]) } : null;
    }
    return { keys: new Set([key]) };
  },
  toggle(pick, key) {
    const keys = new Set(pick ? pick.keys : []);
    if (keys.has(key)) keys.delete(key); else keys.add(key);
    return keys.size ? { keys } : null;
  },
  valence: () => ({ keys: new Set(['valence']) }),
  pressed: (pick, key) => !!pick && pick.keys.has(key),
  /** Subshell whose axes fan is open because of the pick (or null). */
  unfolded(pick) {
    const out = new Set();
    if (!pick) return out;
    for (const k of pick.keys) {
      if (SUBSHELL[k]) out.add(k);
      else if (orbitalByKey.has(k)) out.add(ORBITALS[orbitalByKey.get(k)].subshell);
    }
    return out;
  },
  /** Is the core unfolded because of the pick? */
  coreOpen(pick, atoms) {
    if (!pick) return false;
    const core = commonCore(atoms);
    if (!core) return false;
    return [...pick.keys].some(k => k === 'core' ||
      (SUBSHELL[k] && k in core.subshells) ||
      (orbitalByKey.has(k) && ORBITALS[orbitalByKey.get(k)].subshell in core.subshells));
  },
  keyOrbitals: configKeyOrbitals,
};

// ------------------------------------------------------------ shape × shell

// Shape keys: 'p' (the family) or 'p:x' (one angular shape, m).
const shapeOk = (o, keys) => keys.has(L_LETTER[o.l]) || keys.has(`${L_LETTER[o.l]}:${o.m}`);

function shapeShellMask(shapes, shells, atoms) {
  const valence = shells?.has('val') ? valenceUnion(atoms) : null;
  return ORBITALS.map((o, i) =>
    (!shapes || shapeOk(o, shapes)) &&
    (!shells || shells.has(`n${o.n}`) || (valence && valence.has(i))));
}

const isShellKey = key => key === 'val' || /^n\d$/.test(key);

export const shapeModel = {
  name: 'shape',
  mask(pick, atoms) {
    if (!pick) return ALL();
    return shapeShellMask(pick.shapes, pick.shells, atoms);
  },
  // Shapes and shells are two independent selectors: tapping one leaves the
  // other as it is. Tapping the selection steps out: 'p:x' -> 'p' -> all.
  tap(pick, key) {
    const side = isShellKey(key) ? 'shells' : 'shapes';
    const cur = pick?.[side];
    let next;
    if (cur && sameSet(cur, [key])) next = key.includes(':') ? new Set([key.split(':')[0]]) : null;
    else next = new Set([key]);
    return normShape({ shapes: pick?.shapes ?? null, shells: pick?.shells ?? null, [side]: next });
  },
  toggle(pick, key) {
    const side = isShellKey(key) ? 'shells' : 'shapes';
    const keys = new Set(pick?.[side] ?? []);
    if (keys.has(key)) keys.delete(key); else keys.add(key);
    return normShape({ shapes: pick?.shapes ?? null, shells: pick?.shells ?? null, [side]: keys.size ? keys : null });
  },
  valence: pick => normShape({ shapes: pick?.shapes ?? null, shells: new Set(['val']) }),
  pressed(pick, key) {
    const side = isShellKey(key) ? 'shells' : 'shapes';
    return !!pick?.[side]?.has(key);
  },
  /** Shape families whose axes fan is open because of the pick. */
  unfolded(pick) {
    const out = new Set();
    for (const k of pick?.shapes ?? []) out.add(k.split(':')[0]);
    return out;
  },
  coreOpen: () => false,
  keyOrbitals(key, atoms) {
    const m = isShellKey(key)
      ? shapeShellMask(null, new Set([key]), atoms)
      : shapeShellMask(new Set([key]), null, atoms);
    return m.flatMap((v, i) => (v ? [i] : []));
  },
};

function normShape(p) {
  return p.shapes || p.shells ? p : null;
}

export const PICK_MODELS = { config: configModel, shape: shapeModel };

/**
 * How much of a set of orbitals is shown: 'all' | 'some' | 'none', counting
 * only orbitals occupied in at least one atom ('empty' if there are none).
 */
export function shownState(idx, visible, atoms) {
  const occ = idx.filter(i => atoms.some(el => el.occupancy[i] > 0));
  if (!occ.length) return 'empty';
  const n = occ.filter(i => visible[i]).length;
  return n === occ.length ? 'all' : n ? 'some' : 'none';
}
