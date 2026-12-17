// Animation variation pools: one pool per traversal action (low vault, running vault,
// mantle, climb up, ...). Clips join a pool by file name (see TRAVERSAL_POOLS), so new
// variations need no code changes.
//
// Selection is two-step so randomness never costs reliability:
//   1. order(fits)  -> compatible clips (obstacle type, height, speed) in random order,
//                      the previously performed clip last when there is an alternative;
//   2. the controller validates candidates in that order against the real geometry and
//      performs the first that fits, then calls markUsed().

export class ClipPool {
  constructor(name, kind) {
    this.name = name;
    this.kind = kind;
    this.entries = []; // { key, clip } — clip = baked library entry (with .meta)
    this.lastUsed = null;
  }

  add(key, clip) {
    this.entries.push({ key, clip });
  }

  get size() {
    return this.entries.length;
  }

  /** Compatible entries in random order, avoiding an immediate repeat. */
  order(fits = () => true, rng = Math.random) {
    const list = this.entries.filter((e) => fits(e.clip, e.key));
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    if (list.length > 1) {
      const k = list.findIndex((e) => e.key === this.lastUsed);
      if (k >= 0) list.push(list.splice(k, 1)[0]);
    }
    return list;
  }

  markUsed(key) {
    this.lastUsed = key;
  }
}

/** All traversal pools, built from the animation library's clips (entries with .pool). */
export class PoolRegistry {
  constructor(clips, poolDefs) {
    this.pools = {};
    for (const [name, def] of Object.entries(poolDefs)) this.pools[name] = new ClipPool(name, def.kind);
    for (const [key, clip] of Object.entries(clips)) {
      if (clip.pool && this.pools[clip.pool] && clip.meta) this.pools[clip.pool].add(key, clip);
    }
    for (const p of Object.values(this.pools)) p.entries.sort((a, b) => a.key.localeCompare(b.key));
  }

  get(name) {
    return this.pools[name] ?? null;
  }

  has(name) {
    return (this.pools[name]?.size ?? 0) > 0;
  }

  /** { poolName: [keys] } for logging. */
  summary() {
    return Object.fromEntries(Object.entries(this.pools).map(([n, p]) => [n, p.entries.map((e) => e.key)]));
  }
}
