// A page's own JavaScript, as written in a page (help("pages")), type-checked against api.d.ts:
// it reads cells and tables with an await, and changes them as the person acts.

export async function render(show: (text: string) => void) {
  const sales = await workbook.sheet('Data').table('Sales').rows;
  const total = sales.reduce((sum, row) => sum + Number(row['Sales'] ?? 0), 0);
  const rate = (await workbook.range('Inputs!B2').values)[0]?.[0];
  show(`${sales.length} regions, ${total} in all, at ${String(rate)}`);
}

export function wire(input: { value: string }, onClick: (handler: () => void) => void) {
  onClick(() => {
    void workbook.range('Inputs!B2').setValues(Number(input.value));
    void workbook
      .sheet('Data')
      .table('Sales')
      .addRows([{ Region: 'New', Sales: 0 }]);
  });
  return workbook.onChange(() => void render(() => undefined));
}
