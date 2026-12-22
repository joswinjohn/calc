# Calc

A 2D graphing calculator for the browser, in the style of Desmos. Everything runs client-side.

    npm install
    npm run dev      # development server
    npm run build    # static site in dist/
    npm run deploy   # build, then publish to Cloudflare Workers (needs `cf auth login`)
    npm test         # unit tests
    node e2e/smoke.mjs http://localhost:5173/   # browser tests; needs Chrome and a running server

## Layout

- `src/math`: LaTeX to a layout tree (`nodes`), conversion to and from plain text (`totext`, `fromtext`), parsing (`ast`), derivatives (`derive`), compiling to JavaScript (`compile`, `runtime`)
- `src/engine`: works out what each line means, plus regression
- `src/graph`: sampling, implicit contours, points of interest, canvas drawing and gestures
- `src/data/constants.ts`: physical constants, from CODATA 2022, with derived units
- `src/ui`: math fields and clipboard, rows, keypad, panels

## Notes

- Copying an equation gives text such as `sqrt(x+1)/2`; right-click for TeX. Pasting accepts either.
- Pasting several lines creates several expressions; pasting columns of numbers creates a table.
- Click an intercept, turning point or intersection to see its coordinates, then click the label to add the point to the list.
- Euler's number is a bold **e**: type `euler`. A plain `e` is an ordinary variable. `pi` is the only other named constant.
- Complex mode (graph settings) makes `i` the imaginary unit. `(-8)^(1/3)` is then the principal root; `nthroot(-8,3)` stays -2.
- Graphs save to the browser's local storage. Shared links hold the whole graph after the `#`.
- Shortcuts: Cmd/Ctrl+K opens constants, Cmd/Ctrl+Z undoes. Long-press or right-click a line's color for its style.
- Math input uses MathQuill (MPL-2.0).
