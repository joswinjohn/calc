/** Shared vocabulary: function names, Greek letters and how they map to TeX. */

const words = (s: string) => s.trim().split(/\s+/);

/** Every function name the calculator understands. */
export const FUNCTIONS = new Set(
  words(`
  sin cos tan sec csc cot sinh cosh tanh sech csch coth
  arcsin arccos arctan arcsec arccsc arccot arcsinh arccosh arctanh arcsech arccsch arccoth
  ln log exp floor ceil round sign abs mod gcd lcm min max nCr nPr
  total mean median stdev stdevp var varp length count join sort unique quantile
  corr cov distance midpoint polygon real imag conj arg for with`),
);

/** Names TeX already has commands for; the rest need \operatorname{}. */
const TEX_NATIVE = new Set(
  words(`sin cos tan sec csc cot sinh cosh tanh coth arcsin arccos arctan ln log exp min max gcd arg`),
);

export const fnTex = (name: string) =>
  TEX_NATIVE.has(name) ? `\\${name}` : `\\operatorname{${name}}`;

export const GREEK = new Set(
  words(`alpha beta gamma delta epsilon varepsilon zeta eta theta iota kappa lambda mu nu xi rho sigma
  tau upsilon phi varphi chi psi omega pi Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega hbar infty`),
);

/** Euler's number is written as a bold e, so a plain e stays free to use as a variable. */
export const EULER = 'euler', EULER_TEX = '\\mathbf{e}';

/** Alternative spellings accepted in pasted text. */
export const ALIASES: Record<string, string> = {
  asin: 'arcsin', acos: 'arccos', atan: 'arctan', asinh: 'arcsinh', acosh: 'arccosh', atanh: 'arctanh',
  arsinh: 'arcsinh', arcosh: 'arccosh', artanh: 'arctanh', ceiling: 'ceil', sgn: 'sign', signum: 'sign',
  infinity: 'infty', inf: 'infty',
};

/** Words with their own typeset form in pasted text. */
export const SPECIAL = new Set(words(`sqrt cbrt nthroot root sum prod product int integral`));

const ALL_WORDS = [EULER, ...FUNCTIONS, ...GREEK, ...Object.keys(ALIASES), ...SPECIAL].sort(
  (a, b) => b.length - a.length,
);

/** Split a run of letters into known words and single-letter variables: "xpi" -> x, pi. */
export function splitLetters(run: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < run.length; ) {
    const hit = ALL_WORDS.find((w) => run.startsWith(w, i));
    out.push(hit ?? run[i]);
    i += hit ? hit.length : 1;
  }
  return out;
}

export const INVERSE: Record<string, string> = Object.fromEntries(
  words('sin cos tan sec csc cot sinh cosh tanh sech csch coth').flatMap((f) => [
    [f, 'arc' + f],
    ['arc' + f, f],
  ]),
);
