# CMP Demo

A working mock-up of a query builder for salmon and steelhead monitoring data. Every record in it is made up. It is not a State of California website.

Plain HTML, CSS and JavaScript with no build step. Serve the folder and open it:

```bash
python3 -m http.server 4440
```

- `js/data.js`: fields, tables and the generated records
- `js/engine.js`: turns a query into a table, including grouping, years across the top and totals
- `js/export.js`: CSV, Excel and text files
- `js/app.js`: the pages and controls, including the tables canvas and its join lines
- `test/engine.test.js`: number checks, run with `node test/engine.test.js`

The Demo Views menu in the top bar jumps to stock queries and states, and resets them. Each one is also a link, such as `#/demo/nested` or `#/demo/full`.

Saved queries last until the browser tab is closed.

Uses [AG Grid Community](https://www.ag-grid.com/) (MIT) and [Public Sans](https://public-sans.digital.gov/) (SIL Open Font License). Both licenses are in `vendor/`.
