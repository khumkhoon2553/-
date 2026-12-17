// Cutscene definitions (camera moves in world space, metres). See CutscenePlayer.
import { BOSS } from '../boss/bossConfig.js';

/** Opening: skyline -> rooftops -> elevated railway -> construction site -> the player at A0. */
export const OPENING = {
  name: 'opening',
  shots: [
    {
      dur: 3.6,
      from: { pos: [34, 40, 34], look: [0, 4, -50] },
      to: { pos: [16, 36, 24], look: [-4, 4, -70] },
      caption: { title: 'GRAFFITI CITY', sub: 'Urban Parkour District', style: 'big' },
    },
    {
      dur: 3.2,
      cut: true,
      from: { pos: [-2, 11, -28], look: [-13, 5, -48] },
      to: { pos: [-4, 12, -44], look: [-13, 6.5, -72] },
      caption: { title: 'THE ROOFTOPS', sub: 'Vault, mantle, climb and swing across' },
    },
    {
      dur: 3.2,
      cut: true,
      from: { pos: [-26, 12, -72], look: [-10, 7.5, -83] },
      to: { pos: [-22, 11, -93], look: [2, 7.5, -83] },
      caption: { title: 'THE ELEVATED RAILWAY', sub: 'Run the tracks above the streets' },
    },
    {
      dur: 3.2,
      cut: true,
      from: { pos: [0, 24, -138], look: [0, 6, -195] },
      to: { pos: [7, 19, -150], look: [2, 3, -199] },
      caption: { title: 'THE CONSTRUCTION SITE', sub: `${BOSS.name} is waiting in the arena` },
    },
    {
      dur: 2.4,
      cut: true,
      toRig: true,
      from: { pos: [4, 3.2, 17], look: [0, 1.2, 9] },
      caption: { title: 'GO!', sub: 'Reach the construction site', style: 'go' },
    },
  ],
};

/** Boss intro: the boss rises (its intro animation), name card, back to the player. */
export function bossIntro() {
  const [bx, , bz] = BOSS.spawn.pos;
  return {
    name: 'bossIntro',
    shots: [
      {
        dur: 2.0,
        from: { pos: [bx - 3.2, 0.9, bz + 4.6], look: [bx, 1.0, bz] },
        to: { pos: [bx - 2.2, 1.2, bz + 3.6], look: [bx, 1.5, bz] },
      },
      {
        dur: 2.6,
        cut: true,
        from: { pos: [bx + 1.6, 0.55, bz + 4.2], look: [bx, 2.2, bz] },
        to: { pos: [bx + 1.1, 0.8, bz + 3.4], look: [bx, 2.3, bz] },
        caption: { title: BOSS.name, sub: 'Final boss · Construction site', style: 'boss' },
      },
      {
        dur: 1.6,
        cut: true,
        toRig: true,
        from: { pos: [bx + 5, 3, bz + 10], look: [bx, 1.6, bz] },
        caption: { title: 'FIGHT!', sub: '', style: 'go' },
      },
    ],
  };
}
