/**
 * Physical constants. SI values are CODATA 2022 (physics.nist.gov/constants); other units are derived here
 * from exact conversion factors so each family stays consistent.
 */
export interface Variant { value: string; unit: string }
export interface Constant { name: string; symbol: string; group: string; keys?: string; variants: Variant[] }

const EV = 1.602176634e-19, CAL = 4.184, ATM = 101325, TORR = ATM / 760, LB = 0.45359237, FT = 0.3048;
const PSI = (LB * 9.80665) / 0.0254 ** 2, BTU = 1055.05585262, RANKINE = 5 / 9, C = 299792458;
const NA = 6.02214076e23, KB = 1.380649e-23, H = 6.62607015e-34, R = KB * NA, HBAR = H / (2 * Math.PI), F = NA * EV;

const d = (v: number, unit: string, digits = 10): Variant => {
  const n = Number(v.toPrecision(digits)), a = Math.abs(n);
  return { value: a >= 1e6 || a < 1e-3 ? n.toExponential() : String(n), unit };
};
const s = (value: string, unit: string): Variant => ({ value, unit });

/** A particle mass in the units people quote; digits follow each published uncertainty. */
const mass = (kg: string, u: string, mev: string): Variant[] => [s(kg, 'kg'), s(u, 'u'), s(mev, 'MeV/c²')];

export const CONSTANTS: Constant[] = [
  // Chemistry and thermodynamics
  { name: 'Molar gas constant', symbol: 'R', group: 'Chemistry and heat', keys: 'universal ideal gas law', variants: [
    d(R, 'J/(mol·K)'), d(R / ATM * 1e3, 'L·atm/(mol·K)'), d(R / 1e5 * 1e3, 'L·bar/(mol·K)'), d(R, 'L·kPa/(mol·K)'), d(R / TORR * 1e3, 'L·Torr/(mol·K)'),
    d(R, 'm³·Pa/(mol·K)'), d(R / ATM, 'm³·atm/(mol·K)'), d(R / ATM * 1e6, 'cm³·atm/(mol·K)'), d(R / CAL, 'cal/(mol·K)'), d(R / CAL / 1e3, 'kcal/(mol·K)'),
    d((R * 1e3 * LB * RANKINE) / BTU, 'BTU/(lbmol·°R)', 7), d((R * 1e3 * LB * RANKINE) / PSI / FT ** 3, 'ft³·psi/(lbmol·°R)', 7),
    d((R * 1e3 * LB * RANKINE) / (LB * 9.80665 * FT), 'ft·lbf/(lbmol·°R)', 7)] },
  { name: 'Avogadro constant', symbol: 'N_{A}', group: 'Chemistry and heat', keys: 'number mole', variants: [s('6.02214076e23', '1/mol'), d(NA * 1e3 * LB, '1/lbmol')] },
  { name: 'Boltzmann constant', symbol: 'k_{B}', group: 'Chemistry and heat', variants: [s('1.380649e-23', 'J/K'), d(KB / EV, 'eV/K'), d(KB * 1e7, 'erg/K'), d(KB / H, 'Hz/K'), d(KB / (H * C * 100), '1/(cm·K)'), d(R / CAL / 1e3, 'kcal/(mol·K)')] },
  { name: 'Faraday constant', symbol: 'F', group: 'Chemistry and heat', keys: 'electrochemistry', variants: [d(F, 'C/mol'), d(F / 3600, 'A·h/mol'), d(F / CAL / 1e3, 'kcal/(V·mol)')] },
  { name: 'Molar volume of an ideal gas at 0 °C and 1 atm', symbol: 'V_{m}', group: 'Chemistry and heat', keys: 'stp', variants: [d(R * 273.15 / ATM * 1e3, 'L/mol'), d(R * 273.15 / ATM, 'm³/mol')] },
  { name: 'Molar volume of an ideal gas at 0 °C and 1 bar', symbol: 'V_{m}', group: 'Chemistry and heat', keys: 'stp iupac', variants: [d(R * 273.15 / 1e5 * 1e3, 'L/mol'), d(R * 273.15 / 1e5, 'm³/mol')] },
  { name: 'Atomic mass constant', symbol: 'm_{u}', group: 'Chemistry and heat', keys: 'dalton amu unit', variants: [s('1.66053906892e-27', 'kg'), s('1.66053906892e-24', 'g'), s('931.49410372', 'MeV/c²')] },
  { name: 'Specific heat of water (thermochemical calorie)', symbol: 'c_{w}', group: 'Chemistry and heat', keys: 'capacity calorimetry', variants: [s('4.184', 'J/(g·K)'), s('4184', 'J/(kg·K)'), s('1', 'cal/(g·K)')] },
  { name: 'Stefan–Boltzmann constant', symbol: '\\sigma', group: 'Chemistry and heat', keys: 'radiation blackbody', variants: [d((2 * Math.PI ** 5 * KB ** 4) / (15 * H ** 3 * C ** 2), 'W/(m²·K⁴)'), d((2 * Math.PI ** 5 * KB ** 4) / (15 * H ** 3 * C ** 2) * 1e3, 'erg/(cm²·s·K⁴)')] },
  { name: 'Wien wavelength displacement constant', symbol: 'b', group: 'Chemistry and heat', keys: 'blackbody', variants: [s('2.897771955e-3', 'm·K'), s('2897.771955', 'µm·K')] },

  // Universal
  { name: 'Speed of light in vacuum', symbol: 'c', group: 'Universal', variants: [s('299792458', 'm/s'), s('299792.458', 'km/s'), s('2.99792458e10', 'cm/s'), d(C / 1609.344, 'mi/s'), d(C / FT, 'ft/s'), d((C * 86400) / 149597870700, 'au/day')] },
  { name: 'Newtonian constant of gravitation', symbol: 'G', group: 'Universal', keys: 'gravity gravitational', variants: [s('6.67430e-11', 'm³/(kg·s²)'), s('6.67430e-11', 'N·m²/kg²'), s('6.67430e-8', 'cm³/(g·s²)'), s('4.30092e-3', 'pc·(km/s)²/M☉')] },
  { name: 'Planck constant', symbol: 'h', group: 'Universal', keys: 'quantum', variants: [s('6.62607015e-34', 'J·s'), d(H / EV, 'eV·s'), d(H * 1e7, 'erg·s'), d((H * C) / EV * 1e9, 'eV·nm (times c)')] },
  { name: 'Reduced Planck constant', symbol: '\\hbar', group: 'Universal', keys: 'hbar dirac quantum', variants: [d(HBAR, 'J·s'), d(HBAR / EV, 'eV·s'), d((HBAR * C) / EV / 1e6 * 1e15, 'MeV·fm (times c)')] },

  // Electromagnetism
  { name: 'Elementary charge', symbol: 'q_{e}', group: 'Electricity and magnetism', keys: 'electron e', variants: [s('1.602176634e-19', 'C'), d(EV * C * 10, 'statC (esu)')] },
  { name: 'Coulomb constant', symbol: 'k_{e}', group: 'Electricity and magnetism', keys: 'electrostatic', variants: [d(1 / (4 * Math.PI * 8.8541878188e-12), 'N·m²/C²'), d(EV * 1e9 / (4 * Math.PI * 8.8541878188e-12), 'eV·nm/e²')] },
  { name: 'Vacuum permittivity', symbol: '\\epsilon_{0}', group: 'Electricity and magnetism', keys: 'electric constant epsilon', variants: [s('8.8541878188e-12', 'F/m'), d(8.8541878188e-12 / EV * 1e-6, 'e/(V·µm)')] },
  { name: 'Vacuum permeability', symbol: '\\mu_{0}', group: 'Electricity and magnetism', keys: 'magnetic constant mu', variants: [s('1.25663706127e-6', 'N/A²'), s('1.25663706127e-6', 'H/m')] },
  { name: 'Characteristic impedance of vacuum', symbol: 'Z_{0}', group: 'Electricity and magnetism', keys: 'free space', variants: [s('376.730313412', 'Ω')] },
  { name: 'Magnetic flux quantum', symbol: '\\Phi_{0}', group: 'Electricity and magnetism', variants: [d(H / (2 * EV), 'Wb')] },
  { name: 'Josephson constant', symbol: 'K_{J}', group: 'Electricity and magnetism', variants: [d((2 * EV) / H, 'Hz/V')] },
  { name: 'Von Klitzing constant', symbol: 'R_{K}', group: 'Electricity and magnetism', keys: 'quantum hall', variants: [d(H / EV ** 2, 'Ω')] },
  { name: 'Conductance quantum', symbol: 'G_{0}', group: 'Electricity and magnetism', variants: [d((2 * EV ** 2) / H, 'S')] },

  // Atomic and nuclear
  { name: 'Electron mass', symbol: 'm_{e}', group: 'Atoms and particles', variants: mass('9.1093837139e-31', '5.485799090441e-4', '0.51099895069') },
  { name: 'Proton mass', symbol: 'm_{p}', group: 'Atoms and particles', variants: mass('1.67262192595e-27', '1.0072764665789', '938.27208943') },
  { name: 'Neutron mass', symbol: 'm_{n}', group: 'Atoms and particles', variants: mass('1.67492750056e-27', '1.00866491606', '939.56542194') },
  { name: 'Muon mass', symbol: 'm_{\\mu}', group: 'Atoms and particles', variants: mass('1.883531627e-28', '0.1134289257', '105.6583755') },
  { name: 'Deuteron mass', symbol: 'm_{d}', group: 'Atoms and particles', variants: mass('3.3435837768e-27', '2.013553212544', '1875.61294500') },
  { name: 'Alpha particle mass', symbol: 'm_{\\alpha}', group: 'Atoms and particles', keys: 'helium', variants: mass('6.6446573450e-27', '4.001506179129', '3727.3794118') },
  { name: 'Bohr radius', symbol: 'a_{0}', group: 'Atoms and particles', keys: 'hydrogen', variants: [s('5.29177210544e-11', 'm'), s('0.529177210544', 'Å'), s('52.9177210544', 'pm')] },
  { name: 'Rydberg constant', symbol: 'R_{\\infty}', group: 'Atoms and particles', keys: 'hydrogen spectrum', variants: [s('10973731.568157', '1/m'), s('109737.31568157', '1/cm'), s('3.2898419602500e15', 'Hz (times c)')] },
  { name: 'Rydberg energy', symbol: 'E_{R}', group: 'Atoms and particles', keys: 'hydrogen ionization', variants: [s('13.605693122990', 'eV'), s('2.1798723611030e-18', 'J')] },
  { name: 'Hartree energy', symbol: 'E_{h}', group: 'Atoms and particles', keys: 'atomic unit', variants: [s('27.211386245981', 'eV'), s('4.3597447222060e-18', 'J'), d((4.359744722206e-18 * NA) / 1e3, 'kJ/mol'), d((4.359744722206e-18 * NA) / 1e3 / CAL, 'kcal/mol')] },
  { name: 'Fine-structure constant', symbol: '\\alpha', group: 'Atoms and particles', keys: 'alpha 1/137', variants: [s('7.2973525643e-3', 'no unit')] },
  { name: 'Bohr magneton', symbol: '\\mu_{B}', group: 'Atoms and particles', variants: [s('9.2740100657e-24', 'J/T'), s('5.7883817982e-5', 'eV/T'), s('9.2740100657e-21', 'erg/G')] },
  { name: 'Nuclear magneton', symbol: '\\mu_{N}', group: 'Atoms and particles', variants: [s('5.0507837393e-27', 'J/T'), s('3.15245125417e-8', 'eV/T')] },
  { name: 'Classical electron radius', symbol: 'r_{e}', group: 'Atoms and particles', variants: [s('2.8179403205e-15', 'm'), s('2.8179403205', 'fm')] },
  { name: 'Compton wavelength of the electron', symbol: '\\lambda_{C}', group: 'Atoms and particles', variants: [s('2.42631023538e-12', 'm'), s('2.42631023538', 'pm')] },

  // Earth and space
  { name: 'Standard acceleration of gravity', symbol: 'g', group: 'Earth and space', keys: 'gravity 9.81', variants: [s('9.80665', 'm/s²'), d(9.80665 / FT, 'ft/s²'), s('980.665', 'cm/s² (Gal)')] },
  { name: 'Standard atmosphere', symbol: 'P_{0}', group: 'Earth and space', keys: 'atm pressure', variants: [s('101325', 'Pa'), s('101.325', 'kPa'), s('1.01325', 'bar'), s('760', 'Torr'), d(ATM / PSI, 'psi')] },
  { name: 'Mass of the Earth', symbol: 'M_{E}', group: 'Earth and space', variants: [s('5.9722e24', 'kg')] },
  { name: 'Mean radius of the Earth', symbol: 'R_{E}', group: 'Earth and space', variants: [s('6371.0', 'km'), s('6.3710e6', 'm'), d(6371 / 1.609344, 'mi', 5)] },
  { name: 'Mass of the Sun', symbol: 'M_{S}', group: 'Earth and space', keys: 'solar', variants: [s('1.9884e30', 'kg')] },
  { name: 'Radius of the Sun', symbol: 'R_{S}', group: 'Earth and space', keys: 'solar nominal', variants: [s('6.957e8', 'm'), s('695700', 'km')] },
  { name: 'Mass of the Moon', symbol: 'M_{L}', group: 'Earth and space', keys: 'lunar', variants: [s('7.346e22', 'kg')] },
  { name: 'Astronomical unit', symbol: 'A_{U}', group: 'Earth and space', keys: 'au earth sun distance', variants: [s('149597870700', 'm'), s('149597870.7', 'km'), d(149597870.7 / 1.609344, 'mi')] },
  { name: 'Light-year', symbol: 'l_{y}', group: 'Earth and space', keys: 'ly distance', variants: [s('9460730472580800', 'm'), s('9460730472580.8', 'km'), d((C * 86400 * 365.25) / 149597870700, 'au')] },
  { name: 'Parsec', symbol: 'p_{c}', group: 'Earth and space', keys: 'pc distance', variants: [d((149597870700 * 648000) / Math.PI, 'm'), d((149597870700 * 648000) / Math.PI / (C * 86400 * 365.25), 'light-years')] },

  // Conversions
  { name: 'Electronvolt', symbol: 'E_{V}', group: 'Conversion factors', keys: 'ev energy', variants: [s('1.602176634e-19', 'J per eV'), d((EV * NA) / 1e3, 'kJ/mol per eV'), d((EV * NA) / 1e3 / CAL, 'kcal/mol per eV')] },
  { name: 'Calorie (thermochemical)', symbol: 'c_{al}', group: 'Conversion factors', keys: 'energy', variants: [s('4.184', 'J per cal')] },
  { name: 'British thermal unit', symbol: 'B_{TU}', group: 'Conversion factors', keys: 'btu energy', variants: [s('1055.05585262', 'J per BTU')] },
  { name: 'Pound', symbol: 'l_{b}', group: 'Conversion factors', keys: 'lb mass force', variants: [s('0.45359237', 'kg per lb'), d(LB * 9.80665, 'N per lbf', 14)] },
  { name: 'Absolute zero offset', symbol: 'T_{0}', group: 'Conversion factors', keys: 'celsius kelvin temperature', variants: [s('273.15', 'K at 0 °C')] },

  // Mathematics
  { name: 'Golden ratio', symbol: '\\phi', group: 'Mathematics', keys: 'phi', variants: [s('1.618033988749895', 'no unit')] },
  { name: 'Euler–Mascheroni constant', symbol: '\\gamma', group: 'Mathematics', keys: 'gamma', variants: [s('0.5772156649015329', 'no unit')] },
  { name: "Apéry's constant", symbol: '\\zeta_{3}', group: 'Mathematics', keys: 'zeta apery', variants: [s('1.202056903159594', 'no unit')] },
  { name: "Catalan's constant", symbol: 'C_{G}', group: 'Mathematics', variants: [s('0.915965594177219', 'no unit')] },
];

/** "6.02e23" -> "6.02\cdot10^{23}" */
export const constantLatex = (v: string) => { const [m, e] = v.split('e'); return e === undefined ? m : `${m}\\cdot10^{${Number(e)}}`; };

const plain = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[·*]/g, ' ').replace(/[²]/g, '2').replace(/[³]/g, '3').replace(/[–-]/g, ' ').replace(/[(){}\\_^]/g, ' ');

/** Every word must match the constant or one of its units; unit matches float to the top of the list of units. */
export function searchConstants(query: string): Constant[] {
  const words = plain(query).split(/[\s/]+/).filter(Boolean);
  if (!words.length) return CONSTANTS;
  const raw = query.trim();
  const scored: { c: Constant; score: number }[] = [];
  for (const c of CONSTANTS) {
    const name = plain(`${c.name} ${c.keys ?? ''}`), names = name.split(/\s+/);
    const symbol = plain(c.symbol).replace(/\s/g, '');
    const units = c.variants.map((v) => plain(v.unit).split(/[\s/]+/));
    let score = 0, rest: string[] = [];
    if (c.symbol.replace(/[{}\\_]/g, '') === raw.replace(/_/g, '')) score += 100;
    for (const w of words) {
      if (symbol === w) score += 20;
      else if (names.includes(w)) score += 12;
      else if (names.some((n) => n.startsWith(w))) score += 8;
      else if (w.length > 2 && name.includes(w)) score += 3;
      else rest.push(w);
    }
    const hits = units.map((u) => words.filter((w) => u.some((t) => t === w || (w.length > 1 && t.startsWith(w)))).length);
    if (rest.length && !units.some((u) => rest.every((w) => u.some((t) => t === w || (w.length > 1 && t.startsWith(w)))))) continue;
    if (!score && !rest.length) continue;
    const variants = c.variants.map((v, i) => ({ v, h: hits[i], i })).sort((a, b) => b.h - a.h || a.i - b.i).map((x) => x.v);
    scored.push({ c: { ...c, variants }, score: score + Math.max(...hits) });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.c);
}
