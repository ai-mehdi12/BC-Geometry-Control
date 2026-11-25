// @ts-nocheck
/** Worked examples. The vertical-curve sample follows the profile drawing: LVC 106 and LVC 72. */

import { buildAlignment } from "./geometry/horizontal"

export const straightExample = {
  horizontal: [
    { x: 516674.392, y: 1571713.82, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
    { x: 516955.3732, y: 1571466.4742, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
  ],
  vertical: [
    { station: 0, level: 28, lvc: 0 },
    { station: 160, level: 28.02, lvc: 0 },
  ],
}

const curveHorizontal = [
  { x: 0, y: 0, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
  { x: 400, y: 0, r: 180, cx: 0, cy: 0, l1: 40, l2: 40 },
  { x: 400, y: 400, r: 160, cx: 0, cy: 0, l1: 0, l2: 0 },
  { x: 820, y: 400, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
]
const curveLength = Math.round(buildAlignment(curveHorizontal).length * 1000) / 1000

export const curveExample = {
  horizontal: curveHorizontal,
  vertical: [
    { station: 0, level: 25, lvc: 0 },
    { station: Math.round(curveLength * 0.46 * 1000) / 1000, level: 28.5, lvc: 80 },
    { station: curveLength, level: 24.2, lvc: 0 },
  ],
}

export const profileExample = {
  horizontal: [
    { x: 0, y: 0, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
    { x: 800, y: 0, r: 0, cx: 0, cy: 0, l1: 0, l2: 0 },
  ],
  vertical: [
    { station: 0, level: 28.8, lvc: 0 },
    { station: 395, level: 28.8, lvc: 106 },
    { station: 600, level: 21.625, lvc: 72 },
    { station: 800, level: 19.425, lvc: 0 },
  ],
}

export const emptyInfo = {
  projectName: "",
  packageName: "",
  description: "",
  girderDepth: 2,
  controlPointOffset: 1.8,
  formSupport: 0,
  epoxy: 0.001,
}
