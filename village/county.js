// The county as one land: where the places, roads, water, fences and houses are. Metres, y grows to the south; (0, 0) is the middle of Ashwick. Only facts here.
(function (root) {
  const M = typeof module !== 'undefined' ? require('./folk.js') : root, { PLACES } = M, K = .8;
  const W = 236, H = 370, X0 = -104, Y0 = -332;
  // For a camp: the middle of its south gate. For a village: its fire.
  const SPOT = { ashwick: [1, 2], mill: [-67, -50], fenwick: [75, -50], harrow: [-10, -107], saltreed: [104, -118], ford: [46, -184], pit: [-77, -186], crow: [-26, -245], hollin: [91, -243], varn: [24, -293] };
  const toMap = (x, y) => [x / K + 150, y / K + 470];
  const ROADS = [
    [[0, 39], [.6, 24], [-.6, 14], [.4, 6], [3.6, -1.5], [4, -9], [1, -17], [0, -24], [0, -33], [2.4, -42], [0, -59]], [[.4, 6], [14, 7.6], [24, 5], [37, 7]], [[.4, 6], [-14, 6.6], [-25, 9.5], [-37, 8]], // these three are the valley's own
    [[-37, 8], [-48, 4], [-58, -8], [-62, -17], [-62, -27], [-66, -36], [-67, -44], [-67, -50], [-67, -58], [-67, -67], [-66, -72], [-54, -80], [-34, -85], [-18, -90], [-10, -96]], [[0, -59], [-2, -72], [-8, -84], [-10, -96], [-10, -107], [-10, -116], [-10, -125], [-10, -129]],
    [[37, 7], [50, 2], [62, -10], [72, -26], [75, -38], [75, -50], [66, -66], [40, -78], [14, -87], [-4, -92], [-10, -96]], [[75, -50], [88, -68], [98, -90], [103, -108], [104, -118], [104, -134], [100, -145], [100, -162], [104, -190], [98, -216], [92, -232], [91, -243], [91, -256], [91, -267], [88, -274], [74, -280], [46, -282], [30, -282], [24, -284]],
    [[-10, -129], [8, -142], [32, -150], [46, -159], [46, -175], [46, -184], [46, -193], [46, -202], [44, -208]], [[46, -159], [62, -148], [82, -135], [98, -126], [104, -118]], [[-10, -129], [-24, -136], [-40, -142], [-46, -147], [-46, -163], [-58, -172], [-73, -176], [-77, -186], [-77, -196], [-77, -206], [-74, -212], [-60, -222], [-40, -228], [-26, -236]],
    [[44, -208], [26, -218], [2, -228], [-16, -232], [-26, -236], [-26, -245], [-26, -255], [-26, -265], [-24, -271], [-10, -277], [10, -279], [24, -284], [24, -293]], [[44, -208], [60, -214], [78, -223], [92, -232]],
  ];
  const STREAM = [[-37, -24], [-24, -30], [-12, -27.5], [0, -28], [12, -31], [24, -27], [37, -32]];
  const WATERS = [{ half: 1.55, soft: .7, line: [[-110, -20], [-90, -17], [-78, -20], [-68, -22], [-56, -22], [-48, -20], ...STREAM, [46, -36], [52, -42]] }, { half: 2, soft: .5, line: [[-112, -150], [-82, -153], [-58, -155], [-34, -155], [-8, -159], [20, -166], [36, -167], [56, -167], [72, -160], [88, -154], [112, -154], [140, -149]] }];
  const BRIDGES = [{ x: 0, y: -28 }, { x: -62, y: -22 }, { x: 46, y: -167 }, { x: -46, y: -155 }, { x: 100, y: -154 }];
  // A camp: hw half its width, d its depth, gap the south gate, back the gate behind. in: what stands inside, from the gate's middle. Fighting happens in the middle, so houses stand at the sides.
  const GAP = [6, 4.4, 3], CAMP = {
    mill: { hw: 9.5, d: 17, in: [['house2', 6.6, -7.5], ['barn', -6.9, -8.4], ['sack', -4.7, -5.2], ['sack', -5.3, -4.8], ['ring', 5, -3.6], ['logs', 7.6, -4], ['barrel', 5.2, -14.6], ['tent', -6.6, -2.6], ['cart', 11.4, 3.4]] },
    harrow: { hw: 10, d: 18, in: [['tent', -6.6, -3.2], ['tent', 6.6, -4.4], ['tent', -6.8, -8.6], ['tent2', 6.8, -9.8], ['tent', -6, -14], ['ring', -5, -5.8], ['logs', 5.4, -2], ['logs', 6.2, -1.6], ['crate', -8.6, -1.4], ['stump', 5.6, -13], ['barrel', 8.4, -6]] },
    ford: { hw: 10, d: 18, in: [['house1', 6.8, -6.6], ['tent2', -6.8, -3.6], ['tent2', -6.8, -8.8], ['tent2', -6.6, -14], ['crate', 5, -2], ['barrel', 5.7, -1.7], ['ring', -4.9, -6.2], ['tower', -6.2, 2], ['tower', 6.2, 2], ['table', 5.6, -13]] },
    pit: { hw: 10.5, d: 20, in: [['tent2', 7, -5], ['tent2', 7, -10], ['anvil', -5.2, -4.4], ['logs', -7.4, -2], ['logs', -6.8, -1.6], ['rock1', -7.4, -8], ['rock1', -6, -10.4], ['rock2', -5, -8.8], ['rock1', -8.4, -12], ['cart', -6, -14.4], ['ring', 4.9, -7.4], ['crate', 5, -13.4], ['tower', 6.2, 2]] },
    crow: { hw: 10.5, d: 20, in: [['tower', -7, -6], ['tower', 7, -15], ['tent', 6.8, -4], ['tent', 6.8, -9], ['tent', -6.8, -11], ['tent', -6.4, -16], ['ring', -4.9, -8.6], ['barrel', 5, -2], ['barrel', 5.6, -1.6], ['hay', -8.6, -2], ['crate', 5.2, -12]] },
    hollin: { hw: 13, d: 24, in: [['house1', 7.4, -5.6], ['hall', -8.4, -6], ['cottage', 8, -13.4], ['house2', -8.4, -14.4], ['barn', 6.6, -20], ['well', -5.2, -9.4], ['table', 5.8, -8.4], ['sack', 5.4, -16.6], ['barrel', -5, -2], ['hay', -9.8, -18], ['tower', -5.6, 2], ['tower', 5.6, 2], ['cottage', -6.4, -20]] },
    varn: { hw: 13, d: 28, in: [['keep', -1.2, -16.6], ['tower', -9.6, -4], ['tower', 9.6, -4], ['tower', -9.6, -24], ['tower', 9.6, -24], ['tent2', 7.6, -9], ['tent2', -7.8, -9], ['house1', 7.8, -15.4], ['smithy', -8, -16], ['crate', 5.4, -2], ['barrel', -5.4, -2], ['ring', -5.2, -12], ['tower', -5.4, 2], ['tower', 5.4, 2]] },
  };
  for (const id in CAMP) Object.assign(CAMP[id], { fort: PLACES[id].fort, gap: GAP[PLACES[id].fort], back: 3.6 });
  // Free villages have no fence. field: a plot of six by four.
  const TOWN = {
    fenwick: [['ring', 0, 0], ['house1', -5.6, -3], ['cottage', 6, -4], ['house2', -7.2, 5.4], ['well', 3.4, 2.4], ['hay', 6.4, 3.4], ['field', 11, 1.4], ['field', -13, 0], ['field', 10.4, 8], ['cart', -3, 6.6], ['bench', 2, -2], ['fence', 5, 5.8]],
    saltreed: [['ring', 0, 0], ['cottage', -6, -3.4], ['house2', 6.2, -4.6], ['house1', 6.4, 5.8], ['well', -3.6, 2.6], ['barrel', 3.2, 2.4], ['barrel', 3.8, 2.8], ['sack', 3.4, -1.8], ['line', -5, 4.4], ['field', -12.6, 3.4], ['crate', -2.6, -2.6], ['bench', -2, 2], ['cottage', -6.6, 9.4]],
  };
  const PLOTS = [['mill', 15, 5], ['mill', -15, 4], ['mill', 15, 10], ['hollin', -18, 5], ['hollin', 18, 4], ['hollin', -18, 10], ['hollin', 18, 9]];
  const FINDS = [['cart', -44, -58], ['chest', 34, -100], ['sacks', 110, -84], ['hive', -58, -108], ['stone', -88, -128], ['chest', 78, -186], ['stone', 4, -200], ['sacks', -52, -204], ['cart', 58, -258], ['chest', -78, -262]];
  // Lairs, off the roads: 'at' is the middle, where the fire or the stones are. bones, skulls and meat are drawn in view.js.
  const ring = (n, r, k, a0 = 0) => Array.from({ length: n }, (_, i) => { const a = a0 + i / n * 6.2832; return [k, +(Math.cos(a) * r).toFixed(1), +(Math.sin(a) * r * .8).toFixed(1)]; });
  const LAIR = {
    hollow: { at: [20, -64], in: [['ring', 0, 0], ['tent', -4.4, -2.6], ['tent', 4.2, -3], ['bones', 2.2, 1.6], ['skulls', -2.4, 3.2], ['stump', -3.4, 1.4]] },
    foxes: { at: [96, 24], in: [['ring', 0, 0], ['tent', -4.6, -2], ['tent', 4.4, -2.8], ['tent', .4, -5.2], ['bones', -2.2, 2], ['crate', 3.6, 1.2], ['skulls', 2.6, 3.4]] },
    stones: { at: [-90, 6], in: [...ring(7, 6, 'rock1', .3), ['bones', 1.6, 1.4], ['bones', -2, -1], ['skulls', 0, 3.4], ['meat', -1, 1.8]] },
    warren: { at: [50, -118], in: [['ring', 0, 0], ['tent', -5.2, -2.4], ['tent', 5, -3], ['tent2', .6, -5.8], ['bones', 2.4, 1.8], ['skulls', -3, 3.6], ['skulls', 3.4, 3.6], ['logs', -4.6, 1.6], ['meat', 1.8, -1.4]] },
    barrow: { at: [-88, -112], in: [['ring', 0, 0], ['tent2', -5.4, -2.6], ['tent2', 5.2, -3.2], ['rock2', -2.4, -4.6], ['rock1', 3.2, 3.4], ['bones', -2.2, 1.8], ['bones', 1.4, 2.6], ['skulls', -4, 3.4], ['crate', 4.2, .6]] },
    den: { at: [-10, -192], in: [['ring', 0, 0], ['tent2', -6, -2.4], ['tent2', 6, -2.6], ['tent2', .4, -6.2], ['skulls', -3, 4.2], ['skulls', 3, 4.2], ['bones', 2.4, 1.4], ['meat', -2.2, -1.6], ['crate', 4.4, 1.4], ['logs', -5, 1.8]] },
    fell: { at: [40, -252], in: [['ring', 3.4, 1.4], ...ring(6, 6.2, 'rock1', .5), ['bones', -2, .4], ['bones', 1, -2.6], ['skulls', -1.4, 4.4], ['meat', -2.6, 2.4], ['tent2', 6.6, -5.4]] },
  };
  const things = []; for (const id in LAIR) for (const [k, x, y] of LAIR[id].in) things.push({ id, k, lair: 1, x: LAIR[id].at[0] + x, y: LAIR[id].at[1] + y }); for (const [id, L] of [...Object.entries(CAMP).map(([id, c]) => [id, c.in]), ...Object.entries(TOWN)]) for (const [k, x, y] of L) things.push({ id, k, x: SPOT[id][0] + x, y: SPOT[id][1] + y }); for (const [id, x, y] of PLOTS) things.push({ id, k: 'field', x: SPOT[id][0] + x, y: SPOT[id][1] + y });
  // Every post of every fence. Broken stakes stand far apart.
  const posts = []; for (const id in CAMP) { const c = CAMP[id], [X, Y] = SPOT[id], put = (x, y, n) => posts.push({ id, fort: c.fort, x: X + x, y: Y + y, n, side: y < -.1 && y > -c.d + .1 }), S = .17; let n = 0; for (const [y, g] of [[-c.d, c.back], [0, c.gap]]) for (let x = g / 2; x <= c.hw; x += S) for (const s of [-1, 1]) put(s * (x + .08), y, n++); for (let y = -c.d + .42; y < -.1; y += .42) for (const s of [-1, 1]) put(s * c.hw, y, n++); }
  const dist = (id, x, y) => { const [X, Y] = SPOT[id], c = CAMP[id]; if (!c) return Math.hypot(x - X, y - Y); return Math.hypot(Math.max(0, Math.abs(x - X) - c.hw), Math.max(0, y - Y, Y - c.d - y)); };
  const out = { County: { W, H, X0, Y0, SPOT, LAIR, CAMP, TOWN, GAP, ROADS, WATERS, STREAM, BRIDGES, FINDS, things, posts, toMap, dist } }; if (typeof module !== 'undefined') module.exports = out; else Object.assign(root, out);
})(typeof window !== 'undefined' ? window : global);
