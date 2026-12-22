import { expect, it } from 'vitest';
import { CONSTANTS, searchConstants } from '../src/data/constants';
const get = (name: string, unit: string) => Number(CONSTANTS.find((c) => c.name === name)!.variants.find((v) => v.unit === unit)!.value);

// Reference values: NIST CODATA 2022 listing, and the commonly tabulated values of R.
it.each([
  ['Molar gas constant', 'J/(mol·K)', 8.314462618], ['Molar gas constant', 'L·atm/(mol·K)', 0.082057366], ['Molar gas constant', 'L·Torr/(mol·K)', 62.36359822],
  ['Molar gas constant', 'cal/(mol·K)', 1.987204259], ['Molar gas constant', 'ft³·psi/(lbmol·°R)', 10.73158], ['Molar gas constant', 'BTU/(lbmol·°R)', 1.985875],
  ['Molar gas constant', 'ft·lbf/(lbmol·°R)', 1545.3471], ['Boltzmann constant', 'eV/K', 8.617333262e-5], ['Boltzmann constant', 'Hz/K', 2.083661912e10], ['Boltzmann constant', '1/(cm·K)', 0.6950348004],
  ['Faraday constant', 'C/mol', 96485.33212], ['Planck constant', 'eV·s', 4.135667696e-15], ['Reduced Planck constant', 'MeV·fm (times c)', 197.3269804],
  ['Stefan–Boltzmann constant', 'W/(m²·K⁴)', 5.670374419e-8], ['Von Klitzing constant', 'Ω', 25812.80745], ['Josephson constant', 'Hz/V', 483597.8484e9],
  ['Conductance quantum', 'S', 7.748091729e-5], ['Molar volume of an ideal gas at 0 °C and 1 atm', 'L/mol', 22.41396954], ['Molar volume of an ideal gas at 0 °C and 1 bar', 'L/mol', 22.71095464],
  ['Standard atmosphere', 'psi', 14.69594878], ['Coulomb constant', 'N·m²/C²', 8.9875517862e9], ['Parsec', 'm', 3.085677581e16], ['Hartree energy', 'kJ/mol', 2625.499639],
])('%s in %s', (n, u, v) => expect(Math.abs(get(n, u) / v - 1)).toBeLessThan(2e-7));

it('finds things the way people type them', () => {
  expect(searchConstants('gas constant')[0].name).toBe('Molar gas constant');
  expect(searchConstants('gas constant atm')[0].variants[0].unit).toContain('atm');
  expect(searchConstants('L*atm/(mol*K)')[0].variants[0].unit).toBe('L·atm/(mol·K)');
  expect(searchConstants('R')[0].name).toBe('Molar gas constant');
  expect(searchConstants('avogadro')[0].symbol).toBe('N_{A}');
  expect(searchConstants('speed of light')[0].symbol).toBe('c');
  expect(searchConstants('electron mass')[0].name).toBe('Electron mass');
  expect(searchConstants('zzz')).toEqual([]);
});
