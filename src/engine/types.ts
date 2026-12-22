import type { Pt } from '../math/runtime';
import type { Value } from '../math/compile';

export type ColorName = 'red' | 'blue' | 'green' | 'purple' | 'orange' | 'ink';
export const COLOR_NAMES: ColorName[] = ['red', 'blue', 'green', 'purple', 'orange', 'ink'];

export interface Look { color: ColorName; hidden: boolean; line: 'solid' | 'dashed' | 'dotted'; width: number; opacity: number; fill: boolean }
export interface Slider { min: string; max: string; step: string }
export interface ExprItem extends Look {
  id: string; type: 'expr'; latex: string;
  slider?: Slider;
  domain?: { min: string; max: string };
  label?: string; showLabel?: boolean;
  /** Set for lines added from the constants list, until the line is edited. */
  constant?: { name: string; unit: string };
}
export interface NoteItem { id: string; type: 'note'; text: string }
export interface Column { latex: string; cells: string[]; color: ColorName; hidden: boolean; line: boolean }
export interface TableItem { id: string; type: 'table'; cols: Column[] }
export type Item = ExprItem | NoteItem | TableItem;

export interface Settings {
  degrees: boolean; complex: boolean; grid: 'cartesian' | 'polar' | 'none'; axes: boolean; numbers: boolean; minor: boolean;
  xLabel: string; yLabel: string;
}
export interface View { cx: number; cy: number; ux: number; uy: number }
export interface Doc { /** Format version; see readDoc. */ v: number; title: string; items: Item[]; settings: Settings; view: View }

type Fn1 = (v: number) => number;
type Fn2 = (x: number, y: number) => number;
/** How a point can be dragged: each axis either writes a slider, the literal coordinate, or nothing. */
export type DragAxis = { slider: string } | 'literal' | null;

export type Plot =
  | { k: 'y' | 'x'; f: Fn1 }
  | { k: 'polar'; f: Fn1; lo: number; hi: number }
  | { k: 'param'; f: (t: number) => Pt; lo: number; hi: number }
  | { k: 'implicit'; f: Fn2 }
  | { k: 'region'; parts: { f: Fn2; strict: boolean }[] }
  | { k: 'points'; pts: (Pt & { complex?: boolean })[]; /** Written as a+bi. */ complex?: boolean; drag?: [DragAxis, DragAxis]; join?: boolean; color?: ColorName }
  | { k: 'poly'; pts: Pt[] };

export interface Fit { params: { name: string; value: number }[]; r2: number }
export interface Result {
  error?: string;
  /** Undefined names that could become sliders. */
  missing?: string[];
  /** Turning on complex mode would make sense of this line. */
  wantsComplex?: boolean;
  value?: Value;
  plots: Plot[];
  slider?: { name: string; value: number };
  domain?: 't' | 'theta';
  fit?: Fit;
  /** Per-column computed values or errors for tables. */
  cols?: { error?: string; computed?: number[] }[];
}
